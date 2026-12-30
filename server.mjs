import http from 'node:http';
import { readFile, writeFile, mkdir, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { unlinkSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { randomBytes, randomUUID } from 'node:crypto';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {runClaudeReview} from './claude.mjs';
import {killTree} from './processes.mjs';
import {ASK_RULES,isSession,parseAsk,replyPrompt} from './asks.mjs';
import {claudeWindow,outOfUsage,readCodexLimits} from './limits.mjs';
import {createPresence} from './presence.mjs';
import {readToolbox} from './toolbox.mjs';
import {agentStates,findProjects,LOOKS,openTerminal} from './setup.mjs';
import {acquireLock,replaceFile} from './storage.mjs';
import { detect, findCommand, nativeExecutable, getModels, OLLAMA, resolveCodexLaunch,findProviderExecutable,providers } from './providers.mjs';
const exec=promisify(execFile);
const base=path.dirname(fileURLToPath(import.meta.url));
const dataDir=process.env.FORGE_DATA_DIR||path.join(base,'.forge-data');
const dataFile=path.join(dataDir,'state.json');
const lockFile=path.join(dataDir,'instance.lock');
const port=Number(process.env.FORGE_PORT||4317);
if(!Number.isInteger(port)||port<1024||port>65535)throw Error('FORGE_PORT must be an integer from 1024 to 65535');
const host='127.0.0.1';
const origin='http://'+host+':'+port;
const token=randomBytes(32).toString('hex');
const MAX_LOG=180000;
let state={projects:[],tasks:[]}, active=null, writeQueue=Promise.resolve(), ready=false, ownsLock=false;
function save(){
  const snapshot=JSON.stringify(state,null,2);
  writeQueue=writeQueue.catch(()=>{}).then(async()=>{const tmp=dataFile+'.tmp';await writeFile(tmp,snapshot,{mode:0o600});await replaceFile(tmp,dataFile);});
  return writeQueue;
}
async function initialize() {
  await mkdir(dataDir,{recursive:true});
  await acquireLock(lockFile,port);
  ownsLock=true;
  try {state=JSON.parse(await readFile(dataFile,'utf8'));} catch(e){if(e.code!=='ENOENT')throw e;}
  for(const task of state.tasks) if(['running','cancelling'].includes(task.status)){task.status='interrupted';task.finishedAt=new Date().toISOString();}
    else if(task.status==='answered')task.status='waiting'; // Never start work on its own after a restart.
  await save();
}
process.on('exit',()=>{if(ownsLock){try{unlinkSync(lockFile);}catch(e){if(e.code!=='ENOENT')console.error('Could not clear instance lock:',e.message);}}});
const now=()=>new Date().toISOString();
function error(message,status=400){return Object.assign(new Error(message),{status});}
function json(res,status,data){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));}
async function body(req){
  let chunks=[], size=0;
  for await(const chunk of req){size+=chunk.length;if(size>128000) throw error('Request is too large',413);chunks.push(chunk);}
  try{return JSON.parse(Buffer.concat(chunks).toString()||'{}');}catch{throw error('Invalid JSON');}
}
function textField(v,max=10000){if(typeof v!=='string'||!v.trim()||v.length>max)throw error('Invalid text field');return v.trim();}
async function gitInfo(dir){
  const git=findCommand(['git']);
  if(!nativeExecutable(git))return {available:false,branch:null,dirty:null};
  try{
    const {stdout:root}=await exec(git,['-C',dir,'rev-parse','--show-toplevel'],{timeout:4000,windowsHide:true});
    const {stdout:branch}=await exec(git,['-C',dir,'branch','--show-current'],{timeout:4000,windowsHide:true});
    const {stdout:changes}=await exec(git,['-C',dir,'status','--porcelain','--untracked-files=normal'],{timeout:5000,maxBuffer:1024*1024,windowsHide:true});
    return {available:true,root:root.trim(),branch:branch.trim()||'(detached HEAD)',dirty:!!changes.trim(),changed:changes.trim().split('\n').filter(Boolean).length};
  }catch{return {available:false,branch:null,dirty:null};}
}
function append(task,chunk){task.log=(task.log+chunk).slice(-MAX_LOG);}
// What the agent is doing now. Kept in memory only, never written to disk.
function setActivity(task,kind,detail=''){if(active?.id===task.id)active.activity={kind,detail:String(detail).replace(/\s+/g,' ').slice(0,160)};}
// Subagents started by the running task. Also memory only.
function setCrew(task,id,change){
  if(active?.id!==task.id||!id)return;
  if(change===null){active.crew.delete(id);return;}
  const clean=v=>String(v||'').replace(/\s+/g,' ').slice(0,160);
  const one={id,name:'Subagent',kind:'think',detail:'',state:'working',...active.crew.get(id),...change};
  if(active.crew.size<40||active.crew.has(id))active.crew.set(id,{...one,name:clean(one.name),detail:clean(one.detail)});
}
// input includes cached tokens for every provider.
function addUsage(task,{input,cached,output}){
  const n=v=>Number.isFinite(v)&&v>0?Math.round(v):0,u=task.usage||{input:0,cached:0,output:0};
  task.usage={input:u.input+n(input),cached:u.cached+n(cached),output:u.output+n(output)};
}
function codexActivity(task,item){
  if(item?.type==='command_execution')setActivity(task,/\bgit\s+push\b|\bgh\s+pr\s+create\b/.test(item.command||'')?'pr':'run',item.command||'');
  else if(item?.type==='collab_tool_call')setActivity(task,'talk','to its subagents');
  else if(item?.type==='file_change')setActivity(task,'write');
  else if(item?.type==='agent_message')setActivity(task,'write','a response');
  else setActivity(task,'think');
}
function codexCrew(task,item){
  if(item?.type!=='collab_tool_call')return;
  const states=item.agents_states&&typeof item.agents_states==='object'?item.agents_states:{};
  for(const id of new Set([...(Array.isArray(item.receiver_thread_ids)?item.receiver_thread_ids:[]),...Object.keys(states)])){
    const status=states[id]?.status;
    if(['shutdown','not_found'].includes(status))setCrew(task,id,null);
    else setCrew(task,id,{state:['completed','errored','interrupted'].includes(status)?'reporting':'working',...(item.tool==='spawn_agent'&&item.prompt?{detail:item.prompt}:{})});
  }
}
const limits={codex:{windows:[],checkedAt:null,message:''},claude:{windows:[],checkedAt:null,message:'Shown after the first Claude task you run here.'}};
let codexCheck=null;
function noteClaudeLimit(info){
  const w=claudeWindow(info);if(!w)return;
  limits.claude={windows:[...limits.claude.windows.filter(x=>x.id!==w.id),w],checkedAt:now(),message:''};
}
// Only present inside the desktop app.
const desktop=process.parentPort;
const presence=createPresence();
let toolbox=null;
// Reading a month of sessions takes a moment, so share one scan for a minute.
function getToolbox(){
  const key=JSON.stringify(state.projects.map(p=>[p.name,p.path]));
  if(!toolbox||toolbox.key!==key||Date.now()-toolbox.at>60e3){const scan={key,at:Date.now(),result:readToolbox(state.projects)};scan.result.catch(()=>{if(toolbox===scan)toolbox=null;});toolbox=scan;}
  return toolbox.result;
}
let agents=null;
function getAgents(){if(!agents||Date.now()-agents.at>3000)agents={at:Date.now(),result:agentStates()};return agents.result;}
// Asks the desktop app to show the system's folder window. The page itself has no access to it.
let picking=null;
function pickFolder(){
  if(!desktop)throw error('Folder windows open only in the desktop app. Paste the path instead.',501);
  if(picking)throw error('A folder window is already open',409);
  return new Promise(resolve=>{picking=resolve;desktop.postMessage({type:'pick'});}).finally(()=>picking=null);
}
const oneOf=(v,list)=>{if(!list.includes(v))throw error('Unknown choice');return v;};
async function getLimits(){
  if(!limits.codex.checkedAt||Date.now()-Date.parse(limits.codex.checkedAt)>5*60e3){
    codexCheck||=readCodexLimits().then(windows=>({windows,message:windows.length?'':'Codex reported no limits for this account.'}),e=>({windows:[],message:e.message})).then(r=>{limits.codex={...r,checkedAt:now()};codexCheck=null;});
    await codexCheck;
  }
  return Object.fromEntries(Object.entries(limits).map(([id,l])=>[id,{...l,...outOfUsage(l.windows)}]));
}
async function startTask(task){
  if(active)throw error('One agent is already running. Wait or cancel it.',409);
  const from=task.status;if(!['queued','answered','failed'].includes(from))throw error('This task cannot run now',409);
  const resume=!!(task.reply&&task.session&&task.ask); // Carries on the same conversation with the person's answer.
  const project=state.projects.find(p=>p.id===task.projectId);
  if(!['codex','claude','ollama'].includes(task.provider)) throw error('This provider is not enabled yet');
  let exe=null;
  if(task.provider==='codex'){
    if(!project)throw error('Choose a repository for Codex.');
    if(!(exe=resolveCodexLaunch()))throw error('Supported Codex CLI not found. Install the official native or npm CLI and check Connections.');
    if(!(await gitInfo(project.path)).available)throw error('Project is not a readable Git repository.');
  } else if(task.provider==='claude'){
    if(!project)throw error('Choose a repository for Claude.');
    if(!nativeExecutable(exe=findProviderExecutable(providers.find(p=>p.id==='claude'))))throw error('Native Claude CLI not found. Check Connections.');
    if(!(await gitInfo(project.path)).available)throw error('Project is not a readable Git repository.');
  } else {
    const models=await getModels().catch(()=>{throw error('Ollama is not responding at localhost:11434');});
    if(!models.some(m=>m.name===task.model))throw error('Choose a locally listed model.');
  }
  if(active||task.status!==from||!state.tasks.includes(task))throw error('Task state changed; try again.',409);
  const controller=new AbortController();
  active={id:task.id,controller,activity:{kind:'think',detail:''},crew:new Map()};
  task.status='running';task.answer='';task.finishedAt=null;
  if(resume)append(task,'Continuing with your answer.\n');else{task.startedAt=now();task.log='';task.usageBefore=task.usage;}
  try {await save();}
  catch(e){active=null;task.status='failed';task.finishedAt=now();append(task,'Task was not started because it could not be saved: '+e.message+'\n');throw e;}
  desktop?.postMessage({type:'busy',busy:true});
  void executeTask(task,project,exe,controller,resume);
}
async function executeTask(task,project,exe,controller,resume){
  try {
    if(task.provider==='codex'){
      const instruction=(resume?'':ASK_RULES+'\n\n')+'Review only. Do not modify files, commit, push, install dependencies, contact external services, or execute write operations. Follow repository instructions. Report evidence and uncertainties.\n\n'+(resume?replyPrompt(task.ask.question,task.reply):task.prompt);
      if(resume&&!isSession(task.session))throw Error('This Codex conversation cannot be continued.');
      const child=spawn(exe.command,[...exe.prefix,'--ask-for-approval','never','exec','--sandbox','read-only','--json',...(resume?['resume',task.session]:[]),'-'],{cwd:project.path,windowsHide:true,stdio:['pipe','pipe','pipe'],shell:false});
      child.stdin.on('error',()=>{});child.stdin.end(instruction);
      let buffer='';
      child.stdout.setEncoding('utf8');
      child.stdout.on('data',s=>{
        buffer+=s;
        let i;while((i=buffer.indexOf('\n'))>=0){
          const line=buffer.slice(0,i);buffer=buffer.slice(i+1);
          try{const e=JSON.parse(line);if(e.type==='thread.started'&&isSession(e.thread_id))task.session=e.thread_id;if(e.type==='item.started')codexActivity(task,e.item);codexCrew(task,e.item);if(e.type==='item.completed')setActivity(task,'think');
          if(e.type==='turn.completed'&&e.usage)task.usage=task.usageBefore; // Codex reports the whole conversation so far, not one turn.
          if(e.type==='turn.completed'&&e.usage)addUsage(task,{input:e.usage.input_tokens,cached:e.usage.cached_input_tokens,output:e.usage.output_tokens});
          if(e.type==='item.completed'&&e.item?.type==='agent_message'){task.answer=(task.answer+'\n'+e.item.text).trim().slice(-MAX_LOG);append(task,'Assistant response received.\n');}
          else if(e.item?.type==='error')append(task,'Codex reported: '+(e.item.message||JSON.stringify(e.item))+'\n');
          else if(e.type==='item.started'||e.type==='item.completed'){append(task,e.type+' · '+(e.item?.type||'event')+'\n');}
          else if(e.type==='error'||e.type==='turn.failed'){append(task,JSON.stringify(e)+'\n');}
          else append(task,e.type+'\n');}catch{append(task,line+'\n');}
        }
      });
      child.stderr.setEncoding('utf8');child.stderr.on('data',s=>append(task,s));
      controller.signal.addEventListener('abort',()=>killTree(child),{once:true});
      if(controller.signal.aborted)killTree(child);
      const code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',resolve);});
      if(buffer.trim())append(task,buffer+'\n');
      if(code!==0&&!controller.signal.aborted)throw Error('Codex exited with code '+code);
      if(!task.answer&&!controller.signal.aborted)throw Error('Codex finished without a response. Check its sign-in and the events above.');
    } else if(task.provider==='claude'){
      await runClaudeReview(exe,project.path,resume?replyPrompt(task.ask.question,task.reply):task.prompt,controller.signal,{
        resume:resume?task.session:null,session:id=>{task.session=id;},
        progress:message=>append(task,message),answer:message=>{task.answer=message.slice(-MAX_LOG);},
        activity:(kind,detail)=>setActivity(task,kind,detail),usage:u=>addUsage(task,u),crew:(id,change)=>setCrew(task,id,change),limit:noteClaudeLimit
      });
    } else {
      setActivity(task,'write','a response');
      const response=await fetch(OLLAMA+'/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model:task.model,messages:[{role:'system',content:'Answer the supplied text only. You do not have file or terminal access. Be explicit about uncertainties.'},{role:'user',content:task.prompt}],stream:true,options:{num_ctx:32768}}),signal:controller.signal,redirect:'error'});
      if(!response.ok)throw Error('Ollama returned '+response.status);
      let buffer='';const decoder=new TextDecoder();
      for await(const chunk of response.body){
        buffer+=decoder.decode(chunk,{stream:true});
        let i;while((i=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,i).trim();buffer=buffer.slice(i+1);if(!line)continue;const event=JSON.parse(line);if(event.error)throw Error(event.error);task.answer=(task.answer+(event.message?.content||'')).slice(-MAX_LOG);if(event.done){append(task,'Model completed.\n');addUsage(task,{input:event.prompt_eval_count,output:event.eval_count});}}
      }
      buffer+=decoder.decode();if(buffer.trim()){const event=JSON.parse(buffer);if(event.error)throw Error(event.error);task.answer=(task.answer+(event.message?.content||'')).slice(-MAX_LOG);if(event.done)addUsage(task,{input:event.prompt_eval_count,output:event.eval_count});}
    }
    if(controller.signal.aborted)task.status='cancelled';
    else{
      if(resume)(task.talk||=[]).push({question:task.ask.question,answer:task.reply,at:now()});
      delete task.reply;delete task.ask;
      const ask=task.provider!=='ollama'&&isSession(task.session)?parseAsk(task.answer):null;
      if(ask){task.ask={...ask,at:now()};task.status='waiting';append(task,'Waiting for your answer.\n');}else task.status='completed';
    }
  }catch(e){task.status=controller.signal.aborted?'cancelled':'failed';append(task,e.message+'\n');}
  finally{task.finishedAt=task.status==='waiting'?null:now();active=null;if(task.provider==='codex')limits.codex.checkedAt=null; // Usage changed: ask again.
    desktop?.postMessage({type:'busy',busy:false});
    if(task.status==='waiting')desktop?.postMessage({type:'waiting',id:task.id,title:(task.provider==='codex'?'Codex':'Claude')+' needs your answer',question:task.ask.question});
    await save().catch(e=>console.error('Failed to save task',e));void startAnswered();}
}
// An answer given while another agent was busy starts as soon as that one ends.
async function startAnswered(){
  const task=active?null:state.tasks.filter(t=>t.status==='answered').sort((a,b)=>Date.parse(a.answeredAt)-Date.parse(b.answeredAt))[0];if(!task)return;
  try{await startTask(task);}catch(e){if(task.status==='answered'&&!active){task.status='waiting';append(task,'Could not continue: '+e.message+'\n');await save().catch(()=>{});}}
}
const staticRoutes={'/':['index.html','text/html; charset=utf-8'],'/app.js':['app.js','text/javascript; charset=utf-8'],'/style.css':['style.css','text/css; charset=utf-8'],'/live':['live.html','text/html; charset=utf-8'],'/live.css':['live.css','text/css; charset=utf-8'],'/office.js':['office.js','text/javascript; charset=utf-8'],'/toolbox':['toolbox.html','text/html; charset=utf-8'],'/toolbox.css':['toolbox.css','text/css; charset=utf-8'],'/toolbox.js':['toolbox.js','text/javascript; charset=utf-8'],'/setup':['setup.html','text/html; charset=utf-8'],'/setup.css':['setup.css','text/css; charset=utf-8'],'/setup.js':['setup.js','text/javascript; charset=utf-8'],'/live.js':['live.js','text/javascript; charset=utf-8']};
const server=http.createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'");
  try{
    if(req.headers.host!==host+':'+port)throw error('Invalid host',403);
    if(req.headers.origin&&req.headers.origin!==origin)throw error('Invalid origin',403);
    if(!ready)throw error('BlockDevStudio is starting. Try again shortly.',503);
    const url=new URL(req.url,origin), route=url.pathname;
    if(req.method==='GET'&&staticRoutes[route]){const [name,mime]=staticRoutes[route];res.writeHead(200,{'Content-Type':mime,'Cache-Control':'no-store'});return res.end(await readFile(path.join(base,'public',name)));}
    if(req.method==='GET'&&route==='/api/bootstrap')return json(res,200,{token,state,active:active?.id||null});
    if(!route.startsWith('/api/')||req.headers['x-forge-token']!==token)throw error('Unauthorized',403);
    if(req.method==='GET'&&route==='/api/state')return json(res,200,{state,active:active?.id||null,activity:active?.activity||null,crew:active?[...active.crew.values()]:[]});
    if(req.method==='GET'&&route==='/api/limits')return json(res,200,await getLimits());
    if(req.method==='GET'&&route==='/api/presence')return json(res,200,presence.read());
    if(req.method==='GET'&&route==='/api/setup')return json(res,200,{agents:await getAgents(),desktop:!!desktop,terminal:process.platform==='win32'});
    if(req.method==='GET'&&route==='/api/projects/find')return json(res,200,await findProjects(state.projects.map(p=>p.path)));
    if(req.method==='POST'&&route==='/api/projects/pick')return json(res,200,{path:await pickFolder()});
    if(req.method==='POST'&&route==='/api/look'){
      const b=await body(req);state.look={...state.look,...(b.sky!==undefined?{sky:oneOf(b.sky,LOOKS.skies)}:{}),...(b.office!==undefined?{office:oneOf(b.office,LOOKS.styles)}:{})};await save();return json(res,200,state.look);
    }
    const connect=req.method==='POST'&&route.match(/^\/api\/agents\/(\w+)\/(install|signin)$/);
    if(connect){const b=await body(req);if(b.confirm!==true)throw error('Confirm first.');if(!openTerminal(connect[1],connect[2]))throw error('That step cannot be started here. Use the official instructions.');return json(res,200,{ok:true});}
    const change=req.method==='POST'&&route.match(/^\/api\/projects\/([\w-]+)\/(update|move|remove)$/);
    if(change){
      const b=await body(req),i=state.projects.findIndex(p=>p.id===change[1]),p=state.projects[i];if(!p)throw error('Project not found',404);
      if(change[2]==='update'){const next={...(b.name!==undefined?{name:textField(b.name,120)}:{}),...(b.style!==undefined?{style:oneOf(b.style,LOOKS.styles)}:{}),...(b.layout!==undefined?{layout:oneOf(b.layout,LOOKS.layouts)}:{})};Object.assign(p,next);}
      if(change[2]==='move'){const to=i+(b.by===-1?-1:1);if(to>=0&&to<state.projects.length){state.projects.splice(i,1);state.projects.splice(to,0,p);}}
      if(change[2]==='remove'){
        if(state.tasks.some(t=>t.projectId===p.id&&['queued','running','cancelling','waiting','answered'].includes(t.status)))throw error('This project still has open tasks. Finish or delete them first.',409);
        state.projects.splice(i,1); // The folder and finished tasks stay.
      }
      await save();return json(res,200,{ok:true});
    }
    if(req.method==='GET'&&route==='/api/toolbox')return json(res,200,await getToolbox());
    if(req.method==='GET'&&route==='/api/providers')return json(res,200,await detect());
    if(req.method==='GET'&&route==='/api/project-status'){const p=state.projects.find(p=>p.id===url.searchParams.get('id'));if(!p)throw error('Project not found',404);return json(res,200,await gitInfo(p.path));}
    if(req.method==='POST'&&route==='/api/projects'){
      const b=await body(req), name=textField(b.name,120), raw=textField(b.path,2000);
      if(!path.isAbsolute(raw))throw error('Use an absolute directory path.');
      let dir;try{dir=await realpath(raw);if(!(await stat(dir)).isDirectory())throw Error();}catch{throw error('Directory not found on this computer.');}
      if(state.projects.some(p=>p.path===dir))throw error('Project already registered',409);
      const p={id:randomUUID(),name,path:dir,createdAt:now()};state.projects.push(p);await save();return json(res,201,p);
    }
    if(req.method==='POST'&&route==='/api/tasks'){
      const b=await body(req);if(!['codex','claude','ollama'].includes(b.provider))throw error('Provider is not enabled.');
      if(['codex','claude'].includes(b.provider)&&!state.projects.some(p=>p.id===b.projectId))throw error('Select a project.');
      const task={id:randomUUID(),title:textField(b.title,120),prompt:textField(b.prompt,24000),projectId:b.projectId||null,provider:b.provider,model:b.provider==='ollama'?textField(b.model,200):null,status:'queued',createdAt:now(),log:'',answer:''};
      state.tasks.unshift(task);await save();return json(res,201,task);
    }
    if(req.method==='POST'&&/^\/api\/tasks\/[^/]+\/(run|cancel|delete|answer|retry|dismiss)$/.test(route)){
      const [, , , id, action]=route.split('/'),task=state.tasks.find(t=>t.id===id);if(!task)throw error('Task not found',404);
      if(action==='run'){const b=await body(req);if(b.confirm!==true)throw error('Confirm execution first.');if(task.status!=='queued')throw error('Only queued tasks can run',409);await startTask(task);}
      if(action==='answer'){
        const text=textField((await body(req)).text,8000);if(task.status!=='waiting'||!task.ask)throw error('This agent is not waiting for an answer',409);
        task.reply=text;task.answeredAt=now();task.status='answered';
        if(active)await save();else try{await startTask(task);}catch(e){if(task.status==='answered'&&!active)task.status='waiting';if(task.status!=='answered')throw e;}
      }
      if(action==='retry'){const b=await body(req);if(b.confirm!==true)throw error('Confirm execution first.');if(task.status!=='failed')throw error('Only failed tasks can be tried again',409);await startTask(task);}
      if(action==='dismiss'){if(task.status!=='failed')throw error('Only failed tasks can be dismissed',409);task.dismissed=true;await save();}
      if(action==='cancel'){
        if(['waiting','answered'].includes(task.status)){task.status='cancelled';task.finishedAt=now();await save();}
        else{if(active?.id!==id)throw error('Task is not running',409);task.status='cancelling';active.controller.abort();await save();}
      }
      if(action==='delete'){if(active?.id===id)throw error('Cancel the active task first.',409);state.tasks=state.tasks.filter(t=>t.id!==id);await save();}
      return json(res,200,{ok:true});
    }
    throw error('Not found',404);
  }catch(e){json(res,e.status||500,{error:e.status?e.message:'Internal error: '+e.message});}
});
server.on('error',e=>{
  if(e.code==='EADDRINUSE')console.error('Port '+port+' is already in use. If BlockDevStudio is open, use '+origin+' instead. Otherwise close the application using that port or set FORGE_PORT to a free port.');
  else console.error('Server error:',e.message);
  process.exitCode=1;
  if(server.listening)server.close();
});
server.listen(port,host,async()=>{
  try {await initialize();ready=true;}
  catch(e){console.error('BlockDevStudio could not start: '+e.message);process.exitCode=1;server.close();return;}
  desktop?.postMessage({type:'ready'});
  console.log('BlockDevStudio: '+origin+'\nKeep this terminal open. Press Ctrl+C to stop.');
  if(process.platform==='win32'&&process.argv.includes('--open')){const browser=spawn('explorer.exe',[origin],{detached:true,stdio:'ignore',windowsHide:true});browser.on('error',()=>{});browser.unref();}
});
function shutdown(){active?.controller.abort();presence.stop();server.close(()=>process.exit(0));setTimeout(()=>process.exit(0),2500).unref();}
for(const sig of ['SIGINT','SIGTERM','SIGHUP'])process.on(sig,shutdown);
desktop?.on('message',e=>{if(e.data==='stop')shutdown();if(e.data?.type==='picked')picking?.(typeof e.data.path==='string'?e.data.path:'');});
