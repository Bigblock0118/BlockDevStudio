import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {mkdir,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {copilotLiveArgs,geminiLiveArgs,runLive,stepsOf} from '../acp.mjs';
import {codexAbilityArgs,runCodex,unwrap,weighCodex} from '../codex.mjs';
import {ownHooks,projectHooks,savedYes} from '../saved.mjs';

const ID='0a1b2c3d-1111-4222-8333-444455556666',cwd=path.resolve('/work/copy'),ask={commands:'ask',web:'ask',helpers:'auto',addons:'ask'};
const temp=async fn=>{const dir=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-live-')));try{await fn(dir);}finally{await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});}};
// Stand-ins for the official programs. Each line of the plan is one step it wants to take. No real account is used.
const ACP=`const out=o=>console.log(JSON.stringify({jsonrpc:'2.0',...o})),fs=require('fs'),plan=JSON.parse(process.env.PLAN),ID='${ID}';let n=0,wait=null,turn;fs.appendFileSync(process.env.SEEN,JSON.stringify({args:process.argv.slice(2),env:Object.keys(process.env)})+'\\n');
const up=u=>out({method:'session/update',params:{sessionId:ID,update:u}});
const next=()=>{const s=plan[n++];if(!s||s.text){if(s)up({sessionUpdate:'agent_message_chunk',messageId:'m',content:{type:'text',text:s.text}});return out({id:turn,result:{stopReason:'end_turn',usage:{inputTokens:10*n,outputTokens:n}}});}
 const call={toolCallId:'c'+n,...s.call};up({sessionUpdate:'tool_call',status:'pending',...call});
 if(s.quiet){up({sessionUpdate:'tool_call_update',toolCallId:call.toolCallId,status:'completed'});return setTimeout(next,s.quiet===1?0:3000);}
 wait=o=>{const yes=o.outcome==='selected'&&o.optionId==='one';fs.appendFileSync(process.env.SEEN,JSON.stringify({step:call.toolCallId,yes})+'\\n');up({sessionUpdate:'tool_call_update',toolCallId:call.toolCallId,status:yes?'completed':'failed'});if(yes||!s.ends)next();else out({id:turn,result:{stopReason:'end_turn',usage:{inputTokens:10*n,outputTokens:n}}});};
 out({id:1,method:'session/request_permission',params:{sessionId:ID,toolCall:call,options:[{optionId:'always',kind:'allow_always'},{optionId:'one',kind:'allow_once'},{optionId:'no',kind:'reject_once'}]}});};
require('readline').createInterface({input:process.stdin}).on('line',l=>{const m=JSON.parse(l);if(!m.method){const w=wait;wait=null;return w(m.result.outcome);}
 fs.appendFileSync(process.env.SEEN,JSON.stringify({method:m.method,params:m.params})+'\\n');
 if(m.method==='initialize')out({id:m.id,result:{agentCapabilities:{loadSession:true,promptCapabilities:{image:true}}}});
 else if(m.method==='session/new'){if(process.env.OUT)return out({id:m.id,error:{code:-32000,message:'Authentication required'}});out({id:m.id,result:{sessionId:ID,configOptions:[{id:'allow_all',currentValue:'on'},{id:'model',category:'model',options:[{value:'pro-1',name:'Pro'}]}],modes:{currentModeId:'auto'}}});}
 else if(m.method==='session/load'){up({sessionUpdate:'agent_message_chunk',messageId:'old',content:{type:'text',text:'OLD WORDS'}});out({id:m.id,result:{}});}
 else if(m.method==='session/prompt'){turn=m.id;next();}else out({id:m.id,result:{}});}).on('close',()=>process.exit(0));`;
async function live(dir,id,plan,{env={},say=()=>({ok:true}),...more}={}){
  const file=path.join(dir,'acp.cjs'),seen=path.join(dir,'seen');await writeFile(file,ACP);await writeFile(seen,'');
  const got={asks:[],log:'',answer:'',usage:[],crew:[]};
  const start=(exe,args,o)=>spawn(process.execPath,[file,...args],{...o,env:{...o.env,PLAN:JSON.stringify(plan),SEEN:seen}});
  try{await runLive(id,'agent',dir,'Do it',more.signal||new AbortController().signal,{able:ask,edit:true,approve:async s=>{got.asks.push(s);return say(s);},progress:m=>got.log+=m,answer:m=>got.answer=m,usage:u=>got.usage.push(u),crew:(i,c)=>got.crew.push([i,c]),session:s=>got.session=s,...more},{env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,...env},spawn:start,...(more.slow?{stop:c=>setTimeout(()=>c.kill(),400)}:{})});}catch(e){got.error=e.message;}
  got.seen=(await readFile(seen,'utf8')).trim().split('\n').filter(Boolean).map(JSON.parse);return got;
}
const run=(command,more)=>({call:{kind:'execute',title:'Run',rawInput:{command}},...more}),edit=(file,more)=>({call:{kind:'edit',title:'Edit',rawInput:{fileName:file},locations:[{path:file}]},...more});

test('Copilot sees only the tools it was given, and neither program gets a flag that skips questions',()=>{
  const none=copilotLiveArgs({},false),all=copilotLiveArgs({commands:'ask',web:'auto',helpers:'auto'},true,{model:'m-1',effort:'high'}),tools=a=>a.filter(x=>x.startsWith('--available-tools=')).map(x=>x.slice(18));
  assert.deepEqual(tools(none),['view','grep','glob']);for(const t of ['write','shell','url','memory'])assert.ok(none.includes('--deny-tool='+t),t);
  for(const t of ['bash','powershell','edit','web_fetch','task'])assert.ok(tools(all).includes(t),t);assert.ok(!tools(all).some(t=>/^write_/.test(t)));assert.ok(!all.includes('--deny-tool=shell'));assert.equal(all[all.indexOf('--reasoning-effort')+1],'high');
  for(const a of [none,all,geminiLiveArgs(['/x'])])assert.ok(!a.some(x=>/allow-all|yolo|skip-perm|--allow/i.test(x)),a.join(' '));assert.deepEqual(geminiLiveArgs(['/x']),['acp','--sandbox','--add-dir=/x']);
});
test('a step that cannot be read clearly is no step the app knows',()=>{
  assert.deepEqual(stepsOf({kind:'execute',rawInput:{}}),[]);assert.deepEqual(stepsOf({kind:'edit',rawInput:{}}),[]);assert.deepEqual(stepsOf({kind:'other',title:'mystery'}),[]);assert.deepEqual(stepsOf(null),[]);
  assert.deepEqual(stepsOf({kind:'edit',rawInput:{fileName:'a'},locations:[{path:'b'}],content:[{type:'diff',path:'c'}]}).map(s=>s[1].file_path),['a','b','c']);
  assert.equal(stepsOf({kind:'fetch',rawInput:{url:'https://a.b'}})[0][0],'WebFetch');assert.equal(stepsOf({kind:'search',rawInput:{query:'x'}})[0][0],'WebSearch');assert.equal(stepsOf({kind:'other',rawInput:{agent_type:'explore',description:'Look'}})[0][0],'Agent');
});
test('Copilot asks for each step, a no is explained, and it goes on',()=>temp(async dir=>{
  const r=await live(dir,'copilot',[run('npm test',{ends:1}),edit(path.join(dir,'a.gd')),edit(path.resolve('/etc/x'),{ends:1}),run('git push',{ends:1}),{text:'Done.'}],{env:{COPILOT_ALLOW_ALL:'true',GH_TOKEN:'x',GITHUB_TOKEN:'x'},say:()=>({ok:false,note:'Use make'}),pictures:[]});
  assert.equal(r.error,undefined);assert.equal(r.answer,'Done.');assert.equal(r.session,ID);assert.deepEqual(r.asks.map(a=>a.text),['npm test']);assert.deepEqual(r.seen.filter(s=>s.step).map(s=>s.yes),[false,true,false,false]);
  const prompts=r.seen.filter(s=>s.method==='session/prompt').map(s=>s.params.prompt.at(-1).text);assert.equal(prompts.length,4);assert.match(prompts[1],/They wrote: Use make/);assert.match(prompts[2],/Only files inside/);assert.match(prompts[3],/GitHub/);
  assert.ok(!r.seen[0].env.some(k=>/^(COPILOT_ALLOW_ALL|GH_TOKEN|GITHUB_TOKEN)$/.test(k)));assert.ok(r.seen.some(s=>s.method==='session/set_config_option'&&s.params.configId==='allow_all'&&s.params.value==='off'));
  assert.equal(r.usage.reduce((n,u)=>n+u.input,0),50,'counts are not added twice');
}));
test('a command that ran without a question stops Copilot',()=>temp(async dir=>{
  const r=await live(dir,'copilot',[run('touch x',{quiet:2}),{text:'Done.'}]);assert.match(r.error,/without asking first/);
  const known=await live(dir,'copilot',[run('touch x',{quiet:1}),{text:'Done.'}],{trusted:true});assert.equal(known.error,undefined);assert.match(known.log,/Ran without asking: touch x/);
}));
test('Gemini starts in its asking mode, takes a listed model, and refuses unknown steps',()=>temp(async dir=>{
  const r=await live(dir,'gemini',[run('npm test'),{call:{kind:'other',title:'mystery'}},{text:'Done.'}],{use:{model:'pro-1'},able:{...ask,addons:'never'}});assert.equal(r.answer,'Done.',r.error);assert.deepEqual(r.seen.filter(s=>s.step).map(s=>s.yes),[true,false]);
  assert.ok(r.seen.some(s=>s.method==='session/set_mode'&&s.params.modeId==='default'));assert.ok(r.seen.some(s=>s.method==='session/set_config_option'&&s.params.value==='pro-1'));assert.ok(!r.seen.some(s=>s.method==='authenticate'));
  assert.match((await live(dir,'gemini',[{text:'x'}],{use:{model:'gone'}})).error,/does not offer the model gone/);assert.match((await live(dir,'gemini',[],{env:{GEMINI_API_KEY:'x'}})).error,/cost money/);
}));
test('a carried-on conversation leaves its old words out, sign-in and stopping are plain, and an empty turn fails',()=>temp(async dir=>{
  assert.equal((await live(dir,'copilot',[{text:'New.'}],{resume:ID})).answer,'New.');assert.match((await live(dir,'copilot',[],{env:{OUT:'1'}})).error,/copilot login/);assert.match((await live(dir,'copilot',[])).error,/without an answer/);
  const stop=new AbortController(),r=await live(dir,'copilot',[run('npm test'),{text:'Done.'}],{slow:true,signal:stop.signal,say:()=>new Promise(r=>{stop.abort();r({ok:true});})});assert.equal(r.answer,'');assert.ok(!r.seen.some(s=>s.yes));
}));

test('Codex commands are shown without their shell, and only looking around is free',()=>{
  for(const [c,want] of [["/bin/bash -lc 'npm test'",'npm test'],["/bin/zsh -lc 'echo '\\''a'\\'''","echo 'a'"],['"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoProfile -Command \'git status\'','git status'],['C:\\Windows\\System32\\cmd.exe /c dir','dir'],['./bash -lc ls','./bash -lc ls'],['node x -c y','node x -c y']])assert.equal(unwrap(c),want);
  const go=(p,able=ask)=>weighCodex('item/commandExecution/requestApproval',{cwd,...p},{able,cwd})[0],sh=c=>`/bin/bash -lc '${c}'`;
  assert.ok(go({command:sh('ls'),commandActions:[{type:'listFiles'}]}).yes);assert.equal(go({command:sh('cat /etc/passwd'),commandActions:[{type:'read'}]}).always,true);assert.equal(go({command:sh('npm test'),commandActions:[{type:'unknown'}]}).what,'run a command');
  // By itself, Codex only asks to leave its sandbox. That reaches the person, unless the command only looks around in the copy.
  assert.ok(go({command:sh('git log -3 | head -2; ls'),reason:'x'},{commands:'auto'}).yes);for(const p of [{command:sh('ls'),networkApprovalContext:{host:'a.b'}},{command:sh('ls'),cwd:path.resolve('/other')},{command:'C:\\Windows\\System32\\cmd.exe /c dir'}])assert.equal(go(p,{commands:'auto'}).always,true,p.command);
  const out=go({command:sh('npm test'),commandActions:[{type:'unknown'}]},{commands:'auto'});assert.match(out.what,/outside its sandbox/);assert.equal(out.always,true);assert.match(go({command:sh('git push'),reason:'x'}).no,/GitHub/);assert.ok(go({kind:'writeStdin'}).no);assert.match(go({networkApprovalContext:{host:'a.b'}}).what,/connect to a.b/);
  const file=(changes,more)=>weighCodex('item/fileChange/requestApproval',{...more},{able:ask,cwd,changes});assert.ok(file([{path:path.join(cwd,'a'),kind:{type:'add'}}])[0].yes);assert.ok(file([{path:path.join(cwd,'a'),kind:{type:'update',move_path:path.resolve('/etc/a')}}])[1].no);assert.deepEqual(file(undefined),[]);assert.deepEqual(file([],{grantRoot:'/'}),[]);
  const tool=(serverName,more)=>weighCodex('mcpServer/elicitation/request',{serverName,mode:'form',message:'m',_meta:{codex_approval_kind:'mcp_tool_call'},...more},{able:ask,cwd})[0];assert.ok(tool('github').no);assert.equal(tool('notes').always,true);assert.equal(tool('notes',{_meta:null}),undefined);assert.deepEqual(weighCodex('item/permissions/requestApproval',{},{able:ask,cwd}),[]);
  assert.deepEqual(codexAbilityArgs({web:'auto',helpers:'never'}),['-c','web_search="live"','-c','features.multi_agent=false']);assert.deepEqual(codexAbilityArgs({web:'never',helpers:'auto'}),['-c','web_search="disabled"']);
});
test('Codex waits for the person, stays in its sandbox, and other threads’ words are left out',()=>temp(async dir=>{
  const file=path.join(dir,'codex.cjs'),seen=path.join(dir,'seen');await writeFile(file,`const fs=require('fs'),out=o=>console.log(JSON.stringify(o)),ID='${ID}',note=o=>fs.appendFileSync(${JSON.stringify(seen)},JSON.stringify(o)+'\\n');
require('readline').createInterface({input:process.stdin}).on('line',l=>{const m=JSON.parse(l);note(m);
 if(m.method==='initialize')out({id:m.id,result:{}});if(m.method==='thread/start')out({id:m.id,result:{thread:{id:ID}}});
 if(m.method==='turn/start'){out({id:m.id,result:{}});out({method:'item/completed',params:{threadId:'other',item:{type:'agentMessage',text:'SUBAGENT'}}});out({method:'turn/completed',params:{threadId:'other',turn:{status:'completed'}}});out({id:1,method:'item/commandExecution/requestApproval',params:{threadId:ID,itemId:'i',command:"/bin/bash -lc 'npm test'",commandActions:[{type:'unknown'}],cwd:m.params.cwd}});}
 if(!m.method&&m.id===1){out({id:2,method:'item/permissions/requestApproval',params:{threadId:ID}});}
 if(!m.method&&m.id===2){out({method:'item/completed',params:{threadId:ID,item:{type:'agentMessage',text:'Done.'}}});out({method:'thread/tokenUsage/updated',params:{threadId:ID,tokenUsage:{total:{inputTokens:9,cachedInputTokens:3,outputTokens:2}}}});out({method:'turn/completed',params:{threadId:ID,turn:process.env.LIMIT?{status:'failed',error:{message:'You have hit your usage limit'}}:{status:'completed'}}});}
}).on('close',()=>process.exit(0));`);
  const go=async(env={})=>{const got={asks:[]};await writeFile(seen,'');try{await runCodex({command:process.execPath,prefix:[file]},dir,'Do it',new AbortController().signal,{able:{...ask,web:'never'},approve:async s=>{got.asks.push(s.text);return {ok:true};},answer:a=>got.answer=a,usage:u=>got.usage=u,session:s=>got.session=s},{env:{...process.env,...env}});}catch(e){got.error=e.message;}got.seen=(await readFile(seen,'utf8')).trim().split('\n').map(JSON.parse);return got;};
  const r=await go();assert.equal(r.error,undefined);assert.equal(r.answer,'Done.');assert.deepEqual(r.asks,['npm test']);assert.deepEqual(r.usage,{input:9,cached:3,output:2});
  const thread=r.seen.find(m=>m.method==='thread/start').params,turn=r.seen.find(m=>m.method==='turn/start').params;assert.equal(thread.config.projects[dir].trust_level,'untrusted');
  for(const p of [thread,turn]){assert.equal(p.approvalPolicy,'untrusted');assert.equal(p.approvalsReviewer,'user');}assert.deepEqual(turn.sandboxPolicy,{type:'workspaceWrite',writableRoots:[],networkAccess:false,excludeTmpdirEnvVar:true,excludeSlashTmp:true});
  assert.deepEqual(r.seen.filter(m=>!m.method).map(m=>m.result),[{decision:'accept'},{permissions:{},scope:'turn'}]);assert.match((await go({LIMIT:'1'})).error,/nothing left/);
}));

test('hooks in a project and approvals saved elsewhere are found and named',()=>temp(async dir=>{
  const put=async(f,t)=>{const p=path.join(dir,f);await mkdir(path.dirname(p),{recursive:true});await writeFile(p,typeof t==='string'?t:JSON.stringify(t));},repo=path.join(dir,'repo'),env={COPILOT_HOME:path.join(dir,'cop'),CODEX_HOME:path.join(dir,'cod')},look=id=>savedYes(id,{places:[repo,path.join(dir,'copy')],env,home:dir});await mkdir(repo);
  for(const id of ['copilot','codex','gemini'])assert.deepEqual((await look(id)).list,[],id);assert.deepEqual(await projectHooks('copilot',repo),[]);
  await put('repo/.github/hooks/a.json',{});await put('repo/.github/copilot/settings.json',{model:'x'});await put('repo/sub/.agents/hooks.json',{});assert.deepEqual(await projectHooks('copilot',repo),['.github/hooks/a.json']);assert.deepEqual(await projectHooks('gemini',repo,path.join(repo,'sub')),['sub/.agents/hooks.json']);
  await put('cop/permissions-config.json',{locations:{[repo]:{tool_approvals:[{kind:'commands',commandIdentifiers:['touch','npm test']},{kind:'write'}]},[path.join(dir,'else')]:{tool_approvals:[{kind:'commands',commandIdentifiers:['rm']}]}}});assert.deepEqual((await look('copilot')).list,['run touch\nrun npm test','change files']);
  await put('cop/hooks/mine.json',{});assert.deepEqual(await ownHooks('copilot',{env,home:dir}),['mine.json']);
  await put('cod/rules/default.rules','# prefix_rule(pattern=["no"])\nprefix_rule(pattern=["npm", "install"], decision="allow")\nprefix_rule(pattern=["rm"], decision="forbidden")\nprefix_rule(\n  pattern=["git", ["a","b"]],\n)\n');assert.deepEqual((await look('codex')).list,['run npm install','run git a b']);
  await put('.gemini/antigravity-cli/settings.json',{toolPermission:'always-proceed',permissions:{allow:['command(ls)']}});assert.deepEqual((await look('gemini')).list,['every step','command(ls)']);await put('cop/permissions-config.json','{broken');assert.equal((await look('copilot')).list.length,1);
}));
test('a Copilot task changes its own copy after your yes, and refuses a project whose hooks could answer',{skip:process.platform==='win32'},()=>temp(async tmp=>{
  const bin=path.join(tmp,'bin'),dir=path.join(tmp,'game');let child;
  try{
    await mkdir(bin);await mkdir(dir);const g=(...a)=>execFileSync('git',['-C',dir,...a],{stdio:'ignore'});g('init','-q','-b','main');g('config','user.name','T');g('config','user.email','t@t.invalid');await writeFile(path.join(dir,'a.gd'),'1\n');g('add','.');g('commit','-qm','one');
    await writeFile(path.join(bin,'copilot'),`#!${process.execPath}\nrequire('fs').writeFileSync('a.gd','2\\n');\n${ACP}`,{mode:0o755});
    const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));const url='http://127.0.0.1:'+port,env={...process.env,HOME:tmp,COPILOT_HOME:path.join(tmp,'cop'),FORGE_PORT:String(port),FORGE_DATA_DIR:path.join(tmp,'data'),PATH:bin+path.delimiter+process.env.PATH,PLAN:JSON.stringify([run('npm test'),{text:'Done.'}]),SEEN:path.join(tmp,'seen')};
    child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env,stdio:['ignore','pipe','inherit']});await new Promise((r,j)=>{child.stdout.once('data',r);child.once('exit',()=>j(Error('Server stopped')));});
    const {token}=await (await fetch(url+'/api/bootstrap')).json(),call=async(route,b)=>{const r=await fetch(url+route,{method:b?'POST':'GET',headers:{'X-Forge-Token':token,'Content-Type':'application/json'},body:b&&JSON.stringify(b)});return {status:r.status,...await r.json()};};
    const p=await call('/api/projects',{name:'Game',path:dir}),start=async()=>{const t=await call('/api/tasks',{title:'Speed',prompt:'Go',provider:'copilot',projectId:p.id,edit:true});assert.equal(t.status,'queued',t.error);await call('/api/tasks/'+t.id+'/run',{confirm:true});return t.id;},until=async fn=>{for(let i=0;i<80;i++){const d=await call('/api/state'),x=fn(d);if(x)return x;await new Promise(r=>setTimeout(r,100));}throw Error('Timed out: '+JSON.stringify((await call('/api/state')).state.tasks.map(t=>[t.status,t.log])));},ended=id=>until(d=>d.state.tasks.find(t=>t.id===id&&!['queued','running'].includes(t.status)));
    await call('/api/controls',{id:'copilot',change:{able:{what:'helpers',level:'ask'}}});const id=await start(),first=await until(d=>d.asks[0]);assert.match(first.what,/use subagents/);await call('/api/tasks/'+id+'/allow',{ask:first.id,do:'no'});
    const a=await until(d=>d.asks.find(a=>a.text==='npm test'));await call('/api/tasks/'+id+'/allow',{ask:a.id,do:'once'});const t=await ended(id);assert.equal(t.status,'review',t.log);assert.equal(t.answer,'Done.');assert.equal(t.work.files,1);assert.equal(await readFile(path.join(dir,'a.gd'),'utf8'),'1\n');
    assert.ok(!JSON.parse((await readFile(env.SEEN,'utf8')).split('\n')[0]).args.includes('--available-tools=task'));
    // An approval saved in Copilot itself is shown first. A no there starts nothing.
    await mkdir(env.COPILOT_HOME);await writeFile(path.join(env.COPILOT_HOME,'permissions-config.json'),JSON.stringify({locations:{[dir]:{tool_approvals:[{kind:'commands',commandIdentifiers:['rm']}]}}}));await call('/api/controls',{id:'copilot',change:{able:{what:'helpers',level:'auto'}}});
    const two=await start(),b=await until(d=>d.asks[0]);assert.equal(b.text,'run rm');await call('/api/tasks/'+two+'/allow',{ask:b.id,do:'no'});const u=await ended(two);assert.equal(u.status,'failed');assert.match(u.log,/was not started/);
    await mkdir(path.join(dir,'.github','hooks'),{recursive:true});await writeFile(path.join(dir,'.github','hooks','x.json'),'{}');g('add','.');g('commit','-qm','hooks');const w=await ended(await start());assert.equal(w.status,'failed');assert.match(w.log,/its hooks could answer/);
  }finally{if(child){child.kill();await new Promise(r=>child.once('close',r));}}
}));
