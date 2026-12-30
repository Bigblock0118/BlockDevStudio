import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {existsSync,readdirSync} from 'node:fs';
import {mkdir,mkdtemp,realpath,rm,utimes,writeFile} from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {APP_SERVER} from './codex-app.mjs';
import {clearOld,fileName} from '../files.mjs';

test('an uploaded name can never leave its folder or trip Windows',()=>{
  for(const [from,to] of [['../../etc/passwd','passwd'],['C:\\x\\shot 1.PNG','shot 1.PNG'],['con.txt','file-con.txt'],['COM¹.txt','file-COM¹.txt'],['conin$.txt','file-conin$.txt'],['.env','env'],['a\u202egnp.exe','agnp.exe'],['--flag.png','flag.png'],['a`b\n.md','ab.md'],['','file'],['...','file']])assert.equal(fileName(from),to,from);
  assert.ok(fileName('x'.repeat(300)+'.png').length<100);
});
test('files that were added but never sent go after a day, and nothing else does',async()=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'forge-old-')),id=n=>'00000000-0000-4000-8000-00000000000'+n,old=new Date(Date.now()-25*3600e3);
  try{for(const [n,late] of [['new-'+id(1),true],['new-'+id(2),false],[id(3),true]]){await mkdir(path.join(root,n));await writeFile(path.join(root,n,'a.txt'),'x');if(late)await utimes(path.join(root,n),old,old);}
    await clearOld(root);assert.deepEqual(readdirSync(root).sort(),[id(3),'new-'+id(2)]);
  }finally{await rm(root,{recursive:true,force:true});}
});
test('added files reach each agent in a form it can use, and go away with the task',{skip:process.platform==='win32'},async()=>{
  const tmp=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-files-'))),bin=path.join(tmp,'bin'),dir=path.join(tmp,'game'),data=path.join(tmp,'data');let child;
  try{
    for(const d of [bin,dir,data])await mkdir(d);const g=(...a)=>execFileSync('git',['-C',dir,...a],{stdio:'ignore'});g('init','-q','-b','main');g('config','user.name','T');g('config','user.email','t@t.invalid');await writeFile(path.join(dir,'a.gd'),'1\n');g('add','.');g('commit','-qm','one');
    await mkdir(path.join(data,'files','00000000-0000-4000-8000-000000000009'),{recursive:true});
    // Each stand-in answers with the arguments and the words it was given.
    await writeFile(path.join(bin,'codex'),`#!${process.execPath}
${APP_SERVER}const a=process.argv.slice(2);let p='';process.stdin.on('data',d=>p+=d).on('end',()=>{const fs=require('fs'),ask=p.includes('ASK_ME')&&!a.includes('resume');if(p.includes('PUT_IT'))fs.writeFileSync('library-files.txt','Added/shot.png -> art/shot.png\\nAdded/../../state.json -> art/state.json\\nAdded/none.png -> art/none.png\\n');console.log(JSON.stringify({type:'thread.started',thread_id:'0a1b2c3d-1111-4222-8333-444455556666'}));console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:a.filter(x=>x.startsWith('--image')).join('|')+' SAID '+p+(ask?'\\n\`\`\`ask\\n{"question":"Which one?","options":[]}\\n\`\`\`':'')}}));});`,{mode:0o755});
    await writeFile(path.join(bin,'claude'),`#!${process.execPath}
const a=process.argv.slice(2),out=o=>console.log(JSON.stringify(o));if(a[0]==='auth'){out({loggedIn:true,authMethod:'claude.ai',apiProvider:'firstParty',subscriptionType:'max'});process.exit();}
let p='',done=false;const end=()=>{if(done)return;done=true;const m=a.includes('stream-json')&&a[a.indexOf('--input-format')+1]==='stream-json'?JSON.parse(p.split('\\n')[0]).message.content:[{type:'text',text:p}];out({type:'result',subtype:'success',is_error:false,session_id:'0a1b2c3d-1111-4222-8333-444455556666',result:m.map(c=>c.type).join('+')+' '+a.filter(x=>x.startsWith('--add-dir')).join('|')+' SAID '+m.at(-1).text});};
process.stdin.on('data',d=>{p+=d;if(p.includes('\\n')&&a[a.indexOf('--input-format')+1]==='stream-json')end();}).on('end',end);`,{mode:0o755});
    const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));const url='http://127.0.0.1:'+port,env={...process.env,FORGE_PORT:String(port),FORGE_DATA_DIR:data,PATH:bin+path.delimiter+process.env.PATH};for(const k of Object.keys(env))if(/^(ANTHROPIC|CLAUDE)/.test(k))delete env[k];
    child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env,stdio:['ignore','pipe','inherit']});await new Promise((r,j)=>{child.stdout.once('data',r);child.once('exit',()=>j(Error('Server stopped')));});
    const {token}=await (await fetch(url+'/api/bootstrap')).json(),head={'X-Forge-Token':token},call=async(route,b)=>{const r=await fetch(url+route,{method:b?'POST':'GET',headers:{...head,'Content-Type':'application/json'},body:b&&JSON.stringify(b)});return {...await r.json(),code:r.status};};
    const up=async(name,body,h=head)=>{const r=await fetch(url+'/api/files',{method:'POST',headers:{...h,'X-File-Name':encodeURIComponent(name)},body});return {...await r.json(),code:r.status};};
    assert.deepEqual(readdirSync(path.join(data,'files')),[],'left-over files are cleared at start');
    assert.equal((await up('a.png','x',{})).code,403);assert.equal((await up('a.png','')).code,400);assert.equal((await up('big.bin',Buffer.alloc(26*1024*1024))).code,413);
    const p=await call('/api/projects',{name:'Game',path:dir}),until=async fn=>{for(let i=0;i<80;i++){const x=fn((await call('/api/state')).state);if(x)return x;await new Promise(r=>setTimeout(r,100));}throw Error('Timed out');};
    const run=async(provider,files,more)=>{const t=await call('/api/tasks',{title:'Look',prompt:'WORDS',provider,projectId:p.id,files,...more});assert.equal(t.code,201,t.error);await call('/api/tasks/'+t.id+'/run',{confirm:true});return until(s=>s.tasks.find(x=>x.id===t.id&&!['queued','running'].includes(x.status)));};
    const pair=async()=>[(await up('shot.png','PIC')).id,(await up('../notes.txt','remember')).id];
    const a=await run('codex',await pair()),at=path.join(data,'files',a.id);assert.deepEqual(a.files.map(f=>f.name),['shot.png','notes.txt']);assert.ok(a.answer.startsWith('--image='+path.join(at,'shot.png')+' SAID '),a.answer);assert.match(a.answer,/notes\.txt/);
    for(const edit of [false,true]){const c=await run('claude',await pair(),{edit});assert.ok(c.answer.includes('--add-dir='+path.join(data,'files',c.id)),c.answer||c.log);assert.match(c.answer,/shot\.png[\s\S]*WORDS/);}
    assert.equal((await call('/api/tasks',{title:'x',prompt:'x',provider:'codex',projectId:p.id,files:['../../data']})).code,400);assert.equal((await call('/api/tasks',{title:'x',prompt:'x',provider:'codex',projectId:p.id,files:[crypto.randomUUID()]})).code,409);
    // An answer can bring more files, and sending the same ones again is fine.
    const w=await run('codex',await pair(),{prompt:'ASK_ME'}),more=await pair();assert.equal(w.status,'waiting',w.log);
    assert.equal((await call('/api/tasks/'+w.id+'/answer',{text:'This',files:[more[0],crypto.randomUUID()]})).code,409);assert.equal((await call('/api/tasks/'+w.id+'/answer',{text:'This',files:more})).code,200);
    const w2=await until(s=>s.tasks.find(x=>x.id===w.id&&x.status==='completed'));assert.ok(w2.answer.startsWith('--image='+path.join(data,'files',w.id,'shot-2.png')+' SAID '),w2.answer);assert.match(w2.answer,/notes-2\.txt[\s\S]*Answer: This/);assert.doesNotMatch(w2.answer,/notes\.txt/);assert.deepEqual(w2.talk[0].files.map(f=>f.name),['shot-2.png','notes-2.txt']);assert.equal(w2.replyFiles,undefined);
    // An agent that may change files can put an added one into its copy, and only an added one. A change can go back with a picture.
    const e=await run('codex',await pair(),{prompt:'PUT_IT',edit:true}),seen=async()=>(await call('/api/tasks/'+e.id+'/changes')).files.map(f=>f.path);assert.equal(e.status,'review',e.log);assert.deepEqual(await seen(),['art/shot.png']);assert.match(e.answer,/state\.json: no such file was added/);assert.match(e.answer,/none\.png: no such file was added/);
    assert.equal((await call('/api/tasks/'+e.id+'/changes/more',{text:'Like this',files:[(await up('new.png','PIC')).id]})).code,200);const e2=await until(s=>s.tasks.find(x=>x.id===e.id&&x.status==='review'&&x.talk));assert.ok(e2.answer.startsWith('--image='+path.join(data,'files',e.id,'new.png')+' SAID '));
    // Previews need the page's own cookie, and show added pictures only.
    const cookie=(await fetch(url+'/')).headers.get('set-cookie').split(';')[0],look=async(at,h={Cookie:cookie})=>(await fetch(url+'/added/'+at,{headers:h})).status,wait=await up('b.png','PIC');
    assert.deepEqual([await look(a.id+'?name=shot.png'),await look('new-'+wait.id+'?name=b.png'),await look(a.id+'?name=shot.png',{}),await look(a.id+'?name=notes.txt'),await look(a.id+'?name=..%2F'+e.id+'%2Fnew.png')],[200,200,403,404,404]);
    await call('/api/tasks/'+a.id+'/delete',{});assert.ok(!existsSync(at));
    const said=async(provider,files)=>{const c=await call('/api/chats',{role:'chat',provider,text:'HELLO',files});return until(s=>s.chats.find(x=>x.id===c.id&&!['running','queued'].includes(x.status)));};
    const c=await said('claude',await pair());assert.match(c.messages.at(-1).text,/^image\+text /,c.error);assert.match(c.messages.at(-1).text,/remember[\s\S]*HELLO/);
    await call('/api/chats/'+c.id+'/say',{text:'AGAIN'});const d=await until(s=>s.chats.find(x=>x.id===c.id&&x.status==='idle'&&x.messages.length===4));assert.match(d.messages.at(-1).text,/^text /);assert.doesNotMatch(d.messages.at(-1).text,/remember/);
    assert.match((await said('codex',[(await up('shot.png','PIC')).id])).messages.at(-1).text,/^--image=/);assert.match((await said('claude',[(await up('a.zip',Buffer.from([80,0,1]))).id])).error,/cannot be read in a plain chat/);
    await call('/api/chats/'+c.id+'/remove',{});assert.ok(!existsSync(path.join(data,'files',c.id)));
  }finally{if(child){child.kill();await new Promise(r=>child.once('close',r));}await rm(tmp,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
});
