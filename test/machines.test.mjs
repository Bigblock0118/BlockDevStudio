import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {execFileSync,spawn} from 'node:child_process';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {caller,isNear,machineModels,modelPlace,myAddresses,newMachine,readAddress,splitModel} from '../machines.mjs';

const listen=async s=>{await new Promise(r=>s.listen(0,'127.0.0.1',r));return s.address().port;},close=s=>new Promise(r=>{s.closeAllConnections?.();s.close(r);});

test('addresses: only computers on a private network, in one form',()=>{
  for(const [a,b] of [['192.168.1.20','192.168.1.20:11434'],[' http://192.168.1.20:11434/ ','192.168.1.20:11434'],['Old-Server','old-server:11434'],['old-server.local:5000','old-server.local:5000'],['http://10.0.0.2:80','10.0.0.2:80'],['100.101.1.1','100.101.1.1:11434'],['[fd00::5]','[fd00::5]:11434'],['127.0.0.1:12000','127.0.0.1:12000']])assert.equal(readAddress(a),b);
  for(const a of ['','8.8.8.8','http://134744072','172.32.0.1','169.254.169.254','0.0.0.0','[2001:4860::1]','[::ffff:8.8.8.8]','https://192.168.1.2','ftp://192.168.1.2','http://me:pw@192.168.1.2','192.168.1.2/api','192.168.1.2?x=1','localhost','127.0.0.1','a b',null])assert.throws(()=>readAddress(a),e=>e.status===400,String(a));
  assert.equal(isNear('192.168.0.9'),true);assert.equal(isNear('example.com'),false);
  assert.deepEqual(myAddresses({a:[{family:'IPv4',address:'192.168.1.5',internal:false},{family:'IPv4',address:'127.0.0.1',internal:true},{family:'IPv6',address:'fe80::1',internal:false}],b:[{family:'IPv4',address:'8.8.4.4',internal:false}]}),['192.168.1.5']);
});

test('the list: each computer once, with an id that fits behind a model',()=>{
  const a=newMachine([],{name:'Old  Server!',address:'10.0.0.1'});assert.deepEqual(a,{id:'old-server',name:'Old Server!',address:'10.0.0.1:11434'});
  assert.equal(newMachine([a],{name:'old server',address:'10.0.0.2'}).id,'old-server-2');assert.throws(()=>newMachine([a],{name:'B',address:'http://10.0.0.1'}),/already in the list/);assert.throws(()=>newMachine([a],{name:'OLD SERVER!',address:'10.0.0.3'}),/already has that name/);assert.throws(()=>newMachine([],{name:' ',address:'10.0.0.1'}),/name/);
  assert.deepEqual(splitModel('qwen3.5:9b@old-server'),{model:'qwen3.5:9b',id:'old-server'});assert.equal(modelPlace('qwen3.5:9b').machine,null);assert.equal(modelPlace('q@old-server',[a]).url,'http://10.0.0.1:11434');assert.throws(()=>modelPlace('q@gone',[a]),/no longer in your list/);
});

test('calls: no redirects, no names that point outside, and plain reasons',async()=>{
  let hits=0;const s=http.createServer((q,r)=>{hits++;if(q.url==='/away')return r.writeHead(302,{Location:'/ok'}).end();if(q.url==='/cut'){r.write('{"a"');return setTimeout(()=>r.destroy(),20);}r.end('{"ok":true}');}),port=await listen(s);
  try{
    const to=list=>caller('Box',{lookup:(h,o,done)=>done(null,list),patience:300}),far=[{address:'8.8.8.8',family:4}],near=[{address:'127.0.0.1',family:4}],url='http://box:'+port;
    assert.deepEqual(await (await to([...far,...near])(url+'/ok')).json(),{ok:true});await assert.rejects(to(far)(url+'/ok'),/your own network/);await assert.rejects(caller('Box')('http://8.8.8.8/ok'),/your own network/);
    const r=await to(near)(url+'/away');assert.equal(r.ok,false);assert.equal(hits,2);await assert.rejects(async()=>(await to(near)(url+'/cut')).json(),/connection to Box broke/);
    await assert.rejects(caller('Box',{lookup:(h,o,done)=>done(Object.assign(Error(),{code:'ENOTFOUND'}))})(url),/No computer named that/);
    await assert.rejects(caller('Box',{lookup:()=>{},patience:50})(url),/did not answer/);
    const stop=new AbortController();setTimeout(()=>stop.abort(),20);await assert.rejects(caller('Box',{lookup:()=>{}})(url,{signal:stop.signal}),{name:'AbortError'});
  }finally{await close(s);}
  await assert.rejects(caller('Box')('http://127.0.0.1:'+port+'/ok'),/does not take calls from the network/);
});

test('its models: cloud ones and odd names are left out, and another program is noticed',async()=>{
  let say='';const s=http.createServer((q,r)=>r.end(say)),port=await listen(s),m={id:'b',name:'Box',address:'127.0.0.1:'+port};
  try{
    say=JSON.stringify({models:[{name:'good:9b',size:1},{name:'big:cloud'},{name:'hop:1b',remote_host:'https://ollama.com'},{name:'a@b'},{name:'<b>x'},{name:'blockdevstudio-x'}]});assert.deepEqual((await machineModels(m)).map(x=>x.name),['good:9b']);
    say='<html>';await assert.rejects(machineModels(m),/not like Ollama/);
  }finally{await close(s);}
});

test('a whole task and a chat on another computer, with files changed only here',async()=>{
  const seen=[];let script=[];const says=c=>JSON.stringify({message:{content:c},done:true})+'\n',writes=()=>JSON.stringify({message:{content:'',tool_calls:[{function:{name:'write_file',arguments:{path:'a.txt',content:'two\n'}}}]},done:true})+'\n';
  const s=http.createServer(async(q,r)=>{let d='';for await(const c of q)d+=c;seen.push([q.url,d]);if(q.url==='/api/tags')return r.end('{"models":[{"name":"big:70b","size":1}]}');if(q.url==='/api/show')return r.end('{"capabilities":["tools"],"parameters":"stop \\"x\\"\\nnum_ctx                        65536","model_info":{"a.context_length":262144}}');if(q.url==='/api/pull')return r.end('{"status":"success"}\n');const x=script.shift();if(x)r.end(x);}),far=await listen(s);
  const tmp=await mkdtemp(path.join(os.tmpdir(),'machines-')),game=path.join(tmp,'game'),data=path.join(tmp,'data');await mkdir(game);await writeFile(path.join(game,'a.txt'),'one\n');const git=(...a)=>execFileSync('git',a,{cwd:game,stdio:'pipe'});git('init','-b','main');git('config','user.name','T');git('config','user.email','t@example.com');git('add','.');git('commit','-m','x');
  const spare=net.createServer(),port=await listen(spare);await close(spare);const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,FORGE_PORT:String(port),FORGE_DATA_DIR:data},stdio:['ignore','pipe','pipe']});
  try{
    await new Promise((ok,no)=>{const x=setTimeout(()=>no(Error('Startup timeout')),8000);child.stdout.once('data',()=>{clearTimeout(x);ok();});});
    const url='http://127.0.0.1:'+port,{token}=await (await fetch(url+'/api/bootstrap')).json(),call=async(r,b)=>{const x=await fetch(url+r,{method:b?'POST':'GET',headers:{'X-Forge-Token':token,'Content-Type':'application/json'},...(b?{body:JSON.stringify(b)}:{})});return {status:x.status,body:await x.json()};};
    const wait=async(kind,id,busy)=>{for(let i=0;i<100;i++){const x=(await call('/api/state')).body.state[kind].find(t=>t.id===id);if(!busy.includes(x.status))return x;await new Promise(r=>setTimeout(r,60));}throw Error('Too slow');},done=id=>wait('tasks',id,['queued','running','cancelling']);
    const add={name:'Old server',address:'127.0.0.1:'+far};assert.equal((await call('/api/machines',add)).status,400);assert.equal((await call('/api/machines',{...add,address:'8.8.8.8',confirm:true})).status,400);
    const m=await call('/api/machines',{...add,confirm:true});assert.equal(m.status,201);assert.equal((await call('/api/machines',{...add,confirm:true})).status,409);
    const p=(await call('/api/projects',{name:'Game',path:game})).body,mine=async()=>(await call('/api/task-agents')).body.find(a=>a.model==='big:70b@old-server');let a=await mine();assert.deepEqual([a.name,a.machine,a.tools,a.reach],['big:70b (on Old server)','Old server',true,'project']);
    const make=async()=>(await call('/api/tasks',{title:'x',prompt:'change it',provider:'ollama',model:a.model,projectId:p.id,edit:true})).body,run=async x=>{const r=await call('/api/tasks/'+x.id+'/run',{confirm:true});assert.equal(r.status,200,JSON.stringify(r.body));};
    script=[writes(),says('Changed it.')];let x=await make();await run(x);x=await done(x.id);assert.equal(x.status,'review',x.log);assert.match(x.log,/runs on Old server/);assert.equal(await readFile(path.join(game,'a.txt'),'utf8'),'one\n');assert.equal(JSON.parse(seen.find(q=>q[0]==='/api/chat')[1]).model,'big:70b');assert.equal(JSON.parse(seen.find(q=>q[0]==='/api/chat')[1]).options.num_ctx,65536,'it keeps the size it was set up with');
    const work=async()=>(await call('/api/machines')).body.list[0].work;assert.equal(await work(),'full');assert.equal((await call('/api/machines/old-server',{work:'all'})).status,400);await call('/api/machines/old-server',{work:'short'});assert.equal(await work(),'short');await call('/api/machines/old-server',{work:'full'});
    // Every file on this PC needs both switches.
    await call('/api/controls',{id:'ollama',change:{reach:'pc'}});assert.equal((await mine()).reach,'project');assert.equal((await make()).direct,undefined);assert.equal((await call('/api/machines/old-server',{reach:'all'})).status,400);await call('/api/machines/old-server',{reach:'pc'});assert.equal((await mine()).reach,'pc');assert.equal((await make()).direct,true);await call('/api/machines/old-server',{reach:'project'});
    script=[says('Hello.')];const c=(await call('/api/chats',{role:'chat',provider:'ollama',model:a.model,text:'Hi'})).body;assert.equal((await wait('chats',c.id,['queued','running'])).messages.at(-1).text,'Hello.');
    for(let i=0;i<11;i++){script=[says('Hello '+i)];await call('/api/chats/'+c.id+'/say',{text:'More '+i});await wait('chats',c.id,['queued','running']);}const long=(await wait('chats',c.id,['queued','running'])).messages;assert.equal(long.filter(m=>/getting long/.test(m.text)).length,1,'a long conversation says so once');assert.deepEqual(JSON.parse(seen.findLast(q=>q[0]==='/api/chat')[1]).messages.map(m=>m.role).slice(0,3),['system','user','assistant']);
    await call('/api/more/models',{model:'new:1b',on:'old-server',confirm:true});let got;for(let i=0;i<50;i++){got=(await call('/api/more/models?on=old-server')).body;if(got.pull?.state!=='busy')break;await new Promise(r=>setTimeout(r,40));}assert.deepEqual([got.pull.state,got.pull.on,got.models[0].name],['done','Old server','big:70b']);assert.ok(seen.some(q=>q[0]==='/api/pull'&&q[1]==='{"model":"new:1b"}'));assert.equal((await call('/api/more/models',{model:'new:1b',on:'gone',confirm:true})).status,409);
    // A computer in use stays. Stopping works while it is silent.
    script=[];x=await make();await run(x);assert.equal((await call('/api/machines/old-server',{remove:true})).status,409);await call('/api/tasks/'+x.id+'/cancel',{});assert.equal((await done(x.id)).status,'cancelled');
    x=await make();assert.equal((await call('/api/machines/old-server',{remove:true})).status,200);const no=await call('/api/tasks/'+x.id+'/run',{confirm:true});assert.equal(no.status,409);assert.match(no.body.error,/no longer in your list/);
  }finally{child.kill();await new Promise(r=>child.once('close',r));await close(s);await rm(tmp,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
});
