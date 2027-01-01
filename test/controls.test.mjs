import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {mkdir,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {choices,codexModels,held,pickUse,setControl,useArgs,useFor} from '../controls.mjs';
const models=[{slug:'big-1',display_name:'Big',description:'Hard work',visibility:'list',supported_reasoning_levels:[{effort:'low'},{effort:'ultra'}],base_instructions:'PRIVATE'},{slug:'old',visibility:'hide'},{slug:'--yolo',visibility:'list'}];
test('only offered models and efforts can be saved, and nothing is added by default',async()=>{
  const home=await mkdtemp(path.join(os.tmpdir(),'forge-models-'));
  try{
    assert.deepEqual(await codexModels({home,env:{}}),[]);await mkdir(path.join(home,'.codex'));await writeFile(path.join(home,'.codex','models_cache.json'),JSON.stringify({models}));
    const list=await codexModels({home,env:{}});assert.deepEqual(list,[{id:'big-1',name:'Big',about:'Hard work',efforts:['low','ultra']}]);
    const k=await choices(async()=>list);assert.deepEqual(setControl(undefined,'codex',{model:'big-1',effort:'ultra'},k),{codex:{model:'big-1',effort:'ultra'}});
    assert.deepEqual(setControl({codex:{model:'big-1',effort:'ultra'}},'codex',{model:''},k),{});assert.deepEqual(setControl({},'claude',{off:true,stopAt:80},k),{claude:{off:true,stopAt:80}});assert.deepEqual(setControl({claude:{off:true}},'claude',{off:false},k),{});
    for(const [id,c] of [['codex',{model:'old'}],['codex',{model:'big-1',effort:'high'}],['claude',{model:'--dangerously-skip-permissions'}],['claude',{effort:'x'}],['claude',{stopAt:81}],['gemini',{model:'-x'}],['gemini',{stopAt:80}],['copilot',{effort:'high'}],['ollama',{model:'x'}],['__proto__',{off:true}],['claude',{args:'x'}],['claude',null]])assert.throws(()=>setControl({},id,c,k),e=>e.status===400,id+JSON.stringify(c));
    assert.deepEqual(setControl({},'copilot',{model:'some-model',effort:'high'},k),{copilot:{model:'some-model',effort:'high'}});assert.throws(()=>pickUse(undefined,{model:'x'}));
  }finally{await rm(home,{recursive:true,force:true});}
  assert.deepEqual(useArgs('claude',{}),[]);assert.deepEqual(useArgs('claude',{model:'opus',effort:'max'}),['--model','opus','--effort','max']);assert.deepEqual(useArgs('copilot',{effort:'low'}),['--reasoning-effort','low']);
  assert.deepEqual(useFor({model:'opus',effort:'max',off:true},{model:'haiku'}),{model:'haiku'});assert.deepEqual(useFor({model:'opus',effort:'max'},{effort:'low'}),{model:'opus',effort:'low'});assert.deepEqual(useFor({model:'--x',effort:'a b'}),{});
});
test('a stop point counts only limits that have not reset yet',()=>{
  const now=1000;assert.equal(held([{used:99}],null,now),null);assert.equal(held([{used:79,resetsAt:2000}],80,now),null);assert.equal(held([{used:90,resetsAt:900}],80,now),null);
  assert.equal(held([{used:85,resetsAt:2000},{used:80,resetsAt:3000}],80,now).resetsAt,3000);assert.ok(held([{used:null,state:'rejected',resetsAt:2000}],80,now));assert.equal(held([{used:null,resetsAt:2000}],80,now),null);
});
test('the app uses the chosen model, refuses past the stop point and hides an agent that is off',{skip:process.platform==='win32'&&'needs a stand-in script that Windows cannot start directly'},async()=>{
  const tmp=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-control-'))),bin=path.join(tmp,'bin'),dir=path.join(tmp,'game'),seen=path.join(tmp,'seen');let child;
  try{
    for(const d of [bin,dir,path.join(tmp,'.codex')])await mkdir(d);execFileSync('git',['init','-q',dir]);await writeFile(path.join(tmp,'.codex','models_cache.json'),JSON.stringify({models:[...models,{slug:'small-1',visibility:'list',supported_reasoning_levels:[{effort:'low'}]}]}));
    await writeFile(path.join(bin,'codex'),`#!${process.execPath}
const fs=require('fs');if(process.argv[2]==='app-server'){let n=0;process.stdin.on('data',d=>{for(const l of String(d).split('\\n').filter(Boolean)){const m=JSON.parse(l);if(m.id===1)console.log('{"id":1,"result":{}}');if(m.id===2)console.log(JSON.stringify({id:2,result:{rateLimits:{primary:{usedPercent:72,windowDurationMins:300,resetsAt:4000000000}}}}));}});}
else if(process.argv[2]==='mcp')console.log('[]');
else{fs.appendFileSync(${JSON.stringify(seen)},JSON.stringify(process.argv.slice(2))+'\\n');process.stdin.resume().on('end',()=>console.log('{"type":"item.completed","item":{"type":"agent_message","text":"Done."}}\\n{"type":"turn.completed"}'));}
`,{mode:0o755});
    const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));const url='http://127.0.0.1:'+port,env={...process.env,HOME:tmp,FORGE_PORT:String(port),FORGE_DATA_DIR:path.join(tmp,'data'),PATH:bin+path.delimiter+process.env.PATH};delete env.CODEX_HOME;
    child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env,stdio:['ignore','pipe','inherit']});await new Promise((r,j)=>{child.stdout.once('data',r);child.once('exit',()=>j(Error('Server stopped')));});
    const {token}=await (await fetch(url+'/api/bootstrap')).json(),call=async(route,b)=>{const r=await fetch(url+route,{method:b?'POST':'GET',headers:{'X-Forge-Token':token,'Content-Type':'application/json'},body:b&&JSON.stringify(b)});return {status:r.status,data:await r.json()};},set=change=>call('/api/controls',{id:'codex',change});
    assert.equal((await fetch(url+'/api/controls')).status,403);const p=(await call('/api/projects',{name:'Game',path:dir})).data;
    const run=async use=>{const made=await call('/api/tasks',{title:'x',prompt:'x',provider:'codex',projectId:p.id,...(use?{use}:{})}),t=made.data;if(made.status!==201)return made;const r=await call('/api/tasks/'+t.id+'/run',{confirm:true});if(r.status!==200)return r;let now;for(let i=0;i<80;i++){now=(await call('/api/state')).data.state.tasks.find(x=>x.id===t.id);if(now.rest)return now;if(['completed','failed'].includes(now.status))break;await new Promise(r=>setTimeout(r,50));}assert.equal(now.status,'completed',now.log);return now;};
    const last=async()=>JSON.parse((await readFile(seen,'utf8')).trim().split('\n').at(-1)).slice(3),off=['-c','web_search="disabled"'],plain=['--sandbox','read-only','--json',...off,'-'];
    assert.equal((await run()).ran,undefined);assert.deepEqual(await last(),plain);
    assert.equal((await set({model:'big-1',effort:'low'})).status,200);assert.deepEqual((await run()).ran,{model:'big-1',effort:'low'});assert.deepEqual(await last(),[...plain.slice(0,3),'--model','big-1','--effort','low',...off,'-']);
    await run({effort:'ultra'});assert.deepEqual((await last()).slice(3,7),['--model','big-1','--effort','ultra']);assert.equal((await call('/api/tasks',{title:'x',prompt:'x',provider:'codex',projectId:p.id,use:{model:'--yolo'}})).status,400);
    // The effort was picked for another model, so it is left out and the task says so.
    const later=(await call('/api/tasks',{title:'x',prompt:'x',provider:'codex',projectId:p.id,use:{effort:'ultra'}})).data;await set({model:'small-1'});assert.equal((await call('/api/tasks/'+later.id+'/run',{confirm:true})).status,200);let l;for(let i=0;i<80;i++){l=(await call('/api/state')).data.state.tasks.find(x=>x.id===later.id);if(l.status==='completed')break;await new Promise(r=>setTimeout(r,50));}
    assert.deepEqual(l.ran,{model:'small-1'});assert.match(l.log,/ultra is not offered/);assert.deepEqual((await last()).slice(3),['--model','small-1',...off,'-']);await set({model:'big-1',effort:'low'});
    // Two changes in the same moment both count.
    await Promise.all(['check','notes'].map(what=>set({allow:{what,on:false}})));assert.deepEqual((await call('/api/controls')).data.now.codex.deny.sort(),['check','notes']);for(const what of ['check','notes'])await set({allow:{what,on:true}});
    await set({stopAt:80});assert.equal((await run()).status,'completed');await set({stopAt:70});const no=await run();assert.equal(no.status,'queued');assert.match(no.wait,/^Paused\..*72% of its 5 hours limit/);assert.equal((await call('/api/tasks/'+no.id+'/cancel',{})).status,200);assert.equal((await call('/api/limits')).data.codex.held,true);
    const chat=(await call('/api/chats',{role:'chat',provider:'codex',text:'hi'})).data;let c;for(let i=0;i<40;i++){c=(await call('/api/state')).data.state.chats.find(x=>x.id===chat.id);if(c.status==='failed')break;await new Promise(r=>setTimeout(r,50));}assert.match(c.error,/stop point/);
    await set({stopAt:null,off:true});assert.match((await run()).data.error,/switched off/);assert.ok(!(await call('/api/task-agents')).data.some(a=>a.provider==='codex'));assert.equal((await readFile(seen,'utf8')).trim().split('\n').length,5);
  }finally{if(child&&child.exitCode===null){const gone=new Promise(r=>child.once('exit',r));child.kill();await gone;}await rm(tmp,{recursive:true,force:true});}
});

test('the server keeps to every permission, and chats by Copilot and Gemini cannot reach a project',{skip:process.platform==='win32'&&'needs a stand-in script that Windows cannot start directly'},async()=>{
  const tmp=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-permit-'))),bin=path.join(tmp,'bin'),dir=path.join(tmp,'game'),data=path.join(tmp,'data'),seen=path.join(tmp,'seen');let child;
  try{
    for(const d of [bin,dir])await mkdir(d);execFileSync('git',['init','-q',dir]);
    const log=`require('fs').appendFileSync(${JSON.stringify(seen)},JSON.stringify([require('path').basename(process.argv[1]),process.cwd(),...process.argv.slice(2)])+'\\n');`;
    await writeFile(path.join(bin,'codex'),`#!${process.execPath}\n${log}`,{mode:0o755});
    await writeFile(path.join(bin,'copilot'),`#!${process.execPath}\n${log}process.stdin.resume().on('end',()=>console.log('{"type":"assistant.message","data":{"content":"Hello."}}\\n{"type":"result","exitCode":0}'));`,{mode:0o755});
    await writeFile(path.join(bin,'agy'),`#!${process.execPath}\n${log}process.stdin.resume().on('end',()=>console.log('{"event":"result","result":{"status":"SUCCESS","response":"Hello."}}'));`,{mode:0o755});
    const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));const url='http://127.0.0.1:'+port,env={...process.env,HOME:tmp,FORGE_PORT:String(port),FORGE_DATA_DIR:data,PATH:bin+path.delimiter+process.env.PATH};for(const k of Object.keys(env))if(/^(GEMINI_|GOOGLE_|COPILOT_|CODEX_)/.test(k))delete env[k];
    child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env,stdio:['ignore','pipe','inherit']});await new Promise((r,j)=>{child.stdout.once('data',r);child.once('exit',()=>j(Error('Server stopped')));});
    const {token}=await (await fetch(url+'/api/bootstrap')).json(),call=async(route,b)=>{const r=await fetch(url+route,{method:b?'POST':'GET',headers:{'X-Forge-Token':token,'Content-Type':'application/json'},body:b&&JSON.stringify(b)});return {status:r.status,data:await r.json()};};
    const set=(id,change)=>call('/api/controls',{id,change}),p=(await call('/api/projects',{name:'Game',path:dir})).data,task=x=>call('/api/tasks',{title:'x',prompt:'x',provider:'codex',projectId:p.id,...x}),chat=(provider,role='chat',place)=>call('/api/chats',{role,provider,text:'hi',place});
    const early=(await task()).data;
    await set('codex',{allow:{what:'edit',on:false}});assert.equal((await task({edit:true})).status,403);assert.equal((await task()).status,201);await set('codex',{allow:{what:'edit',on:true}});
    await set('codex',{project:{id:p.id,on:false}});assert.match((await task()).data.error,/kept out of Game/);assert.equal((await chat('codex','chat',{project:p.id})).status,403);
    let r=await call('/api/tasks/'+early.id+'/run',{confirm:true});assert.equal(r.status,409);assert.match(r.data.error,/kept out of Game/);await set('codex',{project:{id:p.id,on:true}});
    await set('codex',{allow:{what:'task',on:false}});assert.equal((await task()).status,403);assert.ok(!(await call('/api/task-agents')).data.some(a=>a.provider==='codex'));
    for(const role of ['chat','secretary','designer','janitor']){await set('codex',{allow:{what:role,on:false}});r=await chat('codex',role);assert.equal(r.status,403);assert.match(r.data.error,/not allowed/);}
    assert.equal((await set('ollama',{allow:{what:'check',on:true}})).status,200);assert.equal((await set('goose',{allow:{what:'check',on:true}})).status,400);assert.equal((await set('copilot',{allow:{what:'push',on:true}})).status,400);
    assert.ok(!(await readFile(seen,'utf8').catch(()=>'')).split('\n').some(l=>l.includes('"exec"')),'nothing was started');
    assert.equal((await chat('gemini','chat',{project:p.id})).status,400);
    const done=async id=>{let c;for(let i=0;i<80;i++){c=(await call('/api/state')).data.state.chats.find(x=>x.id===id);if(!['queued','running'].includes(c.status))break;await new Promise(r=>setTimeout(r,50));}assert.equal(c.error,'');assert.equal(c.messages.at(-1).text,'Hello.');};
    await done((await chat('copilot')).data.id);await done((await chat('gemini')).data.id);
    const runs=(await readFile(seen,'utf8')).trim().split('\n').map(JSON.parse),of=n=>runs.filter(x=>x[0]===n).at(-1),co=of('copilot'),ge=of('agy');
    assert.equal(co[1],path.join(data,'chat-room'));assert.deepEqual(co.filter(a=>a.startsWith('--available-tools')),['--available-tools=']);for(const t of ['read','write','shell','url','memory'])assert.ok(co.includes('--deny-tool='+t));
    assert.equal(ge[1],path.join(data,'chat-room-gemini'));assert.ok(ge.includes('--sandbox'));
  }finally{if(child&&child.exitCode===null){const gone=new Promise(r=>child.once('exit',r));child.kill();await gone;}await rm(tmp,{recursive:true,force:true});}
});
