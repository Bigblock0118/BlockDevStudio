import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {EventEmitter} from 'node:events';
import {mkdtemp,readdir,rm,utimes,writeFile,readFile} from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {killTree} from '../processes.mjs';
import {acquireLock,releaseLock,replaceFile} from '../storage.mjs';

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
test('lock of a live process is kept when the connection fails for any reason but a refusal',()=>withDir(async(dir,file)=>{
  const failing=code=>()=>{const s=new EventEmitter();s.destroy=s.setTimeout=()=>{};setImmediate(()=>s.emit('error',Object.assign(Error(code),{code})));return s;};
  const content=JSON.stringify({pid:process.pid,port:4318});await writeFile(file,content);
  for(const code of ['EACCES','EPERM','ENOBUFS','EMFILE']){
    await assert.rejects(acquireLock(file,4317,{grace:10,connect:failing(code)}),/already locked/);
    assert.equal(await readFile(file,'utf8'),content);
  }
  await acquireLock(file,4317,{grace:10,connect:failing('ECONNREFUSED')});
}));
test('only one of several instances starting together takes over an abandoned lock',()=>withDir(async(dir,file)=>{
  const {pid}=spawnSync(process.execPath,['-e','']);
  // Each one listens first, like the app, and keeps running until all of them have an answer.
  const code="import net from 'node:net';import {acquireLock} from "+JSON.stringify(new URL('../storage.mjs',import.meta.url).href)+";process.stdin.on('data',()=>process.exit());const s=net.createServer(c=>c.destroy());s.listen(0,'127.0.0.1',()=>acquireLock(process.env.LOCK,s.address().port,{grace:50}).then(()=>console.log('took'),e=>console.log('refused '+e.message)));";
  for(let round=0;round<8;round++){
    await writeFile(file,JSON.stringify({pid,port:await closedPort()}));
    const all=Array.from({length:4},()=>spawn(process.execPath,['--input-type=module','-e',code],{env:{...process.env,LOCK:file},stdio:['pipe','pipe','inherit']}));
    const closed=all.map(c=>new Promise(r=>c.once('close',r)));
    const answers=await Promise.all(all.map(c=>new Promise(r=>{c.stdout.once('data',x=>r(String(x)));c.once('close',()=>r('no answer'));})));
    for(const c of all)c.stdin.write('x');await Promise.all(closed);
    assert.equal(answers.filter(a=>a.startsWith('took')).length,1,answers.join(''));
  }
}));
test('a takeover file left by a crash expires, and a fresh one is respected',()=>withDir(async(dir,file)=>{
  const {pid}=spawnSync(process.execPath,['-e','']),guard=file+'.takeover',stale=JSON.stringify({pid,port:4318});
  await writeFile(file,stale);await writeFile(guard,'');
  await assert.rejects(acquireLock(file,4317,{grace:10}),/already locked/);assert.equal(await readFile(file,'utf8'),stale);
  const old=new Date(Date.now()-60000);await utimes(guard,old,old);
  await acquireLock(file,4317,{grace:10});assert.deepEqual(await readdir(dir),['instance.lock']);
}));
test('closing removes only the lock of this instance',()=>withDir(async(dir,file)=>{
  await writeFile(file,JSON.stringify({pid:process.pid+1,port:4317}));releaseLock(file,4317);assert.deepEqual(await readdir(dir),['instance.lock']);
  await rm(file);await acquireLock(file,4317);releaseLock(file,4317);assert.deepEqual(await readdir(dir),[]);releaseLock(file,4317);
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
