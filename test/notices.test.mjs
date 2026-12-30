import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {mkdir,mkdtemp,realpath,rm,writeFile} from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {APP_SERVER} from './codex-app.mjs';
import {chatNotice,noticesOn,stepNotice,taskNotice} from '../notices.mjs';
import {isAppRoute} from '../desktop/rules.mjs';
test('each ending of a task has its own notice, and stopping it yourself has none',()=>{
  const t=(status,more)=>({id:'a1',title:'Oven',status,...more}),kind=(...a)=>taskNotice(...a)?.kind;
  assert.deepEqual([kind(t('waiting',{ask:{question:'Which?'}}),'C'),kind(t('review'),'C'),kind(t('completed'),'C',1),kind(t('completed'),'C'),kind(t('failed'),'C'),kind(t('cancelled'),'C')],['needs','needs','needs','finished','failed',undefined]);
  assert.equal(taskNotice(t('waiting',{ask:{question:'Which?'}}),'C').question,'Which?');assert.equal(taskNotice(t('waiting',{ask:{question:'Which?'}}),'C').to,'/live#a1');assert.match(taskNotice(t('completed',{checkOf:'b'}),'Codex').title,/Codex checked/);
  const chat=(status,role,last)=>({id:'c1',title:'Hi',status,role,messages:[last]});
  assert.match(chatNotice(chat('idle','secretary',{from:'agent',text:'x',cards:[{status:'open'}]}),'Claude').title,/^Your secretary suggests a step$/);assert.equal(chatNotice(chat('idle','chat',{from:'note',text:'You stopped this reply.'}),'Claude'),null);assert.match(chatNotice({...chat('failed','chat',{from:'you',text:'x'}),error:'No plan'},'Claude').question,/No plan/);
  for(const n of [stepNotice(t('running'),'C',{what:'run a command'}),taskNotice(t('failed'),'C'),chatNotice(chat('idle','chat',{from:'agent',text:'x'}),'C')])assert.ok(isAppRoute(n.to),n.to);
  for(const bad of ['//evil.example','https://evil.example','/a b','/x?y=1','live',null])assert.equal(isAppRoute(bad),false,String(bad));
  assert.deepEqual(noticesOn({finished:false}),{needs:true,failed:true,finished:false,chats:true});
});
test('the app is told once for each thing, and only about the kinds that are on',{skip:process.platform==='win32'},async()=>{
  const tmp=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-notice-'))),bin=path.join(tmp,'bin'),dir=path.join(tmp,'game');let child;
  try{
    await mkdir(bin);await mkdir(dir);const g=(...a)=>execFileSync('git',['-C',dir,...a]);g('init','-q');g('config','user.name','T');g('config','user.email','t@t.invalid');await writeFile(path.join(dir,'a.gd'),'1');g('add','.');g('commit','-qm','one');
    await writeFile(path.join(bin,'codex'),`#!${process.execPath}
${APP_SERVER}let p='';process.stdin.on('data',d=>p+=d).on('end',()=>{if(p.includes('BREAK'))process.exit(3);const check=p.includes('Check it independently');if(p.includes('EDIT')&&!check)require('fs').writeFileSync('b.gd','2');console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:check?'looks good':'Done'}}));});`,{mode:0o755});
    // Stands in for the desktop window: what the server tells it is printed.
    await writeFile(path.join(tmp,'desk.mjs'),"process.parentPort={on(){},postMessage:m=>console.log('SENT '+JSON.stringify(m))};");
    const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));const url='http://127.0.0.1:'+port;
    child=spawn(process.execPath,['--import',path.join(tmp,'desk.mjs'),'server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,FORGE_PORT:String(port),FORGE_DATA_DIR:path.join(tmp,'data'),PATH:bin+path.delimiter+process.env.PATH},stdio:['ignore','pipe','inherit']});
    let out='';child.stdout.setEncoding('utf8');child.stdout.on('data',d=>out+=d);const sent=()=>out.split('\n').filter(l=>l.startsWith('SENT ')).map(l=>JSON.parse(l.slice(5))).filter(m=>m.type==='notice'),until=async(what,fn)=>{for(let i=0;i<120;i++){if(await fn())return;await new Promise(r=>setTimeout(r,50));}throw Error('Timed out: '+what+' '+out);};
    await until('start',()=>out.includes('"ready"'));const {token}=await (await fetch(url+'/api/bootstrap')).json(),call=async(r,b)=>(await fetch(url+r,{method:b?'POST':'GET',headers:{'X-Forge-Token':token,'Content-Type':'application/json'},body:b&&JSON.stringify(b)})).json();
    const p=await call('/api/projects',{name:'Game',path:dir}),run=async prompt=>{const t=await call('/api/tasks',{title:prompt,prompt,provider:'codex',projectId:p.id});await call('/api/tasks/'+t.id+'/run',{confirm:true});await until(prompt,async()=>['completed','failed'].includes((await call('/api/state')).state.tasks.find(x=>x.id===t.id).status));return t.id;};
    const a=await run('good');assert.deepEqual(sent().map(m=>[m.kind,m.to]),[['finished','/#'+a]]);const b=await run('BREAK');assert.deepEqual(sent().slice(1).map(m=>[m.kind,m.to]),[['failed','/#'+b]]);
    assert.equal((await call('/api/settings',{notices:{finished:false}})).notices.finished,false);await run('quiet');assert.equal(sent().length,2);assert.equal((await call('/api/settings')).notices.failed,true);
    assert.ok((await call('/api/settings',{notices:{other:true}})).error);assert.ok((await call('/api/settings',{notices:{failed:'no'}})).error);
    const c=await call('/api/chats',{role:'chat',provider:'codex',text:'hello'});await until('the chat',()=>sent().length===3);assert.deepEqual([sent()[2].kind,sent()[2].to],['chats','/chats#'+c.id]);
    // A handoff speaks once, at its end, and not for each step on the way.
    await call('/api/settings',{notices:{finished:true}});const h=await call('/api/tasks',{title:'Hand on',prompt:'EDIT',provider:'codex',projectId:p.id,edit:true,flow:{check:'codex',tests:'auto'}});await call('/api/tasks/'+h.id+'/run',{confirm:true});await until('the handoff',async()=>(await call('/api/state')).state.tasks.find(t=>t.id===h.id).flow.state==='done');await until('its notice',()=>sent().length>3);assert.deepEqual(sent().slice(3).map(m=>[m.kind,m.to]),[['needs','/#'+h.id]]);assert.match(sent()[3].title,/checked and ready/);
    await call('/api/settings',{notify:false});await run('BREAK again');assert.equal(sent().length,4);await call('/api/settings/try-notice',{});await until('the test',()=>sent().length===5);
  }finally{if(child){child.kill();await new Promise(r=>child.exitCode===null?child.once('close',r):r());}await rm(tmp,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
});
