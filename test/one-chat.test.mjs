import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {mkdir,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {claude} from './stand-in-claude.mjs';

const Stream=new Function(await readFile(new URL('../public/stream.js',import.meta.url),'utf8')+';return Stream;')();
const at=m=>new Date(Date.UTC(2026,0,1,10,m)).toISOString(),task=(id,more)=>({id,title:id,prompt:'Do '+id,provider:'claude',model:null,projectId:'p',status:'completed',createdAt:at(0),finishedAt:at(9),answer:'Did '+id,...more});
const chat=(id,more)=>({id,role:'chat',title:id,provider:'claude',model:null,status:'idle',updatedAt:at(5),messages:[{from:'you',text:'Hi',at:at(4)},{from:'agent',text:'Hello',at:at(5)}],...more});

test('every task and chat comes together in the order it happened, with what needs you last',()=>{
  const d={projects:[{id:'p',name:'Game'}],running:{b:{activity:{kind:'read',detail:'a.gd'},crew:[]}},asks:[{task:'b',id:'s',what:'run a command',at:at(3)}],chats:[chat('c')],tasks:[
    task('a',{talk:[{question:'Red?',answer:'Yes',at:at(8),asked:at(2),answered:at(3),before:'Looked.'},{question:'x',more:true,before:'Done once.',answer:'Also this',at:at(8),asked:at(6),answered:at(7)}]}),
    task('b',{status:'running',createdAt:at(1),finishedAt:null,answer:''}),task('q',{status:'waiting',createdAt:at(1),finishedAt:null,ask:{question:'Which?',options:[{label:'One'}],context:'Hm.',at:at(2)}})]};
  const all=Stream.items(d);assert.deepEqual(all.slice(-2).map(x=>x.kind),['question','step']);assert.equal(Stream.items({...d,asks:[]}).filter(x=>x.pinned)[0].kind,'live');assert.ok(!all.some(x=>x.kind==='live'),'an agent that waits for your yes is not at work');assert.deepEqual(all.filter(x=>x.task?.id==='a').map(x=>[x.kind,x.text,x.ask||'']),[['you','Do a',''],['agent','Looked.','Red?'],['you','Yes',''],['agent','Done once.',''],['you','Also this',''],['result','Did a','']]);
  const ms=all.filter(x=>!x.pinned).map(x=>x.ms);assert.deepEqual(ms,[...ms].sort((a,b)=>a-b));assert.equal(new Set(all.map(x=>x.key)).size,all.length);
  assert.deepEqual([...new Set(Stream.items(d,{thread:'b'}).map(x=>x.task.id))],['b']);assert.ok(Stream.items(d,{chat:'c'}).every(x=>x.chat));assert.equal(Stream.items(d,{agent:'codex|'}).length,0);
});
test('the left lists each agent with its own projects and conversations, and counts what needs you',()=>{
  const d={projects:[{id:'p',name:'Game'},{id:'r',name:'Other'}],running:{},asks:[],vaults:[],chats:[chat('c'),chat('s',{role:'secretary'})],tasks:[task('a'),task('b',{projectId:'r',status:'failed'}),task('x',{provider:'codex',projectId:'r',status:'review',work:{state:'review',files:1,names:['a/b.gd']}}),task('m',{provider:'ollama',model:'qwen3.5:9b'})]},t=Stream.tree(d,[{provider:'gemini',model:null}]);
  assert.deepEqual(t.agents.map(a=>[a.name,a.projects.map(p=>p.name),a.chats.map(c=>c.id),a.needs]),[['Gemini',[],[],0],['Claude',['Game','Other'],['c'],1],['Codex',['Other'],[],1],['qwen3.5:9b',['Game'],[],0]]);
  assert.equal(t.needs,2);assert.equal(t.office.find(o=>o.role==='secretary').chats[0].id,'s');assert.deepEqual(Stream.threads(d,{agent:'claude|'}).map(x=>x.id),['b','a']);
  assert.deepEqual(Stream.results(d,{}).map(f=>[f.name,f.task]),[['b.gd','x']]);assert.equal(Stream.results(d,{agent:'claude|'}).length,0);
});

test('you can go on with an agent, answer it and allow its steps from one place, within the same limits',{skip:process.platform==='win32'},async()=>{
  const tmp=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-one-'))),bin=path.join(tmp,'bin'),dir=path.join(tmp,'game'),data=path.join(tmp,'data');let child;
  try{
    for(const d of [bin,dir,data])await mkdir(d);const g=(...a)=>execFileSync('git',['-C',dir,...a],{stdio:'ignore'});g('init','-q','-b','main');g('config','user.name','T');g('config','user.email','t@t.invalid');await writeFile(path.join(dir,'a.gd'),'1\n');g('add','.');g('commit','-qm','one');
    await writeFile(path.join(bin,'claude'),claude(process.execPath),{mode:0o755});const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));const url='http://127.0.0.1:'+port,env={...process.env,FORGE_PORT:String(port),FORGE_DATA_DIR:data,PATH:bin+path.delimiter+process.env.PATH};for(const k of Object.keys(env))if(/^(ANTHROPIC_|CLAUDE_CODE_)/i.test(k))delete env[k];
    let token='';const start=async()=>{child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env,stdio:['ignore','pipe','inherit']});await new Promise((r,j)=>{child.stdout.once('data',r);child.once('exit',()=>j(Error('Server stopped')));});token=(await (await fetch(url+'/api/bootstrap')).json()).token;},stop=async()=>{const gone=new Promise(r=>child.once('close',r));child.kill();await gone;};await start();
    const call=async(route,b)=>{const r=await fetch(url+route,{method:b?'POST':'GET',headers:{'X-Forge-Token':token,'Content-Type':'application/json'},body:b&&JSON.stringify(b)});return {...await r.json(),code:r.status};};
    const p=await call('/api/projects',{name:'Game',path:dir}),of=async id=>(await call('/api/state')).state.tasks.find(t=>t.id===id),until=async(id,...s)=>{let t;for(let i=0;i<150;i++){t=await of(id);if(s.includes(t.status))return t;await new Promise(r=>setTimeout(r,50));}throw Error('Timed out at '+t.status+': '+t.log);};
    const give=async(prompt,edit=false)=>{const t=await call('/api/tasks',{title:prompt,prompt,provider:'claude',projectId:p.id,edit});assert.equal((await call('/api/tasks/'+t.id+'/run',{confirm:true})).code,200);return t.id;},say=(id,text)=>call('/api/tasks/'+id+'/say',{text});
    for(const f of ['/chats','/stream.js','/changes.css'])assert.equal((await fetch(url+f)).status,200,f);

    // A finished task goes on in the same conversation, and nothing that was said gets lost.
    const a=await give('Look');await until(a,'completed');assert.equal((await say(a,' ')).code,400);assert.equal((await say(a,'And the oven?')).code,200);let t=await until(a,'completed');
    assert.equal(t.answer,'Heard: And the oven?');assert.deepEqual([t.talk[0].more,t.talk[0].before,t.talk[0].answer],[true,'First answer.','And the oven?']);assert.equal(t.ask,undefined);
    // An answer to a question goes the same way.
    await say(a,'QUESTION');t=await until(a,'waiting');assert.equal(t.ask.options.length,2);await say(a,'Red');t=await until(a,'completed');assert.deepEqual(t.talk.at(-1).before,'Both work.');assert.equal(t.answer,'Heard: Red');
    // A change goes back to its agent, and its file names are kept for the list on the right.
    const b=await give('EDIT',true);t=await until(b,'review');assert.deepEqual(t.work.names,['oven.gd']);await say(b,'EDIT hotter');t=await until(b,'review');assert.equal(await readFile(path.join(t.work.dir,'oven.gd'),'utf8'),'# EDIT hotter\n');assert.equal(t.talk[0].before,'First answer.');
    assert.equal((await call('/api/tasks/'+b+'/changes/add',{confirm:true,head:t.work.head})).code,200);const no=await say(b,'More');assert.equal(no.code,409);assert.match(no.error,/decided/);assert.equal((await of(b)).status,'completed');
    // An agent that may edit but changed nothing can still be told to do it.
    const n=await give('Look first',true);t=await until(n,'completed');assert.equal(t.work.state,'none');await say(n,'EDIT now');t=await until(n,'review');assert.equal(t.work.files,1);
    // A step waits for a yes, and no message gets in while it works.
    const c=await give('COMMAND',true);let step;for(let i=0;i<100&&!step;i++){step=(await call('/api/state')).asks[0];await new Promise(r=>setTimeout(r,50));}assert.equal(step.task,c);assert.equal((await say(c,'Hurry')).code,409);await call('/api/tasks/'+c+'/allow',{ask:step.id,do:'once'});assert.equal((await until(c,'completed')).answer,'Command: allow');
    // Permissions count here too, and a refused message changes nothing.
    await call('/api/controls',{id:'claude',change:{allow:{what:'task',on:false}}});const before=await of(a),r=await say(a,'Go on');assert.ok(r.code>=400);assert.match(r.error,/not allowed/);assert.deepEqual(await of(a),before);await call('/api/controls',{id:'claude',change:{allow:{what:'task',on:true}}});
    // A message that breaks off can be sent again. One that waits in line when the app closes is kept, and does not start by itself.
    await say(a,'BREAK');t=await until(a,'failed');assert.equal(t.reply,'BREAK');await say(a,'Again');t=await until(a,'completed');assert.deepEqual(t.talk.slice(-2).map(q=>q.answer),['BREAK','Again']);assert.equal(t.talk.at(-1).before,undefined);
    await call('/api/settings',{together:1});const h=await give('HOLD');await until(h,'running');assert.equal((await say(a,'Later')).code,200);assert.equal((await of(a)).status,'answered');await stop();await start();
    t=await of(a);assert.deepEqual([t.status,t.reply],['failed','Later']);assert.equal((await call('/api/tasks/'+a+'/retry',{confirm:true})).code,200);assert.equal((await until(a,'completed')).answer,'Heard: Later');
  }finally{if(child&&child.exitCode===null){const gone=new Promise(r=>child.once('close',r));child.kill();await gone;}await rm(tmp,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
});
