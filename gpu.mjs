// How much memory other programs hold on the graphics card. A number only, never which programs they are.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {findCommand,nativeExecutable,OLLAMA} from './providers.mjs';
const run=promisify(execFile);
export function readMemory(text){const rows=String(text).trim().split(/\r?\n/).map(l=>l.split(',').map(Number)).filter(r=>r.length===2&&r.every(Number.isFinite)&&r[1]>0);return rows.length?{used:rows[0][0],total:rows[0][1]}:null;}
// Ollama reports far less than some models really take, such as gemma4. Windows knows what each program holds.
const TOOLS=(env=process.env)=>{const at=(env.SystemRoot||'C:\\Windows')+'\\System32\\';return {counter:at+'typeperf.exe',list:at+'tasklist.exe'};},cells=line=>[...String(line).matchAll(/"([^"]*)"/g)].map(m=>m[1]);
export function heldBy(counters,programs){
  const pids=new Set(String(programs).split(/\r?\n/).map(cells).filter(c=>/^(?:ollama[\w .-]*|llama-server)\.exe$/i.test(c[0]||'')).map(c=>c[1])),rows=String(counters).split(/\r?\n/).map(cells).filter(c=>c.length>1),at=rows.findIndex(r=>r.some(c=>/pid_\d+/.test(c)));
  if(at<0||!rows[at+1])return 0;return rows[at].reduce((n,c,i)=>n+(pids.has(c.match(/pid_(\d+)/)?.[1])?Number(rows[at+1][i])||0:0),0)/1048576;
}
export function createGpu({exec=run,find=()=>findCommand(['nvidia-smi']),get=fetch,every=8000,windows=process.platform==='win32'}={}){
  let last={at:0,value:null};
  async function look(){
    const exe=find();if(!nativeExecutable(exe))return null;
    try{
      const m=readMemory((await exec(exe,['--query-gpu=memory.used,memory.total','--format=csv,noheader,nounits'],{timeout:5000,windowsHide:true})).stdout);if(!m)return null;
      // What Ollama itself has loaded does not count as someone else's.
      let own=await get(OLLAMA+'/api/ps',{signal:AbortSignal.timeout(2000),redirect:'error'}).then(r=>r.ok?r.json():{}).then(d=>(d.models||[]).reduce((n,x)=>n+(Number(x.size_vram)||0),0)/1048576,()=>0);
      if(own&&windows){const t=TOOLS(),o={timeout:8000,windowsHide:true,maxBuffer:4*1024*1024};own=Math.max(own,await Promise.all([exec(t.counter,['\\GPU Process Memory(*)\\Dedicated Usage','-sc','1'],o),exec(t.list,['/FO','CSV','/NH'],o)]).then(([c,p])=>heldBy(c.stdout,p.stdout),()=>0));}
      return {total:m.total,other:Math.max(0,Math.round(m.used-own))};
    }catch{return null;}
  }
  let going=null;return {async read(){if(Date.now()-last.at>every)going||=look().then(value=>{last={at:Date.now(),value};}).finally(()=>{going=null;});await going;return last.value;}};
}
// Whether a model fits on this card as a whole, with room for what it reads. Only then is it fast.
export const fitsCard=(size,total)=>size>0&&total>0&&size/1048576*1.15+1536<=total;
// Asks Ollama to let go of a model, so a game gets the memory back.
export const unload=(model,get=fetch)=>get(OLLAMA+'/api/generate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model,keep_alive:0}),signal:AbortSignal.timeout(5000),redirect:'error'}).then(()=>{},()=>{});
