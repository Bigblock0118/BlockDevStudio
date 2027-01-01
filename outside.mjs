import {open,readFile,readdir,stat} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// Agents that work outside BlockDevStudio, seen from the session files that Claude Code,
// Codex, Copilot, Gemini, Grok Build and Cursor write on this computer. Files are only read. What leaves this module is the program,
// folder, branch, time and kind of step, and the name of a file it opens. Never words or commands.
const MIN=60e3,TAIL=256*1024,HEAD=64*1024,MOST=20,ID=/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/i;
export const WORKING=10*MIN,IDLE=60*MIN,DONE=15*MIN; // Quiet this long: no longer counted as working, and no longer shown.
const isObj=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
const base=p=>typeof p==='string'?p.split(/[\\/]/).pop().slice(0,80):'';
const PR=/\bgit\s+push\b|\bgh\s+pr\s+create\b/;

async function part(file,size,from,length){
  const h=await open(file,'r');try{const b=Buffer.alloc(Math.min(length,size)),{bytesRead}=await h.read(b,0,b.length,from);return b.toString('utf8',0,bytesRead);}finally{await h.close();}
}
const rows=text=>{const out=[];for(const l of text.split('\n')){if(!l)continue;try{const v=JSON.parse(l);if(isObj(v))out.push(v);}catch{}}return out;}; // A cut first or last line is skipped.

function claudeStep(tool){
  const n=String(tool.name||''),i=isObj(tool.input)?tool.input:{};
  if(n==='AskUserQuestion'||n==='ExitPlanMode')return {kind:'ask'};
  if(['Edit','Write','MultiEdit','NotebookEdit'].includes(n))return {kind:'write',detail:base(i.file_path||i.notebook_path)};
  if(['Bash','PowerShell'].includes(n))return {kind:PR.test(String(i.command||''))?'pr':'run'};
  if(n==='Task'||n==='Agent')return {kind:'talk',detail:'to its subagents'};
  if(['Read','Grep','Glob','LS','WebFetch','WebSearch'].includes(n))return {kind:'read',detail:n==='Read'?base(i.file_path):''};
  return {kind:'think'};
}
// Reads backwards to the newest entry that says what the agent is doing.
export function claudeState(list){
  let cwd='',branch='',step=null;
  for(const v of [...list].reverse()){
    if(!cwd&&typeof v.cwd==='string')cwd=v.cwd;if(!branch&&typeof v.gitBranch==='string')branch=v.gitBranch;
    if(!step&&!v.isMeta){
      const c=v.message?.content,blocks=Array.isArray(c)?c:[];
      if(v.type==='assistant'){const tool=blocks.filter(b=>b?.type==='tool_use').pop();step=tool?claudeStep(tool):['end_turn','stop_sequence'].includes(v.message?.stop_reason)?{kind:'end'}:{kind:'think'};}
      else if(v.type==='user')step=JSON.stringify(c||'').includes('[Request interrupted by user')?{kind:'end'}:{kind:'think'};
      else if(v.type==='system'&&v.subtype==='turn_duration')step={kind:'end'};
    }
    if(cwd&&branch&&step)break;
  }
  return {cwd,branch,step};
}
export function codexState(list){
  let cwd='',step=null;
  for(const v of [...list].reverse()){
    const p=isObj(v.payload)?v.payload:{};
    if(!cwd&&v.type==='turn_context'&&typeof p.cwd==='string')cwd=p.cwd;
    if(!step&&v.type==='event_msg'){
      if(['task_complete','turn_complete','turn_aborted'].includes(p.type))step={kind:'end'};
      else if(['task_started','turn_started','user_message','agent_reasoning'].includes(p.type))step={kind:'think'};
    }
    if(!step&&v.type==='response_item'){
      if(['function_call','custom_tool_call','local_shell_call'].includes(p.type)){
        const n=String(p.name||''),said=String(p.arguments||p.input||'');
        step=n==='request_user_input'?{kind:'ask'}:n==='apply_patch'||/apply_patch/.test(said)?{kind:'write'}:/spawn_agent|send_input|wait_agent|send_message/.test(n)?{kind:'talk',detail:'to its subagents'}:n==='view_image'?{kind:'read'}:/exec|shell|write_stdin/.test(n)||p.type==='local_shell_call'?{kind:PR.test(said)?'pr':'run'}:{kind:'think'};
      }else if(p.type==='web_search_call')step={kind:'read'};
      else if(/_output$|^reasoning$|^message$/.test(p.type||''))step={kind:'think'};
    }
    if(cwd&&step)break;
  }
  return {cwd,step};
}

export function copilotState(list){
  let step=null;
  for(const v of [...list].reverse()){
    const d=isObj(v.data)?v.data:{};
    if(['assistant.turn_end','session.task_complete','session.shutdown','abort'].includes(v.type))step={kind:'end'};
    else if(v.type==='tool.execution_start'){const n=String(d.toolName||'');step=/ask_user/.test(n)?{kind:'ask'}:/edit|create|write|patch/.test(n)?{kind:'write'}:/shell|bash|exec/.test(n)?{kind:PR.test(JSON.stringify(d.arguments||''))?'pr':'run'}:/task|agent/.test(n)?{kind:'talk',detail:'to its subagents'}:/view|read|grep|glob|search|fetch/.test(n)?{kind:'read'}:{kind:'think'};}
    else if(['assistant.turn_start','tool.execution_complete','user.message','assistant.message'].includes(v.type))step={kind:'think'};
    if(step)break;
  }
  return {cwd:'',step};
}
// Cursor, and Grok Build since version 2, write one line per message, with no time in it and often nothing at the end of a turn.
// So words without a tool only count as the end once it has been silent for a moment (`pause`).
const isAsk=n=>/^(ask_?(user_?)?question|ask_?user|create_?plan|exit_?plan_?mode)$/i.test(n);
export function cursorState(list){
  let step=null;
  for(const v of [...list].reverse()){
    const c=v.message?.content,tool=Array.isArray(c)?c.filter(b=>b?.type==='tool_use').pop():null;
    if(v.type==='turn_ended')step={kind:'end'};
    else if(v.role==='user')step={kind:'think'};
    else if(v.role==='assistant'&&!tool)step={kind:'end',pause:MIN};
    else if(v.role==='assistant'){
      const n=String(tool.name||''),i=isObj(tool.input)?tool.input:{},file=base(i.path||i.file_path||i.target_file||i.target_notebook);
      step=isAsk(n)?{kind:'ask'}:/^(shell|bash|execute|run_terminal)/i.test(n)?{kind:PR.test(String(i.command||''))?'pr':'run'}:/^(task|agent)$|subagent/i.test(n)?{kind:'talk',detail:'to its subagents'}:/^(todo|update_?todo)/i.test(n)?{kind:'think'}:/write|edit|replace|patch|delete/i.test(n)?{kind:'write',detail:file}:/read|grep|glob|search|fetch|^(ls|rg)$|list/i.test(n)?{kind:'read',detail:/^read(_?file)?$/i.test(n)?file:''}:{kind:'think'};
    }
    if(step)break;
  }
  return {cwd:'',step};
}
// Grok Build before version 2 writes the updates it also sends to editors.
export function grokState(list){
  let step=null;
  for(const v of [...list].reverse()){
    const u=isObj(v.params?.update)?v.params.update:{},k=u.sessionUpdate;
    if(k==='turn_completed')step={kind:'end'};
    else if(k==='tool_call'||k==='tool_call_update'&&u.kind&&!['completed','failed'].includes(u.status)){
      const file=base(Array.isArray(u.locations)?u.locations[0]?.path:''),kind=String(u.kind||'');
      step=isAsk(String(u.title||''))?{kind:'ask'}:['edit','delete','move'].includes(kind)?{kind:'write',detail:file}:kind==='execute'?{kind:PR.test(JSON.stringify(u.rawInput||''))?'pr':'run'}:['read','search','fetch'].includes(kind)?{kind:'read',detail:kind==='read'?file:''}:{kind:'think'};
    }else if(['user_message_chunk','agent_message_chunk','agent_thought_chunk'].includes(k)||k==='tool_call_update'&&['completed','failed'].includes(u.status))step={kind:'think'};
    if(step)break;
  }
  return {cwd:'',step};
}
// Antigravity, which runs Gemini, may wrap each tool value in quotes of its own.
const plain=v=>{if(typeof v!=='string')return v;try{return JSON.parse(v);}catch{return v;}};
function geminiStep(tool){
  const n=String(tool.name||''),a=isObj(tool.args)?tool.args:{},file=()=>base(plain(a.TargetFile||a.AbsolutePath||a.Path));
  if(isAsk(n)||n==='notify_user'&&plain(a.BlockedOnUser)===true)return {kind:'ask'};
  if(/subagent/.test(n))return {kind:'talk',detail:'to its subagents'};
  if(/command/.test(n))return {kind:PR.test(String(plain(a.CommandLine)||''))?'pr':'run'};
  if(/write|replace|edit/.test(n))return {kind:'write',detail:file()};
  if(/view|read|list|grep|find|search/.test(n))return {kind:'read',detail:/^(view|read)_file$/.test(n)?file():''};
  return {kind:'think'};
}
export function geminiState(list){
  let cwd='',step=null;
  for(const v of [...list].reverse()){
    const tools=Array.isArray(v.tool_calls)?v.tool_calls.filter(isObj):[];
    if(!cwd)for(const t of tools){const d=plain(t.args?.Cwd);if(typeof d==='string'&&path.isAbsolute(d))cwd=d;}
    if(!step){
      if(v.type==='USER_INPUT')step={kind:'think'};
      else if(v.type==='ERROR_MESSAGE')step={kind:'end',pause:MIN};
      else if(v.type==='PLANNER_RESPONSE')step=tools.length?geminiStep(tools.at(-1)):v.content&&v.status!=='RUNNING'?{kind:'end'}:{kind:'think'};
      // A tool's result. Notes the program adds for itself say nothing, and a command that still runs is found at its call.
      else if(v.source==='MODEL'&&v.status!=='RUNNING')step={kind:'think'};
    }
    if(cwd&&step)break;
  }
  return {cwd,step};
}
const reads={claude:claudeState,codex:codexState,copilot:copilotState,cursor:cursorState,grok:cursorState,grokOld:grokState,gemini:geminiState};
const heads=new Map(),states=new Map(); // Files that did not change are not read again.
async function codexHead(f){
  if(heads.has(f.file))return heads.get(f.file);
  let v={};try{const text=await part(f.file,f.size,0,1024*1024),line=text.slice(0,text.indexOf('\n'));v=JSON.parse(line);}catch{}
  const p=isObj(v.payload)?v.payload:{},spawn=isObj(p.source)?p.source.subagent?.thread_spawn:null;
  const r={cwd:typeof p.cwd==='string'?p.cwd:'',branch:typeof p.git?.branch==='string'?p.git.branch:'',helper:isObj(p.source),parent:typeof spawn?.parent_thread_id==='string'?spawn.parent_thread_id:'',name:typeof spawn?.agent_nickname==='string'?spawn.agent_nickname:'',exec:p.source==='exec',started:Date.parse(p.timestamp||v.timestamp)||null};
  if(v.type==='session_meta')heads.set(f.file,r);return r;
}
// Windows keeps an old date on a file for as long as a program holds it open and writes to it, as Codex does.
// So the time comes from the newest entry inside, read again only when the file grew.
const stamp=v=>typeof v.timestamp==='number'?v.timestamp*(v.timestamp<1e12?1000:1):Date.parse(v.timestamp||v.created_at)||0;
const stamps=new Map(),OLDEST=30*24*60*MIN;
async function lastWrite(file,s){
  const was=stamps.get(file);if(was?.size===s.size)return Math.max(was.at,s.mtimeMs);let at=0;
  for(const n of [HEAD,HEAD*16]){for(const v of rows(await part(file,s.size,Math.max(0,s.size-n),n)).reverse()){at=stamp(v);if(at)break;}if(at||n>=s.size)break;}
  at=Math.min(at,Date.now());stamps.set(file,{size:s.size,at});return Math.max(at,s.mtimeMs);
}
// Where a file holds no times, one that changed since the last look was written to just now, whatever its date says.
const sizes=new Map();
function changed(file,s){const was=sizes.get(file),at=was&&was.size!==s.size?Date.now():was?.at||0;sizes.set(file,{size:s.size,at});return Math.max(at,s.mtimeMs);}
const look=async(out,file,since,more)=>{try{const s=await stat(file),held=!more.bare&&more.provider!=='claude'&&s.mtimeMs>since-OLDEST;if(!s.size||s.mtimeMs<since&&!held&&!more.bare)return;const at=held?await lastWrite(file,s):more.bare?changed(file,s):s.mtimeMs;if(at>=since)out.push({file,size:s.size,at,began:s.birthtimeMs||null,...more});}catch{}};
async function recent(home,since){
  const out=[],root=path.join(home,'.claude','projects');
  for(const d of await readdir(root,{withFileTypes:true}).catch(()=>[]))if(d.isDirectory()){
    const dir=path.join(root,d.name),list=await readdir(dir).catch(()=>[]);
    await Promise.all(list.filter(f=>ID.test(f)).map(f=>look(out,path.join(dir,f),since,{provider:'claude',id:ID.exec(f)[1]})));
  }
  const walk=async(dir,deep)=>{const list=await readdir(dir,{withFileTypes:true}).catch(()=>[]);await Promise.all(list.map(e=>e.isDirectory()?deep<3&&walk(path.join(dir,e.name),deep+1):ID.test(e.name)&&look(out,path.join(dir,e.name),since,{provider:'codex',id:ID.exec(e.name)[1]})));};
  await walk(path.join(home,'.codex','sessions'),0);
  await others(home,since,out);return out.sort((a,b)=>b.at-a.at);
}
// The sessions of the agents that keep one folder for each: Copilot, Cursor, Grok Build and Gemini.
async function others(home,since,out){
  const pilot=path.join(home,'.copilot','session-state');
  await Promise.all((await readdir(pilot).catch(()=>[])).filter(n=>ID.test(n+'.jsonl')).map(n=>look(out,path.join(pilot,n,'events.jsonl'),since,{provider:'copilot',id:n})));
  const dirs=async d=>(await readdir(d,{withFileTypes:true}).catch(()=>[])).filter(e=>e.isDirectory()).map(e=>e.name),named=n=>/^[\w-]{8,80}$/.test(n);
  // bare: its lines hold no time, so the date of the file is all there is.
  for(const [provider,top] of [['cursor',path.join(home,'.cursor','projects')],['grok',path.join(home,'.grok','agent-host','projects')]])for(const project of await dirs(top)){
    const at=path.join(top,project,'agent-transcripts'),open=provider==='grok'?path.join(home,'.grok','active_sessions.json'):'';
    await Promise.all((await dirs(at)).filter(named).map(n=>look(out,path.join(at,n,n+'.jsonl'),since,{provider,id:n,bare:true,project:path.join(top,project),open})));
  }
  const old=path.join(home,'.grok','sessions');
  for(const group of await dirs(old))await Promise.all((await dirs(path.join(old,group))).filter(named).map(n=>look(out,path.join(old,group,n,'updates.jsonl'),since,{provider:'grok',form:'grokOld',id:n})));
  for(const app of ['antigravity-cli','antigravity']){
    const top=path.join(home,'.gemini',app);
    await Promise.all((await dirs(path.join(top,'brain'))).filter(named).map(async n=>{const logs=path.join(top,'brain',n,'.system_generated','logs'),mine=[];for(const f of ['transcript.jsonl','transcript_full.jsonl'])if(!mine.length)await look(mine,path.join(logs,f),since,{provider:'gemini',id:n,top});out.push(...mine);}));
  }
}
export async function otherSessions(home){const out=[];await others(home,0,out);return out;}
// The folder one of those sessions worked in, where it can be told.
export async function folderOf(f,projects=[]){
  const h=f.provider==='copilot'?await copilotHead(f):f.bare?await cursorHead(f,projects):f.form?await grokHead(f):await geminiHead(f);
  return h?.cwd||(f.provider==='gemini'?(await read(f)).cwd:'')||'';
}
// Cursor and Grok Build name a project's folder after its path, with every other sign turned into a dash.
// Different paths can get the same name, so every folder on the disk that fits is looked up, and one of your projects goes first.
const dashed=p=>p.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
const places=new Map();
async function walk(dir,rest,hits,deep=0){
  if(deep>30||hits.length>=10)return;
  for(const e of await readdir(dir,{withFileTypes:true}).catch(()=>[]))if(e.isDirectory()||e.isSymbolicLink()){
    const n=dashed(e.name),at=path.join(dir,e.name);if(!n)continue;
    if(n===rest)hits.push(at);else if(rest.startsWith(n+'-'))await walk(at,rest.slice(n.length+1),hits,deep+1);
  }
}
async function cursorHead(f,projects){
  if(f.open)try{const v=JSON.parse(await readFile(f.open,'utf8')),cwd=(Array.isArray(v)?v:Object.values(v)).find(o=>o?.session_id===f.id)?.cwd;if(typeof cwd==='string'&&path.isAbsolute(cwd))return {cwd};}catch{} // Grok Build lists its open sessions with their folder.
  const name=dashed(path.basename(f.project)),fits=p=>typeof p==='string'&&path.isAbsolute(p)&&dashed(p)===name;let was=places.get(f.project);
  if(!was||Date.now()-was.at>5*MIN){
    let hits=[];try{const p=JSON.parse(await readFile(path.join(f.project,'.workspace-trusted'),'utf8')).workspacePath;if(fits(p))hits=[p];}catch{}
    if(!hits.length){const drive=process.platform==='win32'?/^([a-z])-(.+)$/.exec(name):null;if(drive)await walk(drive[1].toUpperCase()+':\\',drive[2],hits);else if(process.platform!=='win32')await walk('/',name,hits);}
    was={at:Date.now(),hits};places.set(f.project,was);
  }
  return {cwd:projects.find(p=>was.hits.some(h=>same(h)===same(p.path)))?.path||was.hits[0]||''};
}
async function grokHead(f){
  const dir=path.dirname(f.file),group=path.dirname(dir);let cwd='';
  try{const i=JSON.parse(await readFile(path.join(dir,'summary.json'),'utf8')).info;cwd=[i?.cwd,i?.working_directory].find(p=>typeof p==='string')||'';}catch{}
  if(!cwd)cwd=(await readFile(path.join(group,'.cwd'),'utf8').catch(()=>'')).trim();
  if(!cwd)try{cwd=decodeURIComponent(path.basename(group));}catch{}
  return {cwd:path.isAbsolute(cwd)?cwd:''};
}
// Antigravity lists each message you sent with the folder it was for, but the first one often without its conversation.
// That one is matched by time, and only when a single folder fits. Only ids, times and folders are kept.
const asked=new Map(),births=new Map(),NEAR=10e3;
async function geminiHead(f){
  const file=path.join(f.top,'history.jsonl'),s=await stat(file).catch(()=>null);if(!s)return {cwd:''};let was=asked.get(file);
  if(!was||was.size!==s.size||was.mtime!==s.mtimeMs){
    was={size:s.size,mtime:s.mtimeMs,of:new Map(),loose:[]};
    try{for(const v of rows(await part(file,s.size,Math.max(0,s.size-TAIL*32),TAIL*32)))if(typeof v.workspace==='string'&&path.isAbsolute(v.workspace)){if(typeof v.conversationId==='string')was.of.set(v.conversationId,v.workspace);else if(!v.type)was.loose.push({at:stamp(v),cwd:v.workspace});}}catch{}
    asked.set(file,was);
  }
  if(was.of.has(f.id))return {cwd:was.of.get(f.id)};
  if(!births.has(f.file))births.set(f.file,stamp(rows(await part(f.file,f.size,0,HEAD).catch(()=>'')).find(v=>v.created_at)||{}));
  const born=births.get(f.file),near=new Set(was.loose.filter(l=>born&&Math.abs(l.at-born)<NEAR).map(l=>l.cwd));
  return {cwd:near.size===1?[...near][0]:''};
}
async function copilotHead(f){
  const text=await readFile(path.join(path.dirname(f.file),'workspace.yaml'),'utf8').catch(()=>''),of=k=>{const v=new RegExp('^'+k+':[ \\t]*(.*)$','m').exec(text)?.[1].trim()||'';if(v.startsWith('"'))try{return JSON.parse(v);}catch{}return v.replace(/^'(.*)'$/,'$1');};
  return {cwd:of('cwd').replace(/^\\\\\?\\(?!UNC\\)/,''),branch:of('branch')};
}
async function helpers(f,since){
  const claude=f.provider==='claude',dir=path.join(claude?f.file.slice(0,-6):path.dirname(f.file),'subagents'),out=[];
  await Promise.all((await readdir(dir).catch(()=>[])).filter(n=>(claude?/^agent-[\w-]+\.jsonl$/:/^[\w-]+\.jsonl$/).test(n)).slice(-200).map(n=>look(out,path.join(dir,n),since,{provider:f.provider,bare:f.bare,id:n.slice(claude?6:0,-6)})));
  return out.sort((a,b)=>b.at-a.at).slice(0,6);
}
async function read(f){
  const was=states.get(f.file);if(was&&was.at===f.at&&was.size===f.size)return was.result;
  let result={cwd:'',branch:'',step:null};
  try{
    // One long entry can fill the end of a file, so look further back once.
    for(const n of [TAIL,TAIL*32]){result=reads[f.form||f.provider](rows(await part(f.file,f.size,Math.max(0,f.size-n),n)));if(result.step||n>=f.size)break;}
    if(!result.cwd&&f.provider==='claude')result.cwd=claudeState(rows(await part(f.file,f.size,0,HEAD))).cwd;
  }catch{}
  states.set(f.file,{at:f.at,size:f.size,result});return result;
}

// Which project a folder belongs to: inside it, a worktree of it, or another copy of the same repository.
const same=p=>{const n=path.resolve(p).replace(/[\\/]+$/,'');return process.platform==='win32'?n.toLowerCase():n;};
const inside=(dir,root)=>{const a=same(dir),b=same(root);return a===b||a.startsWith(b+path.sep);};
const remote=url=>String(url||'').trim().replace(/^(\w+:\/\/)?([^@/]*@)?/,'').replace(':','/').replace(/\.git$|\/$/g,'').toLowerCase();
const repos=new Map();
export async function repoOf(dir){
  if(!dir||!path.isAbsolute(dir))return null;const key=same(dir),was=repos.get(key);if(was&&Date.now()-was.at<5*MIN)return was.repo;
  let repo=null,at=path.resolve(dir);
  for(let i=0;i<30&&!repo;i++){
    const dot=path.join(at,'.git');
    try{
      const s=await stat(dot);let git=dot,head=dot;
      if(s.isFile()){git=path.resolve(at,/^gitdir:\s*(.+)$/m.exec(await readFile(dot,'utf8'))[1].trim());head=git;const common=await readFile(path.join(git,'commondir'),'utf8').catch(()=>'');if(common)git=path.resolve(git,common.trim());}
      const config=await readFile(path.join(git,'config'),'utf8').catch(()=>''),url=/\[remote "origin"\][^[]*?\n\s*url\s*=\s*(.+)/.exec(config)?.[1];
      repo={git:same(git),remote:url?remote(url):'',head};
    }catch{const up=path.dirname(at);if(up===at)break;at=up;}
  }
  repos.set(key,{at:Date.now(),repo});return repo;
}
// The branch a folder is on now, for programs that do not write it down.
async function branchOf(cwd){const repo=await repoOf(cwd);return repo?/^ref: refs\/heads\/(.+)$/m.exec(await readFile(path.join(repo.head,'HEAD'),'utf8').catch(()=>''))?.[1].trim()||'':'';}
export async function projectFor(cwd,projects){
  if(!cwd)return null;
  const hit=projects.filter(p=>inside(cwd,p.path)).sort((a,b)=>b.path.length-a.path.length)[0];if(hit)return {id:hit.id,copy:false};
  const repo=await repoOf(cwd);
  if(repo)for(const p of projects){const r=await repoOf(p.path);if(r&&(r.git===repo.git||r.remote&&r.remote===repo.remote))return {id:p.id,copy:true};}
  // Last, a folder named after the project, such as a worktree of "My Game vault".
  // Programs keep their own data under AppData, so a name in there says nothing. Temporary folders are left in: agents keep copies of projects there.
  if(/[\\/]AppData[\\/](?!Local[\\/]Temp[\\/])/i.test(cwd))return null;const names=cwd.split(/[\\/]/).map(s=>s.toLowerCase()),named=projects.filter(p=>p.name?.length>3&&names.some(n=>n===p.name.toLowerCase()||n.startsWith(p.name.toLowerCase()+' '))).sort((a,b)=>b.name.length-a.name.length)[0];
  return named?{id:named.id,copy:true}:null;
}

// skip(session) leaves out what BlockDevStudio started itself, which the page already shows.
export async function outsideAgents({home=os.homedir(),projects=[],skip=()=>false,now=Date.now()}={}){
  const all=await recent(home,now-IDLE),mains=[],kids=[];
  for(const f of all.slice(0,150)){
    const h=f.provider==='codex'?await codexHead(f):f.provider==='copilot'?await copilotHead(f):f.bare?await cursorHead(f,projects):f.form?await grokHead(f):f.provider==='gemini'?await geminiHead(f):null;if(h?.helper){if(h.parent)kids.push({f,h});continue;}
    const r={...await read(f)},cwd=f.provider==='gemini'?h.cwd||r.cwd:r.cwd||h?.cwd||'';if(!r.step||!cwd||skip({provider:f.provider,id:f.id,cwd,exec:!!h?.exec,started:h?.started}))continue;
    mains.push({f,h,r,cwd});if(mains.length>=MOST)break;
  }
  const out=[];
  for(const {f,h,r,cwd} of mains){
    // Copilot ends several turns within one task, and Cursor and Grok Build often do not say whether more follows.
    if(r.step.kind==='end'&&now-f.at<(f.provider==='copilot'?20e3:r.step.pause||0))r.step={kind:'think'};
    const quiet=now-f.at>WORKING,status=r.step.kind==='ask'?'waiting':r.step.kind==='end'?'idle':quiet?'quiet':'running',place=await projectFor(cwd,projects),crew=[];
    if(status==='idle'&&now-f.at>DONE)continue; // Finished a while ago: it left the building.
    if(status==='running'){
      for(const k of f.provider==='claude'||f.bare?(await helpers(f,now-2*MIN)).map(k=>({f:k,name:'Subagent'})):kids.filter(k=>k.h.parent===f.id&&now-k.f.at<2*MIN).slice(0,6).map(k=>({f:k.f,name:k.h.name||'Subagent'}))){
        const s=(await read(k.f)).step;if(s)crew.push({id:k.f.id,name:k.name,kind:s.kind==='end'||s.kind==='ask'?'talk':s.kind,detail:s.detail||'',state:s.kind==='end'?'reporting':'working'});
      }
    }
    out.push({id:f.provider+'-'+f.id,provider:f.provider,projectId:place?.id||null,copy:!!place?.copy,folder:cwd,branch:(r.branch||h?.branch||(['cursor','grok','gemini'].includes(f.provider)?await branchOf(cwd):'')).replace(/^HEAD$/,'').slice(0,120),status,kind:['ask','end'].includes(r.step.kind)?'think':r.step.kind,detail:r.step.detail||'',at:new Date(f.at).toISOString(),crew});
  }
  for(const m of [heads,states,places,births])if(m.size>500)m.clear();for(const m of [stamps,sizes])if(m.size>5000)m.clear();
  return out;
}
