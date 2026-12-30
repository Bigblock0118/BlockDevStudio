import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {EventEmitter} from 'node:events';
import {spawn} from 'node:child_process';
import {mkdir,mkdtemp,readFile,readdir,realpath,rm,writeFile} from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {Readable} from 'node:stream';
import {isInstaller} from '../desktop/rules.mjs';
import {backUp,checkUpdate,fetchUpdate,newer,readRelease} from '../updates.mjs';
const sum=s=>createHash('sha256').update(s).digest('hex'),temp=async()=>realpath(await mkdtemp(path.join(os.tmpdir(),'forge-update-')));
const release=(v,text='setup',more={})=>({tag_name:'v'+v,body:'New <b>things</b>',published_at:'2026-12-30T01:00:00Z',assets:[{id:7,name:'BlockDevStudio-Setup-'+v+'.exe',size:text.length,digest:'sha256:'+sum(text)}],...more});
const fakeGh=(text,code=0)=>{const calls=[];return {calls,start:(exe,args,o)=>{calls.push([exe,args,o]);const c=new EventEmitter();c.stdout=Readable.from([Buffer.from(text)]);c.kill=()=>setImmediate(()=>c.emit('close',null));c.stdout.once('end',()=>setImmediate(()=>c.emit('close',code)));return c;}};};
test('only a higher, complete version counts',async()=>{
  assert.ok(newer('0.10.0','0.9.9'));for(const [a,b] of [['0.3.0','0.3.0'],['0.2.9','0.3.0'],['1.0','0.3.0'],['0.4.0-beta','0.3.0'],[undefined,'0.3.0']])assert.equal(newer(a,b),false);
  const r=readRelease(release('0.4.0'),'0.3.0');assert.deepEqual([r.newer,r.version,r.at,r.file.id],[true,'0.4.0','2026-12-30',7]);
  assert.equal(readRelease(release('0.3.0'),'0.3.0').newer,false);assert.equal(readRelease(release('0.4.0','x',{prerelease:true}),'0.3.0').newer,false);
  for(const a of [[],[{id:7,name:'other.exe',size:5,digest:'sha256:'+sum('x')}],[{...release('0.4.0').assets[0],digest:null}],[{...release('0.4.0').assets[0],size:9e9}]])assert.match(readRelease(release('0.4.0','x',{assets:a}),'0.3.0').problem,/no complete installer/);
  assert.match((await checkUpdate('gh','0.3.0',{api:async()=>{throw Object.assign(Error('x'),{code:404});}})).problem,/not given access/);await assert.rejects(checkUpdate('gh','0.3.0',{api:async()=>{throw Object.assign(Error('down'),{code:0});}}),/down/);
});
test('a download is kept only when it matches its checksum',async()=>{
  const dir=await temp(),at=path.join(dir,'updates'),{file}=readRelease(release('0.4.0'),'0.3.0');
  try{
    const ok=fakeGh('setup'),got=await fetchUpdate('gh',file,at,{start:ok.start});assert.equal(await readFile(got,'utf8'),'setup');assert.ok(isInstaller(got,dir));assert.equal(ok.calls[0][2].shell,false);assert.ok(ok.calls[0][1].includes('Accept: application/octet-stream'));assert.equal(ok.calls[0][1].at(-1),'repos/Bigblock0118/BlockDevStudio/releases/assets/7');
    for(const [text,code] of [['sETUP',0],['set',0],['setup plus more',0],['setup',1]]){await assert.rejects(fetchUpdate('gh',file,at,{start:fakeGh(text,code).start}));assert.deepEqual(await readdir(at),[]);}
    const still=()=>{const c=new EventEmitter();c.stdout=new Readable({read(){}});c.kill=()=>{c.stdout.push(null);setImmediate(()=>c.emit('close',null));};return c;};await assert.rejects(fetchUpdate('gh',file,at,{start:still,stall:20}),/internet connection/);assert.deepEqual(await readdir(at),[]);
    for(const bad of [path.join(dir,'BlockDevStudio-Setup-0.4.0.exe'),path.join(at,'evil.exe'),path.join(at,'x','..','..','a.exe'),null])assert.equal(isInstaller(bad,dir),false);
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('the saved data is copied before an update, and five copies are kept',async()=>{
  const dir=await temp();try{await writeFile(path.join(dir,'state.json'),'{"a":1}');for(let i=1;i<8;i++)await backUp(path.join(dir,'state.json'),path.join(dir,'backups'),'0.3.0',new Date(2026,0,i));const left=await readdir(path.join(dir,'backups'));assert.equal(left.length,5);assert.equal(await readFile(path.join(dir,'backups',left[0]),'utf8'),'{"a":1}');}finally{await rm(dir,{recursive:true,force:true});}
});
test('the page shows a newer version, but only the installed app may update',{skip:process.platform==='win32'&&'needs a stand-in script that Windows cannot start directly'},async()=>{
  const tmp=await temp(),bin=path.join(tmp,'bin');let child;
  try{
    await mkdir(bin);await writeFile(path.join(bin,'gh'),`#!${process.execPath}\nconsole.log(${JSON.stringify(JSON.stringify(release('99.0.0')))});`,{mode:0o755});
    const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));const url='http://127.0.0.1:'+port;
    child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,FORGE_PORT:String(port),FORGE_DATA_DIR:path.join(tmp,'data'),PATH:bin+path.delimiter+process.env.PATH},stdio:['ignore','pipe','inherit']});await new Promise((r,j)=>{child.stdout.once('data',r);child.once('exit',()=>j(Error('Server stopped')));});
    assert.equal((await fetch(url+'/api/update')).status,403);const {token}=await (await fetch(url+'/api/bootstrap')).json(),headers={'X-Forge-Token':token},d=await (await fetch(url+'/api/update',{headers})).json();assert.equal(d.found.version,'99.0.0');assert.equal(d.installed,false);assert.equal(d.found.file,undefined);
    const post=b=>fetch(url+'/api/update',{method:'POST',headers,body:JSON.stringify(b)});assert.equal((await post({})).status,400);assert.equal((await post({confirm:true})).status,409);
  }finally{if(child&&child.exitCode===null){const gone=new Promise(r=>child.once('exit',r));child.kill();await gone;}await rm(tmp,{recursive:true,force:true});}
});
