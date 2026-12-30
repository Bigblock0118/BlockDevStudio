import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {mkdir,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {APP_SERVER} from './codex-app.mjs';
import {branchFor,holdsKey,levelOf,parsePosts,post,postRules} from '../posting.mjs';
import {choices,setControl} from '../controls.mjs';

const block=(...list)=>'All done.\n```github\n'+JSON.stringify(list)+'\n```';
test('an agent is offered only what it may post, and asking first is the standard',async()=>{
  assert.equal(levelOf({},'codex','pr'),'ask');const offered=await choices(async()=>[]);assert.deepEqual(offered.ollama.posts,[]);assert.deepEqual(offered.copilot.posts,offered.codex.posts);assert.equal(levelOf({},'claude','merge'),'ask');assert.ok(offered.claude.posts.includes('merge')&&!offered.gemini.posts.includes('merge'));assert.doesNotMatch(postRules({},'claude',{edit:true}),/merge/);
  let all=setControl({},'codex',{post:{what:'pr',level:'auto'}},offered);all=setControl(all,'codex',{post:{what:'comment',level:'never'}},offered);assert.deepEqual(all.codex.posts,{pr:'auto',comment:'never'});
  const rules=postRules(all,'codex',{edit:true});assert.match(rules,/"pr"/);assert.doesNotMatch(rules,/"comment"/);assert.doesNotMatch(postRules(all,'codex'),/"pr"/);
  assert.deepEqual(setControl(all,'codex',{post:{what:'pr',level:'ask'}},offered).codex.posts,{comment:'never'});
  for(const [id,p] of [['ollama',{what:'pr',level:'auto'}],['ollama',{what:'comment',level:'ask'}],['codex',{what:'delete',level:'auto'}],['gemini',{what:'merge',level:'auto'}],['ollama',{what:'repair',level:'ask'}],['codex',{what:'pr',level:'always'}]])assert.throws(()=>setControl({},id,{post:p},offered),/cannot be given/);
});
test('requests are read from the answer, and unknown ones are dropped',()=>{
  const got=parsePosts(block({kind:'pr',title:'Fix  it',body:'Why\r\n\n```js\nx\n```\nmore'},{kind:'merge'},{kind:'comment',number:0,body:'x'},{kind:'comment',number:7,body:'Hi'},{kind:'branch'},{kind:'branch'}));
  assert.equal(got.text,'All done.');assert.deepEqual(got.posts.map(p=>p.kind),['pr','comment','branch']);assert.equal(got.posts[0].title,'Fix it');assert.match(got.posts[0].body,/```\nmore$/);
  assert.equal(parsePosts('Nothing here'),null);assert.equal(parsePosts('```github\nnot json\n```').unclear,true);assert.ok(holdsKey('a ghp_'+'a'.repeat(36)));assert.equal(holdsKey('task-list and sk-short'),false);assert.match(branchFor('0a1b2c3d-x','Fix: Größe & more!'),/^agents\/fix-gro-e-more-0a1b2c3d$|^agents\/[a-z0-9-]+-0a1b2c3d$/);
});
test('posting never merges to main, never pings people and stops at keys',async()=>{
  const calls=[],pushed=[],api=async(route,send)=>{calls.push([route,send]);return route==='repos/o/r'?{default_branch:'main'}:route.includes('/pulls?')?[]:route.endsWith('/merges')?{html_url:'https://github.com/o/r/commit/1'}:{html_url:'https://github.com/o/r/x/1',number:5};};
  const with_=(p,more)=>post(p,{api,repo:'o/r',who:'Codex',task:{id:'0a1b2c3d-1',title:'Speed'},head:'a'.repeat(40),push:async(...a)=>pushed.push(a),...more});
  assert.equal((await with_({kind:'pr',title:'T @kyle',body:'B @team'})).text,'Pull request 5');const sent=calls.at(-1)[1];assert.equal(sent.base,'main');assert.equal(sent.head,'agents/speed-0a1b2c3d');assert.ok(!/@[a-z]/.test(sent.title+sent.body));assert.match(sent.body,/Written by Codex in BlockDevStudio/);
  await with_({kind:'test'});assert.deepEqual([calls.at(-1)[0],calls.at(-1)[1].base],['repos/o/r/merges','playtest']);await assert.rejects(with_({kind:'test'},{test:'main'}),/same/);
  assert.ok(pushed.every(([b])=>b==='agents/speed-0a1b2c3d'));const n=calls.length;await assert.rejects(with_({kind:'comment',number:3,body:'key ghp_'+'a'.repeat(36)}),/key or token/);assert.equal(calls.length,n);await assert.rejects(with_({kind:'branch'},{head:null}),/no change/);
});
test('the app posts what was allowed, asks for the rest, and holds back risky files',{skip:process.platform==='win32'},async()=>{
  const tmp=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-post-'))),bin=path.join(tmp,'bin'),dir=path.join(tmp,'game'),far=path.join(tmp,'far.git'),log=path.join(tmp,'gh.log');let child;
  try{
    await mkdir(bin);await mkdir(dir);const g=(...a)=>execFileSync('git',['-C',dir,...a],{encoding:'utf8',stdio:['ignore','pipe','ignore']});execFileSync('git',['init','-q','--bare',far]);
    g('init','-q','-b','main');g('config','user.name','T');g('config','user.email','t@t.invalid');g('remote','add','origin','https://github.com/o/r');g('config','url.'+far+'.pushInsteadOf','https://github.com/o/r');await writeFile(path.join(dir,'a.gd'),'1\n');g('add','.');g('commit','-qm','one');
    await writeFile(path.join(bin,'codex'),`#!${process.execPath}
${APP_SERVER}const fs=require('fs'),a=process.argv.slice(2);let p='';process.stdin.on('data',d=>p+=d).on('end',()=>{
if(p.includes('EDIT')){if(!p.includes('"pr"'))process.exit(4);fs.writeFileSync('a.gd','2\\n');}if(p.includes('RISKY'))fs.writeFileSync('run.bat','x');
console.log(JSON.stringify({type:'thread.started',thread_id:'0a1b2c3d-1111-4222-8333-444455556666'}));console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:p.includes('EDIT')?${JSON.stringify(block({kind:'pr',title:'Speed',body:'Faster'}))}:${JSON.stringify(block({kind:'comment',number:4,body:'Looks fine'}))}}}));});`,{mode:0o755});
    await writeFile(path.join(bin,'gh'),`#!${process.execPath}
const fs=require('fs'),r=process.argv.at(-1),post=process.argv.includes('POST');let s='';const done=()=>{if(post)fs.appendFileSync(${JSON.stringify(log)},r+' '+s+'\\n');console.log(JSON.stringify(r.includes('/pulls?')?[]:{default_branch:'main',number:9,html_url:'https://github.com/o/r/pull/9'}));};if(post)process.stdin.on('data',d=>s+=d).on('end',done);else done();`,{mode:0o755});
    const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));const url='http://127.0.0.1:'+port;
    child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,FORGE_PORT:String(port),FORGE_DATA_DIR:path.join(tmp,'data'),PATH:bin+path.delimiter+process.env.PATH},stdio:['ignore','pipe','inherit']});await new Promise((r,j)=>{child.stdout.once('data',r);child.once('exit',()=>j(Error('Server stopped')));});
    const {token}=await (await fetch(url+'/api/bootstrap')).json(),call=async(route,b)=>{const r=await fetch(url+route,{method:b?'POST':'GET',headers:{'X-Forge-Token':token,'Content-Type':'application/json'},body:b&&JSON.stringify(b)});return {status:r.status,...await r.json()};};
    const p=await call('/api/projects',{name:'Game',path:dir}),run=async(prompt,edit)=>{const t=await call('/api/tasks',{title:'Speed',prompt,provider:'codex',projectId:p.id,edit});await call('/api/tasks/'+t.id+'/run',{confirm:true});for(let i=0;i<80;i++){const x=(await call('/api/state')).state.tasks.find(x=>x.id===t.id);if(!['queued','running'].includes(x.status))return x;await new Promise(r=>setTimeout(r,100));}};
    const heads=()=>execFileSync('git',['-C',far,'branch','--list'],{encoding:'utf8'}).trim(),sent=()=>readFile(log,'utf8').catch(()=>'');
    const a=await run('EDIT it',true);assert.equal(a.status,'review');assert.equal(a.answer,'All done.');assert.equal(a.posts[0].state,'open',a.log);assert.equal(heads(),'');const at='/api/tasks/'+a.id+'/posts/'+a.posts[0].id;
    assert.equal((await call(at,{do:'post'})).status,400);assert.equal((await call(at,{do:'post',confirm:true,head:'old'})).status,409);assert.equal(await sent(),'');
    const done=await call(at,{do:'post',confirm:true,head:a.work.head,title:'Better title'});assert.equal(done.state,'done',done.error);assert.match(heads(),/^agents\/speed-/);assert.match(await sent(),/Better title/);assert.equal((await call(at,{do:'post',confirm:true,head:a.work.head})).status,409);
    await call('/api/controls',{id:'codex',change:{post:{what:'comment',level:'auto'}}});await call('/api/controls',{id:'codex',change:{post:{what:'pr',level:'auto'}}});
    const b=await run('Comment on it');assert.deepEqual([b.status,b.posts[0].state,b.posts[0].said],['completed','done','Comment on #4']);
    const c=await run('EDIT RISKY',true);assert.equal(c.posts[0].state,'open');assert.match(c.posts[0].why,/waits for you/);
    await call('/api/controls',{id:'codex',change:{post:{what:'comment',level:'never'}}});assert.equal((await run('Comment')).posts[0].state,'refused');
  }finally{if(child){child.kill();await new Promise(r=>child.once('close',r));}await rm(tmp,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
});
