// Makes 3D models with Meshy's own command line tool, on the credits of the account the person signed in with.
// Credits are spent only after the person agrees to a price, once per press, and an unclear start is never sent again.
import {execFile} from 'node:child_process';
import {createReadStream,existsSync,readFileSync} from 'node:fs';
import {mkdir,rm,stat} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {findCommand,nativeExecutable} from './providers.mjs';

export const MESHY_VERSION='1.2.0';
const fail=(message,status=409)=>Object.assign(Error(message),{status}),isTask=v=>typeof v==='string'&&/^[\w-]{8,80}$/.test(v);
// npm puts a shim in the way, so the real program is looked up beside it. The shim itself is never run.
export function findMeshy(env=process.env,win=process.platform==='win32',arch=process.arch){
  const file=findCommand(['meshy'],env,win);if(!file)return null;if(!win)return file;if(nativeExecutable(file))return file;
  const pkg=path.join(path.dirname(file),'node_modules','meshy-cli'),name='cli-win32-'+arch;
  try{if(JSON.parse(readFileSync(path.join(pkg,'package.json'),'utf8')).name!=='meshy-cli')return null;}catch{return null;}
  return [path.join(pkg,'node_modules'),path.dirname(pkg)].map(d=>path.join(d,'@meshy-ai',name,'bin','meshy.exe')).find(f=>existsSync(f))||null;
}
// Keys and other addresses from the environment are left out, so only the browser sign-in counts.
export function meshyEnv(env=process.env){return {...Object.fromEntries(Object.entries(env).filter(([k])=>!/^(DSH_)?MESHY_/i.test(k)||/^MESHY_CONFIG_DIR$/i.test(k))),MESHY_CLI_NO_UPDATE_NOTIFIER:'1'};}
export function runMeshy(exe,args,{cwd,signal,timeout=60000}={}){
  return new Promise(resolve=>execFile(exe,['--format','json','--no-update-check',...args],{cwd,env:meshyEnv(),signal,timeout,maxBuffer:8*1024*1024,windowsHide:true,shell:false},(e,out='')=>{
    let data=null;try{data=JSON.parse(out);}catch{}resolve({code:e?typeof e.code==='number'?e.code:null:0,result:data?.result||{},error:data?.error||null,read:!!data});}));
}
const why=r=>({3:'Sign in to Meshy again.',9:'Meshy says there are not enough credits, or your plan does not include this.'})[r.code]||(typeof r.error?.message==='string'?'Meshy said: '+r.error.message.replace(/\s+/g,' ').slice(0,300):'Meshy’s tool stopped without a reason.');

export function createMeshy({dir,jobs,save,keep,find=findMeshy,run=runMeshy,now=()=>new Date().toISOString()}){
  const quotes=new Map(),working=new Map();
  const tool=()=>{const exe=find();if(!exe)throw fail('Meshy’s tool is not installed yet.');return exe;};
  const room=async name=>{const at=path.join(dir,name);await mkdir(at,{recursive:true});return at;}; // An empty folder, so words can never be taken for a file.
  async function state(){
    const exe=find();if(!exe)return {state:'missing'};const cwd=await room('idle');
    const who=await run(exe,['auth','status'],{cwd});if(who.result.authenticated!==true)return {state:'signin'};
    const b=await run(exe,['balance','get'],{cwd});return {state:'ready',credits:Number.isFinite(b.result.balance)?b.result.balance:null};
  }
  // Asks for the price. This sends nothing to Meshy and costs nothing.
  async function price(prompt){
    const exe=tool(),r=await run(exe,['make','--dry-run','--',prompt],{cwd:await room('idle')}),credits=r.result.estimated_credits;
    if(r.code!==0||r.result.route!=='text'||!Number.isInteger(credits)||credits<0)throw fail(r.code?why(r):'Meshy gave no clear price for this, so it was not started. Describe the model in words.');
    for(const [k,q] of quotes)if(Date.now()-q.at>600000)quotes.delete(k);
    const id=randomUUID();quotes.set(id,{prompt,credits,at:Date.now()});return {quote:id,credits};
  }
  async function start({quote,credits,name,to}){
    const q=quotes.get(quote);if(!q||Date.now()-q.at>600000)throw fail('That price is too old. Ask for the cost again.');if(q.credits!==credits)throw fail('The price does not match. Ask for the cost again.');
    if(working.size>=3)throw fail('Three models are being made already. Wait for one to finish.');
    const exe=tool();quotes.delete(quote); // One agreement starts one model.
    const job={id:randomUUID(),prompt:q.prompt,credits:q.credits,name,to,status:'starting',createdAt:now()};jobs.unshift(job);jobs.splice(100);await save();
    follow(job,async signal=>{
      // Stopping the app does not stop this step, since a cut-off start could still cost credits.
      const r=await run(exe,['make','--max-credits',String(q.credits),'--timeout','0','--',q.prompt],{cwd:await room('idle'),timeout:180000});
      if(isTask(r.result.task_id)){job.task=r.result.task_id;job.status='making';await save();return finish(job,exe,signal);}
      // Only an answer that clearly says no counts as not started.
      if(r.read&&r.code!==10&&r.error&&r.error.code!=='submission_unknown'&&(r.code===3||r.code===9||r.error.http_status>=400&&r.error.http_status<500)){job.status='failed';job.error=why(r);}
      else{job.status='unsure';job.error='It is not clear if Meshy started this, so it was not sent again. Look at your models on meshy.ai before you try once more.';}
    });return job;
  }
  async function finish(job,exe,signal){
    const at=await room(job.id),file=path.join(at,'model.glb'),r=await run(exe,['tasks','wait',job.task,'--timeout','3600','-o',file,'--workspace',at],{cwd:at,signal,timeout:3700000});if(signal.aborted)return;
    if(Number.isFinite(r.result.task?.consumed_credits))job.credits=r.result.task.consumed_credits;
    const size=(await stat(file).catch(()=>null))?.size;
    if(r.code===0&&size){try{job.path=(await keep(job,createReadStream(file))).path;job.status='done';delete job.error;await rm(at,{recursive:true,force:true});}catch(e){job.status='stuck';job.error='The model is ready, but it could not be saved: '+e.message;}return;}
    if(['FAILED','CANCELED'].includes(r.result.task?.status)){job.status='failed';job.error='Meshy could not make this model.';return;}
    job.status='stuck';job.error=(r.code===0?'Meshy sent no file for this model.':r.code===8?'Meshy is still working on it.':why(r))+' It is kept on Meshy. Getting it again costs nothing.';
  }
  function follow(job,work){
    const stop=new AbortController();working.set(job.id,stop);
    void work(stop.signal).catch(()=>{if(!stop.signal.aborted){job.status=job.task?'stuck':'unsure';job.error=job.task?'The model could not be fetched. Getting it again costs nothing.':'It is not clear if Meshy started this. Look at your models on meshy.ai before you try once more.';}}).finally(async()=>{working.delete(job.id);await save().catch(()=>{});});
  }
  // Fetches a model that was already paid for. It never makes a new one.
  async function again(id){const job=jobs.find(j=>j.id===id);if(!job)throw fail('That model is not in the list.',404);if(!job.task||job.status!=='stuck'||working.has(id))throw fail('There is nothing to fetch for this one.');const exe=tool();job.status='making';delete job.error;await save();follow(job,signal=>finish(job,exe,signal));return job;}
  async function forget(id){if(working.has(id))throw fail('This one is still being made.');const i=jobs.findIndex(j=>j.id===id);if(i<0)throw fail('That model is not in the list.',404);jobs.splice(i,1);await rm(path.join(dir,id),{recursive:true,force:true});await save();}
  // After a restart, models Meshy was already making are picked up again.
  async function resume(){
    const exe=find();for(const job of jobs){if(job.status==='starting'){job.status='unsure';job.error='The app closed while this was starting. Look at your models on meshy.ai before you try once more.';}
      if(job.status==='making'){if(exe)follow(job,signal=>finish(job,exe,signal));else{job.status='stuck';job.error='Meshy’s tool is not installed. Getting it again costs nothing.';}}}
    await save();
  }
  return {state,price,start,again,forget,resume,stop(){for(const s of working.values())s.abort();},busy:()=>working.size};
}
