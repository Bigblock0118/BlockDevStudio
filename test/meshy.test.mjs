import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createMeshy,findMeshy,meshyEnv} from '../meshy.mjs';
const TASK='0193aaaa-1111-7222-8333-444455556666';
async function shop(answers,{jobs=[]}={}){
  const dir=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-meshy-'))),calls=[],kept=[];
  const m=createMeshy({dir,jobs,save:async()=>{},find:()=>'meshy',run:async(exe,args,o)=>{
    calls.push(args);const kind=args[0]==='make'?args.includes('--dry-run')?'price':'make':args[0]==='tasks'?'wait':args[0],a=answers[kind],r=typeof a==='function'?a():a;
    if(kind==='wait'&&r.file)await writeFile(args[args.indexOf('-o')+1],r.file);return {code:0,result:{},error:null,read:true,...r};},
    keep:async(job,from)=>{let t='';for await(const c of from)t+=c;kept.push([job.name,t]);return {path:'Models/'+job.name+'.glb'};}});
  const settle=async()=>{for(let i=0;i<200&&m.busy();i++)await new Promise(r=>setTimeout(r,5));};
  return {m,dir,jobs,calls,kept,settle,makes:()=>calls.filter(c=>c[0]==='make'&&!c.includes('--dry-run')).length,end:()=>rm(dir,{recursive:true,force:true})};
}
const price={result:{route:'text',estimated_credits:30}},accepted={code:8,result:{task_id:TASK},error:{code:'timed_out'}},done={file:'glb',result:{task:{status:'SUCCEEDED',consumed_credits:28}}};
test('a model is made only at the agreed price, once, and saved',async()=>{
  const s=await shop({price,make:accepted,wait:done});
  try{
    const q=await s.m.price('--max-credits 999');assert.equal(q.credits,30);assert.deepEqual(s.calls[0].slice(-2),['--','--max-credits 999']);
    await assert.rejects(s.m.start({quote:q.quote,credits:5,name:'Barrel',to:'a'}),/does not match/);await assert.rejects(s.m.start({quote:'x',credits:30,name:'Barrel',to:'a'}),/too old/);assert.equal(s.makes(),0);
    await s.m.start({quote:q.quote,credits:30,name:'Barrel',to:'a'});await assert.rejects(s.m.start({quote:q.quote,credits:30,name:'Barrel',to:'a'}),/too old/);await s.settle();
    assert.equal(s.makes(),1);const make=s.calls.find(c=>c[0]==='make'&&!c.includes('--dry-run'));assert.equal(make[make.indexOf('--max-credits')+1],'30');
    assert.deepEqual(s.kept,[['Barrel','glb']]);assert.equal(s.jobs[0].status,'done');assert.equal(s.jobs[0].credits,28);assert.equal(s.jobs[0].path,'Models/Barrel.glb');
  }finally{await s.end();}
});
test('an unclear start is never sent again, and a clear no is not a charge',async()=>{
  for(const [make,want] of [[{code:10,error:{code:'submission_unknown'}},'unsure'],[{code:null,read:false},'unsure'],[{code:1,error:{code:'server',http_status:502}},'unsure'],[{code:9,error:{code:'credit',http_status:402}},'failed'],[{code:3,error:{code:'auth'}},'failed']]){
    const s=await shop({price,make});try{const q=await s.m.price('barrel');await s.m.start({quote:q.quote,credits:30,name:'B',to:'a'});await s.settle();assert.equal(s.jobs[0].status,want);assert.equal(s.makes(),1);await assert.rejects(s.m.again(s.jobs[0].id),/nothing to fetch/);}finally{await s.end();}
  }
});
test('a paid model can be fetched again after a problem or a restart, without a new one',async()=>{
  let wait={code:1,result:{task:{status:'SUCCEEDED'}},error:{message:'no link'}};const s=await shop({price,make:accepted,wait:()=>wait});
  try{const q=await s.m.price('barrel');await s.m.start({quote:q.quote,credits:30,name:'B',to:'a'});await s.settle();assert.equal(s.jobs[0].status,'stuck');wait=done;await s.m.again(s.jobs[0].id);await s.settle();assert.equal(s.jobs[0].status,'done');assert.equal(s.makes(),1);}finally{await s.end();}
  const r=await shop({wait:done},{jobs:[{id:'one',name:'A',task:TASK,status:'making'},{id:'two',name:'B',status:'starting'}]});
  try{await r.m.resume();await r.settle();assert.deepEqual(r.jobs.map(j=>j.status),['done','unsure']);assert.equal(r.makes(),0);}finally{await r.end();}
});
test('a price that is really for a picture file is refused, and keys are not passed on',async()=>{
  const s=await shop({price:{result:{route:'image',estimated_credits:30}},auth:{result:{authenticated:false}}});try{await assert.rejects(s.m.price('C:\\me\\photo.png'),/no clear price/);assert.deepEqual(await s.m.state(),{state:'signin'});}finally{await s.end();}
  assert.deepEqual(meshyEnv({PATH:'x',MESHY_API_KEY:'secret',DSH_MESHY_CREDENTIAL:'s',MESHY_BASE_URL_V2:'http://e'}),{PATH:'x',MESHY_CLI_NO_UPDATE_NOTIFIER:'1'});
});
test('on Windows the real program beside the npm shim is used, never the shim',async()=>{
  const dir=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-meshy-'))),pkg=path.join(dir,'node_modules','meshy-cli'),bin=path.join(pkg,'node_modules','@meshy-ai','cli-win32-x64','bin');
  try{await writeFile(path.join(dir,'meshy.cmd'),'x',{mode:0o755});assert.equal(findMeshy({PATH:dir},true,'x64'),null);await mkdir(bin,{recursive:true});await writeFile(path.join(pkg,'package.json'),'{"name":"meshy-cli"}');await writeFile(path.join(bin,'meshy.exe'),'x');assert.equal(findMeshy({PATH:dir},true,'x64'),path.join(bin,'meshy.exe'));}finally{await rm(dir,{recursive:true,force:true});}
});
