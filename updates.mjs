// Finds and fetches newer versions of this app from its own private GitHub repository.
// The official GitHub CLI does it with the person's own sign-in, so no key is kept here. Nothing installs without a press.
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {copyFile,mkdir,open,readdir,rename,rm} from 'node:fs/promises';
import path from 'node:path';
import {ghApi} from './builds.mjs';

export const HOME='Bigblock0118/BlockDevStudio';
const fail=(message,status=409)=>Object.assign(Error(message),{status}),MAX=600e6;
export const parts=v=>{const m=/^v?(\d{1,5})\.(\d{1,5})\.(\d{1,5})$/.exec(String(v));return m?m.slice(1).map(Number):null;};
export function newer(a,b){const x=parts(a),y=parts(b);if(!x||!y)return false;for(let i=0;i<3;i++)if(x[i]!==y[i])return x[i]>y[i];return false;}
// Reads a release. Only a full version with this app's own installer and its checksum counts.
export function readRelease(r,now){
  const v=parts(r?.tag_name)?.join('.');if(!v||r.draft||r.prerelease)return {newer:false};
  if(!newer(v,now))return {newer:false,version:v};
  const a=(Array.isArray(r.assets)?r.assets:[]).find(a=>a?.name==='BlockDevStudio-Setup-'+v+'.exe'),sum=/^sha256:([0-9a-f]{64})$/.exec(a?.digest||'')?.[1];
  if(!a||!sum||!Number.isInteger(a.id)||!(a.size>0&&a.size<MAX))return {newer:false,version:v,problem:'Version '+v+' has no complete installer yet. Try again later.'};
  return {newer:true,version:v,at:String(r.published_at||'').slice(0,10),notes:String(r.body||'').replace(/\r/g,'').slice(0,4000),file:{id:a.id,name:a.name,size:a.size,sum}};
}
export async function checkUpdate(gh,now,{api=ghApi(gh)}={}){
  try{return readRelease(await api('repos/'+HOME+'/releases/latest'),now);}
  catch(e){if(e.code===404)return {newer:false,problem:'No version was found. Either none is published yet, or your GitHub account was not given access to BlockDevStudio.'};throw e;}
}
// The file gets its real name only after its checksum matches the one GitHub gave.
export async function fetchUpdate(gh,file,dir,{stall=60e3,progress=()=>{},start=spawn}={}){
  await mkdir(dir,{recursive:true});for(const n of await readdir(dir))await rm(path.join(dir,n),{force:true,recursive:true});
  const part=path.join(dir,'download.part'),to=path.join(dir,file.name),out=await open(part,'wx'),hash=createHash('sha256');let size=0;
  try{
    const child=start(gh,['api','-H','Accept: application/octet-stream','repos/'+HOME+'/releases/assets/'+file.id],{windowsHide:true,shell:false,stdio:['ignore','pipe','ignore'],env:{...process.env,GH_PROMPT_DISABLED:'1'}});
    const ended=new Promise(r=>{child.once('error',()=>r(1));child.once('close',r);});
    // A connection that goes quiet is given up, so the person can try again.
    let quiet=setTimeout(()=>child.kill(),stall);
    try{for await(const c of child.stdout){clearTimeout(quiet);quiet=setTimeout(()=>child.kill(),stall);size+=c.length;if(size>file.size){child.kill();break;}hash.update(c);await out.write(c);progress(Math.floor(size/file.size*100));}
    if(await ended!==0)throw fail('The new version could not be downloaded. Check your internet connection and try again.',502);}finally{clearTimeout(quiet);}
    if(size!==file.size||hash.digest('hex')!==file.sum)throw fail('The download does not match what GitHub lists, so it was thrown away. Try again.',502);
    await out.close();await rename(part,to);return to;
  }catch(e){await out.close().catch(()=>{});await rm(part,{force:true});throw e.status?e:fail('The new version could not be downloaded.',502);}
}
// A copy of the saved projects, tasks and chats from just before an update. The last five are kept.
export async function backUp(dataFile,dir,version,now=new Date()){
  await mkdir(dir,{recursive:true});const name='state-'+now.toISOString().replace(/[:.]/g,'-')+'-v'+version+'.json';await copyFile(dataFile,path.join(dir,name));
  const old=(await readdir(dir)).filter(n=>/^state-.+\.json$/.test(n)).sort().slice(0,-5);for(const n of old)await rm(path.join(dir,n),{force:true});return path.join(dir,name);
}
