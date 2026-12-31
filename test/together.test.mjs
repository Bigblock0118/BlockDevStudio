import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';

import {mkdir,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {APP_SERVER} from './codex-app.mjs';
import {checkTogether,savedTogether} from '../setup.mjs';

test('agent places default to three and keep saved choices up to twelve',()=>{
  assert.equal(savedTogether(undefined),3);
  for(const n of [1,4,6,7,12])assert.equal(savedTogether(checkTogether(n)),n);
  for(const n of [0,13,2.5,'2',null])assert.throws(()=>checkTogether(n),{status:400});
});

test('several agents work side by side, the rest wait in line, and stopping one leaves the others',{skip:process.platform==='win32'},async()=>{
  const tmp=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-many-'))),bin=path.join(tmp,'bin'),dir=path.join(tmp,'game'),gate=path.join(tmp,'gate');let child;
  try{
    for(const d of [bin,dir,gate])await mkdir(d);const g=(...a)=>execFileSync('git',['-C',dir,...a],{stdio:'ignore'});g('init','-q','-b','main');g('config','user.name','T');g('config','user.email','t@t.invalid');await writeFile(path.join(dir,'a.gd'),'1\n');g('add','.');g('commit','-qm','one');
    // Works until the file named in its prompt appears.
    await writeFile(path.join(bin,'codex'),`#!${process.execPath}
${APP_SERVER}const fs=require('fs');let p='';process.stdin.on('data',d=>p+=d).on('end',()=>{const n=p.includes('Check it independently')?'check':(p.match(/Answer: JOB-(\\w+)/)||p.match(/JOB-(\\w+)/))[1];console.log(JSON.stringify({type:'thread.started',thread_id:'0a1b2c3d-1111-4222-8333-444455556666'}));if(p.includes('EDIT'))fs.writeFileSync(n+'.gd',n);const t=setInterval(()=>{if(fs.existsSync(${JSON.stringify(gate)}+'/'+n)){clearInterval(t);console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'Did '+n}}));}},30);});`,{mode:0o755});
    const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));const url='http://127.0.0.1:'+port;
    child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,FORGE_PORT:String(port),FORGE_DATA_DIR:path.join(tmp,'data'),PATH:bin+path.delimiter+process.env.PATH},stdio:['ignore','pipe','inherit']});await new Promise((r,j)=>{child.stdout.once('data',r);child.once('exit',()=>j(Error('Server stopped')));});
    const {token}=await (await fetch(url+'/api/bootstrap')).json(),call=async(route,b)=>{const r=await fetch(url+route,{method:b?'POST':'GET',headers:{'X-Forge-Token':token,'Content-Type':'application/json'},body:b&&JSON.stringify(b)});return {...await r.json(),code:r.status};};
    const p=await call('/api/projects',{name:'Game',path:dir}),until=async(what,fn)=>{for(let i=0;i<80;i++){const d=await call('/api/state');if(fn(d))return d;await new Promise(r=>setTimeout(r,50));}throw Error('Timed out: '+what);},of=(d,id)=>d.state.tasks.find(t=>t.id===id);
    const make=async(n,edit)=>(await call('/api/tasks',{title:n,prompt:'JOB-'+n+(edit?' EDIT':''),provider:'codex',projectId:p.id,edit})).id,start=id=>call('/api/tasks/'+id+'/run',{confirm:true}),open=n=>writeFile(path.join(gate,n),'');
    assert.equal((await call('/api/settings')).maxTogether,12);
    assert.equal((await call('/api/settings',{together:12})).together,12);
    for(const n of [0,13,2.5,'2'])assert.equal((await call('/api/settings',{together:n})).code,400);assert.equal((await call('/api/settings',{together:2})).together,2);
    const [a,b,c,e]=[await make('a',true),await make('b',true),await make('c'),await make('e')];await Promise.all([a,b,c,e].map(start));
    let d=await until('two at work',d=>Object.keys(d.running).length===2);assert.equal(d.state.tasks.filter(t=>t.status==='queued'&&t.go).length,2);
    const on=Object.keys(d.running),name={[a]:'a',[b]:'b',[c]:'c',[e]:'e'};await call('/api/tasks/'+on[0]+'/cancel',{});d=await until('the next one took its place',d=>of(d,on[0]).status==='cancelled'&&Object.keys(d.running).length===2);assert.ok(d.running[on[1]],'the other one kept working');
    const chat=await call('/api/chats',{role:'chat',provider:'codex',text:'JOB-chat'});await open('chat');await call('/api/settings',{together:4});d=await until('all four at work or done',d=>d.state.chats[0].status==='idle'&&!d.state.tasks.some(t=>t.status==='queued'));assert.match(d.state.chats[0].messages.at(-1).text,/Did chat/,chat.error);
    for(const n of ['a','b','c','e'])await open(n);d=await until('done',d=>!Object.keys(d.running).length);
    for(const id of [a,b,c,e].filter(x=>x!==on[0])){const t=of(d,id);assert.equal(t.answer,'Did '+name[id]);assert.equal(t.status,'ab'.includes(name[id])?'review':'completed',t.log);if(t.work){assert.equal(await readFile(path.join(t.work.dir,name[id]+'.gd'),'utf8'),name[id]);assert.equal(t.work.files,1);}}
    // Both changes go in at the same moment, one after another underneath.
    const both=[a,b].filter(x=>x!==on[0]),extra=[];while(both.length+extra.length<2)extra.push(await make('a',true));for(const x of extra)await start(x);d=await until('both to look at',d=>[...both,...extra].every(x=>of(d,x).status==='review'));
    const added=await Promise.all([...both,...extra].map(x=>call('/api/tasks/'+x+'/changes/add',{head:of(d,x).work.head,confirm:true})));assert.deepEqual(added.map(r=>r.code),[200,200],JSON.stringify(added));assert.equal(execFileSync('git',['-C',dir,'status','--porcelain'],{encoding:'utf8'}),'');
    // A check never starts in a copy that its author is changing again.
    await rm(path.join(gate,'c'),{force:true});await open('f');const f=await make('f',true);await start(f);await until('f',d=>of(d,f).status==='review');await call('/api/settings',{together:1});const hold=await make('c');await start(hold);await until('one place',d=>d.running[hold]);
    const check=await call('/api/tasks/'+f+'/changes/check',{confirm:true,provider:'codex'});assert.equal(check.code,201,check.error);await call('/api/tasks/'+f+'/changes/more',{text:'JOB-slow EDIT'});await call('/api/settings',{together:3});d=await until('its author first',d=>d.running[f]);await new Promise(r=>setTimeout(r,300));assert.ok(!(await call('/api/state')).running[check.id]);
    await open('slow');await open('c');await open('check');d=await until('the check after its author',d=>of(d,check.id).status==='completed');assert.equal(of(d,check.id).checked,of(d,f).work.head);assert.match(of(d,check.id).prompt,/slow\.gd/);
  }finally{if(child){child.kill();await new Promise(r=>child.once('close',r));}await rm(tmp,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
});
