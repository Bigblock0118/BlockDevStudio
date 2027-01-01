import {findLocal,isLocal,localModels,PACKAGES} from './locals.mjs';
import {graphifyStates,graphifySteps} from './graphify.mjs';
import {execFile,spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {readFile,readdir,stat} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {findMeshy,MESHY_VERSION} from './meshy.mjs';
import {paidRoute} from './reviewers.mjs';
import {hasAlternateRoute,subscriptionStatus} from './claude.mjs';
import {findCommand,findProviderExecutable,getModels,nativeExecutable,providers,resolveCodexLaunch} from './providers.mjs';

export const MAX_TOGETHER=12;
export const savedTogether=n=>Number.isInteger(n)?Math.min(MAX_TOGETHER,Math.max(1,n)):3;
export function checkTogether(n){
  if(!Number.isInteger(n)||n<1||n>MAX_TOGETHER)throw Object.assign(Error('Choose 1 to '+MAX_TOGETHER+' agents.'),{status:400});
  return n;
}

// ---- Finding projects: Git folders near the ones your agents already use.
const text=async f=>{try{return await readFile(f,'utf8');}catch{return '';}};
const norm=p=>{const v=path.resolve(p).replaceAll('\\','/');return /^[a-z]:/i.test(v)?v.toLowerCase():v;};
// Only owner/name leaves here: a remote address can hold a token.
export function remoteName(config){const url=config.match(/^\s*url\s*=\s*(\S+)/m)?.[1]||'';return url.match(/[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/)?.[1]||'';}
// Game projects that are not in Git yet: Godot, Unity and GameMaker.
const isGame=dir=>existsSync(path.join(dir,'project.godot'))||existsSync(path.join(dir,'ProjectSettings','ProjectVersion.txt'))||existsSync(path.join(dir,path.basename(dir)+'.uproject'))||existsSync(path.join(dir,path.basename(dir)+'.yyp'));
export async function findProjects(registered,{home=os.homedir(),max=4000}={}){
  const known=new Set();
  try{for(const p of Object.keys(JSON.parse(await text(path.join(home,'.claude.json'))).projects||{}))known.add(p);}catch{}
  for(const m of (await text(path.join(home,'.codex','config.toml'))).matchAll(/^\s*\[projects\.(?:"((?:[^"\\]|\\.)+)"|'([^']+)')\]/gm))known.add(m[2]||m[1].replaceAll('\\\\','\\'));
  const spots=new Map(),add=p=>{if(path.isAbsolute(p)&&norm(p)!==norm(home)&&spots.size<max)spots.set(norm(p),path.resolve(p));};
  for(const p of [...registered,...known])add(p);
  const parents=new Map([...spots.values()].map(p=>path.dirname(p)).filter(p=>path.dirname(p)!==p&&norm(p)!==norm(home)).map(p=>[norm(p),p]));
  for(const d of ['Documents','Documents/GitHub','GitHub','source/repos','Desktop','Dev','Projects','repos'])parents.set(norm(path.join(home,d)),path.join(home,d));
  for(const dir of [...parents.values()].slice(0,40))try{for(const e of await readdir(dir,{withFileTypes:true}))if(e.isDirectory()&&!e.name.startsWith('.')&&e.name!=='node_modules')add(path.join(dir,e.name));}catch{}
  // Look two levels deeper in folders that are not projects themselves, such as one that holds several versions.
  let layer=[...spots.values()];const skip=/^(\.|node_modules$|dist$|build$|AppData$|Library$)/i,mine=new Set(registered.map(norm));
  for(let deep=0;deep<2;deep++){const next=[];for(const dir of layer)if(!mine.has(norm(dir))&&!existsSync(path.join(dir,'.git'))&&!isGame(dir))try{for(const e of await readdir(dir,{withFileTypes:true}))if(e.isDirectory()&&!skip.test(e.name)){const p=path.join(dir,e.name);if(!spots.has(norm(p))){add(p);if(spots.has(norm(p)))next.push(p);}}}catch{}layer=next;}
  const have=new Set(registered.map(norm)),out=[],queue=[...spots.values()];
  await Promise.all(Array.from({length:12},async()=>{while(queue.length){
    const dir=queue.shift(),git=path.join(dir,'.git');if(have.has(norm(dir)))continue;
    try{
      if(!existsSync(git)){if(isGame(dir))out.push({name:path.basename(dir),path:dir,remote:'',git:false,used:(await stat(dir)).mtimeMs});continue;}
      if(!(await stat(git)).isDirectory())continue; // Skip worktrees, which belong to another folder.
      const times=await Promise.all(['index','HEAD','logs/HEAD'].map(f=>stat(path.join(git,f)).then(s=>s.mtimeMs,()=>0)));
      out.push({name:path.basename(dir),path:dir,git:true,remote:remoteName(await text(path.join(git,'config'))),used:Math.max(...times)});
    }catch{}}}));
  // Several copies of one repository become one entry, newest first.
  const spare=p=>/(^|[\W_])(test|copy|backup|old|bak)([\W_]|\d*$)/i.test(p.name)||/[\\/]_?archived?[\\/]/i.test(p.path)?1:0; // Test copies and backups come after the real one.
  const groups=new Map();for(const p of out.sort((a,b)=>spare(a)-spare(b)||b.used-a.used)){const id=p.remote.toLowerCase()||norm(p.path),g=groups.get(id);if(g)g.copies.push({name:p.name,path:p.path,used:p.used});else groups.set(id,{...p,copies:[]});}
  // The same name twice gets its parent folder, so they can be told apart.
  const list=[...groups.values()],count=new Map();for(const p of list)count.set(p.name.toLowerCase(),(count.get(p.name.toLowerCase())||0)+1);
  return list.map(p=>count.get(p.name.toLowerCase())>1?{...p,name:p.name+' ('+path.basename(path.dirname(p.path))+')'}:p);
}

// ---- Connecting agents. Every command here is fixed; nothing comes from the page.
const installs={claude:['winget','install','--exact','--id','Anthropic.ClaudeCode'],copilot:['winget','install','--exact','--id','GitHub.Copilot'],codex:['npm.cmd','install','-g','@openai/codex'],
  // The official one-line installer, written without a pipe because cmd would read one as its own.
  grok:['powershell.exe','-NoProfile','-Command','iex','(irm','https://x.ai/cli/unified/install.ps1)']};
installs.meshy=['npm.cmd','install','-g','meshy-cli@'+MESHY_VERSION];
// Game tools with one-press install. Names from the winget catalog, looked up on 2026-12-30.
const programs={godot:'GodotEngine.GodotEngine',blender:'BlenderFoundation.Blender',blockbench:'JannisX11.Blockbench',krita:'KDE.Krita',pixelorama:'OramaInteractive.Pixelorama',audacity:'Audacity.Audacity',lmms:'LMMS.LMMS',ldtk:'deepnight.LDtk',tiled:'Tiled.Tiled',obs:'OBSProject.OBSStudio',obsidian:'Obsidian.Obsidian'};
export const canInstall=id=>Object.hasOwn(programs,id);
for(const [id,pkg] of Object.entries(PACKAGES))installs[id]=['npm.cmd','install','-g',pkg];
// Aider's own installer. It brings the Python it needs.
installs.aider=['powershell.exe','-NoProfile','-ExecutionPolicy','Bypass','-Command','iex','(irm','https://aider.chat/install.ps1)'];
const signIns={meshy:['auth','login'],claude:['auth','login'],codex:['login'],copilot:[],gemini:[],grok:['login']};
const run=(file,args)=>new Promise(resolve=>execFile(file,args,{timeout:12000,maxBuffer:64*1024,windowsHide:true,shell:false},(e,out='',err='')=>resolve({ok:!e,out,err})));
function launchOf(id){
  if(isLocal(id))return findLocal(id);
  if(id==='meshy'){const file=findMeshy();return file?{command:file,prefix:[]}:null;}
  if(id==='codex')return resolveCodexLaunch();
  const file=findProviderExecutable(providers.find(p=>p.id===id));return nativeExecutable(file)?{command:file,prefix:[]}:null;
}
// Account names, plans and raw output are read in memory and dropped.
export async function agentStates({env=process.env,exec=run,launch=launchOf,models=getModels,tools=localModels}={}){
  return Promise.all(providers.map(async p=>{
    const base={id:p.id,name:p.name,runs:p.runnable,canInstall:!!installs[p.id],docs:p.setup?.docs||(p.id==='ollama'?'https://ollama.com/download':'')};
    if(p.id==='ollama'){const list=await models().catch(()=>null);return {...base,state:!list?'missing':list.length?'ready':'empty',models:list?.map(m=>m.name)||[]};}
    if(p.local){const go=launch(p.id);if(!go)return {...base,local:true,state:'missing'};const list=await tools({list:models});return {...base,local:true,state:list.length?'ready':'empty',models:list.map(m=>m.id)};}
    const go=launch(p.id);if(!go)return {...base,state:'missing'};
    if(p.id==='grok'){
      if(paidRoute.grok(env))return {...base,state:'other'};
      const r=await exec(go.command,[...go.prefix,'models']),said=r.out+r.err;return {...base,state:/api[ _]key/i.test(said)?'other':r.ok&&/you are logged in/i.test(said)?'ready':'signin'};
    }
    if(!p.runnable)return {...base,state:'found'};
    if(p.id==='claude'){
      if(hasAlternateRoute(env))return {...base,state:'other'};
      let status;try{status=JSON.parse((await exec(go.command,[...go.prefix,'auth','status'])).out);}catch{return {...base,state:'signin'};}
      return {...base,state:subscriptionStatus(status)?'ready':status?.loggedIn?'other':'signin'};
    }
    if(paidRoute[p.id]?.(env))return {...base,state:'other'};
    if(p.id==='copilot')return {...base,state:'unchecked'}; // Its CLI has no command that only reports the sign-in.
    if(p.id==='gemini')return {...base,state:(await exec(go.command,[...go.prefix,'login','--status'])).ok?'ready':'signin'};
    const r=await exec(go.command,[...go.prefix,'login','status']),said=r.out+r.err;
    return {...base,state:!r.ok||/not logged in/i.test(said)?'signin':/chatgpt/i.test(said)?'ready':'other'};
  }));
}
const slow=(file,args)=>new Promise(resolve=>execFile(file,args,{cwd:os.homedir(),timeout:40000,maxBuffer:8e6,windowsHide:true,shell:false},(e,out='')=>resolve({ok:!e,out}))); // Claude tries every connector before it answers.
export const codeMap=(o={})=>graphifyStates(o.launch||launchOf,o.run||slow);
// Brings a cloud session of Claude Code to this PC, with Claude Code's own command, in the folder of its project.
export function cloudSession(link){const m=/^(?:https:\/\/claude\.ai\/code\/)?(session_[A-Za-z0-9]{10,60})\/?(?:[?#]\S*)?$/.exec(String(link||'').trim());return m?m[1]:null;}
export function openCloudSession(link,cwd,{launch=launchOf}={}){
  const id=cloudSession(link),go=id&&launch('claude');if(!go||process.platform!=='win32')return false;
  return inTerminal([go.command,...go.prefix,'--teleport',id],cwd);
}
// Opens a visible terminal, so the person sees and controls the install or sign-in.
export function terminalArgs(id,step,{launch=launchOf}={}){
  let command;
  if(step==='install'&&Object.hasOwn(installs,id))command=installs[id];
  const map=step.match(/^graphify-(add|login)$/)?.[1];if(map&&Object.hasOwn(graphifySteps,id)){const go=launch(id);if(go)command=[go.command,...go.prefix,...graphifySteps[id][map]];}
  if(step==='program'&&canInstall(id))command=['winget','install','--exact','--id',programs[id],'--source','winget'];
  if(step==='signin'&&Object.hasOwn(signIns,id)){const go=launch(id);if(go)command=[go.command,...go.prefix,...signIns[id]];}
  return command?inWindow(command):null;
}
export function inWindow(command){
  if(command.some(c=>/["&|<>^%!\r\n]/.test(c)))return null; // cmd would read these as instructions.
  // The title needs its space: start takes only a quoted first word as the window title.
  return ['/d','/c','start','BlockDevStudio setup','cmd.exe','/d','/k',...command];
}
export function openTerminal(id,step){
  if(process.platform!=='win32')return false;
  const args=terminalArgs(id,step);return !!args&&showWindow(args,os.homedir());
}
const inTerminal=(command,cwd)=>{const args=inWindow(command);return !!args&&showWindow(args,cwd);};
function showWindow(args,cwd){
  const cmd=path.join(process.env.SystemRoot||'C:\\Windows','System32','cmd.exe');if(!existsSync(cmd))return false;
  const child=spawn(cmd,args,{cwd,windowsHide:true,stdio:'ignore',shell:false,detached:true});child.on('error',()=>{});child.unref();return true;
}

// ---- The building's look.
// A design from an agent is only colors and repeating rectangles, so it can never run anything.
export function cleanDesign(kind,v){
  const hex=c=>typeof c==='string'&&/^#[0-9a-f]{6}$/i.test(c)?c.toLowerCase():null,name=typeof v?.name==='string'?v.name.replace(/\s+/g,' ').trim().slice(0,40):'',list=(a,min,max)=>{const l=Array.isArray(a)?a.map(hex):[];return l.length>=min&&l.length<=max&&!l.includes(null)?l:null;};if(!name)return null;
  if(kind==='sky'){const bands=list(v.bands,1,8);return bands?{name,bands,stars:v.stars===true}:null;}
  const walls=list(v.walls,3,3);if(!walls||!Array.isArray(v.marks||[]))return null;const int=(n,min,max,or)=>Number.isFinite(n)?Math.max(min,Math.min(max,Math.round(n))):or;
  const marks=(v.marks||[]).slice(0,40).map(m=>({x:int(m?.x,0,200,0),y:int(m?.y,0,60,0),w:int(m?.w,1,200,1),h:int(m?.h,1,60,1),color:hex(m?.color),stepX:int(m?.stepX,3,200,0),stepY:int(m?.stepY,3,60,0)}));return marks.some(m=>!m.color)?null:{name,walls,marks};
}
export const LOOKS=Object.freeze({styles:['classic','cabin','castle','space','arcade','garden','beach'],skies:['night','sunset','day','snow'],layouts:['work-top','files-top','work-top-flip','files-top-flip']});
// ---- Room labels. Only changed ones are saved. The page has the standard names.
export const ROOMS=Object.freeze({shared:['chat','vault','studio','model','art','sound','film','research','board','test','tools','pr','spare','wait'],project:['work','meeting','files','lounge']});
export function setLabel(labels,room,name,project=false){
  if(!(ROOMS.project.includes(room)||!project&&ROOMS.shared.includes(room))||typeof name!=='string')throw Object.assign(Error('That room label cannot be changed.'),{status:400});
  const next={...labels},text=name.replace(/[\s\p{Cc}]+/gu,' ').trim().slice(0,24).replace(/[\uD800-\uDBFF]$/,'').trim();if(text)next[room]=text;else delete next[room];return next;
}
// ---- Which rooms are on and where they stand. rows go from top to bottom with one or two rooms each. Without rows the building arranges itself.
// Shared rooms are kept as columns: {cols:[[[room, room?], ...], ...]}, where a project's room is room@project (ids are
// the projects there are). Older arrangements, and the ones in a project, are {rows:[[room, room?], ...]}.
export function setRooms(now,change,project=false,ids=[]){
  const known=project?[...ROOMS.project]:[...ROOMS.shared.filter(r=>!['spare','wait'].includes(r)),'office'],bad=text=>{throw Object.assign(Error(text||'That arrangement of rooms does not work.'),{status:400});},next={...now};
  if(change?.rows===undefined&&change?.off===undefined&&(project||change?.cols===undefined))bad();
  if(change.rows===null)delete next.rows;
  else if(change.rows!==undefined){
    const rows=change.rows;if(!Array.isArray(rows)||!rows.every(r=>Array.isArray(r)&&(r.length===1||r.length===2&&!r.includes('office'))))bad();
    const all=rows.flat();if(all.length!==known.length||!known.every(r=>all.includes(r)))bad();next.rows=rows;delete next.cols;
  }
  if(!project&&change.cols===null)delete next.cols;
  else if(!project&&change.cols!==undefined){
    const cols=change.cols,list=x=>Array.isArray(x)&&x.length>0;if(!list(cols)||cols.length>48||!cols.every(c=>list(c)&&c.every(r=>list(r)&&r.length<3&&r.every(t=>typeof t==='string'))))bad();
    const real=new Set([...known,...ids.flatMap(id=>ROOMS.project.map(r=>r+'@'+id))]),all=cols.flat(2);if(new Set(all).size!==all.length||!all.every(t=>real.has(t))||!all.includes('office'))bad();
    if(cols.flat().some(r=>r.length===2&&(r.includes('office')||r[0].split('@')[1]!==r[1].split('@')[1])))bad();next.cols=cols;delete next.rows;
  }
  if(change.off!==undefined){
    const off=change.off;if(!Array.isArray(off)||new Set(off).size!==off.length)bad();if(off.includes('office'))bad('Your office stays on, because agents wait there for your answers.');
    if(!off.every(r=>known.includes(r)||!project&&r==='spare'))bad();if(project&&off.length===known.length)bad('Keep at least one room on, so agents have a place to work.');if(off.length)next.off=off;else delete next.off;
  }
  return Object.keys(next).length?next:undefined;
}
// ---- Characters. The manager can be changed the most. Values are checked here because the page only suggests them.
const LOOKS_OF_PEOPLE={hair:['none','short','spiky','curly','long','bun','ponytail','mohawk'],beard:['none','stubble','moustache','goatee','full','long'],glasses:['none','square','round','shades'],hat:['none','cap','beanie','cowboy','crown','wizard','headset'],outfit:['tee','jacket','hoodie','flannel','suit','overalls'],item:['none','mug','plant','cat','trophy','pad']};
const STAFF_PARTS=['name','skin','hair','hairColor','beard','glasses','hat','color'];
export const CHARACTERS=Object.freeze({options:LOOKS_OF_PEOPLE,agentHats:['spark','visor','bow','goggles','ears','cap','horns'],
  parts:{manager:['name','skin','hair','hairColor','beard','beardColor','glasses','hat','outfit','color','accent','item','chair'],secretary:STAFF_PARTS,janitor:STAFF_PARTS}});
export function setCharacter(people,who,change){
  const next=structuredClone(people||{}),bad=()=>{throw Object.assign(Error('That character option does not exist.'),{status:400});},color=v=>/^#[0-9a-f]{6}$/i.test(v)?v.toLowerCase():bad();
  if(!change||typeof change!=='object')bad();
  if(Object.hasOwn(CHARACTERS.parts,who)){
    if(change.reset===true){delete next[who];return next;}const mine={...next[who]};
    for(const [k,v] of Object.entries(change)){if(!CHARACTERS.parts[who].includes(k)||typeof v!=='string')bad();if(k==='name'){const n=v.replace(/\s+/g,' ').trim().slice(0,24);if(n)mine.name=n;else delete mine.name;}else if(Object.hasOwn(LOOKS_OF_PEOPLE,k))mine[k]=LOOKS_OF_PEOPLE[k].includes(v)?v:bad();else mine[k]=color(v);}
    next[who]=mine;return next;
  }
  if(!providers.some(p=>p.id===who))bad();const agents={...next.agents};
  if(change.reset===true)delete agents[who];else{const mine={...agents[who]};for(const [k,v] of Object.entries(change)){if(k==='color')mine.color=color(v);else if(k==='hat'&&CHARACTERS.agentHats.includes(v))mine.hat=v;else bad();}agents[who]=mine;}
  next.agents=agents;return next;
}
