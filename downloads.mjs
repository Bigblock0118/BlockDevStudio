// Fetches one file from GitHub with the official GitHub CLI and the person's own sign-in.
// Files of a release need the header below. Files kept by a check are refused with it.
// The file gets its real name only after its checksum matches the one GitHub gave.
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {open,rename,rm} from 'node:fs/promises';
const fail=message=>Object.assign(Error(message),{status:502});
export async function download(gh,route,to,{size,sum,asset=false,stall=60e3,progress=()=>{},start=spawn}){
  const part=to+'.part',out=await open(part,'wx'),hash=createHash('sha256');let got=0;
  try{
    const child=start(gh,['api',...(asset?['-H','Accept: application/octet-stream']:[]),route],{windowsHide:true,shell:false,stdio:['ignore','pipe','ignore'],env:{...process.env,GH_PROMPT_DISABLED:'1'}});
    const ended=new Promise(r=>{child.once('error',()=>r(1));child.once('close',r);});
    // A connection that goes quiet is given up, so the person can try again.
    let quiet=setTimeout(()=>child.kill(),stall);
    try{for await(const c of child.stdout){clearTimeout(quiet);quiet=setTimeout(()=>child.kill(),stall);got+=c.length;if(got>size){child.kill();break;}hash.update(c);await out.write(c);progress(Math.floor(got/size*100));}
    if(await ended!==0)throw fail('It could not be downloaded. Check your internet connection and your GitHub sign-in, then try again.');}finally{clearTimeout(quiet);}
    if(got!==size||hash.digest('hex')!==sum)throw fail('The download does not match what GitHub lists, so it was thrown away. Try again.');
    await out.close();await rename(part,to);return to;
  }catch(e){await out.close().catch(()=>{});await rm(part,{force:true});throw e.status?e:fail('It could not be downloaded.');}
}
