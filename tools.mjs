// Opens game tools that are installed on this computer. Only the programs listed here can start,
// only when the person presses a button, and only with a file or project the app already shows.
import {execFile,spawn} from 'node:child_process';
import {readFile,readdir,realpath,stat} from 'node:fs/promises';
import path from 'node:path';
import {findCommand,nativeExecutable} from './providers.mjs';

const picture=['png','jpg','jpeg','bmp','tga','webp'];
// exe: what its program is called. opens: files it can be handed. project: how it opens a whole project.
export const TOOLS=Object.freeze([
  {id:'godot',name:'Godot',about:'Build and run the game.',exe:/^godot[\w.-]*(\.exe)?$/i,on:['godot','godot4'],opens:[],project:dir=>['--path',dir,'--editor'],needs:'project.godot'},
  {id:'blender',name:'Blender',about:'3D models and animation.',exe:/^blender(\.exe)?$/i,on:['blender'],opens:['blend']},
  {id:'blockbench',name:'Blockbench',about:'Low-poly and blocky models.',exe:/^blockbench(\.exe)?$/i,on:['blockbench'],opens:['bbmodel']},
  {id:'krita',name:'Krita',about:'Painting and textures.',exe:/^krita(\.exe)?$/i,on:['krita'],opens:['kra','psd',...picture]},
  {id:'pixelorama',name:'Pixelorama',about:'Pixel art and animated sprites.',exe:/^pixelorama(\.exe)?$/i,on:['pixelorama'],opens:['pxo','png']},
  {id:'aseprite',name:'Aseprite',about:'Pixel art and sprites.',exe:/^aseprite(\.exe)?$/i,on:['aseprite'],opens:['aseprite','ase','png']},
  {id:'audacity',name:'Audacity',about:'Record and edit sound.',exe:/^audacity\d*(\.exe)?$/i,on:['audacity'],opens:['aup3','aup4','wav','mp3','ogg','flac','aif','aiff']},
  {id:'lmms',name:'LMMS',about:'Write music with instruments and loops.',exe:/^lmms(\.exe)?$/i,on:['lmms'],opens:['mmp','mmpz']},
  {id:'ldtk',name:'LDtk',about:'2D levels with rules that place tiles for you.',exe:/^ldtk(\.exe)?$/i,on:['ldtk'],opens:['ldtk']},
  {id:'tiled',name:'Tiled',about:'Tile maps that most engines can read.',exe:/^tiled(\.exe)?$/i,on:['tiled'],opens:['tmx','tsx','tmj','tsj','world']},
  {id:'obs',name:'OBS Studio',about:'Record your screen for trailers and bug reports.',exe:/^obs(64)?(\.exe)?$/i,on:['obs'],opens:[]},
  {id:'capcut',name:'CapCut',about:'Edit videos.',exe:/^capcut\.exe$/i,on:[],opens:[]},
  {id:'obsidian',name:'Obsidian',about:'Write and link your notes.',exe:/^obsidian(\.exe)?$/i,on:['obsidian'],opens:[]},
  {id:'vscode',name:'Visual Studio Code',about:'Look at and edit code.',exe:/^code(\.exe)?$/i,on:[],opens:['json','txt','md','csv'],project:dir=>[dir]},
  {id:'cursor',name:'Cursor',about:'Code editor with AI.',exe:/^cursor(\.exe)?$/i,on:[],opens:['json','txt','md','csv'],project:dir=>[dir]},
  {id:'github',name:'GitHub Desktop',about:'See and send Git changes.',exe:/^githubdesktop\.exe$/i,on:[],opens:[]}
].map(Object.freeze));
const fail=(message,status=400)=>Object.assign(Error(message),{status}),ext=f=>path.extname(f).slice(1).toLowerCase();
const isFile=async f=>{try{return (await stat(f)).isFile();}catch{return false;}};
const base=f=>f.split(/[\\/]/).at(-1);

// Reads the list of installed programs that Windows keeps. Only program locations are looked at.
const KEYS=['HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall','HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall','HKLM\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall'];
const query=key=>new Promise(r=>execFile(path.join(process.env.SystemRoot||'C:\\Windows','System32','reg.exe'),['query',key,'/s'],{timeout:10000,maxBuffer:16*1024*1024,windowsHide:true,shell:false},(e,out='')=>r(out)));
export function readInstalled(text){
  const files=new Set(),dirs=new Set();
  for(const m of text.matchAll(/^\s+(DisplayIcon|InstallLocation)\s+REG_(?:EXPAND_)?SZ\s+(.+?)\s*$/gm)){const v=m[2].replace(/^"|"$/g,'').replace(/"?,-?\d+$/,'').replace(/"$/,'');if(!/^[a-z]:\\/i.test(v))continue;if(m[1]==='InstallLocation')dirs.add(v.replace(/\\+$/,''));else if(/\.exe$/i.test(v))files.add(v);}
  return {files:[...files],dirs:[...dirs]};
}
let seen=null;
export const lookAgain=()=>{seen=null;}; // Something may have been installed since.
async function installed(win){
  if(!win)return {files:[],dirs:[]};if(seen&&Date.now()-seen.at<60000)return seen.list;
  const list=readInstalled((await Promise.all(KEYS.map(query))).join('\n'));seen={at:Date.now(),list};return list;
}
// Where each tool is: the place the person chose, then the usual ones.
export async function findTools(chosen={},{win=process.platform==='win32',list=installed,env=process.env}={}){
  const {files,dirs}=await list(win),near=[...files];
  if(win&&env.LOCALAPPDATA)dirs.push(...['CapCut\\Apps','GitHubDesktop','Programs\\Microsoft VS Code','Programs\\cursor','Programs\\Obsidian','Programs\\Blockbench','Programs\\ldtk','Microsoft\\WinGet\\Links'].map(d=>path.join(env.LOCALAPPDATA,d)));
  if(win&&env.ProgramFiles){ // Some installers do not tell Windows where they put the program.
    dirs.push(...['Krita (x64)','Tiled','LMMS','obs-studio','Audacity','Aseprite','Blockbench'].map(d=>path.join(env.ProgramFiles,d)));
    try{const b=path.join(env.ProgramFiles,'Blender Foundation');dirs.push(...(await readdir(b)).sort((a,b)=>b.localeCompare(a,'en',{numeric:true})).map(d=>path.join(b,d)));}catch{}
  }
  for(const d of dirs)for(const at of [d,path.join(d,'bin'),path.join(d,'bin','64bit')])try{for(const n of await readdir(at))if(TOOLS.some(t=>t.exe.test(n)))near.push(path.join(at,n));}catch{}
  return Promise.all(TOOLS.map(async t=>{
    const mine=chosen[t.id];if(mine&&await isFile(mine))return {...show(t),path:mine,chosen:true};
    const on=t.on.length?findCommand(t.on,env,win):null;if(nativeExecutable(on))return {...show(t),path:on};
    for(const f of near)if(t.exe.test(base(f))&&await isFile(f))return {...show(t),path:f};
    return {...show(t),path:''};
  }));
}
const show=t=>({id:t.id,name:t.name,about:t.about,opens:t.opens,projects:!!t.project});
// A place the person typed must be that very program.
export async function chooseTool(id,file){
  const t=TOOLS.find(t=>t.id===id);if(!t)throw fail('That tool is not known.',404);const at=String(file||'').trim().replace(/^"|"$/g,'');
  if(!at||!path.isAbsolute(at)||!t.exe.test(base(at))||!nativeExecutable(at)||!await isFile(at))throw fail('Choose the '+t.name+' program itself, not its folder or a shortcut.');return at;
}
// The version a Godot project was last saved with, when it differs from the program's own.
export async function godotGap(dir,exe){
  let text='';try{text=await readFile(path.join(dir,'project.godot'),'utf8');}catch{return null;}
  const project=text.match(/^config\/features\s*=\s*PackedStringArray\([^)]*?"(\d+\.\d+)/m)?.[1],program=base(exe).match(/v?(\d+\.\d+)/)?.[1];
  return project&&program&&project!==program?{project,program}:null;
}
export async function shownFile(root,rel){
  if(typeof rel!=='string'||!rel||rel.includes('\0')||path.isAbsolute(rel)||/^[a-z]:/i.test(rel)||rel.split(/[\\/]/).some(p=>p.startsWith('.')))throw fail('File not found',404);
  try{const top=await realpath(root),file=await realpath(path.join(top,rel)),r=path.relative(top,file);if(r&&!r.startsWith('..')&&!path.isAbsolute(r)&&(await stat(file)).isFile())return file;}catch{}throw fail('File not found',404);
}
// This app's own settings are not handed on: some of these tools are built the same way and would misread them.
const clean=()=>Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^(ELECTRON_|FORGE_|NODE_OPTIONS$)/i.test(k)));
export function launch(exe,args,cwd,start=spawn){
  return new Promise((resolve,reject)=>{const child=start(exe,args,{cwd,env:clean(),detached:true,stdio:'ignore',shell:false});child.once('error',()=>reject(fail('That program could not start.',409)));child.once('spawn',()=>{child.unref();resolve();});});
}
export async function openTool(tool,{file,project,agreed},start=spawn){
  const t=tool?.own?tool:TOOLS.find(t=>t.id===tool?.id);if(!t||!tool.path)throw fail('That tool was not found on this computer.',409);
  if(file){if(!t.opens.includes(ext(file)))throw fail(t.name+' is not used for this kind of file here.');await launch(tool.path,[file],path.dirname(file),start);return {ok:true};}
  if(project){
    if(!t.project)throw fail(t.name+' does not open whole projects here.');if(t.needs&&!await isFile(path.join(project,t.needs)))throw fail('This is not a '+t.name+' project.');
    const gap=t.id==='godot'?await godotGap(project,tool.path):null;if(gap&&agreed!==true)return {ok:false,gap};
    await launch(tool.path,t.project(project),project,start);return {ok:true};
  }
  await launch(tool.path,[],path.dirname(tool.path),start);return {ok:true};
}
