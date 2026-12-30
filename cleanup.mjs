import {execFile} from 'node:child_process';
import {access,lstat,mkdir,readdir,readFile,realpath,rename,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {promisify} from 'node:util';
import {findCommand,nativeExecutable} from './providers.mjs';
const exec=promisify(execFile),fail=m=>{throw Object.assign(Error(m),{status:409});};

// The only file changes the janitor can cause: moving single files inside one folder, and moving them back.
// Nothing is deleted or overwritten. "Bin" is a hidden folder in the same place.
export const BIN='.blockdev-bin';
const clean=rel=>{
  if(typeof rel!=='string'||!rel.trim()||rel.length>1000||/[\0<>"|?*]/.test(rel)||path.isAbsolute(rel)||/^[a-z]:|^[\\/]/i.test(rel))fail('That is not a file inside this folder.');
  const parts=rel.replaceAll('\\','/').split('/').filter(p=>p&&p!=='.');if(!parts.length||parts.some(p=>p.startsWith('.')||/[. ]$/.test(p)||p.includes(':')))fail('Hidden and unusual paths are left alone.');return parts;
};
const within=(base,p)=>{const r=path.relative(base,p);return r!==''&&!r.startsWith('..')&&!path.isAbsolute(r);};
const exists=p=>access(p).then(()=>true,()=>false);
async function source(base,rel){
  const name=clean(rel).join('/'),file=path.join(base,name);let s;try{s=await lstat(file);}catch{fail(name+' was not found.');}
  if(!s.isFile())fail(name+' is not a single file.');const real=await realpath(file);if(!within(base,real))fail(name+' is outside this folder.');
  return path.relative(base,real).split(path.sep).join('/');
}
// Folders may be new, but every part that exists must really be inside.
async function folder(base,parts){let at=base;for(const p of parts){at=path.join(at,p);if(!await exists(at))break;if(!within(base,await realpath(at))||!(await lstat(at)).isDirectory())fail('That folder cannot be used.');}return path.join(base,...parts);}
async function tracked(base,files){
  const git=findCommand(['git']);if(!nativeExecutable(git))fail('Git was not found, so project files are left alone.');
  try{const {stdout}=await exec(git,['--literal-pathspecs','-C',base,'ls-files','-z','--',...files],{timeout:15000,windowsHide:true,maxBuffer:4*1024*1024});return stdout.split('\0').filter(Boolean);}catch{fail('This project is not a readable Git repository, so its files are left alone.');}
}
async function* notes(base,rel=''){
  let list=[];try{list=await readdir(path.join(base,rel),{withFileTypes:true});}catch{return;}
  for(const e of list){if(e.name.startsWith('.')||e.name==='node_modules'||e.isSymbolicLink())continue;const at=rel?rel+'/'+e.name:e.name;if(e.isDirectory())yield* notes(base,at);else if(/\.(md|canvas|base)$/i.test(e.name))yield at;}
}
// Links by name survive a move in Obsidian. Links that spell out a folder do not.
async function linked(base,files,any){
  const want=files.map(f=>{const n=path.posix.basename(f).toLowerCase(),bare=n.replace(/\.md$/,'');return {f,names:[...new Set([n,bare,encodeURIComponent(n).toLowerCase(),encodeURIComponent(bare).toLowerCase()])]};}),moving=new Set(files);
  for await(const note of notes(base)){
    const text=(await readFile(path.join(base,note),'utf8').catch(()=>'')).replaceAll('\\','/').toLowerCase();
    if(!any&&moving.has(note)&&/\]\(<?\.\.?\//.test(text))fail(note+' has links that depend on its folder, so it was not moved.');
    for(const w of want)if(w.f!==note)for(const n of w.names)for(const start of any?['/','[[','(','(<','"']:['/'])for(const end of [']]','|','#',')','>)','"',' "'])if(text.includes(start+n+end))fail(note+' still links to '+w.f+(any?', so it was not put away.':' by its folder, so it was not moved.'));
  }
}
async function carry(base,moves){
  const done=[];
  try{for(const [from,to] of moves){await mkdir(path.dirname(path.join(base,to)),{recursive:true});if(await exists(path.join(base,to)))fail(to+' already exists.');await rename(path.join(base,from),path.join(base,to));done.push([from,to]);}}
  catch(e){for(const [from,to] of done.reverse())await rename(path.join(base,to),path.join(base,from)).catch(()=>{});throw e;}
  return moves;
}
export async function tidy(root,{moves=[],bin=[]},{git=false,stamp=new Date().toISOString().replace(/[:.]/g,'-')}={}){
  const base=await realpath(root),list=[];
  for(const m of moves){const from=await source(base,m.from),dir=typeof m.to==='string'&&/^\.?[\\/]?$/.test(m.to.trim())?[]:clean(m.to);await folder(base,dir);const to=[...dir,path.posix.basename(from)].join('/');if(to!==from)list.push([from,to]);}
  for(const f of bin){const from=await source(base,f);list.push([from,BIN+'/'+stamp+'/'+from]);}
  if(!list.length)fail('There is nothing left to move.');if(list.length>200)fail('That is too many files for one step.');
  if(new Set(list.map(m=>m[0].toLowerCase())).size!==list.length||new Set(list.map(m=>m[1].toLowerCase())).size!==list.length)fail('Two of these files would end up in the same place.');
  for(const [,to] of list)if(await exists(path.join(base,to)))fail(to+' already exists.');
  if(git){const kept=await tracked(base,list.map(m=>m[0]));if(kept.length)fail(kept[0]+' is part of the project in Git, so the janitor leaves it alone.');}
  await linked(base,list.filter(m=>!m[1].startsWith(BIN)).map(m=>m[0]),false);await linked(base,list.filter(m=>m[1].startsWith(BIN)).map(m=>m[0]),true);
  if(bin.length){const home=path.join(base,BIN);await mkdir(home,{recursive:true});if(!within(base,await realpath(home)))fail('The bin folder cannot be used.');await writeFile(path.join(home,'.gitignore'),'*\n',{flag:'wx'}).catch(()=>{});}
  return carry(base,list);
}
export async function untidy(root,moves){const base=await realpath(root);for(const [from,to] of moves){if(!await exists(path.join(base,to)))fail(to+' is no longer there.');if(await exists(path.join(base,from)))fail(from+' exists again, so nothing was moved back.');}return carry(base,moves.map(([from,to])=>[to,from]));}
