import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {mkdir,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {globbed,runLive,stepsOf} from '../acp.mjs';
import {weigh} from '../abilities.mjs';
import {grokArgs,grokEnv,grokKit,grokTools,everyToolBut,grokUsage,hookFor,readGrokLimits} from '../grok.mjs';
import {paidRoute} from '../reviewers.mjs';
import {projectHooks} from '../saved.mjs';

const ID='0a1b2c3d-1111-4222-8333-444455556666',CHILD='0a1b2c3d-1111-4222-8333-444455557777';
const temp=async fn=>{const dir=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-grok-')));try{await fn(dir);}finally{await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});}};
// A stand-in for the official program, with the message shapes that Grok Build 1.0.122 sent. No account or plan is used.
const GROK=`const fs=require('fs'),args=process.argv.slice(2),note=o=>fs.appendFileSync(process.env.SEEN,JSON.stringify(o)+'\\n'),ID='${ID}',CHILD='${CHILD}';
if(args[0]==='usage'){console.log(fs.existsSync(process.env.SEEN+'.usage')?fs.readFileSync(process.env.SEEN+'.usage','utf8'):'{}');process.exit(0);}
if(args[0]==='models'){console.log('You are logged in.');process.exit(0);}
const out=o=>console.log(JSON.stringify({jsonrpc:'2.0',...o})),plan=JSON.parse(process.env.PLAN);let n=0,wait=null,turn;note({args,env:Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(GROK_|GH_TOKEN)/.test(k)))});
const up=(u,s=ID)=>out({method:'session/update',params:{sessionId:s,update:u}}),end=stopReason=>out({id:turn,result:{stopReason,_meta:{usage:{inputTokens:10,cachedReadTokens:4,outputTokens:2}}}});
const next=()=>{const s=plan[n++];if(!s||s.text){if(s)up({sessionUpdate:'agent_message_chunk',content:{type:'text',text:s.text}});return end('end_turn');}
 const from=s.child?CHILD:ID,call={toolCallId:'c'+n,...s.call};up({sessionUpdate:'tool_call',status:'pending',...call},from);Object.assign(call,s.asks);
 if(s.quiet){up({sessionUpdate:'tool_call_update',toolCallId:call.toolCallId,status:'completed'},from);return setTimeout(next,3000);}
 wait=o=>{const yes=o.optionId==='allow-once';note({step:call.toolCallId,yes});if(yes&&s.does)fs.writeFileSync(s.does,'2\\n');up({sessionUpdate:'tool_call_update',toolCallId:call.toolCallId,status:yes?'completed':'failed'},from);if(yes)next();else end('cancelled');};
 out({id:1,method:'session/request_permission',params:{sessionId:ID,toolCall:{...call,title:call.title+" — hook 'plugin/x' asks: BlockDevStudio"},options:[{optionId:'always-allow',kind:'allow_always'},{optionId:'allow-once',kind:'allow_once'},{optionId:'reject-once',kind:'reject_once'}]}});};
require('readline').createInterface({input:process.stdin}).on('line',l=>{const m=JSON.parse(l);if(!m.method){const w=wait;wait=null;return w(m.result.outcome);}note({method:m.method,params:m.params});
 if(m.method==='initialize')out({id:m.id,result:{agentCapabilities:{loadSession:true},_meta:{defaultAuthMethodId:process.env.KEYED?'xai.api_key':'cached'}}});
 else if(m.method==='session/new'){const e=process.env.OUT?{code:-32000,message:'Authentication required'}:process.env.OLD?{code:-32602,message:'pluginDirs'}:null;out(e?{id:m.id,error:e}:{id:m.id,result:{sessionId:ID,models:{currentModelId:process.env.MODEL||'grok-big',availableModels:[{modelId:'grok-big'},{modelId:'opus-x'}]}}});}
 else if(m.method==='session/prompt'){turn=m.id;next();}else out({id:m.id,result:{}});}).on('close',()=>process.exit(0));`;
const step=(kind,variant,input,tool,more)=>({call:{kind,title:'Do '+variant,rawInput:{variant,...input},_meta:{'x.ai/tool':{name:variant,kind:tool||kind}}},...more});
const run=(command,more)=>step('execute','Bash',{command},'execute',more),edit=(file,more)=>step('edit','SearchReplace',{file_path:file},'edit',more),read=(file,more)=>step('read','ReadFile',{target_file:file},'read',more);
async function live(dir,plan,{env={},say=()=>({ok:true}),able={commands:'ask',web:'never',helpers:'auto'},...more}={}){
  const file=path.join(dir,'grok.cjs'),seen=path.join(dir,'seen'),got={asks:[],log:'',answer:'',usage:[]};await writeFile(file,GROK);await writeFile(seen,'');
  try{await runLive('grok','grok',dir,'Do it',new AbortController().signal,{able,edit:true,kit:path.join(dir,'kit'),approve:async s=>{got.asks.push(s);return say(s);},progress:m=>got.log+=m,answer:m=>got.answer=m,usage:u=>got.usage.push(u),session:s=>got.session=s,...more},
    {env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,...env},spawn:(exe,args,o)=>spawn(process.execPath,[file,...args],{...o,env:{...o.env,PLAN:JSON.stringify(plan),SEEN:seen}})});}catch(e){got.error=e.message;}
  got.seen=(await readFile(seen,'utf8')).trim().split('\n').filter(Boolean).map(JSON.parse);return got;
}

test('Grok gets the tools it was given, a question before every step, and no flag that skips one',()=>temp(async dir=>{
  assert.deepEqual(grokTools(null,false),['read_file','grep','list_dir','todo_write']);assert.deepEqual(grokTools(null,false,false),['todo_write']);assert.ok(grokTools({commands:'ask'},true).includes('run_terminal_cmd'));assert.ok(!grokTools({web:'never'},true).includes('web_search'));
  const none=grokArgs(null,false,null,'p.md'),all=grokArgs({commands:'auto',web:'auto',helpers:'auto'},true,{model:'m',effort:'high'},'p.md');
  assert.deepEqual(none,['--no-memory','--deny','MCPTool','--disable-web-search','--deny','Edit','--deny','Bash','agent','--no-leader','--agent-profile','p.md','stdio']);assert.deepEqual(all,['--no-memory','--deny','MCPTool','agent','--no-leader','--agent-profile','p.md','-m','m','--reasoning-effort','high','stdio']);
  for(const a of [...none,...all])assert.doesNotMatch(a,/always-approve|yolo|--allow|dangerous/);
  const e=grokEnv({Grok_Config:'x',GROK_AGENT:'x',GROK_FOLDER_TRUST:'0',grok_web_fetch:'1',PATH:'p'},null);assert.deepEqual([e.Grok_Config,e.GROK_AGENT,e.grok_web_fetch,e.GROK_FOLDER_TRUST,e.GROK_WEB_FETCH,e.PATH],[undefined,undefined,undefined,'1','0','p']);
  const kit=await grokKit(dir,null,false),hook=JSON.parse(await readFile(path.join(kit.plugin,'hooks','hooks.json'),'utf8')).hooks.PreToolUse[0];assert.equal(hook.matcher,everyToolBut('GetDynamicTools'));
  for(const n of ['','G','GetDynamicTool','GetDynamicTools2','xGetDynamicTools','getdynamictools','CallDynamicTool','search_tool','web_search','run_terminal_command','GitHub__get_me','GetDynamicTools\n'])assert.ok(new RegExp(hook.matcher).test(n),n);assert.ok(!new RegExp(hook.matcher).test('GetDynamicTools'));assert.equal(hook.hooks[0].failClosed,true);
  assert.equal(JSON.parse(execFileSync(hook.hooks[0].command,hook.hooks[0].args,{encoding:'utf8'})).decision,'ask');assert.match(await readFile(kit.profile,'utf8'),/tools: \[read_file, grep, list_dir, todo_write\]/);
  assert.deepEqual(hookFor('C:\\a b\\ask.json',{win:true,env:{SystemRoot:'C:\\Windows'}}).args,['/d','/c','type','C:\\a b\\ask.json']);
}));
test('Grok’s own names for its steps are read, and ~ is never taken for a project folder',()=>{
  const cwd=path.resolve('/work/copy'),ok=s=>stepsOf(s.call,{id:'grok'}).map(([n,i])=>n==='Own'?{yes:true}:weigh(n,i,{able:null,cwd,edit:true}))[0];
  assert.ok(ok(step('other','ListDir',{target_directory:'src'},'list')).yes);assert.ok(ok(step('search','Grep',{pattern:'x'},'search')).yes);assert.ok(ok(step('think','TodoWrite',{},'plan')).yes);
  for(const s of [read('~/x'),step('other','ListDir',{target_directory:'~'},'list'),step('search','Grep',{pattern:'x',path:'/etc'},'search')])assert.match(ok(s).what,/outside the project/);assert.ok(ok(edit('~/x')).no);
  assert.equal(stepsOf(step('other','Task',{subagent_type:'explore',description:'Look'},'task').call,{id:'grok'})[0][0],'Agent');assert.deepEqual(stepsOf(step('other','Mystery',{}).call,{id:'grok'}),[]);
  // The model's own words never make a step pass as Grok's list, and no other agent can use that name.
  assert.deepEqual(stepsOf({kind:'other',title:'x',rawInput:{variant:'TodoWrite'}},{id:'grok'}),[]);assert.deepEqual(stepsOf(step('other','TodoWrite',{},'plan').call,{id:'copilot'}),[]);
});
test('Grok asks for each step, goes on after a no, and its turns are counted once each',()=>temp(async dir=>{
  const r=await live(dir,[run('npm test'),edit('a.gd'),edit(path.resolve('/etc/x')),run('git push'),{text:'Done.'}],{say:()=>({ok:false,note:'Use make'}),env:{GH_TOKEN:'x'}});
  assert.equal(r.error,undefined);assert.equal(r.answer,'Done.');assert.equal(r.session,ID);assert.deepEqual(r.asks.map(a=>[a.text,a.note]),[['npm test','Do Bash']]);assert.deepEqual(r.seen.filter(s=>s.step).map(s=>s.yes),[false,true,false,false]);
  assert.equal(r.usage.reduce((n,u)=>n+u.input,0),40);assert.doesNotMatch(r.log+JSON.stringify(r.seen.filter(s=>s.method==='session/prompt')),/hook 'plugin/);
  assert.equal(r.seen[0].env.GH_TOKEN,undefined);assert.deepEqual(r.seen.find(s=>s.method==='session/new').params._meta.pluginDirs,[path.join(dir,'kit','ask')]);
  const more=await live(dir,[{text:'More.'}],{resume:ID});assert.equal(more.answer,'More.');assert.deepEqual(more.seen.find(s=>s.method==='session/load').params._meta.pluginDirs,[path.join(dir,'kit','ask')]);
}));
test('a search for files is judged by its pattern, also when the question leaves it out',()=>temp(async dir=>{
  const glob=(target_directory,target_file='')=>step('other','ListDir',{target_directory},'list',{asks:{kind:'read',title:'Read `'+target_file+'`',rawInput:{variant:'ReadFile',target_file},_meta:{'x.ai/tool':{name:'read_file',kind:'read'}}}}),lookup={call:{kind:'other',title:'Search tools subagent',rawInput:{query:'subagent'},_meta:{'x.ai/tool':{name:'search_tool',kind:'other'}}},quiet:1};
  const tried=async(...plan)=>{const r=await live(dir,[...plan,{text:'Done.'}],{say:()=>({ok:false})});assert.equal(r.error,undefined);return [r.seen.filter(s=>s.step).map(s=>s.yes),r.asks.map(a=>a.what)];};
  assert.deepEqual(await tried(glob('*.txt'),glob('**/*.{gd,tscn}'),glob('src/*.txt',path.join(dir,'src'))),[[true,true,true],[]]);
  const out='read a file outside the project';assert.deepEqual(await tried(glob('../outside/*.txt'),glob('/etc/*'),glob('~/*')),[[false,false,false],[out,out,out]]);
  assert.deepEqual(await tried(glob('src/../../*',path.join(dir,'src'))),[[false],[out]]);
  assert.deepEqual(await tried(glob('a*/**/../../x'),glob('@(/etc|src)/*'),read('')),[[false,false,false],[]]);
  assert.deepEqual(await tried(glob('**/{README,README.*,AGENTS.md,.github/**}')),[[true],[]],'Grok looks for a project’s instructions this way');
  for(const p of ['{/etc,src}/*','{a,}/etc/*','{,x}/etc/*','.{.,x}/etc','{.,x}./etc','{a,{b,/etc}}/*'])assert.deepEqual((await tried(glob(p)))[0],[false],p);
  for(const p of ['a*/../../x','{a..z}','?(x)/etc','[.]./x','a:b:c','{a','{'+'a,'.repeat(70)+'b}'])assert.deepEqual(globbed(p),[],p);assert.deepEqual(globbed('Foo (copy)/{a,b}.gd'),['Foo (copy)/a.gd','Foo (copy)/b.gd']);
  assert.equal((await live(dir,[lookup,{text:'Found.'}])).answer,'Found.','the look-up needs no question');
  assert.equal(stepsOf({kind:'other',title:'Say hi',rawInput:{},_meta:{'x.ai/tool':{name:'spawn_subagent'}}},{id:'grok'})[0][0],'Agent');
}));
test('a step done without a question stops Grok, also a read and a subagent’s step',()=>temp(async dir=>{
  for(const s of [run('touch x',{quiet:1}),edit('a',{quiet:1}),read('a',{quiet:1}),run('touch x',{quiet:1,child:1})])assert.match((await live(dir,[s,{text:'Done.'}])).error,/without asking first/);
}));
test('Grok starts only on the person’s own plan, with a hook it accepts and a model it has',()=>temp(async dir=>{
  assert.match((await live(dir,[],{env:{XAI_API_KEY:'x'}})).error,/cost money/);assert.match((await live(dir,[],{env:{KEYED:'1'}})).error,/signed in with a key/);assert.match((await live(dir,[],{env:{OUT:'1'}})).error,/sign in again/);
  const old=await live(dir,[],{env:{OLD:'1'}});assert.match(old.error,/nothing was started/);assert.ok(!old.seen.some(s=>s.method==='session/prompt'));assert.match((await live(dir,[],{use:{model:'gone'}})).error,/does not offer the model gone. It offers grok-big/);
  for(const o of [{env:{MODEL:'opus-x'}},{use:{model:'opus-x'}}]){const r=await live(dir,[],o);assert.match(r.error,/on top of your plan/);assert.ok(!r.seen.some(s=>s.method==='session/prompt'));}
  assert.equal((await live(dir,[{text:'Ok.'}],{use:{model:'grok-big'}})).answer,'Ok.');
  for(const k of ['XAI_API_KEY','grok_code_xai_api_key','GROK_DEPLOYMENT_KEY','GROK_CLI_CHAT_PROXY_BASE_URL','XAI_API_BASE_URL'])assert.ok(paidRoute.grok({[k]:'x'}),k);assert.ok(!paidRoute.grok({GROK_MODEL:'x',XAI_API_KEY:''}));
}));
test('what Grok reports about its plan is read without account details',async()=>{
  const at='2030-01-01T00:00:00Z',ok=o=>grokUsage(JSON.stringify({status:'ok',plan:'SECRET',period:'weekly',usedPercent:99.6,resetsAt:at,payAsYouGo:{mode:'disabled'},...o}));
  assert.deepEqual(ok({}).windows,[{id:'plan',label:'7 days',used:99,resetsAt:Date.parse(at)}]);assert.equal(ok({}).message,'');assert.doesNotMatch(JSON.stringify(ok({})),/SECRET/);assert.match(ok({payAsYouGo:{mode:'unlimited'}}).message,/can pass it and cost money/);assert.deepEqual(ok({usedPercent:null}).windows,[]);
  assert.equal(grokUsage('{"status":"apiKey"}').paid,true);assert.equal(grokUsage('no'),null);assert.match((await readGrokLimits('g',async()=>({ok:false,out:''}))).message,/could not say/);
});
test('Grok tasks in the app: a yes for a command, a temporary copy for reading, no start past the limit',{skip:process.platform==='win32'},()=>temp(async tmp=>{
  const bin=path.join(tmp,'bin'),dir=path.join(tmp,'game'),seen=path.join(tmp,'seen');let child;
  try{
    await mkdir(bin);await mkdir(dir);const g=(...a)=>execFileSync('git',['-C',dir,...a],{stdio:'ignore'});g('init','-q','-b','main');g('config','user.name','T');g('config','user.email','t@t.invalid');await writeFile(path.join(dir,'a.gd'),'1\n');g('add','.');g('commit','-qm','one');
    await writeFile(path.join(bin,'grok'),`#!${process.execPath}\nrequire('fs').appendFileSync(process.env.SEEN,JSON.stringify({cwd:process.cwd(),arg:process.argv[2]})+'\\n');\n${GROK}`,{mode:0o755});
    const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));const url='http://127.0.0.1:'+port;
    const env={...process.env,HOME:tmp,FORGE_PORT:String(port),FORGE_DATA_DIR:path.join(tmp,'data'),PATH:bin+path.delimiter+process.env.PATH,PLAN:JSON.stringify([run('npm test'),edit('a.gd',{does:'a.gd'}),{text:'Done.'}]),SEEN:seen};for(const k of Object.keys(env))if(/^(XAI|GROK)_/i.test(k))delete env[k];
    child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env,stdio:['ignore','pipe','inherit']});await new Promise((r,j)=>{child.stdout.once('data',r);child.once('exit',()=>j(Error('Server stopped')));});
    const {token}=await (await fetch(url+'/api/bootstrap')).json(),call=async(route,b)=>{const r=await fetch(url+route,{method:b?'POST':'GET',headers:{'X-Forge-Token':token,'Content-Type':'application/json'},body:b&&JSON.stringify(b)});return {code:r.status,...await r.json()};};
    const until=async fn=>{for(let i=0;i<100;i++){const x=fn(await call('/api/state'));if(x)return x;await new Promise(r=>setTimeout(r,100));}throw Error('Timed out: '+JSON.stringify((await call('/api/state')).state.tasks.map(t=>[t.status,t.log])));},ended=id=>until(d=>d.state.tasks.find(t=>t.id===id&&!['queued','running'].includes(t.status)));
    const p=await call('/api/projects',{name:'Game',path:dir}),make=async more=>{const t=await call('/api/tasks',{title:'Speed',prompt:'Go',provider:'grok',projectId:p.id,...more});assert.equal(t.status,'queued',t.error);return t.id;},go=id=>call('/api/tasks/'+id+'/run',{confirm:true}),folders=async()=>(await readFile(seen,'utf8')).trim().split('\n').map(JSON.parse).filter(s=>s.cwd&&!['usage','models'].includes(s.arg)).map(s=>s.cwd);
    const used=n=>writeFile(seen+'.usage',JSON.stringify({status:'ok',period:'weekly',usedPercent:n,resetsAt:'2090-01-01T00:00:00Z',payAsYouGo:{mode:'unlimited'}}));
    // Without a clear answer about the plan nothing starts, because it could cost money.
    const zero=await make({}),unsure=await go(zero);assert.equal(unsure.code,409);assert.match(unsure.error,/only when it says what is left.*Nothing was started/);assert.equal((await call('/api/state')).state.tasks.find(t=>t.id===zero).go,undefined);assert.ok(!(await readFile(seen,'utf8')).includes('"stdio"'));await used(10);await new Promise(r=>setTimeout(r,2100));
    const agent=Object.values(await call('/api/task-agents')).find(a=>a?.provider==='grok');assert.deepEqual([agent.edit,agent.check,agent.offered.start],[true,true,['web']]);assert.ok(agent.roles.includes('chat'));
    const one=await make({edit:true});await go(one);const a=await until(d=>d.asks.find(a=>a.text==='npm test'));await call('/api/tasks/'+one+'/allow',{ask:a.id,do:'once'});const t=await ended(one);
    assert.equal(t.status,'review',t.log);assert.equal(t.work.files,1);assert.equal(t.usage.input,10);assert.equal(await readFile(path.join(dir,'a.gd'),'utf8'),'1\n');
    // A task that only reads gets a temporary copy, and neither command nor change is possible.
    const two=await make({});await go(two);const u=await ended(two);assert.equal(u.status,'completed',u.log);assert.match(u.log,/Grok reads a temporary copy/);assert.match(u.log,/switched off for this agent/);assert.match(u.log,/only reads/);assert.equal(await readFile(path.join(dir,'a.gd'),'utf8'),'1\n');assert.ok((await folders()).every(f=>!f.startsWith(dir)));
    // A chat has no card, so what needs a yes is refused and the chat goes on.
    const c=await call('/api/chats',{role:'chat',provider:'grok',text:'Hi',place:{project:p.id}});assert.equal(c.code,201,c.error);const said=await until(d=>d.state.chats.find(x=>x.id===c.id&&!['queued','running'].includes(x.status)));assert.equal(said.status,'idle',said.error);assert.equal(said.messages.at(-1).text,'Done.');assert.equal(await readFile(path.join(dir,'a.gd'),'utf8'),'1\n');
    await mkdir(path.join(dir,'.grok','hooks'),{recursive:true});await writeFile(path.join(dir,'.grok','hooks','x.json'),'{}');assert.deepEqual(await projectHooks('grok',dir),['.grok/hooks/x.json']);g('add','.');g('commit','-qm','hooks');const three=await make({edit:true});await go(three);assert.match((await ended(three)).log,/its hooks could run without asking/);
    await used(100);const four=await make({}),before=(await folders()).length,no=await go(four);assert.equal(no.code,200);const idle=(await call('/api/state')).state.tasks.find(t=>t.id===four);assert.equal(idle.status,'queued');assert.match(idle.wait,/^Paused\..*out of usage.*nothing was charged/i);assert.equal((await folders()).length,before);assert.equal((await call('/api/limits')).grok.out,true);
    assert.match((await call('/api/media')).tools.grok.off,/out of usage/,'pictures and video follow the same limit');
  }finally{if(child){child.kill();await new Promise(r=>child.once('close',r));}}
}));
