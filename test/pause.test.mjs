// A pause: agents keep their hands off for a while, and go on where they were. The supervisor can set one, and the person ends it.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {mkdir,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {readStep,teamFacts,blankTeam} from '../team.mjs';

const projects=[{id:'p',name:'Game'},{id:'q',name:'Other'}];
test('the supervisor names what to pause, and is told about a pause',()=>{
  const read=s=>readStep(s,{team:blankTeam(),projects,can:()=>true});
  assert.deepEqual(read({do:'pause_work',why:'Moving files'}),{do:'pause_work',projects:[],why:'Moving files',label:'Pause all work',detail:'Moving files'});
  assert.deepEqual(read({do:'pause_work',projects:['game']}).projects,['p']);assert.equal(read({do:'resume_work',projects:['Game']}).label,'Go on with work on Game');
  assert.equal(read({do:'pause_work',projects:['Nope']}),null,'a name it does not know never becomes everything');assert.equal(read({do:'pause_work',projects:'Game'}),null);
  assert.match(teamFacts({team:blankTeam(),projects,plans:[],tasks:[{status:'running',title:'Doors',projectId:'q'}],paused:{projects:['p'],by:'you',why:'Moving files'}}),/Work is paused on Game, by the person\. Reason: Moving files\.[\s\S]*Other \| Doors/);
});

const claude=(node,dir)=>`#!${node}
const fs=require('fs'),out=o=>console.log(JSON.stringify(o)),a=process.argv.slice(2);
if(a[0]==='auth'){out({loggedIn:true,authMethod:'claude.ai',apiProvider:'firstParty',subscriptionType:'max'});process.exit();}
if(a[0]==='--version'){console.log('2.1.358');process.exit();}
const end=result=>{out({type:'result',subtype:'success',is_error:false,session_id:'0a1b2c3d-1111-4222-8333-444455556666',result});process.exit(0);};
let going=false;const work=p=>{if(going)return;going=true;fs.appendFileSync(${JSON.stringify(dir)}+'/asked',JSON.stringify(p)+'\\n');
  if(p.includes('You are the supervisor')){const on=p.lastIndexOf('GO-ON-PLEASE')>p.lastIndexOf('HANDS-OFF');return end('Sure.\\n\`\`\`steps\\n'+JSON.stringify([on?{do:'resume_work'}:{do:'pause_work',projects:['Game'],why:'Files are being moved'}])+'\\n\`\`\`');}
  if(/EDIT/.test(p))fs.appendFileSync('half.gd','# part\\n');
  if(fs.existsSync(${JSON.stringify(dir)}+'/slow'))return setInterval(()=>{},1000);end('Did it.');};
if(a[a.indexOf('--input-format')+1]==='stream-json')require('readline').createInterface({input:process.stdin}).on('line',l=>{const m=JSON.parse(l);if(m.type==='user')work(m.message.content.map(c=>c.text||'').join(''));});
else{let p='';process.stdin.on('data',x=>p+=x).on('end',()=>work(p));}`;
test('a pause stops one project or all, keeps what was done, lasts through a restart and ends on the person’s word',{skip:process.platform==='win32',timeout:60000},async()=>{
  const tmp=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-pause-'))),bin=path.join(tmp,'bin'),data=path.join(tmp,'data');let child,call;
  try{
    await mkdir(bin);await mkdir(data);for(const n of ['game','other']){const dir=path.join(tmp,n),g=(...a)=>execFileSync('git',['-C',dir,...a],{stdio:'ignore'});await mkdir(dir);g('init','-q','-b','main');g('config','user.name','T');g('config','user.email','t@t.invalid');await writeFile(path.join(dir,'a.gd'),'1\n');g('add','.');g('commit','-qm','one');}
    await writeFile(path.join(bin,'claude'),claude(process.execPath,tmp),{mode:0o755});await writeFile(path.join(data,'state.json'),JSON.stringify({projects:[{id:'game',name:'Game',path:path.join(tmp,'game')},{id:'other',name:'Other',path:path.join(tmp,'other')}],tasks:[],team:{positions:[{id:'boss',title:'Supervisor',agent:'claude',jobs:[]}],supervisor:'boss'}}));
    const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^(CLAUDE|ANTHROPIC|OPENAI)/.test(k))),stop=async()=>{const c=child;child=null;c.kill();await new Promise(r=>c.once('close',r));};
    const start=async()=>{const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));const url='http://127.0.0.1:'+port;
      child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...env,HOME:tmp,FORGE_PORT:String(port),FORGE_DATA_DIR:data,PATH:bin+path.delimiter+process.env.PATH},stdio:['ignore','pipe','inherit']});await new Promise((r,j)=>{child.stdout.once('data',r);child.once('exit',()=>j(Error('Server stopped')));});
      const {token}=await (await fetch(url+'/api/bootstrap')).json();call=async(route,b)=>{const r=await fetch(url+'/api'+route,{method:b?'POST':'GET',headers:{'X-Forge-Token':token,'Content-Type':'application/json'},body:b&&JSON.stringify(b)});return {...await r.json(),code:r.status};};};
    const until=async(what,fn)=>{let s;for(let i=0;i<160;i++){s=(await call('/state')).state;if(fn(s))return s;await new Promise(r=>setTimeout(r,50));}throw Error('Timed out: '+what+' '+JSON.stringify([s.paused,s.tasks.map(t=>[t.title,t.status,t.wait,t.log]),s.chats]));};
    const asked=async()=>(await readFile(path.join(tmp,'asked'),'utf8').catch(()=>'')).trim().split('\n').filter(Boolean).map(l=>JSON.parse(l)),of=(s,id)=>s.tasks.find(t=>t.id===id),make=async(prompt,projectId,more)=>(await call('/tasks',{title:prompt,prompt,provider:'claude',projectId,...more})).id,run=id=>call('/tasks/'+id+'/run',{confirm:true});
    await start();await writeFile(path.join(tmp,'slow'),'');const a=await make('EDIT here','game',{edit:true}),b=await make('Look there','other');await run(a);await run(b);for(let i=0;i<100&&(await asked()).length<2;i++)await new Promise(r=>setTimeout(r,50));
    assert.equal((await call('/pause',{on:true})).code,400);assert.equal((await call('/pause',{on:true,confirm:true,projects:['gone']})).code,400);

    // The person tells the supervisor. The pause counts at once, also while work does not start by itself.
    const chat=await call('/chats',{role:'supervisor',provider:'claude',text:'HANDS-OFF the game, I move its files'});assert.ok(chat.id,chat.error);
    let s=await until('the pause',s=>s.paused&&of(s,a).status==='queued'&&of(s,a).rest);assert.deepEqual([s.paused.projects,s.paused.by,s.paused.why],[['game'],'supervisor','Files are being moved']);assert.match(of(s,a).wait,/^Work is paused: Files are being moved\./);assert.equal(of(s,b).status,'running','the other project goes on');
    const c=await make('Later','game');await run(c);s=(await call('/state')).state;assert.equal(of(s,c).status,'queued');assert.match(of(s,c).wait,/Work is paused/);

    // All of it, by a press. It lasts through a restart, and one project cannot leave a pause of everything.
    assert.deepEqual(await call('/pause',{on:true,confirm:true}),{ok:true,left:0,code:200});s=(await call('/state')).state;assert.deepEqual(s.paused.projects,[]);assert.equal(of(s,b).status,'queued');assert.equal((await call('/pause',{on:false,projects:['game']})).code,409);
    const before=(await asked()).length;await stop();await rm(path.join(tmp,'slow'));await start();await new Promise(r=>setTimeout(r,400));assert.equal((await asked()).length,before);assert.ok((await call('/team')).paused);

    // Going on starts work, so it waits for a press unless work may start by itself.
    await call('/chats/'+chat.id+'/say',{text:'GO-ON-PLEASE'});s=await until('the answer',s=>s.chats[0].status==='idle'&&s.chats[0].messages.at(-1).cards?.[0]?.do==='resume_work');assert.ok(s.paused);
    await call('/team',{do:'rules',rules:{auto:true},confirm:true});await call('/chats/'+chat.id+'/say',{text:'GO-ON-PLEASE now'});
    s=await until('all done',s=>!s.paused&&of(s,a).status==='review'&&[b,c].every(id=>of(s,id).status==='completed'));assert.ok(s.tasks.every(t=>!t.rest&&!t.still&&!t.moved));
    assert.equal(await readFile(path.join(of(s,a).work.dir,'half.gd'),'utf8'),'# part\n# part\n','what it had done is kept');assert.ok((await asked()).some(p=>/Files and folders may have been moved/.test(p)&&/EDIT here/.test(p)));
  }finally{if(child?.exitCode===null){child.kill();await new Promise(r=>child.once('close',r));}await rm(tmp,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
});
// A stand-in for a model on another computer, so this one runs on Windows too.
test('an answer that waited out a pause goes on in its conversation, and is told once to look at the files again',{timeout:60000},async()=>{
  const tmp=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-pause-'))),dir=path.join(tmp,'game'),data=path.join(tmp,'data'),heard=[],hanging=[],ask='Which?\n```ask\n{"question":"Red or blue?","options":[]}\n```';let hang=false,child;
  const model=http.createServer(async(q,r)=>{let d='';for await(const c of q)d+=c;if(q.url==='/api/tags')return r.end('{"models":[{"name":"big:70b","size":1}]}');if(q.url==='/api/show')return r.end('{"capabilities":["tools"]}');if(q.url!=='/api/chat')return r.end('{}');
    const said=JSON.parse(d).messages.filter(m=>m.role==='user');heard.push(said.at(-1).content);if(hang)return hanging.push(r);r.end(JSON.stringify({message:{content:said.length<3?ask:'Did it.'},done:true})+'\n');});
  try{
    await new Promise(r=>model.listen(0,'127.0.0.1',r));await mkdir(dir);await mkdir(data);const g=(...a)=>execFileSync('git',['-C',dir,...a],{stdio:'ignore'});g('init','-q','-b','main');g('config','user.name','T');g('config','user.email','t@t.invalid');await writeFile(path.join(dir,'a.gd'),'1\n');g('add','.');g('commit','-qm','one');
    await writeFile(path.join(data,'state.json'),JSON.stringify({projects:[{id:'game',name:'Game',path:dir}],tasks:[],machines:[{id:'box',name:'Box',address:'127.0.0.1:'+model.address().port}]}));
    const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));const url='http://127.0.0.1:'+port;
    child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,FORGE_PORT:String(port),FORGE_DATA_DIR:data},stdio:['ignore','pipe','inherit']});await new Promise((r,j)=>{child.stdout.once('data',r);child.once('exit',()=>j(Error('Server stopped')));});
    const {token}=await (await fetch(url+'/api/bootstrap')).json(),call=async(route,b)=>{const r=await fetch(url+'/api'+route,{method:b?'POST':'GET',headers:{'X-Forge-Token':token,'Content-Type':'application/json'},body:b&&JSON.stringify(b)});return {...await r.json(),code:r.status};};
    const until=async(what,fn)=>{let t;for(let i=0;i<200;i++){t=(await call('/state')).state.tasks[0];if(fn(t))return t;await new Promise(r=>setTimeout(r,50));}throw Error('Timed out: '+what+' '+JSON.stringify([t.status,t.wait,t.log,heard]));};
    const {id,error}=await call('/tasks',{title:'Doors',prompt:'Make doors',provider:'ollama',model:'big:70b@box',projectId:'game'});assert.ok(id,error);await call('/tasks/'+id+'/run',{confirm:true});await until('the first question',t=>t.status==='waiting');assert.doesNotMatch(heard[0],/was paused/);

    // Stopped while it works on the answer.
    hang=true;await call('/tasks/'+id+'/answer',{text:'Blue'});await until('work on the answer',()=>heard.length===2);assert.equal((await call('/pause',{on:true,confirm:true,projects:['game'],why:'Moving files'})).left,0);let t=await until('the pause',t=>t.rest);assert.equal(t.status,'answered');
    hang=false;await call('/pause',{on:false});t=await until('the second question',t=>t.status==='waiting');assert.match(heard[2],/^Work here was paused[\s\S]*Moving files\. Files and folders may have been moved[\s\S]*Answer: Blue/);assert.equal(t.moved,undefined);
    // Said once: the next answer comes without it.
    await call('/tasks/'+id+'/answer',{text:'Dark blue'});await until('the end',t=>t.status==='completed');assert.match(heard[3],/Dark blue/);assert.doesNotMatch(heard[3],/was paused/);
  }finally{if(child?.exitCode===null){child.kill();await new Promise(r=>child.once('close',r));}for(const r of hanging)r.destroy();model.closeAllConnections();await new Promise(r=>model.close(r));await rm(tmp,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
});
