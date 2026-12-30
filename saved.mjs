// What could let an agent take a step without asking this app: hooks in the project's copy, and approvals saved in its own program.
// Only names and commands are read, to show them. Nothing is changed or kept.
import {readFile,readdir} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const json=async file=>{try{return JSON.parse(await readFile(file,'utf8'));}catch(e){if(e.code==='ENOENT'||e.code==='ENOTDIR')return null;return {unreadable:true};}};
const files=async(dir,end)=>{try{return (await readdir(dir)).filter(f=>f.toLowerCase().endsWith(end)).map(f=>path.join(dir,f));}catch(e){if(e.code==='ENOENT'||e.code==='ENOTDIR')return [];throw e;}};
const filled=v=>!!v&&typeof v==='object'&&Object.keys(v).length>0;
const homeOf=(env,home)=>({copilot:env.COPILOT_HOME||path.join(home,'.copilot'),codex:env.CODEX_HOME||path.join(home,'.codex'),gemini:path.join(home,'.gemini')});
// Each folder from the copy's top down to where the agent works can hold them.
const steps=(root,cwd)=>{const out=[root];let at=root;for(const p of path.relative(root,cwd).split(path.sep).filter(p=>p&&p!=='..'))out.push(at=path.join(at,p));return out;};

// Hooks a project brings along. They can answer yes in the person's place, and an agent can write them.
export async function projectHooks(id,root,cwd=root){
  const found=[];
  for(const dir of steps(root,cwd)){
    if(id==='copilot'){
      found.push(...await files(path.join(dir,'.github','hooks'),'.json'));
      for(const f of ['settings.json','settings.local.json'].map(f=>path.join(dir,'.github','copilot',f))){const s=await json(f);if(s&&(s.unreadable||filled(s.hooks)))found.push(f);}
    }
    if(id==='grok')found.push(...await files(path.join(dir,'.grok','hooks'),'.json'));
    if(id==='gemini'){const f=path.join(dir,'.agents','hooks.json');if(await json(f))found.push(f);}
  }
  return found.map(f=>path.relative(root,f).replaceAll('\\','/'));
}
const same=(a,b)=>{const n=p=>{const r=path.resolve(p);return process.platform==='win32'||process.platform==='darwin'?r.toLowerCase():r;};return n(a)===n(b);};
const said=t=>{
  if(!t||typeof t!=='object')return 'a step it could not name';
  if(t.kind==='commands')return (Array.isArray(t.commandIdentifiers)?t.commandIdentifiers:[]).map(c=>'run '+String(c)).join('\n')||'run commands';
  return t.kind==='write'?'change files':String(t.kind||'a step it could not name').replace(/_/g,' ')+(t.serverName?' '+t.serverName:'')+(t.domain||t.url?' '+(t.domain||t.url):'');
};
// Yes for good, given earlier in the agent's own program. places are the project, its repository and the copy.
export async function savedYes(id,{places=[],env=process.env,home=os.homedir()}={}){
  const at=homeOf(env,home);
  if(id==='copilot'){
    const file=path.join(at.copilot,'permissions-config.json'),all=await json(file);if(all?.unreadable)return {file,list:['its saved approvals could not be read']};
    const list=Object.entries(all?.locations||{}).filter(([p])=>places.some(q=>same(p,q)||!path.relative(p,q).startsWith('..')&&!path.isAbsolute(path.relative(p,q)))).flatMap(([,l])=>Array.isArray(l?.tool_approvals)?l.tool_approvals:[]).map(said);return {file,list:[...new Set(list)]};
  }
  if(id==='codex'){
    // A rule can span lines, so each one is read from its name to the next.
    const list=[];for(const f of await files(path.join(at.codex,'rules'),'.rules'))for(const r of (await readFile(f,'utf8').catch(()=>'')).replace(/^\s*#.*$/gm,'').split(/(?=\b(?:prefix_rule|network_rule|host_executable)\s*\()/))
      if(/^(?:prefix|network)_rule/.test(r)&&!/decision\s*=\s*["'](?:prompt|forbidden|deny)["']/.test(r))list.push(/^prefix/.test(r)?'run '+((r.match(/pattern\s*=\s*(\[[\s\S]*?\])\s*(?:,\s*\w+\s*=|,?\s*\))/)||[])[1]||'a command').replace(/["'\s]+/g,' ').replace(/[[\],\s]+/g,' ').trim():'reach '+((r.match(/host\s*=\s*["']([^"']+)/)||[])[1]||'a website'));
    return {file:path.join(at.codex,'rules'),list:[...new Set(list)]};
  }
  if(id==='gemini'){
    const mine=path.join(at.gemini,'antigravity-cli','settings.json'),shared=path.join(at.gemini,'config','config.json'),a=await json(mine),b=await json(shared),list=[];
    if(a?.unreadable||b?.unreadable)list.push('its settings could not be read');if(a?.toolPermission==='always-proceed')list.push('every step');
    const grants=b?.userSettings?.globalPermissionGrants;for(const x of [...(Array.isArray(a?.permissions?.allow)?a.permissions.allow:[]),...(Array.isArray(grants)?grants:Array.isArray(grants?.allow)?grants.allow:filled(grants)?[grants]:[])])list.push(typeof x==='string'?x:JSON.stringify(x));
    const hooks=path.join(at.gemini,'config','hooks.json');if(filled(await json(hooks)))list.push('whatever your own hooks in '+hooks+' allow');
    return {file:mine,list:[...new Set(list)]};
  }
  return {file:'',list:[]};
}
// Hooks of the person's own in Copilot. They are theirs, so they are named, not refused.
export async function ownHooks(id,{env=process.env,home=os.homedir()}={}){
  if(id!=='copilot')return [];const at=homeOf(env,home).copilot,out=await files(path.join(at,'hooks'),'.json');
  for(const f of ['settings.json','config.json'].map(f=>path.join(at,f))){const s=await json(f);if(filled(s?.hooks))out.push(f);}return out.map(f=>path.basename(f));
}
