// Approval for files in the library: is it good, where does it come from, may we use it, and can the game open it.
// All of it is kept in the note beside the file ("barrel.glb.md"), so it syncs with the vault and shows in Obsidian.
import {createHash,randomUUID} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {lstat,open,readFile,readdir,realpath,rm,stat,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {replaceFile} from './storage.mjs';

export const STATUSES=Object.freeze({new:'Needs a look',approved:'Approved',works:'Works in the game',changes:'Needs changes',refused:'Do not use'});
export const LICENSES=Object.freeze({
  own:{name:'Made by us'},ai:{name:'Made with an AI tool, and its plan makes it ours'},bought:{name:'Bought, with the right to use it in a game'},
  cc0:{name:'CC0 or public domain'},ccby:{name:'CC BY, needs credit',credit:true},ccbysa:{name:'CC BY-SA, needs credit',credit:true,share:true},
  nc:{name:'Not for commercial use',stop:true},other:{name:'Other, explained in the comment'}});
const MAX_NOTE=65536,fail=(message,status=400)=>Object.assign(Error(message),{status}),tidy=(s,max)=>String(s??'').replace(/\s+/g,' ').trim().slice(0,max);
const ext=f=>path.extname(f).slice(1).toLowerCase(),inside=(root,at)=>{const r=path.relative(root,at);return !!r&&!r.startsWith('..')&&!path.isAbsolute(r);};
const KEYS={status:'asset-status',license:'asset-license',source:'asset-source',credit:'asset-credit',reviewed:'asset-reviewed',hash:'asset-file',size:'asset-size'};
const approvedish=s=>s==='approved'||s==='works';

// ---- The note beside a file.
const FRONT=/^\uFEFF?---\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|$)/;
export function readReview(text){
  const head=text.match(FRONT)?.[1]||'',get=k=>{const v=head.match(new RegExp('^'+k+':[ \\t]*(.*?)[ \\t]*\\r?$','m'))?.[1]||'';if(v.startsWith('"'))try{return String(JSON.parse(v));}catch{}return v.replace(/^'(.*)'$/,(_,s)=>s.replaceAll("''","'"));};
  const r=Object.fromEntries(Object.entries(KEYS).map(([k,name])=>[k,tidy(get(name),500)]));
  if(!Object.hasOwn(STATUSES,r.status))r.status='new';if(!Object.hasOwn(LICENSES,r.license))r.license='';r.size=Number(r.size)||0;return r;
}
// Changes only these lines at the top. Everything else a person wrote there stays.
export function writeReview(text,change){
  const m=text.match(FRONT);let lines=m?.[1]?m[1].split(/\r?\n/):[];
  for(const [k,v] of Object.entries(change)){
    const name=KEYS[k],at=lines.findIndex(l=>l.startsWith(name+':'));if(!name)continue;
    if(v===''||v===null||v===undefined){if(at>=0)lines.splice(at,1);continue;}const line=name+': '+(typeof v==='number'?v:JSON.stringify(v));if(at>=0)lines[at]=line;else lines.push(line);
  }
  return (lines.length?'---\n'+lines.join('\n')+'\n---\n':'')+(m?text.slice(m[0].length):text);
}
const LOG='## Reviews';
export const readLog=text=>{const at=text.search(/^## Reviews[ \t]*\r?$/m);return at<0?[]:text.slice(at+LOG.length).split(/^#/m)[0].split(/\r?\n/).filter(l=>l.startsWith('- ')).map(l=>l.slice(2).trim()).slice(-50).reverse();};
function addLog(text,line){
  const at=text.search(/^## Reviews[ \t]*\r?$/m);if(at<0)return text.trimEnd()+'\n\n'+LOG+'\n\n- '+line+'\n';
  const rest=text.slice(at+LOG.length),next=rest.search(/^#/m),end=next<0?text.length:at+LOG.length+next;return text.slice(0,end).trimEnd()+'\n- '+line+'\n'+(next<0?'':'\n'+text.slice(end));
}

// ---- The file itself.
const known=new Map();
export async function hashOf(file){
  const s=await stat(file),key=file+'|'+s.size+'|'+s.mtimeMs;if(known.has(key))return known.get(key);
  const h=createHash('sha256');for await(const c of createReadStream(file))h.update(c);const out=h.digest('hex');if(known.size>5000)known.clear();known.set(key,out);return out;
}
// An approval is for one exact file. If the file was saved again since, it counts no more.
export async function stateOf(file,review,s,{sure=false}={}){
  if(!approvedish(review.status))return review.status;if(!review.hash||review.size!==s.size)return 'changed';
  if(!sure&&s.mtimeMs<=Date.parse(review.reviewed))return review.status;return await hashOf(file)===review.hash?review.status:'changed';
}
const noteText=async file=>{try{const s=await lstat(file+'.md');if(!s.isFile()||s.size>MAX_NOTE)return null;return await readFile(file+'.md','utf8');}catch(e){return e.code==='ENOENT'?'':null;}};
// Said to an agent's request for a file. An empty answer means it may be used.
export async function whyNot(file,onlyApproved){
  const text=await noteText(file);if(text===null)return onlyApproved?'its note could not be read':'';const r=readReview(text);if(r.status==='refused')return 'a person marked it as not to be used';if(!onlyApproved)return '';
  const now=await stateOf(file,r,await stat(file),{sure:true});return approvedish(now)?'':now==='changed'?'it changed after it was approved, so a person has to look again':'a person has not approved it yet';
}
export async function findAsset(dir,rel){
  if(typeof rel!=='string'||!rel||rel.includes('\0')||rel.split(/[\\/]/).some(p=>!p||p.startsWith('.')))throw fail('That file was not found.',404);
  const base=await realpath(dir),file=await realpath(path.join(base,rel)).catch(()=>null);if(!file||!inside(base,file)||!(await stat(file)).isFile())throw fail('That file was not found.',404);return file;
}

// ---- Can the game open it? This reads the file only.
const GODOT=new Set(['glb','gltf','blend','fbx','obj','mtl','dae','png','jpg','jpeg','webp','svg','bmp','tga','exr','hdr','dds','ktx','wav','ogg','mp3','ogv']);
const BETTER={psd:'PNG',kra:'PNG',xcf:'PNG',aseprite:'a PNG sheet',ase:'a PNG sheet',clip:'PNG',gif:'a PNG sheet',avif:'PNG or WebP',tif:'PNG',tiff:'PNG',flac:'WAV or OGG',m4a:'OGG',opus:'OGG',aif:'WAV',aiff:'WAV',mid:'WAV or OGG',midi:'WAV or OGG',aup3:'WAV or OGG',aup4:'WAV or OGG',mp4:'OGV',webm:'OGV',mov:'OGV',m4v:'OGV',mkv:'OGV',avi:'OGV',stl:'GLB',ply:'GLB','3mf':'GLB',usdz:'GLB',bbmodel:'GLB',max:'GLB',ma:'GLB',mb:'GLB',ztl:'GLB',vox:'GLB'};
const MAGIC=[['png',b=>b.readUInt32BE(0)===0x89504e47],['jpg',b=>b[0]===0xff&&b[1]===0xd8&&b[2]===0xff],['gif',b=>b.toString('latin1',0,4)==='GIF8'],['webp',b=>b.toString('latin1',0,4)==='RIFF'&&b.toString('latin1',8,12)==='WEBP'],['wav',b=>b.toString('latin1',0,4)==='RIFF'&&b.toString('latin1',8,12)==='WAVE'],['glb',b=>b.toString('latin1',0,4)==='glTF'],['ogg',b=>b.toString('latin1',0,4)==='OggS'],['flac',b=>b.toString('latin1',0,4)==='fLaC'],['mp4',b=>b.toString('latin1',4,8)==='ftyp'],['psd',b=>b.toString('latin1',0,4)==='8BPS'],['mp3',b=>b.toString('latin1',0,3)==='ID3'||b[0]===0xff&&(b[1]&0xe0)===0xe0&&(b[1]&6)!==0]];
const SAME={jpeg:'jpg',ogv:'ogg',opus:'ogg',m4a:'mp4',m4v:'mp4',mov:'mp4'},CHECKED=new Set(['png','jpg','gif','webp','wav','glb','ogg','flac','mp3','psd']);
export function imageSize(b){
  if(b.length>=24&&b.readUInt32BE(0)===0x89504e47)return [b.readUInt32BE(16),b.readUInt32BE(20)];
  if(b[0]===0xff&&b[1]===0xd8)for(let i=2;i+9<b.length;){if(b[i]!==0xff){i++;continue;}const t=b[i+1];if(t===0xff){i++;continue;}if(t>=0xc0&&t<=0xcf&&![0xc4,0xc8,0xcc].includes(t))return [b.readUInt16BE(i+7),b.readUInt16BE(i+5)];i+=2+b.readUInt16BE(i+2);}
  if(b.length>=30&&b.toString('latin1',8,12)==='WEBP'){const k=b.toString('latin1',12,16);if(k==='VP8X')return [1+b.readUIntLE(24,3),1+b.readUIntLE(27,3)];if(k==='VP8 ')return [b.readUInt16LE(26)&0x3fff,b.readUInt16LE(28)&0x3fff];if(k==='VP8L'){const n=b.readUInt32LE(21);return [1+(n&0x3fff),1+(n>>>14&0x3fff)];}}
  return null;
}
const num=n=>Math.round(n).toLocaleString('en-US'),BIG=4096,HEAVY=100000;
async function part(f,at,size){const b=Buffer.alloc(size),{bytesRead}=await f.read(b,0,size,at);return b.subarray(0,bytesRead);}
async function checkModel(f,size,add,godot){
  const h=await part(f,0,20);if(h.length<20||h.readUInt32LE(4)!==2)return add('bad','This model is not glTF 2.0, so it cannot be imported.');
  if(h.readUInt32LE(8)>size)return add('bad','This model is cut off. Get it again from where it was made.');const len=h.readUInt32LE(12);if(h.readUInt32LE(16)!==0x4e4f534a||len>64e6||len+20>size)return add('bad','This model is damaged.');
  let g;try{g=JSON.parse((await part(f,20,len)).toString('utf8'));}catch{return add('bad','This model is damaged.');}
  const list=k=>Array.isArray(g?.[k])?g[k]:[],need=list('extensionsRequired'),packed=need.filter(e=>/draco|meshopt/i.test(e));
  if(packed.length)add('bad','Its shape is compressed ('+packed.join(', ')+'), which '+(godot?'Godot':'many engines')+' cannot import. Export it again without compression.');
  const away=[...list('images'),...list('buffers')].map(i=>i?.uri).filter(u=>typeof u==='string'&&!/^data:/i.test(u));if(away.length)add('bad','It needs '+(away.length===1?'a file that is':away.length+' files that are')+' not inside it: '+away.slice(0,3).map(u=>tidy(u,80)).join(', ')+'. Export it as one GLB with everything packed in.');
  const tri=list('meshes').map(m=>(Array.isArray(m?.primitives)?m.primitives:[]).reduce((n,p)=>n+((p?.mode??4)===4?(list('accessors')[p.indices??p.attributes?.POSITION]?.count||0)/3:0),0)),used=list('nodes').filter(n=>Number.isInteger(n?.mesh)),total=used.length?used.reduce((n,x)=>n+(tri[x.mesh]||0),0):tri.reduce((a,b)=>a+b,0);
  if(!total)add('warn','There is no visible shape in it.');else if(total>HEAVY)add('warn',num(total)+' triangles is a lot for one object. Ask for a lighter version unless it is seen up close.');else add('ok',num(total)+' triangles');
  let top=0;for(const i of list('images').slice(0,64)){const v=list('bufferViews')[i?.bufferView];if(!v)continue;const wh=imageSize(await part(f,20+len+8+(v.byteOffset||0),Math.min(v.byteLength||0,65536)));if(wh)top=Math.max(top,...wh);}
  if(top>BIG)add('warn','Its largest texture is '+num(top)+' px. That uses a lot of graphics memory.');else if(top)add('ok','Largest texture is '+num(top)+' px');
}
export async function checkFile(file,{godot=true}={}){
  const out=[],add=(level,text)=>out.push({level,text}),type=ext(file),s=await stat(file),f=await open(file,'r');
  try{
    if(godot){if(GODOT.has(type))add('ok','Godot can import '+type.toUpperCase()+' files'+(type==='blend'?' if Blender is installed':''));else if(BETTER[type])add('bad','Godot cannot import '+type.toUpperCase()+' files. Keep this one as the original and export '+BETTER[type]+' for the game.');else add('warn','Godot does not import '+type.toUpperCase()+' files as art or sound.');}
    const b=await part(f,0,65536),want=SAME[type]||type,is=b.length>=12?MAGIC.find(([,t])=>t(b))?.[0]:null;
    if(CHECKED.has(want)&&is!==want){add('bad',is?'The name says '+type.toUpperCase()+', but inside it is '+is.toUpperCase()+'. Save it again in the right format.':'This does not look like a real '+type.toUpperCase()+' file. It may be damaged.');return out;}
    if(want==='glb')await checkModel(f,s.size,add,godot);
    const wh=['png','jpg','webp'].includes(want)&&imageSize(b);if(wh)add(Math.max(...wh)>BIG?'warn':'ok',num(wh[0])+' × '+num(wh[1])+' px'+(Math.max(...wh)>BIG?' is larger than most games need. It uses a lot of graphics memory.':''));
    if(want==='wav')for(let i=12;i+24<b.length;){const size=b.readUInt32LE(i+4);if(b.toString('latin1',i,i+4)==='fmt '){const how=b.readUInt16LE(i+8),tracks=b.readUInt16LE(i+10);if(godot&&![1,3].includes(how))add('bad','Godot cannot import this kind of WAV. Export it as plain 16-bit PCM.');else if(godot&&tracks>2)add('bad','Godot only imports mono and stereo WAV files, and this one has '+tracks+' channels.');else add('ok',num(b.readUInt32LE(i+12))+' Hz, '+(b.readUInt16LE(i+10)===1?'mono':b.readUInt16LE(i+10)+' channels'));break;}i+=8+size+size%2;}
    if(godot&&type==='ogg'&&b.includes('OpusHead'))add('bad','This OGG holds Opus sound, and Godot only imports Vorbis. Export it as OGG Vorbis.');
    if(type==='wav'&&s.size>20e6)add('warn','This is long for a WAV. OGG is much smaller for music and speech.');
    if(s.size>100*1024*1024)add('warn','It is over 100 MB, and GitHub refuses files that large unless the project uses Git LFS.');
    return out;
  }finally{await f.close();}
}
const licenseChecks=r=>{
  const l=LICENSES[r.license],out=[];if(!l)return [{level:'need',text:'Choose the license.'}];
  if(l.stop)out.push({level:'bad',text:'This license does not allow a game that is sold.'});if(l.credit&&!r.credit)out.push({level:'need',text:'This license needs credit. Write who to name.'});
  if(l.share)out.push({level:'warn',text:'Changed versions of this file must be shared under the same license.'});if(r.license!=='own'&&!r.source)out.push({level:'warn',text:'Write where it came from, so the license can be checked later.'});return out;
};
// Where a project already has this exact file, and if Godot could import it.
export async function findUses(file,hash,projects,{max=60000}={}){
  const size=(await stat(file)).size,uses=[];let more=false;
  for(const p of projects){
    const queue=[''];let seen=0;
    while(queue.length&&!more){const rel=queue.shift();let list=[];try{list=await readdir(path.join(p.path,rel),{withFileTypes:true});}catch{continue;}
      for(const e of list){if(e.name.startsWith('.')||e.name==='node_modules'||e.isSymbolicLink())continue;const at=rel?rel+'/'+e.name:e.name;if(e.isDirectory()){queue.push(at);continue;}
        if(++seen>max){more=true;break;}if(!e.isFile()||ext(e.name)!==ext(file))continue;const full=path.join(p.path,at);
        try{if((await stat(full)).size!==size||await hashOf(full)!==hash)continue;}catch{continue;}
        let engine='';try{engine=/^valid=false/m.test(await readFile(full+'.import','utf8'))?'failed':'imported';}catch{}uses.push({project:p.name,path:at,engine});}
    }
  }
  return {uses:uses.slice(0,20),more};
}
async function copiesOf(dir,file,hash){
  const size=(await stat(file)).size,base=await realpath(dir),out=[],queue=[base];
  while(queue.length&&out.length<5){const at=queue.shift();let list=[];try{list=await readdir(at,{withFileTypes:true});}catch{continue;}for(const e of list){const full=path.join(at,e.name);if(e.name.startsWith('.')||e.isSymbolicLink())continue;if(e.isDirectory())queue.push(full);else if(full!==file&&e.isFile())try{if((await stat(full)).size===size&&await hashOf(full)===hash)out.push(path.relative(base,full).split(path.sep).join('/'));}catch{}}}
  return out;
}
export const view=(r,state)=>({status:state,license:r.license,source:r.source,credit:r.credit});
// Everything the page shows about one file.
export async function inspect(dir,rel,projects,{godot=true}={}){
  const file=await findAsset(dir,rel),text=await noteText(file);if(text===null)throw fail('The note beside this file cannot be used. It may be too long, or a link.',409);
  const r=readReview(text),s=await stat(file),hash=await hashOf(file),copies=await copiesOf(dir,file,hash),found=await findUses(file,hash,projects);
  const checks=[...licenseChecks(r),...await checkFile(file,{godot}),...copies.map(c=>({level:'warn',text:'The library has the same file twice. The other one is '+c+'.'})),...found.uses.filter(u=>u.engine==='failed').map(u=>({level:'bad',text:'Godot could not import it in '+u.project+', at '+u.path+'.'}))];
  return {review:view(r,await stateOf(file,r,s,{sure:true})),file:hash,checks,uses:found.uses,partial:found.more,log:readLog(text)};
}
let line=Promise.resolve();
// Saves what a person decided. "file" is the fingerprint of what they looked at.
export function decide(dir,rel,change,options){const next=line.then(()=>decideNow(dir,rel,change,options));line=next.catch(()=>{});return next;}
async function decideNow(dir,rel,{file:seen,status,license,source,credit,comment,anyway},{godot=true,today=new Date()}={}){
  const file=await findAsset(dir,rel),text=await noteText(file);if(text===null)throw fail('The note beside this file cannot be used. It may be too long, or a link.',409);
  if(status!==undefined&&!Object.hasOwn(STATUSES,status))throw fail('Choose one of the listed results.');if(license!==undefined&&license!==''&&!Object.hasOwn(LICENSES,license))throw fail('Choose a license from the list.');
  const hash=await hashOf(file);if(seen!==hash)throw fail('This file changed while you were looking. Open it again first.',409);
  const old=readReview(text),before=await stateOf(file,old,await stat(file),{sure:true}),r={...old,...(license!==undefined?{license}:{}),...(source!==undefined?{source:tidy(source,500)}:{}),...(credit!==undefined?{credit:tidy(credit,500)}:{})},words=tidy(comment,1000),change={license:r.license,source:r.source,credit:r.credit};
  if(status==='works'&&!approvedish(before))throw fail('Approve this file first.',409);if(status==='changes'&&!words)throw fail('Write what should change.');
  if(status?approvedish(status):approvedish(before)){
    const need=licenseChecks(r).filter(c=>c.level==='need');if(need.length)throw fail(need.map(c=>c.text).join(' '),409);if(r.license==='other'&&!words&&old.license!=='other')throw fail('Write in the comment what this license allows.',409);
    const bad=[...licenseChecks(r),...await checkFile(file,{godot})].filter(c=>c.level==='bad');if(bad.length&&anyway!==true&&(status==='approved'||license!==undefined&&license!==old.license))throw Object.assign(fail(bad.map(c=>c.text).join(' '),409),{bad:true});
  }
  if(status)Object.assign(change,{status,reviewed:today.toISOString(),hash:approvedish(status)?hash:'',size:approvedish(status)?(await stat(file)).size:''});
  let next=writeReview(text||'# '+path.basename(file,path.extname(file))+'\n\n![['+path.basename(file)+']]\n',change);
  const edits=['license','source','credit'].filter(k=>r[k]!==old[k]).map(k=>k==='license'?'License: '+(LICENSES[r.license]?.name||'none'):k==='source'?'Source changed':'Credit changed'),said=[status?STATUSES[status]+(status==='approved'&&anyway===true?', with a known problem':''):'',...edits,words].filter(Boolean).map(s=>s.replace(/[.\s]+$/,'')).join('. ');
  if(said)next=addLog(next,today.toISOString().slice(0,10)+': '+said+'.');if(Buffer.byteLength(next)>MAX_NOTE)throw fail('The note beside this file is full. Shorten it in Obsidian first.',409);
  const temp=path.join(path.dirname(file),'.'+randomUUID()+'.tmp');try{await writeFile(temp,next,{flag:'wx'});await replaceFile(temp,file+'.md');}finally{await rm(temp,{force:true});}
}
