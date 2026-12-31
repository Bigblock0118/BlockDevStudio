import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {Worker,isMainThread,parentPort} from 'node:worker_threads';
import {EventEmitter,once} from 'node:events';
import http from 'node:http';
import {Readable} from 'node:stream';

// Run the real HTTP and desktop message handlers with in-memory transports.
// No provider installation, user profile, network interface or real project needed.
if(!isMainThread){
  const desktop=process.parentPort=new EventEmitter();
  desktop.postMessage=m=>{
    if(m.type==='phoneAuthorize')desktop.emit('message',{data:{type:'phoneAuthorized',id:m.id,ok:true}});
    else if(['ready','phoneView','phoneResult'].includes(m.type))parentPort.postMessage(m);
  };
  http.Server.prototype.listen=function(port,host,start){
    let token;
    parentPort.on('message',data=>{
      if(!data.url)return desktop.emit('message',{data});
      const req=Object.assign(Readable.from([Buffer.from(JSON.stringify(data.body||{}))]),{
        method:data.body?'POST':'GET',url:data.url,headers:{host:host+':'+port,'x-forge-token':token}});
      this.emit('request',req,{setHeader(){},writeHead(status){this.status=status;},end(json){
        const result=JSON.parse(json);token??=result.token;parentPort.postMessage({status:this.status,result});
      }});
    });
    start();
  };
  await import('../server.mjs');
}else test('desktop IPC and PC clicks enforce the same project, edit and agent controls and stop the same work',{timeout:10000},async t=>{
  const dir=await mkdtemp(resolve('.phone-server-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  await writeFile(join(dir,'state.json'),JSON.stringify({
    projects:[{id:'p',name:'Game',path:dir}],settings:{agents:{claude:{off:true},codex:{deny:['edit']},gemini:{keepOut:['p']}}},
    tasks:['one','two'].map(id=>({id,projectId:'p',provider:'codex',title:'Lights',prompt:'private',status:'waiting',
      ask:{question:'Which?',options:[],context:'private'}}))
  }));
  const worker=new Worker(new URL(import.meta.url),{env:{FORGE_DATA_DIR:dir,USERPROFILE:dir,HOME:dir,TEMP:dir,TMP:dir}});
  try{
    assert.equal((await once(worker,'message'))[0].type,'ready');
    async function send(data){
      worker.postMessage(data);
      return (await once(worker,'message'))[0];
    }
    let sequence=0;
    const act=async action=>(await send({type:'phoneAction',id:++sequence,phoneId:3,action:{...action,sequence}})).result;
    await send({url:'/api/bootstrap'});
    const {view}=await send('phoneView');
    assert.equal(view.tasks[0].question.question,'Which?');
    assert.doesNotMatch(JSON.stringify(view),/private/);
    for(const agent of ['claude','codex','gemini']){
      const {status}=await send({url:'/api/tasks',body:{provider:agent,projectId:'p',prompt:'Lights',title:'Lights',edit:true}});
      assert.equal(status,403);
      assert.deepEqual(await act({action:'start',agent,projectId:'p',text:'Lights',edit:true,reviewer:'copilot'}),[status]);
    }
    assert.equal((await send({url:'/api/tasks/one/cancel',body:{}})).status,200);
    assert.deepEqual(await act({action:'stop',taskId:'two'}),[200,{taskId:'two'}]);
    const {result:{state}}=await send({url:'/api/state'});
    assert.deepEqual(state.tasks.map(t=>t.status),['cancelled','cancelled']);
    assert.equal(state.phoneAudit[0].phoneId,3);
    assert.equal(state.phoneSequences[3],4);
  }finally{await worker.terminate();}
});
