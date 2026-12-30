import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,rm,utimes,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {codexState,outsideAgents,projectFor} from '../outside.mjs';

const id=n=>'00000000-0000-4000-8000-00000000000'+n,now=Date.now();
const tool=(name,input,more)=>({type:'assistant',message:{stop_reason:'tool_use',content:[{type:'text',text:'SECRET words'},{type:'tool_use',name,input}]},...more});
const said=(text,stop='end_turn')=>({type:'assistant',message:{stop_reason:stop,content:[{type:'text',text}]}});
async function home(run){
  const dir=await mkdtemp(path.join(os.tmpdir(),'forge-outside-'));
  const put=async(f,age,...v)=>{const p=path.join(dir,f);await mkdir(path.dirname(p),{recursive:true});await writeFile(p,typeof v[0]==='string'?v[0]:v.map(x=>JSON.stringify(x)).join('\n')+'\n');const t=new Date(now-age*60e3);await utimes(p,t,t);return p;};
  try{await run(dir,put);}finally{await rm(dir,{recursive:true,force:true});}
}
const claude=n=>`.claude/projects/x/${id(n)}.jsonl`,codex=n=>`.codex/sessions/2026/12/30/rollout-2026-12-30T01-00-00-${id(n)}.jsonl`;

test('sessions in other windows are found with their project, step and state, and without any words',()=>home(async(dir,put)=>{
  const game=path.join(dir,'game'),at={cwd:game,gitBranch:'main'};
  await put(claude(1),1,{type:'user',message:{content:'SECRET'},...at},tool('Read',{file_path:path.join(game,'src','a.gd')},at));
  await put(claude(2),1,{type:'user',message:{content:'SECRET'},...at},tool('AskUserQuestion',{questions:['SECRET']},at));
  await put(claude(3),12,{...said('SECRET'),...at},{type:'system',subtype:'turn_duration',...at});
  await put(claude(4),15,tool('Bash',{command:'SECRET'},at));
  await put(claude(5),90,tool('Bash',{command:'SECRET'},at)); // Too long ago.
  await put(claude(6),1,tool('Bash',{command:'git push SECRET'},at)); // Started by BlockDevStudio itself.
  const meta=(more,cwd=game)=>({type:'session_meta',payload:{cwd,source:'cli',git:{branch:'dev'},...more}});
  await put(codex(7),1,meta({}),{type:'event_msg',payload:{type:'task_started'}},{type:'response_item',payload:{type:'function_call',name:'exec_command',arguments:'{"cmd":"git push SECRET"}'}});
  await put(codex(8),1,meta({source:{subagent:{thread_spawn:{parent_thread_id:id(7),agent_nickname:'Ada'}}}}),{type:'response_item',payload:{type:'custom_tool_call',name:'apply_patch',input:'SECRET'}});
  await put(codex(9),1,meta({},path.join(dir,'elsewhere')),{type:'event_msg',payload:{type:'task_complete',last_agent_message:'SECRET'}});
  const list=await outsideAgents({home:dir,projects:[{id:'g',path:game}],skip:s=>s.id===id(6),now});
  assert.deepEqual(Object.fromEntries(list.map(a=>[a.id.slice(-1),[a.provider,a.projectId,a.status,a.kind,a.detail,a.branch]])),{
    1:['claude','g','running','read','a.gd','main'],2:['claude','g','waiting','think','','main'],3:['claude','g','idle','think','','main'],4:['claude','g','quiet','run','','main'],
    7:['codex','g','running','pr','','dev'],9:['codex',null,'idle','think','','dev']});
  assert.deepEqual(list.find(a=>a.id.endsWith('7')).crew,[{id:id(8),name:'Ada',kind:'write',detail:'',state:'working'}]);
  assert.equal(JSON.stringify(list).includes('SECRET'),false);
}));

test('Claude subagents show with their main agent, and broken files are skipped',()=>home(async(dir,put)=>{
  await put(claude(1),1,tool('Agent',{prompt:'SECRET'},{cwd:dir}));await put(`.claude/projects/x/${id(1)}/subagents/agent-abc.jsonl`,1,tool('Grep',{pattern:'SECRET'},{isSidechain:true}));
  await put(claude(2),1,'{broken');await put('.claude/projects/x/notes.jsonl',1,tool('Bash',{},{cwd:dir}));
  const list=await outsideAgents({home:dir,now});assert.equal(list.length,1);assert.deepEqual([list[0].kind,list[0].crew],['talk',[{id:'abc',name:'Subagent',kind:'read',detail:'',state:'working'}]]);
  assert.deepEqual(await outsideAgents({home:path.join(dir,'none'),now}),[]);
}));

test('a worktree or another copy of the same repository belongs to the project',()=>home(async(dir,put)=>{
  const url='[remote "origin"]\n\turl = https://name@github.com/Me/Game.git\n';
  await put('main/.git/config',0,url);await put('main/.git/worktrees/w/commondir',0,'../..');await put('tree/.git',0,'gitdir: '+path.join(dir,'main/.git/worktrees/w'));
  await put('copy/.git/config',0,'[remote "origin"]\n\turl = git@github.com:me/game.git\n');await put('other/.git/config',0,url.replace('Game','Else'));await put('copy/src/x',0,'x');
  const projects=[{id:'p',path:path.join(dir,'main')}],at=async d=>projectFor(path.join(dir,d),projects);
  assert.deepEqual(await at('main/src'),{id:'p',copy:false});assert.deepEqual(await at('tree'),{id:'p',copy:true});assert.deepEqual(await at('copy/src'),{id:'p',copy:true});assert.equal(await at('other'),null);assert.equal(await at('main-old'),null);
  const named=[{id:'n',name:'My Game',path:path.join(dir,'main')}];assert.deepEqual(await projectFor(path.join(dir,'trees','My Game vault','x'),named),{id:'n',copy:true});assert.equal(await projectFor(path.join(dir,'My Gamepad'),named),null);
}));

test('Copilot sessions are found, and a long last entry does not hide the step',()=>home(async(dir,put)=>{
  const at='.copilot/session-state/'+id(1);await put(at+'/workspace.yaml',1,'cwd: '+dir+'\nbranch: "dev"\nname: SECRET\n');
  await put(at+'/events.jsonl',1,{type:'assistant.turn_start',data:{}},{type:'tool.execution_start',data:{toolName:'powershell',arguments:{command:'SECRET'}}});
  await put(claude(2),1,tool('Edit',{file_path:'/x/a.gd'},{cwd:dir}),{type:'api-request-blob',body:'x'.repeat(400000)});
  const list=await outsideAgents({home:dir,projects:[{id:'p',path:dir}],now});assert.deepEqual(list.map(a=>[a.provider,a.projectId,a.status,a.kind,a.branch]).sort(),[['claude','p','running','write',''],['copilot','p','running','run','dev']]);assert.equal(JSON.stringify(list).includes('SECRET'),false);
}));

test('Copilot between two turns still counts as working, and a detached copy has no branch name',()=>home(async(dir,put)=>{
  const at=n=>'.copilot/session-state/'+id(n);for(const [n,age] of [[1,.1],[2,1]]){await put(at(n)+'/workspace.yaml',1,'cwd: '+dir+'\nbranch: HEAD\n');await put(at(n)+'/events.jsonl',age,{type:'assistant.turn_end',data:{}});}
  for(let i=0;i<2;i++)assert.deepEqual((await outsideAgents({home:dir,now})).map(a=>[a.id.slice(-1),a.status,a.branch]),[['1','running',''],['2','idle','']]);
  assert.equal((await outsideAgents({home:dir,now:now+30e3}))[0].status,'idle');
}));

test('a stopped Codex turn counts as finished',()=>{
  assert.equal(codexState([{type:'event_msg',payload:{type:'turn_started'}},{type:'event_msg',payload:{type:'turn_aborted'}},{type:'event_msg',payload:{type:'token_count'}}]).step.kind,'end');
});
test('a Codex file with an old date still counts while it grows, and an old one stays hidden',()=>home(async(dir,put)=>{
  const meta=()=>({type:'session_meta',payload:{cwd:dir,source:'exec'}}),say=(min,type)=>({timestamp:new Date(Date.now()-min*60e3).toISOString(),type:'event_msg',payload:{type}}),of=async()=>(await outsideAgents({home:dir,projects:[]})).map(o=>[o.id.slice(-2),o.status]);
  const live=await put(codex(1),264,meta(),say(264,'task_started'),say(1,'agent_reasoning'));await put(codex(2),264,meta(),say(200,'task_started'));
  assert.deepEqual(await of(),[['01','running']]);
  const old=new Date(Date.now()-264*60e3);await writeFile(live,[meta(),say(264,'task_started'),say(1,'agent_reasoning'),say(0,'task_complete')].map(x=>JSON.stringify(x)).join('\n')+'\n');await utimes(live,old,old);
  assert.deepEqual(await of(),[['01','idle']]);
}));
test('a finished session leaves after a while, and a program’s own data folder is no project',()=>home(async(dir,put)=>{
  const end=[{type:'session_meta',payload:{cwd:dir}},{type:'event_msg',payload:{type:'task_complete'}}];await put(codex(1),5,...end);await put(codex(2),20,...end);
  assert.deepEqual((await outsideAgents({home:dir,projects:[]})).map(o=>o.id.slice(-2)),['01']);
  const projects=[{id:'p',name:'My Game',path:path.join(dir,'My Game')}];assert.equal((await projectFor(path.join(dir,'My Game vault','x'),projects))?.id,'p');assert.equal(await projectFor(path.join(dir,'AppData','Roaming','my game','data'),projects),null);assert.equal((await projectFor(path.join(dir,'AppData','Local','Temp','my game copy'),projects))?.id,'p');
}));
