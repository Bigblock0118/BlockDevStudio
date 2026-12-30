import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir,mkdtemp,realpath,rm,symlink,utimes,writeFile} from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {createSearch,readFolder,score,snippet,wordsOf} from '../search.mjs';
async function sample(){
  const home=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-search-'))),game=path.join(home,'game'),vault=path.join(home,'vault');
  const put=async(at,text='x')=>{await mkdir(path.dirname(at),{recursive:true});await writeFile(at,text);};
  await put(path.join(game,'scripts','clay_oven.gd'));await put(path.join(game,'art','oven.png'));await put(path.join(game,'docs','Cooking.md'),'# How cooking works\nThe clay oven needs charcoal.');
  await put(path.join(game,'.env'),'oven');await put(path.join(game,'.git','oven.txt'));await put(path.join(game,'node_modules','oven.js'));await put(path.join(game,'art','oven.png.import'));
  await put(path.join(vault,'Plans','Oven ideas.md'),'# Better ovens\nA bigger **oven** for bread.');await put(path.join(vault,'Library','Models','item 7.glb'));await put(path.join(vault,'Library','Models','item 7.glb.md'),'Bread oven with a chimney');await put(path.join(vault,'Library','oven plan.pdf'));await put(path.join(vault,'Library','oven.png'));
  return {home,game,vault,projects:[{id:'p1',name:'Game',path:game}],vaults:[{id:'v1',name:'Studio',path:vault}]};
}
const flat=r=>Object.fromEntries(r.groups.map(g=>[g.kind,g.items]));
test('every word must be there, and the title counts most',()=>{
  const w=wordsOf('  Clay OVEN clay ');assert.deepEqual(w,['clay','oven']);assert.equal(score(w,'clay pot','no match'),0);
  assert.ok(score(w,'clay oven')>score(w,'oven of clay'));assert.ok(score(w,'oven of clay')>score(w,'pot','clay oven'));assert.ok(score(['oven'],'clay_oven.gd')>score(['oven'],'woven'));
  const s=snippet(['needle'],'start '+'word '.repeat(60)+'the needle is here '+'word '.repeat(60));assert.match(s,/^….*needle.*…$/);assert.ok(s.length<200);
});
test('tasks, chats, notes and files are found, with a place to open each',async()=>{
  const {home,...at}=await sample();
  try{
    const find=createSearch({wait:5000,fresh:0}),tasks=[{id:'t1',title:'Fix the oven',prompt:'p',answer:'',provider:'codex',projectId:'p1',status:'failed',createdAt:'2026-01-01T00:00:00Z'},{id:'t2',title:'Other',prompt:'p',answer:'It was the OVEN recipe',provider:'claude',projectId:'p1',status:'completed',createdAt:'2026-01-02T00:00:00Z',log:'secretlogword'}];
    const chats=[{id:'c1',title:'Bread',provider:'claude',updatedAt:'2026-01-01T00:00:00Z',messages:[{from:'you',text:'How hot is an oven?'}]}],ask=(q,kind)=>find({q,kind,tasks,chats,...at,names:{codex:'Codex',claude:'Claude'}});
    const r=flat(await ask('oven'));assert.deepEqual(r.task.map(t=>t.to),['/#t1','/#t2']);assert.match(r.task[1].text,/OVEN recipe/);assert.equal(r.task[0].about,'Game · Codex');assert.equal(r.chat[0].to,'/chats#c1');
    assert.deepEqual(r.note.map(n=>n.title).sort(),['Better ovens','How cooking works']);assert.equal(r.note.find(n=>n.title==='Better ovens').to,'/vault#v1/'+encodeURIComponent('Plans/Oven ideas.md'));assert.deepEqual(r.note.find(n=>n.title==='How cooking works').read,{from:'project/p1',path:'docs/Cooking.md'});
    const files=Object.fromEntries(r.file.map(f=>[f.about+' '+f.title,f]));assert.equal(r.file.length,5,'hidden, imported and package files stay out: '+Object.keys(files));
    assert.match(files['Game · art oven.png'].to,/^\/studio#from=project%2Fp1&kind=picture&path=art%2Foven\.png$/);assert.deepEqual(files['Game · scripts clay_oven.gd'].show,{from:'project/p1',path:'scripts/clay_oven.gd'});assert.deepEqual(files['Studio · Library oven plan.pdf'].show,{from:'vault/v1',path:'Library/oven plan.pdf'});
    assert.match(files['Studio · Library/Models item 7.glb'].text,/chimney/,'a file is found by its description');assert.match(files['Studio · Library oven.png'].to,/^\/vault#v1\//);
    assert.deepEqual((await ask('secretlogword')).groups,[]);assert.deepEqual((await ask('  ')).groups,[]);
    const one=await ask('oven','note');assert.deepEqual(one.groups.filter(g=>g.items.length).map(g=>g.kind),['note']);assert.equal(one.groups.find(g=>g.kind==='file').total,5);
    // A changed note and a new file are seen the next time.
    const note=path.join(at.vault,'Plans','Oven ideas.md');await writeFile(note,'# Better ovens\nNow with zebra tiles.');await utimes(note,new Date(),new Date(Date.now()+5000));await ask('zebra');await new Promise(r=>setTimeout(r,200));assert.equal(flat(await ask('zebra')).note.length,1);
  }finally{await rm(home,{recursive:true,force:true});}
});
test('a folder listed twice shows a file once, links lead nowhere, and a missing folder is named',async()=>{
  const {home,game,vault}=await sample();
  try{
    if(process.platform!=='win32')await symlink(path.join(vault,'Plans'),path.join(game,'linked'));
    const r=await createSearch({wait:5000})({q:'oven',projects:[{id:'all',name:'All',path:home},{id:'p1',name:'Game',path:game},{id:'gone',name:'Gone',path:path.join(home,'nope')}]}),f=flat(r);
    assert.equal(f.file.filter(x=>x.title==='clay_oven.gd').length,1);assert.match(f.file.find(x=>x.title==='clay_oven.gd').about,/^Game/);assert.equal(f.note.length,2);assert.deepEqual(r.problems,['Gone']);assert.equal(r.looking,false);
  }finally{await rm(home,{recursive:true,force:true});}
});
test('a slow first look answers at once and says it is still looking',async()=>{
  const {home,...at}=await sample();
  try{let open;const gate=new Promise(r=>open=r),find=createSearch({wait:0,read:(...a)=>gate.then(()=>readFolder(...a))}),r=await find({q:'oven',tasks:[{id:'t',title:'oven',prompt:'',status:'queued'}],...at});assert.equal(r.groups[0].kind,'task');assert.equal(r.looking,true);open();let next;for(let i=0;i<50&&(!next||next.looking);i++){await new Promise(r=>setTimeout(r,40));next=await find({q:'oven',...at});}assert.equal(next.looking,false);assert.ok(flat(next).file.length);}
  finally{await rm(home,{recursive:true,force:true});}
});
test('search needs the token, and a note opens only from inside its folder',async()=>{
  const {home,game}=await sample(),s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));const url='http://127.0.0.1:'+port;
  const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,FORGE_PORT:String(port),FORGE_DATA_DIR:path.join(home,'data')},stdio:['ignore','pipe','ignore']});
  try{
    await new Promise((r,j)=>{child.stdout.once('data',r);child.once('exit',()=>j(Error('Server stopped')));});const {token}=await (await fetch(url+'/api/bootstrap')).json(),get=(u,b,key=token)=>fetch(url+u,{method:b?'POST':'GET',headers:{'X-Forge-Token':key,'Content-Type':'application/json'},body:b&&JSON.stringify(b)});
    const p=await (await get('/api/projects',{name:'Game',path:game})).json();assert.equal((await get('/api/search?q=oven',null,'wrong')).status,403);
    const r=await (await get('/api/search?q=charcoal')).json();assert.equal(r.groups[0].items[0].title,'How cooking works');assert.equal((await get('/api/search?q=a&kind=other')).status,400);assert.equal((await get('/api/search?q='+'a'.repeat(300))).status,400);
    const note=f=>get('/api/search/note?from=project/'+p.id+'&path='+encodeURIComponent(f));assert.match((await (await note('docs/Cooking.md')).json()).text,/charcoal/);for(const bad of ['../vault/Plans/Oven ideas.md','.env','scripts/clay_oven.gd'])assert.equal((await note(bad)).status,404,bad);
    for(const f of ['/search.js','/search.css'])assert.equal((await fetch(url+f)).status,200);
  }finally{child.kill();await new Promise(r=>child.exitCode===null?child.once('close',r):r());await rm(home,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
});
