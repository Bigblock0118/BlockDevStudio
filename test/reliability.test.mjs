import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {EventEmitter} from 'node:events';
import {mkdtemp,rm,writeFile,readFile} from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {killTree} from '../processes.mjs';
import {acquireLock,replaceFile} from '../storage.mjs';

async function withDir(fn){const dir=await mkdtemp(path.join(os.tmpdir(),'forge-rel-'));try{await fn(dir,path.join(dir,'instance.lock'));}finally{await rm(dir,{recursive:true,force:true});}}
async function closedPort(){const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const {port}=s.address();await new Promise(r=>s.close(r));return port;}

test('lock left by a dead process is reclaimed',()=>withDir(async(dir,file)=>{
  const {pid}=spawnSync(process.execPath,['-e','']);
  await writeFile(file,JSON.stringify({pid,port:await closedPort()}));
  await acquireLock(file,4317,{grace:10});
  assert.equal(JSON.parse(await readFile(file,'utf8')).pid,process.pid);
}));
test('lock is reclaimed when its process id was reused or its content is unreadable',()=>withDir(async(dir,file)=>{
  for(const content of [JSON.stringify({pid:process.pid,port:await closedPort()}),'']){
    await writeFile(file,content);await acquireLock(file,4317,{grace:10});
    assert.equal(JSON.parse(await readFile(file,'utf8')).port,4317);
  }
}));
test('lock of a running instance is respected',()=>withDir(async(dir,file)=>{
  const s=net.createServer(c=>c.destroy());await new Promise(r=>s.listen(0,'127.0.0.1',r));
  try{
    const content=JSON.stringify({pid:process.pid,port:s.address().port});await writeFile(file,content);
    await assert.rejects(acquireLock(file,4317,{grace:10}),/already locked/);
    assert.equal(await readFile(file,'utf8'),content);
  }finally{await new Promise(r=>s.close(r));}
}));
test('a denied loopback probe cannot displace a live owner',t=>withDir(async(dir,file)=>{
  const content=JSON.stringify({pid:process.pid,port:4317});
  await writeFile(file,content);
  t.mock.method(net,'connect',()=>{
    const socket=new net.Socket();
    process.nextTick(()=>socket.destroy(Object.assign(Error('Access denied'),{code:'EACCES'})));
    return socket;
  });
  await assert.rejects(acquireLock(file,4318,{grace:0}),/already locked/);
  assert.equal(await readFile(file,'utf8'),content);
}));
test('saving retries a briefly locked file and reports other errors at once',async()=>{
  let calls=0;const fail=(code,times)=>async()=>{if(++calls<=times)throw Object.assign(Error(code),{code});};
  await replaceFile('a','b',{move:fail('EPERM',2)});assert.equal(calls,3);
  calls=0;await assert.rejects(replaceFile('a','b',{move:fail('ENOSPC',9)}),/ENOSPC/);assert.equal(calls,1);
  calls=0;await assert.rejects(replaceFile('a','b',{move:fail('EBUSY',9),attempts:2}),/EBUSY/);assert.equal(calls,2);
});
test('Windows cancel ends the whole tree with fixed arguments and falls back to kill',()=>{
  let launched,kills=0;const killer=new EventEmitter(),child={pid:42,exitCode:null,signalCode:null,kill(){kills++;}};
  killTree(child,{win:true,env:{SystemRoot:'C:\\Windows'},run:(...args)=>{launched=args;return killer;}});
  assert.equal(launched[0],'C:\\Windows\\System32\\taskkill.exe');assert.deepEqual(launched[1],['/PID','42','/T','/F']);
  assert.equal(launched[2].shell,false);assert.equal(kills,0);
  killer.emit('exit',1);assert.equal(kills,1);
  killTree({...child,exitCode:0},{win:true,run:()=>assert.fail('already exited')});
});
test('cancel ends a grandchild process on Windows',{skip:process.platform!=='win32'},async()=>{
  const parent=spawn(process.execPath,['-e',"const c=require('child_process').spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'inherit'});console.log(c.pid);setInterval(()=>{},1000)"],{stdio:['ignore','pipe','ignore']});
  const closed=new Promise(r=>parent.once('close',r));
  const pid=Number(String(await new Promise(r=>parent.stdout.once('data',r))).trim());
  killTree(parent);await closed; // 'close' waits for the grandchild, which holds stdout.
  assert.throws(()=>process.kill(pid,0));
});
