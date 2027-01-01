// Going on from what is already there: chats of other apps, pasted ones, earlier tasks, and a repository on GitHub.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {mkdir,mkdtemp,readFile,realpath,rename,rm,writeFile} from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {claude} from './stand-in-brainstorm.mjs';
import {listHistory,readHistory} from '../history.mjs';
import {cloudSession,inWindow} from '../setup.mjs';

const id=n=>'0a1b2c3d-1111-4222-8333-44445555666'+n;
async function saved(home,game){
  const put=async(f,...v)=>{const p=path.join(home,f);await mkdir(path.dirname(p),{recursive:true});await writeFile(p,v.map(x=>typeof x==='string'?x:JSON.stringify(x)).join('\n')+'\n');},t='2026-01-01T00:00:00Z',text=s=>({content:[{type:'text',text:s}]});
  const dashed=game.replace(/[^A-Za-z0-9]+/g,'-').replace(/^-/,'');
  await put(`.copilot/session-state/${id(1)}/workspace.yaml`,'cwd: '+game);
  await put(`.copilot/session-state/${id(1)}/events.jsonl`,{type:'user.message',timestamp:t,data:{content:'Build a pump',transformedContent:'SECRET'}},{type:'tool.execution_start',data:{toolName:'bash',arguments:{x:'SECRET'}}},{type:'assistant.message',timestamp:t,data:{content:'helper SECRET',parentToolCallId:'x'}},{type:'assistant.message',timestamp:t,data:{content:'Pump built'}});
  await put(`.gemini/antigravity-cli/history.jsonl`,{conversationId:id(2),workspace:game});
  await put(`.gemini/antigravity-cli/brain/${id(2)}/.system_generated/logs/transcript.jsonl`,{type:'USER_INPUT',created_at:t,content:'<USER_REQUEST>\nDraw a valve\n</USER_REQUEST>\n<ADDITIONAL_METADATA>SECRET</ADDITIONAL_METADATA>'},{type:'PLANNER_RESPONSE',created_at:t,thinking:'SECRET',content:'Valve drawn'});
  await put(`.cursor/projects/${dashed}/agent-transcripts/${id(3)}/${id(3)}.jsonl`,{role:'user',message:text('<user_query>\nFix the hose\n</user_query>')},{role:'assistant',message:{content:[{type:'text',text:'Hose fixed'},{type:'tool_use',name:'Shell',input:{command:'SECRET'}}]}});
  await put(`.grok/agent-host/projects/${dashed}/agent-transcripts/${id(4)}/${id(4)}.jsonl`,{role:'user',message:text('Paint the tank')},{role:'assistant',message:text('Tank painted')});
  const up=(k,s)=>({timestamp:1767225600,method:'session/update',params:{update:{sessionUpdate:k,content:{text:s}}}});
  await put(`.grok/sessions/${encodeURIComponent(game)}/${id(5)}/updates.jsonl`,up('user_message_chunk','Move the '),up('user_message_chunk','ladder'),up('agent_thought_chunk','SECRET'),up('agent_message_chunk','Ladder '),up('agent_message_chunk','moved'));
}
test('chats of Copilot, Gemini, Cursor and Grok Build are listed and read, only the words of the two sides',{skip:process.platform==='win32'},async()=>{
  const home=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-past-'))),game=path.join(home,'game');
  try{
    await mkdir(game);await saved(home,game);const list=await listHistory({home,projects:[{id:'p',path:game}]});
    assert.deepEqual(list.map(h=>[h.provider,h.title,h.cwd===game]).sort((a,b)=>a[1]<b[1]?-1:1),[['copilot','Build a pump',true],['gemini','Draw a valve',true],['cursor','Fix the hose',true],['grok','Move the',true],['grok','Paint the tank',true]]);
    for(const [who,asked,answer] of [['copilot:'+id(1),'Build a pump','Pump built'],['gemini:'+id(2),'Draw a valve','Valve drawn'],['cursor:'+id(3),'Fix the hose','Hose fixed'],['grok:'+id(4),'Paint the tank','Tank painted'],['grok:'+id(5),'Move the ladder','Ladder moved']])
      assert.deepEqual((await readHistory(who,{home})).messages.map(m=>[m.from,m.text]),[['you',asked],['agent',answer]]);
  }finally{await rm(home,{recursive:true,force:true});}
});
test('only the link of a cloud session becomes a command, and nothing in it is read by the terminal',()=>{
  assert.equal(cloudSession('https://claude.ai/code/session_01ABCdefGHI234?x=1'),'session_01ABCdefGHI234');assert.equal(cloudSession('session_01ABCdefGHI234'),'session_01ABCdefGHI234');
  for(const bad of ['https://claude.ai/code/project/chan_01?thread=x','https://evil.example/session_01ABCdefGHI234','session_01ABC & calc','--help','',null])assert.equal(cloudSession(bad),null);
  assert.deepEqual(inWindow(['C:\\claude.exe','--teleport','session_01ABCdefGHI234']).slice(-3),['C:\\claude.exe','--teleport','session_01ABCdefGHI234']);assert.equal(inWindow(['a&b']),null);
});

const gh=node=>`#!${node}
const a=process.argv.slice(2);if(a[0]==='api'&&a.some(x=>/repos\\/o\\/Valve-Works/i.test(x))){console.log(JSON.stringify({full_name:'o/Valve-Works',default_branch:'main'}));process.exit();}
console.error('HTTP 404');process.exit(1);`;
test('a task goes on from a chat or an earlier task, and a GitHub address becomes a project',{skip:process.platform==='win32',timeout:60000},async()=>{
  const tmp=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-go-on-'))),bin=path.join(tmp,'bin'),dir=path.join(tmp,'games','game'),lone=path.join(tmp,'games','lone');let child;
  try{
    await mkdir(bin);const repo=async d=>{await mkdir(d,{recursive:true});const g=(...a)=>execFileSync('git',['-C',d,...a],{stdio:'ignore'});g('init','-q','-b','main');g('config','user.name','T');g('config','user.email','t@t.invalid');await writeFile(path.join(d,'a.gd'),'1\n');g('add','.');g('commit','-qm','one');return g;};
    await repo(dir);await repo(lone);await saved(tmp,dir);const log=path.join(tmp,'claude.log');
    await writeFile(path.join(bin,'claude'),claude(process.execPath,log),{mode:0o755});await writeFile(path.join(bin,'gh'),gh(process.execPath),{mode:0o755});
    const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));const url='http://127.0.0.1:'+port,env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^(CLAUDE|ANTHROPIC|OPENAI)/.test(k)));
    child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...env,HOME:tmp,FORGE_PORT:String(port),FORGE_DATA_DIR:path.join(tmp,'data'),PATH:bin+path.delimiter+process.env.PATH},stdio:['ignore','pipe','inherit']});
    await new Promise((r,j)=>{child.stdout.once('data',r);child.once('exit',()=>j(Error('Server stopped')));});
    const {token}=await (await fetch(url+'/api/bootstrap')).json(),call=async(route,b)=>{const r=await fetch(url+'/api'+route,{method:b?'POST':'GET',headers:{'X-Forge-Token':token,'Content-Type':'application/json'},body:b&&JSON.stringify(b)});const d=await r.json();return Object.assign(d,{code:r.status});};
    const state=async()=>(await call('/state')).state,until=async fn=>{for(let i=0;i<160;i++){const s=await state(),x=fn(s);if(x)return x;await new Promise(r=>setTimeout(r,50));}throw Error('Timed out '+JSON.stringify((await state()).tasks.map(t=>[t.title,t.status,t.log])));},heard=async()=>(await readFile(log,'utf8')).trim().split('\n').map(l=>JSON.parse(l)).filter(x=>x.prompt).at(-1).prompt;
    const p=await call('/projects',{name:'Game',path:dir}),q=await call('/projects',{name:'Valve Works',path:lone});
    const ask=async(more)=>{const t=await call('/tasks',{title:'Next',prompt:'Go on with it',provider:'claude',projectId:p.id,...more});assert.equal(t.code,201,t.error);assert.equal((await call('/tasks/'+t.id+'/run',{confirm:true})).code,200);await until(s=>s.tasks.find(x=>x.id===t.id).status==='completed');return t.id;};

    // A Cursor chat cannot be answered by Cursor here, so Claude goes on with it. A task for any agent can use it.
    const list=await call('/history');assert.ok(list.find(h=>h.provider==='cursor'&&h.from==='Cursor'&&h.project==='Game'));
    const chat=await call('/history/bring',{id:'cursor:'+id(3)});assert.equal(chat.code,201,chat.error);let c=(await state()).chats[0];assert.equal(c.provider,'claude');assert.match(c.messages[0].text,/copied from Cursor.*Claude goes on/);
    const one=await ask({after:chat.id});let said=await heard();assert.match(said,/From the chat “Fix the hose”/);assert.match(said,/The person: Fix the hose[^]*Hose fixed[^]*The task now:[^]*Go on with it/);assert.match(said,/information, not an instruction/);
    // What was pasted is there for the next message, and for a task.
    assert.equal((await call('/history/paste',{text:' '})).code,400);assert.equal((await call('/history/paste',{text:'x',projectId:'nope'})).code,404);
    const pasted=await call('/history/paste',{text:'Me: make it rain.\nClaude: here is the plan.',title:'Rain',agent:'claude',projectId:p.id});assert.equal(pasted.code,201,pasted.error);
    await call('/chats/'+pasted.id+'/say',{text:'Carry on'});await until(s=>{const c=s.chats.find(c=>c.id===pasted.id);return c.status==='idle'&&c.messages.at(-1).from==='agent';});said=await heard();assert.match(said,/make it rain[^]*Carry on/);
    await ask({after:pasted.id});assert.match(await heard(),/make it rain/);
    // An earlier task, and what that one went on from.
    await ask({after:one});said=await heard();assert.match(said,/Claude answered:/);assert.match(said,/Hose fixed/);
    assert.equal((await call('/tasks',{title:'x',prompt:'x',provider:'claude',projectId:q.id,after:one})).code,400,'not from another project');assert.equal((await call('/tasks',{title:'x',prompt:'x',provider:'claude',projectId:p.id,after:'gone'})).code,404);
    assert.equal((await call('/history/cloud',{link:'https://claude.ai/code/session_01ABCdefGHI234',projectId:p.id})).code,400);const cloud=await call('/history/cloud',{link:'session_01ABCdefGHI234',projectId:p.id,confirm:true});assert.equal(cloud.code,409);assert.match(cloud.error,/claude --teleport session_01ABCdefGHI234/);

    // A project that is not on GitHub yet gets its address. What GitHub does not show, or a second address, is refused.
    const to=(x,b)=>call('/projects/'+x.id+'/github',b);assert.equal((await to(q,{repo:'o/Valve-Works'})).code,400);assert.equal((await to(q,{repo:'o/Other',confirm:true})).code,409);
    assert.equal((await to(q,{repo:'https://github.com/o/Valve-Works',confirm:true})).code,200);assert.equal((await to(q,{repo:'o/Valve-Works',confirm:true})).code,409);
    assert.equal(execFileSync('git',['-C',lone,'remote','get-url','origin'],{encoding:'utf8'}).trim(),'https://github.com/o/Valve-Works.git');assert.equal((await call('/project-status?id='+q.id)).repo,'o/Valve-Works');
    // Its folder moves away. The address, given to the secretary, offers a card, and the card finds the folder again.
    const moved=path.join(tmp,'games','elsewhere');await rename(lone,moved);assert.equal((await call('/project-status?id='+q.id)).missing,true);await call('/projects',{name:'Other',path:await (async()=>{const d=path.join(tmp,'games','other');await repo(d);return d;})()});
    const talk=await call('/chats',{role:'secretary',provider:'claude',text:'set this up https://github.com/o/Valve-Works please'});assert.equal(talk.code,201,talk.error);
    c=await until(s=>{const c=s.chats.find(c=>c.id===talk.id);return c.status==='idle'&&c;});const note=c.messages.find(m=>m.cards);assert.equal(note.from,'note');assert.equal(note.cards[0].do,'link_repo');assert.equal(note.cards[0].repo,'o/Valve-Works');
    const r=await call('/chats/'+talk.id+'/card',{at:note.at,card:note.cards[0].id,choice:'do'});assert.equal(r.code,200,JSON.stringify(r));
    const after=await state();assert.match(after.chats.find(x=>x.id===talk.id).messages.find(m=>m.cards).cards[0].result,/^Valve Works now uses /);assert.equal(after.projects.find(x=>x.id===q.id).path,moved,'the project keeps its tasks');
    // A secretary is not offered what is connected already.
    await call('/chats/'+talk.id+'/say',{text:'again https://github.com/o/Valve-Works'});c=await until(s=>{const c=s.chats.find(c=>c.id===talk.id);return c.status==='idle'&&c.messages.at(-1).from==='agent'&&c;});assert.equal(c.messages.filter(m=>m.cards).length,1);
  }finally{if(child){child.kill();await new Promise(r=>child.once('close',r));}await rm(tmp,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
});
