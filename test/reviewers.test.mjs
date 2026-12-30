import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {spawn,execFileSync} from 'node:child_process';
import {existsSync,writeFileSync} from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {mkdtemp,mkdir,readFile,readdir,realpath,rm,writeFile} from 'node:fs/promises';
import {copilotArgs,fileList,geminiArgs,paidRoute,plainPaths,runReviewer} from '../reviewers.mjs';
const id='0a1b2c3d-1111-4222-8333-444455556666';
// A stand-in for the real program. No account or plan is used.
function fake(lines,{code=0,hang=false,sheet=null}={}){
  const seen={};return {seen,stop:c=>{c.exitCode=1;c.stdout.end();c.emit('close',1);seen.stopped=true;},spawn:(file,args,options)=>{
    const c=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough(),stderr:new PassThrough(),exitCode:null,signalCode:null});Object.assign(seen,{file,args,options,input:''});c.stdin.on('data',d=>seen.input+=d);
    if(sheet)writeFileSync(args.find(a=>a.startsWith('--usage-output-file=')).slice(20),JSON.stringify(sheet));if(!hang)setImmediate(()=>{for(const l of lines)c.stdout.write((typeof l==='string'?l:JSON.stringify(l))+'\n');c.stderr.write('SECRET account');c.exitCode=code;c.stdout.end();c.emit('close',code);});return c;}};
}
async function go(kind,f,{resume=null,use=null,pictures=[],env={},signal=new AbortController().signal}={}){
  const got={log:'',answer:'',session:null,usage:null,did:[]};let error=null;
  try{await runReviewer(kind,'x.exe','/repo','LOOK AT FIRE',signal,{resume,use,pictures,progress:t=>got.log+=t,answer:t=>got.answer=t,activity:(...a)=>got.did.push(a),usage:u=>got.usage=u,session:s=>got.session=s},{env,spawn:f.spawn,stop:f.stop});}catch(e){error=e.message;}
  return {...got,error};
}
test('Gemini and Copilot get only reading flags, and the prompt stays off the command line',async()=>{
  assert.equal(geminiArgs[geminiArgs.indexOf('--mode')+1],'plan');assert.ok(geminiArgs.includes('--sandbox'));
  assert.deepEqual(copilotArgs.filter(a=>a.startsWith('--available-tools')),['--available-tools=view','--available-tools=grep','--available-tools=glob']);for(const t of ['write','shell','url'])assert.ok(copilotArgs.includes('--deny-tool='+t));
  for(const a of [...geminiArgs,...copilotArgs])assert.doesNotMatch(a,/allow-all|yolo|dangerously|allow-tool|autopilot|accept-edits/);
  for(const kind of ['gemini','copilot']){const f=fake([]);await go(kind,f,{env:{COPILOT_ALLOW_ALL:'true',PATH:'p'}});assert.doesNotMatch(f.seen.args.join(' '),/FIRE/);assert.match(f.seen.input,/do not modify any file[\s\S]*LOOK AT FIRE/);assert.equal(f.seen.options.shell,false);assert.deepEqual(f.seen.options.env,{PATH:'p'});}
});
test('a chosen model and effort reach Gemini and Copilot without changing what they may do',async()=>{
  const g=fake([]),c=fake([]);await go('gemini',g,{use:{model:'pro',effort:'high'}});await go('copilot',c,{use:{model:'big',effort:'low'}});
  assert.deepEqual(g.seen.args,[...geminiArgs,'--model','pro','--effort','high']);const flags=c.seen.args.slice(0,-1);assert.deepEqual(flags,[...copilotArgs.map(a=>a==='auto'?'big':a),'--reasoning-effort','low']);
});
test('Gemini events become an answer, usage and a conversation to continue',async()=>{
  const f=fake([{event:'init',conversation_id:id,init:{}},'not json',{event:'step_update',step_update:{step_type:'agent_response',text_delta:'All '}},{event:'result',result:{status:'SUCCESS',response:'All good.\n',usage:{input_tokens:10,cache_read_tokens:4,output_tokens:2}}}]);
  const r=await go('gemini',f);assert.deepEqual([r.error,r.answer,r.session,r.usage],[null,'All good.',id,{input:10,cached:4,output:2}]);assert.equal(JSON.parse(f.seen.input).event,'user');
  const again=fake([]);await go('gemini',again,{resume:id});assert.deepEqual(again.seen.args.slice(-2),['--conversation',id]);
});
test('Copilot events become an answer, usage and a conversation to continue',async()=>{
  const f=fake([{type:'tool.execution_start',data:{toolName:'view',arguments:{path:'/repo/a/fire.gd'}}},{type:'assistant.message',data:{content:''}},{type:'assistant.message',data:{content:'Fire is fine.'}},{type:'result',sessionId:id,exitCode:0}],{sheet:{modelMetrics:{a:{usage:{inputTokens:5,cacheReadTokens:3,outputTokens:1}},b:{usage:{inputTokens:4}}}}});
  const r=await go('copilot',f);assert.deepEqual([r.error,r.answer,r.session,r.usage],[null,'Fire is fine.',id,{input:9,cached:3,output:1,total:true}]);assert.equal(existsSync(path.dirname(f.seen.args.at(-1).slice(20))),false);assert.deepEqual(r.did[0],['read',path.join('a','fire.gd')]);
  const again=fake([]);await go('copilot',again,{resume:id,pictures:['/p/a.png']});assert.ok(again.seen.args.includes('--attachment=/p/a.png'));assert.ok(again.seen.args.includes('--resume='+id));
});
test('Gemini gets the file names and its answer has no links into the temporary copy',()=>{
  assert.match(fileList(['art/a.png','art/a.png.import','b.gd','bad\nname.gd','main.tscn']),/\nb\.gd\nmain\.tscn\nart\/a\.png\n\n$/);assert.match(fileList(['aaaa.gd','bbbb.gd'],9),/aaaa\.gd\nand 1 more/);assert.equal(fileList(['']),'');
  assert.equal(plainPaths('See [fire.gd](file:///D:/My%20Data/work/ab12/x/fire.gd#L3) and d:\\My Data\\work\\ab12\\x\\b.gd','D:\\My Data\\work\\ab12'),'See fire.gd and x\\b.gd');
  assert.equal(plainPaths('[a](file:///w/1/a.gd), `/w/1/b.gd`, [site](https://x.org/a)','/w/1'),'a, `b.gd`, [site](https://x.org/a)');
});
test('failures are plain, keep no account details, and paid routes never start',async()=>{
  for(const kind of ['gemini','copilot']){
    for(const f of [fake([]),fake([{type:'result',exitCode:1},{event:'result',result:{status:'ERROR',error:'SECRET'}}],{code:1}),fake([{type:'assistant.message',data:{content:'half'}},{event:'step_update',step_update:{step_type:'agent_response',text_delta:'half'}}])]){const r=await go(kind,f);assert.match(r.error,/did not finish with an answer/);assert.doesNotMatch(r.error+r.log,/SECRET/);}
    assert.match((await go(kind,fake([]),{resume:'--yolo'})).error,/cannot be continued/);
    const c=new AbortController(),f=fake([],{hang:true});setTimeout(()=>c.abort(),20);assert.equal((await go(kind,f,{signal:c.signal})).error,null);assert.equal(f.seen.stopped,true);
  }
  const g=fake([]),c=fake([]);assert.match((await go('gemini',g,{env:{gemini_api_key:'k'}})).error,/cost money/);assert.match((await go('copilot',c,{env:{COPILOT_PROVIDER_BASE_URL:'u'}})).error,/cost money/);assert.deepEqual([g.seen,c.seen],[{},{}]);
  assert.equal(paidRoute.gemini({GEMINI_API_KEY:''}),false);assert.equal(paidRoute.copilot({GH_TOKEN:'x',COPILOT_MODEL:'auto'}),false);
});
test('a Gemini task works in a temporary copy that is gone afterwards',{skip:process.platform==='win32'&&'needs a stand-in script that Windows cannot start directly'},async()=>{
  const tmp=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-gemini-'))),dir=path.join(tmp,'game'),bin=path.join(tmp,'bin'),data=path.join(tmp,'data');let child;
  try{
    await mkdir(dir);await mkdir(bin);await writeFile(path.join(dir,'a.gd'),'one\n');const g=(...a)=>execFileSync('git',['-C',dir,'-c','user.name=t','-c','user.email=t@t.invalid',...a],{encoding:'utf8'}).trim();g('init','-q','-b','main');g('add','.');g('commit','-qm','one');await writeFile(path.join(dir,'a.gd'),'two\n');
    await writeFile(path.join(bin,'agy'),`#!${process.execPath}
const fs=require('fs');let p='';process.stdin.on('data',d=>p+=d).on('end',()=>{if(!JSON.parse(p).message.content.includes('instructions.\\na.gd'))process.exit(4);const was=fs.readFileSync('a.gd','utf8').trim();fs.writeFileSync('a.gd','broken');console.log(JSON.stringify({event:'result',result:{status:'SUCCESS',response:'I read '+was+' in '+process.cwd()+' [a.gd](file://'+process.cwd()+'/a.gd)'}}));});
`,{mode:0o755});
    const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));const url='http://127.0.0.1:'+port,env={...process.env,FORGE_PORT:String(port),FORGE_DATA_DIR:data,PATH:bin+path.delimiter+process.env.PATH};for(const k of ['GEMINI_API_KEY','GOOGLE_API_KEY','GOOGLE_GEMINI_BASE_URL'])delete env[k];
    child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env,stdio:['ignore','pipe','inherit']});await new Promise((r,j)=>{child.stdout.once('data',r);child.once('exit',()=>j(Error('Server stopped')));});
    const {token}=await (await fetch(url+'/api/bootstrap')).json(),call=async(route,b)=>{const r=await fetch(url+route,{method:b?'POST':'GET',headers:{'X-Forge-Token':token,'Content-Type':'application/json'},body:b&&JSON.stringify(b)});return {status:r.status,data:await r.json()};};
    const p=(await call('/api/projects',{name:'Game',path:dir})).data;assert.ok((await call('/api/task-agents')).data.some(a=>a.provider==='gemini'));assert.deepEqual((await call('/api/chats',{role:'chat',provider:'gemini',text:'hi',place:{project:p.id}})).status,400);
    assert.equal((await call('/api/tasks',{title:'x',prompt:'x',provider:'gemini',projectId:p.id,edit:true})).status,400);
    const t=(await call('/api/tasks',{title:'Look',prompt:'Look',provider:'gemini',projectId:p.id})).data;assert.equal((await call('/api/tasks/'+t.id+'/run',{confirm:true})).status,200);
    let now;for(let i=0;i<80;i++){now=(await call('/api/state')).data.state.tasks[0];if(['completed','failed'].includes(now.status))break;await new Promise(r=>setTimeout(r,100));}
    assert.equal(now.status,'completed',now.log);assert.equal(now.answer,'I read one in  a.gd');assert.match(now.log,/1 unsaved changes/);assert.equal(now.spare,undefined);
    assert.equal(await readFile(path.join(dir,'a.gd'),'utf8'),'two\n');assert.deepEqual(await readdir(path.join(data,'work')),[]);assert.equal(g('branch','--list'),'* main');
  }finally{if(child&&child.exitCode===null){const gone=new Promise(r=>child.once('exit',r));child.kill();await gone;}await rm(tmp,{recursive:true,force:true});}
});
