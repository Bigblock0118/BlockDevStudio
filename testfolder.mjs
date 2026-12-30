// Keeps finished test builds in one folder with a section per game, so a sync program can share them.
import {execFile} from 'node:child_process';
import {lstat,mkdir,readdir,rename,rm,stat,statfs,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {download} from './downloads.mjs';
const fail=(message,status=409)=>Object.assign(Error(message),{status}),MAX=5e9;
const there=async p=>{try{return await lstat(p);}catch{return null;}};
export const section=name=>String(name).replace(/[<>:"/\\|?*\u0000-\u001f]/g,' ').replace(/\s+/g,' ').trim().replace(/^[. ]+|[. ]+$/g,'')||'Game';
export async function checkFolder(dir){
  if(typeof dir!=='string'||!path.isAbsolute(dir.trim())||dir.length>400)throw fail('Choose a folder with its full path.',400);dir=path.resolve(dir.trim());
  const s=await stat(dir).catch(()=>null);if(!s?.isDirectory())throw fail('That folder was not found.',404);
  for(let at=dir;;at=path.dirname(at)){if(await there(path.join(at,'.git')))throw fail('That folder is inside a Git project. Choose one outside, so builds do not end up in the code.');if(at===path.dirname(at))return dir;}
}
export const nameOf=b=>String(b.at||'').slice(0,10).replace(/[^\d-]/g,'')+' '+b.sha.slice(0,7);
export async function saved(root,game,b){const dir=path.join(root,section(game),nameOf(b));return (await there(dir))?.isDirectory()?dir:null;}
const run=(exe,args)=>new Promise((ok,no)=>execFile(exe,args,{timeout:300e3,maxBuffer:32e6,windowsHide:true},(e,out)=>e?no(fail('The build could not be unpacked. Is there enough free space?')):ok(String(out))));
// Windows has its own tar, which reads zip files.
export async function unpack(zip,to){
  const win=process.platform==='win32',exe=win?path.join(process.env.SystemRoot||'C:\\Windows','System32','tar.exe'):'unzip';
  const names=(await run(exe,win?['-tf',zip]:['-Z1',zip])).split(/\r?\n/).filter(Boolean);
  if(!names.length||names.some(n=>/^[\\/]|^[a-z]:/i.test(n)||n.split(/[\\/]/).includes('..')))throw fail('The build holds files with unsafe names, so it was not unpacked.');
  await mkdir(to);await run(exe,win?['-xf',zip,'-C',to]:['-q',zip,'-d',to]);
  for(const e of await readdir(to,{recursive:true,withFileTypes:true}))if(!e.isFile()&&!e.isDirectory())throw fail('The build holds a link to another place, so it was not kept.');
}
export async function saveBuild(gh,repo,root,game,b,file,{progress,get=download}={}){
  root=await checkFolder(root);const sum=/^sha256:([0-9a-f]{64})$/.exec(file?.digest||'')?.[1];
  if(!Number.isInteger(file?.id)||!sum||!(file.size>0&&file.size<MAX))throw fail('GitHub does not list a checksum for this build, so it cannot be saved from here. Use Get the build.');
  const old=await saved(root,game,b);if(old)return old;
  // A game often unpacks to several times its download.
  const disk=await statfs(root).catch(()=>null);if(disk&&disk.bavail*disk.bsize<file.size*8)throw fail('There is not enough free space for this build. Clear out some old builds first.');
  const home=path.join(root,section(game)),dir=path.join(home,nameOf(b)),work=path.join(home,'.saving-'+b.sha.slice(0,7));await mkdir(home,{recursive:true});await rm(work,{recursive:true,force:true});await mkdir(work);
  try{
    const zip=path.join(work,'build.zip');await get(gh,'repos/'+repo+'/actions/artifacts/'+file.id+'/zip',zip,{size:file.size,sum,progress});
    let out=path.join(work,'a');await unpack(zip,out);await rm(zip);
    // Many games zip the build once more. Open that one too, so it is ready to play.
    const inside=await readdir(out);if(inside.length===1&&/\.zip$/i.test(inside[0])){const next=path.join(work,'b');await unpack(path.join(out,inside[0]),next);out=next;}
    await writeFile(path.join(out,'About this build.txt'),game+', test build '+b.sha.slice(0,9)+'\r\nMade '+(b.at||'')+'\r\n\r\nNew in this build:\r\n'+b.news.map(u=>'- '+u.title+' ('+u.by+')').join('\r\n')+'\r\n',{flag:'wx'}).catch(e=>{if(e.code!=='EEXIST')throw e;});
    await rename(out,dir);return dir;
  }finally{await rm(work,{recursive:true,force:true}).catch(()=>{});}
}
