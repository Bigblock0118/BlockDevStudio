// How much memory other programs hold on the graphics card. A number only, never which programs they are.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {findCommand,nativeExecutable,OLLAMA} from './providers.mjs';
const run=promisify(execFile);
export function readMemory(text){const rows=String(text).trim().split(/\r?\n/).map(l=>l.split(',').map(Number)).filter(r=>r.length===2&&r.every(Number.isFinite)&&r[1]>0);return rows.length?{used:rows[0][0],total:rows[0][1]}:null;}
export function createGpu({exec=run,find=()=>findCommand(['nvidia-smi']),get=fetch,every=8000}={}){
  let last={at:0,value:null};
  async function look(){
    const exe=find();if(!nativeExecutable(exe))return null;
    try{
      const m=readMemory((await exec(exe,['--query-gpu=memory.used,memory.total','--format=csv,noheader,nounits'],{timeout:5000,windowsHide:true})).stdout);if(!m)return null;
      // What Ollama itself has loaded does not count as someone else's.
      const own=await get(OLLAMA+'/api/ps',{signal:AbortSignal.timeout(2000),redirect:'error'}).then(r=>r.ok?r.json():{}).then(d=>(d.models||[]).reduce((n,x)=>n+(Number(x.size_vram)||0),0)/1048576,()=>0);
      return {total:m.total,other:Math.max(0,m.used-own)};
    }catch{return null;}
  }
  return {async read(){if(Date.now()-last.at>every)last={at:Date.now(),value:await look()};return last.value;}};
}
// Asks Ollama to let go of a model, so a game gets the memory back.
export const unload=(model,get=fetch)=>get(OLLAMA+'/api/generate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model,keep_alive:0}),signal:AbortSignal.timeout(5000),redirect:'error'}).then(()=>{},()=>{});
