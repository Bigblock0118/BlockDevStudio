// Which skills and connectors an agent can use in a task. Each program loads its own add-ons, so this only asks it for their
// names, and finds skills for local models. The answers can hold keys and addresses: only names are kept.
import {execFile} from 'node:child_process';
import {readFile,readdir,realpath,stat} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// Runs in the home folder, so a project's own list takes no part.
const ask=(file,args)=>new Promise(done=>{const c=execFile(file,args,{cwd:os.homedir(),timeout:12000,windowsHide:true,maxBuffer:8e6,shell:false},(e,out)=>done(e?'':String(out||'')));c.stdin?.on('error',()=>{});c.stdin?.end();});
const parsed=t=>{try{return JSON.parse(t);}catch{return null;}};
// A name goes into a setting or a flag, so anything that could be read as more than a name is left out.
const plain=n=>typeof n==='string'&&/^[A-Za-z0-9][\w-]{0,79}$/.test(n);
// null means the program gave no list, which is not the same as having none.
export async function codexConnectors(launch,run=ask){
  const list=parsed(await run(launch.command,[...launch.prefix,'mcp','list','--json']));
  return Array.isArray(list)?list.filter(s=>plain(s?.name)&&s.enabled!==false).map(s=>s.name):null;
}
// Copilot's built-in ones stay out: they are GitHub itself and control of the whole PC.
export async function copilotConnectors(file,run=ask){
  const all=parsed(await run(file,['mcp','list','--json']))?.mcpServers;
  return all&&typeof all==='object'?Object.entries(all).filter(([n,s])=>plain(n)&&s?.enabled!==false&&!['builtin','workspace'].includes(s?.source)&&!s?.isDefaultServer).map(([n])=>n):null;
}
// Connectors a project brings along are never started: an agent could have written that file.
export async function projectConnectors(root,cwd=root){
  const out=new Set(),dirs=[root];let at=root;for(const p of path.relative(root,cwd).split(path.sep).filter(p=>p&&p!=='..'))dirs.push(at=path.join(at,p));
  for(const d of dirs)for(const f of ['.mcp.json','.github/mcp.json','.vscode/mcp.json']){const v=parsed(await readFile(path.join(d,f),'utf8').catch(()=>''));for(const n of Object.keys(v?.mcpServers||v?.servers||{}))out.add(n);}
  return [...out];
}

// ---- Skills for models on this PC. A skill is a folder with instructions in SKILL.md.
const MOST=60,LONG=60000;
const head=t=>{const m=t.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/)?.[1]||'',get=k=>{const x=m.match(new RegExp('^'+k+':[ \\t]*(.*(?:\\r?\\n[ \\t]+.*)*)','m'))?.[1]||'';return x.replace(/^[>|][+-]?\s*/,'').replace(/\s+/g,' ').trim().replace(/^(["'])(.*)\1$/,'$2');};return {name:get('name'),about:get('description').slice(0,220)};};
export async function findSkills({home=os.homedir()}={}){
  const claude=path.join(home,'.claude'),roots=[path.join(claude,'skills'),path.join(home,'.agents','skills'),path.join(home,'.codex','skills')],list=async d=>(await readdir(d,{withFileTypes:true}).catch(()=>[])).filter(e=>e.isDirectory()&&!e.name.startsWith('.')||e.isSymbolicLink()).map(e=>path.join(d,e.name));
  const plugins=parsed(await readFile(path.join(claude,'plugins','installed_plugins.json'),'utf8').catch(()=>''))?.plugins||{},off=parsed(await readFile(path.join(claude,'settings.json'),'utf8').catch(()=>''))?.enabledPlugins||{};
  for(const [name,copies] of Object.entries(plugins))if(off[name]!==false)for(const c of [copies].flat())if(typeof c?.installPath==='string')roots.push(path.join(c.installPath,'skills'));
  for(const account of await list(path.join(claude,'plugins','synced')))for(const p of await list(account))if(off[path.basename(p)]!==false)roots.push(path.join(p,'skills'));
  const found=new Map();
  for(const r of roots)for(const dir of await list(r)){
    if(found.size>=MOST)break;const t=await readFile(path.join(dir,'SKILL.md'),'utf8').catch(()=>'');if(!t||/^disable-model-invocation:\s*true/m.test(t))continue;
    const h=head(t),name=(h.name||path.basename(dir)).replace(/[^\w.-]+/g,'-').slice(0,60);if(name&&!found.has(name))found.set(name,{name,about:h.about,dir});
  }
  return [...found.values()];
}
// The skill's instructions, or one more text file that belongs to it. Nothing outside its folder can be read this way.
export async function readSkill(skill,file='SKILL.md'){
  const bad=()=>{throw Object.assign(Error('That skill has no such file.'),{plain:true});};
  const top=await realpath(skill.dir).catch(bad),at=await realpath(path.resolve(top,String(file||'SKILL.md'))).catch(bad),r=path.relative(top,at);if(!r||r.startsWith('..')||path.isAbsolute(r))bad();
  const s=await stat(at);if(!s.isFile()||s.size>2e6)bad();const b=await readFile(at);if(b.includes(0))bad();
  const others=r==='SKILL.md'?(await readdir(top,{recursive:true,withFileTypes:true}).catch(()=>[])).filter(e=>e.isFile()&&/\.(?:md|txt|json|csv|gd|py|js)$/i.test(e.name)).map(e=>path.relative(top,path.join(e.parentPath,e.name)).split(path.sep).join('/')).filter(n=>n!=='SKILL.md').slice(0,40):[];
  return b.toString('utf8').slice(0,LONG)+(others.length?'\n\nOther files of this skill, which use_skill can open with "file": '+others.join(', '):'');
}
