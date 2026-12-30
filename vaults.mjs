import {createReadStream} from 'node:fs';
import {open,readFile,readdir,realpath,stat} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// Read-only view of Obsidian vaults. Nothing here writes to a vault.
const TYPES={
  picture:{png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',webp:'image/webp',avif:'image/avif',bmp:'image/bmp',svg:'image/svg+xml'},
  video:{mp4:'video/mp4',webm:'video/webm',mov:'video/quicktime',m4v:'video/mp4',ogv:'video/ogg'},
  sound:{mp3:'audio/mpeg',wav:'audio/wav',ogg:'audio/ogg',m4a:'audio/mp4',flac:'audio/flac'},
  model:{glb:'model/gltf-binary'},
  note:{md:'text/plain; charset=utf-8'}};
const typeOf=file=>{const ext=path.extname(file).slice(1).toLowerCase();for(const [kind,list] of Object.entries(TYPES))if(Object.hasOwn(list,ext))return {kind,mime:list[ext]};return null;};
export const kindOf=file=>typeOf(file)?.kind||'';
const MAX_ITEMS=20000,MAX_NOTE=2*1024*1024;

async function start(file,size=6000){const f=await open(file,'r');try{const b=Buffer.alloc(size),{bytesRead}=await f.read(b,0,size,0);return b.subarray(0,bytesRead).toString('utf8').replace(/\uFFFD+$/,'');}finally{await f.close();}}
export function describeNote(source,name){
  const front=source.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/),head=front?.[1]||'',body=front?source.slice(front[0].length):source;
  const tags=new Set([...body.matchAll(/(?:^|\s)#([\p{L}_][\p{L}\d_/-]*)/gu)].map(m=>m[1]));
  const line=head.match(/^tags:[ \t]*(.*(?:\r?\n[ \t]*-[^\n]*)*)/m)?.[1]||'';for(const t of line.replace(/[[\]"'#]/g,'').split(/[,\n]|(?:^|\s)-\s/))if(t.trim())tags.add(t.trim());
  const picture=body.match(/!\[\[([^\]|#]+)[^\]]*\]\]/)?.[1]||body.match(/!\[[^\]]*\]\(<?([^)>\s]+)>?/)?.[1]||'';
  const text=body.replace(/```[\s\S]*?(?:```|$)/g,' ').replace(/<(script|style)[\s\S]*?(?:<\/\1>|$)/gi,' ').replace(/!\[\[[^\]]*\]\]|!\[[^\]]*\]\([^)]*\)|<[^>]*>/g,' ').replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g,'$1').replace(/\[([^\]]*)\]\([^)]*\)/g,'$1').replace(/^#{1,6}\s+.*$/m,' ').replace(/^\s*\|?[\s:|-]*-{3,}[\s:|-]*$/gm,' ').replace(/^\s*[-*+]\s+\[[ xX]\]\s/gm,' ').replace(/\[!\w+\][+-]?/g,' ').replace(/[*_`>#|]|^\s*[-+]\s/gm,' ').replace(/\s+/g,' ').trim();
  return {title:body.match(/^#\s+(.+)$/m)?.[1].replace(/[*_`]/g,'').trim().slice(0,160)||name,text:text.slice(0,260),tags:[...tags].slice(0,12),picture:/^[a-z]+:/i.test(picture)?'':picture.trim()};
}
export async function listVault(root,{kinds=['picture','video','sound','note']}={}){
  const items=[],queue=[''];let more=false;
  while(queue.length&&!more){
    const rel=queue.shift();let list=[];try{list=await readdir(path.join(root,rel),{withFileTypes:true});}catch{continue;}
    for(const e of list){
      if(e.name.startsWith('.')||e.name==='node_modules'||e.isSymbolicLink())continue;const at=rel?rel+'/'+e.name:e.name;
      if(e.isDirectory())queue.push(at);else{const type=typeOf(e.name);if(type&&kinds.includes(type.kind))items.push({path:at,kind:type.kind});if(items.length>=MAX_ITEMS){more=true;break;}}
    }
  }
  const todo=[...items];
  await Promise.all(Array.from({length:16},async()=>{while(todo.length){const i=todo.shift(),file=path.join(root,i.path),name=path.basename(i.path,path.extname(i.path));
    try{const s=await stat(file);i.changed=s.mtimeMs;i.size=s.size;Object.assign(i,i.kind==='note'?describeNote(await start(file),name):{title:name});}catch{i.title=name;i.changed=i.size=0;}}}));
  // Obsidian links often give only a file name, so find the picture a note shows.
  const by=new Map();for(const i of items)if(i.kind==='picture'){by.set(i.path.toLowerCase(),i.path);const n=path.posix.basename(i.path).toLowerCase();if(!by.has(n))by.set(n,i.path);}
  for(const i of items)if(i.picture){let want=i.picture.replaceAll('\\','/');try{want=decodeURIComponent(want);}catch{}want=want.toLowerCase();i.picture=by.get(path.posix.normalize(path.posix.join(path.posix.dirname(i.path).toLowerCase(),want)))||by.get(want.replace(/^\.?\//,''))||by.get(path.posix.basename(want))||'';}
  return {items:items.sort((a,b)=>b.changed-a.changed),more};
}
// Resolves a path from the page to a real file inside the vault, or null.
export async function vaultFile(root,rel){
  if(typeof rel!=='string'||!rel||rel.includes('\0')||path.isAbsolute(rel)||/^[a-z]:|^[\\/]/i.test(rel))return null;
  if(rel.split(/[\\/]/).some(p=>p.startsWith('.')))return null;const type=typeOf(rel);if(!type)return null;
  try{const base=await realpath(root),file=await realpath(path.join(base,rel)),inside=path.relative(base,file);if(!inside||inside.startsWith('..')||path.isAbsolute(inside))return null;const s=await stat(file);return s.isFile()?{file,size:s.size,...type}:null;}catch{return null;}
}
export async function readNote(found){if(found.size>MAX_NOTE)throw Object.assign(Error('This note is too long to show here.'),{status:413});return readFile(found.file,'utf8');}
// Videos need parts of a file, so ranges are supported.
export function sendFile(req,res,found){
  const head={'Content-Type':found.mime,'Accept-Ranges':'bytes','Cache-Control':'private, max-age=60','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; sandbox",'Cross-Origin-Resource-Policy':'same-origin'};
  const m=String(req.headers.range||'').match(/^bytes=(\d*)-(\d*)$/);let from=0,to=found.size-1,code=200;
  if(m&&(m[1]||m[2])){
    if(m[1]){from=Number(m[1]);if(m[2])to=Math.min(to,Number(m[2]));}else from=Math.max(0,found.size-Number(m[2]));
    if(from>to){res.writeHead(416,{'Content-Range':'bytes */'+found.size});return res.end();}
    code=206;head['Content-Range']='bytes '+from+'-'+to+'/'+found.size;
  }
  head['Content-Length']=found.size?to-from+1:0;res.writeHead(code,head);if(!found.size)return res.end();
  const s=createReadStream(found.file,{start:from,end:to});s.on('error',()=>res.destroy());res.on('close',()=>s.destroy());s.pipe(res);
}
export async function findVaults(near,{home=os.homedir(),appData=process.env.APPDATA}={}){
  const found=new Map(),norm=p=>process.platform==='win32'?path.resolve(p).toLowerCase():path.resolve(p);
  const check=async p=>{try{if((await stat(path.join(p,'.obsidian'))).isDirectory())found.set(norm(p),{name:path.basename(p),path:path.resolve(p)});}catch{}};
  for(const dir of [appData&&path.join(appData,'obsidian'),path.join(home,'.config','obsidian'),path.join(home,'Library','Application Support','obsidian')])if(dir)try{for(const v of Object.values(JSON.parse(await readFile(path.join(dir,'obsidian.json'),'utf8')).vaults||{}))if(typeof v?.path==='string')await check(v.path);}catch{}
  const parents=new Set([...near.map(p=>path.dirname(p)),path.join(home,'Documents'),path.join(home,'Desktop'),home]);
  for(const p of near)await check(p);
  for(const dir of parents)try{for(const e of await readdir(dir,{withFileTypes:true}))if(e.isDirectory()&&!e.name.startsWith('.'))await check(path.join(dir,e.name));}catch{}
  return [...found.values()].sort((a,b)=>a.name.localeCompare(b.name));
}
