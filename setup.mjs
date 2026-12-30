import {execFile,spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {readFile,readdir,stat} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {hasAlternateRoute,subscriptionStatus} from './claude.mjs';
import {findCommand,findProviderExecutable,getModels,nativeExecutable,providers,resolveCodexLaunch} from './providers.mjs';

// ---- Finding projects: Git folders near the ones your agents already use.
const text=async f=>{try{return await readFile(f,'utf8');}catch{return '';}};
const norm=p=>{const v=path.resolve(p).replaceAll('\\','/');return /^[a-z]:/i.test(v)?v.toLowerCase():v;};
// Only owner/name leaves here: a remote address can hold a token.
export function remoteName(config){const url=config.match(/^\s*url\s*=\s*(\S+)/m)?.[1]||'';return url.match(/[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/)?.[1]||'';}
export async function findProjects(registered,{home=os.homedir(),max=600}={}){
  const known=new Set();
  try{for(const p of Object.keys(JSON.parse(await text(path.join(home,'.claude.json'))).projects||{}))known.add(p);}catch{}
  for(const m of (await text(path.join(home,'.codex','config.toml'))).matchAll(/^\s*\[projects\.(?:"((?:[^"\\]|\\.)+)"|'([^']+)')\]/gm))known.add(m[2]||m[1].replaceAll('\\\\','\\'));
  const spots=new Map(),add=p=>{if(path.isAbsolute(p)&&norm(p)!==norm(home)&&spots.size<max)spots.set(norm(p),path.resolve(p));};
  for(const p of [...registered,...known])add(p);
  const parents=new Map([...spots.values()].map(p=>path.dirname(p)).filter(p=>path.dirname(p)!==p&&norm(p)!==norm(home)).map(p=>[norm(p),p]));
  for(const d of ['Documents','Documents/GitHub','GitHub','source/repos','Desktop','Dev','Projects','repos'])parents.set(norm(path.join(home,d)),path.join(home,d));
  for(const dir of [...parents.values()].slice(0,40))try{for(const e of await readdir(dir,{withFileTypes:true}))if(e.isDirectory()&&!e.name.startsWith('.')&&e.name!=='node_modules')add(path.join(dir,e.name));}catch{}
  const have=new Set(registered.map(norm)),out=[],queue=[...spots.values()];
  await Promise.all(Array.from({length:12},async()=>{while(queue.length){
    const dir=queue.shift(),git=path.join(dir,'.git');if(have.has(norm(dir)))continue;
    try{
      if(!(await stat(git)).isDirectory())continue; // Skip worktrees, which belong to another folder.
      const times=await Promise.all(['index','HEAD','logs/HEAD'].map(f=>stat(path.join(git,f)).then(s=>s.mtimeMs,()=>0)));
      out.push({name:path.basename(dir),path:dir,remote:remoteName(await text(path.join(git,'config'))),used:Math.max(...times)});
    }catch{}}}));
  // Several copies of one repository become one entry, newest first.
  const groups=new Map();for(const p of out.sort((a,b)=>b.used-a.used)){const id=p.remote.toLowerCase()||norm(p.path),g=groups.get(id);if(g)g.copies.push({name:p.name,path:p.path,used:p.used});else groups.set(id,{...p,copies:[]});}
  return [...groups.values()];
}

// ---- Connecting agents. Every command here is fixed; nothing comes from the page.
const installs={claude:['winget','install','--exact','--id','Anthropic.ClaudeCode'],copilot:['winget','install','--exact','--id','GitHub.Copilot'],codex:['npm.cmd','install','-g','@openai/codex']};
const signIns={claude:['auth','login'],codex:['login'],copilot:[],gemini:[]};
const run=(file,args)=>new Promise(resolve=>execFile(file,args,{timeout:12000,maxBuffer:64*1024,windowsHide:true,shell:false},(e,out='',err='')=>resolve({ok:!e,out,err})));
function launchOf(id){
  if(id==='codex')return resolveCodexLaunch();
  const file=findProviderExecutable(providers.find(p=>p.id===id));return nativeExecutable(file)?{command:file,prefix:[]}:null;
}
// Account names, plans and raw output are read in memory and dropped.
export async function agentStates({env=process.env,exec=run,launch=launchOf,models=getModels}={}){
  return Promise.all(providers.map(async p=>{
    const base={id:p.id,name:p.name,runs:p.runnable,canInstall:!!installs[p.id],docs:p.setup?.docs||(p.id==='ollama'?'https://ollama.com/download':'')};
    if(p.id==='ollama'){const list=await models().catch(()=>null);return {...base,state:!list?'missing':list.length?'ready':'empty',models:list?.map(m=>m.name)||[]};}
    const go=launch(p.id);if(!go)return {...base,state:'missing'};
    if(!p.runnable)return {...base,state:'found'};
    if(p.id==='claude'){
      if(hasAlternateRoute(env))return {...base,state:'other'};
      let status;try{status=JSON.parse((await exec(go.command,[...go.prefix,'auth','status'])).out);}catch{return {...base,state:'signin'};}
      return {...base,state:subscriptionStatus(status)?'ready':status?.loggedIn?'other':'signin'};
    }
    const r=await exec(go.command,[...go.prefix,'login','status']),said=r.out+r.err;
    return {...base,state:!r.ok||/not logged in/i.test(said)?'signin':/chatgpt/i.test(said)?'ready':'other'};
  }));
}
// Opens a visible terminal, so the person sees and controls the install or sign-in.
export function terminalArgs(id,step,{launch=launchOf}={}){
  let command;
  if(step==='install'&&Object.hasOwn(installs,id))command=installs[id];
  if(step==='signin'&&Object.hasOwn(signIns,id)){const go=launch(id);if(go)command=[go.command,...go.prefix,...signIns[id]];}
  if(!command)return null;
  if(command.some(c=>/["&|<>^%!\r\n]/.test(c)))return null; // cmd would read these as instructions.
  // The title needs its space: start takes only a quoted first word as the window title.
  return ['/d','/c','start','BlockDevStudio setup','cmd.exe','/d','/k',...command];
}
export function openTerminal(id,step){
  if(process.platform!=='win32')return false;
  const args=terminalArgs(id,step);if(!args)return false;
  const cmd=path.join(process.env.SystemRoot||'C:\\Windows','System32','cmd.exe');if(!existsSync(cmd))return false;
  const child=spawn(cmd,args,{cwd:os.homedir(),windowsHide:true,stdio:'ignore',shell:false,detached:true});child.on('error',()=>{});child.unref();return true;
}

// ---- The building's look.
export const LOOKS=Object.freeze({styles:['classic','cabin','castle','space','arcade','garden','beach'],skies:['night','sunset','day','snow'],layouts:['work-top','files-top','work-top-flip','files-top-flip']});
