import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {mkdir,mkdtemp,readFile,readdir,realpath,rm,symlink,writeFile} from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {APP_SERVER} from './codex-app.mjs';
import {Readable} from 'node:stream';
import {layOut,notesFor,shareProject} from '../hub.mjs';
import {decide,inspect} from '../assets.mjs';
import {bringFiles,folderFor,libraryFor,openLibrary,readLibrary,saveToLibrary} from '../library.mjs';
const temp=async()=>realpath(await mkdtemp(path.join(os.tmpdir(),'forge-library-')));
const put=(root,p,name,text='data',more={})=>saveToLibrary(root,p,{name,from:Readable.from([Buffer.from(text)]),date:'2026-12-30',...more});
test('files are sorted by kind, described, never replaced and listed only for their own project',async()=>{
  const root=await temp();
  try{
    await layOut(root,'Studio');for(const p of ['Game A','Game B'])await shareProject(root,p);
    assert.deepEqual(['a.GLB','b.blend','c.png','d.wav','e.mp4','f.pdf','g.zip'].map(folderFor),['Models','Models','Pictures','Sounds','Videos','Documents','Other']);
    assert.equal((await put(root,'Game A','Oak barrel.glb','one',{madeWith:'Meshy',about:'Iron bands for the smithy'})).path,'Models/Oak barrel.glb');
    assert.equal((await put(root,'Game A','../../Oak barrel.glb','two')).path,'Models/Oak barrel 2.glb');assert.equal((await put(root,'Game A','con.png')).path,'Pictures/File con.png');
    await put(root,'Game B','Secret.png','x',{about:'SECRET_B'});await put(root,null,'Logo.png','x',{about:'Studio logo'});
    await assert.rejects(put(root,'Game A','noending'),/no type/);await assert.rejects(put(root,'Game A','empty.png',''),/empty/);
    const dir=await openLibrary(root,'Game A');assert.equal(await readFile(path.join(dir,'Models','Oak barrel.glb'),'utf8'),'one');assert.ok(!existsSync(path.join(dir,'Pictures','empty.png')));
    const broken=new Readable({read(){this.push('part');this.destroy(Error('gone'));}});await assert.rejects(saveToLibrary(root,'Game A',{name:'half.png',from:broken}),/completely/);assert.ok(!existsSync(path.join(dir,'Pictures','half.png')));
    const {files}=await readLibrary(dir),barrel=files.find(f=>f.path==='Models/Oak barrel.glb');assert.equal(files.length,3);assert.equal(barrel.about,'Iron bands for the smithy · Made with: Meshy · Added: 2026-12-30');
    const told=await libraryFor(root,'Game A','make the smithy barrel');assert.match(told.text,/Projects\/Game A\/Library\/Models\/Oak barrel\.glb \(1 KB\): Iron bands/);assert.match(told.text,/Everyone\/Library\/Pictures\/Logo\.png/);assert.doesNotMatch(told.text,/SECRET_B|library-files/);assert.equal(told.dirs.length,2);
    assert.ok(told.text.indexOf('Oak barrel.glb')<told.text.indexOf('File con.png'));assert.match((await libraryFor(root,'Game A','x',{edit:true})).text,/library-files\.txt/);
    assert.doesNotMatch((await notesFor(root,'Game A','barrel')).text,/Iron bands/);
  }finally{await rm(root,{recursive:true,force:true});}
});
test('an agent only gets files from its own library, only into its own copy',async()=>{
  const root=await temp(),work=await temp(),out=await temp();
  try{
    await layOut(root,'Studio');for(const p of ['Game A','Game B'])await shareProject(root,p);await put(root,'Game A','Barrel.glb','good');await put(root,'Game B','Secret.glb','bad');await writeFile(path.join(root,'Everyone','Private.md'),'no');await writeFile(path.join(work,'taken.glb'),'mine');
    let links=true;try{await symlink(out,path.join(work,'link'));}catch{links=false;}
    const a='Projects/Game A/Library/Models/Barrel.glb';
    await writeFile(path.join(work,'library-files.txt'),[a+' -> art/props/barrel.glb','Projects/Game B/Library/Models/Secret.glb -> b.glb',a+' -> ../out.glb',a+' -> /tmp/x.glb',a+' -> .git/hooks/x',a+' -> taken.glb','Projects/Game A/Library/../../../Everyone/Private.md -> p.md',a+' -> art/no\\..\\..\\x.glb',...(links?[a+' -> link/x.glb']:[])].join('\r\n'));
    const r=await bringFiles(root,'Game A',work);assert.deepEqual(r.done,['art/props/barrel.glb']);assert.equal(r.refused.length,links?8:7);assert.equal(await readFile(path.join(work,'art/props/barrel.glb'),'utf8'),'good');assert.equal(await readFile(path.join(work,'taken.glb'),'utf8'),'mine');
    assert.deepEqual((await readdir(work)).sort(),['art',...(links?['link']:[]),'taken.glb']);assert.deepEqual(await readdir(out),[]);assert.equal(await bringFiles(root,'Game A',work),null);
  }finally{for(const d of [root,work,out])await rm(d,{recursive:true,force:true});}
});
test('the server saves uploads only with its token and only for projects that share',async()=>{
  const tmp=await temp(),v=path.join(tmp,'vault'),data=path.join(tmp,'data');let child;
  try{
    for(const d of [v,data,path.join(tmp,'a'),path.join(tmp,'b')])await mkdir(d);await layOut(v,'Studio');await shareProject(v,'Game A');
    await writeFile(path.join(data,'state.json'),JSON.stringify({projects:[{id:'a',name:'Game A',path:path.join(tmp,'a'),notes:'Game A'},{id:'b',name:'Solo',path:path.join(tmp,'b')}],tasks:[],vaults:[{id:'v',name:'Studio',path:v}],hub:'v'}));
    const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));const url='http://127.0.0.1:'+port;
    child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,FORGE_PORT:String(port),FORGE_DATA_DIR:data},stdio:['ignore','pipe','inherit']});await new Promise((r,j)=>{child.stdout.once('data',r);child.once('exit',()=>j(Error('Server stopped')));});
    const {token}=await (await fetch(url+'/api/bootstrap')).json(),h={'X-Forge-Token':token},send=(id,headers=h)=>fetch(url+'/api/library/'+id+'?name=Barrel.png&with=Meshy&about=For+the+smithy',{method:'PUT',headers,body:Buffer.alloc(300000,1)});
    assert.equal((await send('a',{})).status,403);assert.equal((await send('b')).status,409);assert.equal((await send('nope')).status,404);const ok=await send('a');assert.equal(ok.status,201);assert.equal((await ok.json()).path,'Pictures/Barrel.png');assert.equal((await send('everyone')).status,201);
    const lib=await (await fetch(url+'/api/library/a',{method:'POST',headers:h})).json();assert.equal(lib.files.length,1);assert.equal(lib.files[0].size,300000);assert.match(lib.files[0].about,/smithy/);
    const cookie=(await fetch(url+'/studio')).headers.get('set-cookie').split(';')[0];assert.equal((await fetch(url+'/studio-files/library/a?path=Pictures/Barrel.png',{headers:{Cookie:cookie}})).status,200);assert.equal((await fetch(url+'/studio-files/library/a?path=../Start%20here.md',{headers:{Cookie:cookie}})).status,404);
  }finally{if(child&&child.exitCode===null){const gone=new Promise(r=>child.once('exit',r));child.kill();await gone;}await rm(tmp,{recursive:true,force:true});}
});
test('a change can bring in library files, and only reading agents are given the folder',async t=>{
  if(process.platform==='win32'){t.skip('POSIX mock executables.');return;}
  const tmp=await temp(),v=path.join(tmp,'vault'),bin=path.join(tmp,'bin'),repo=path.join(tmp,'game'),data=path.join(tmp,'data');let child;
  try{
    for(const d of [v,bin,repo,data])await mkdir(d);await layOut(v,'Studio');await shareProject(v,'Game A');await put(v,'Game A','Barrel.glb','good');const own=await openLibrary(v,'Game A'),seen=await inspect(own,'Models/Barrel.glb',[]);await decide(own,'Models/Barrel.glb',{file:seen.file,status:'approved',license:'own',anyway:true});
    const git=(...a)=>execFileSync('git',['-C',repo,'-c','user.name=t','-c','user.email=t@example.invalid',...a]);await writeFile(path.join(repo,'a.txt'),'a');git('init','-q');git('add','-A');git('commit','-qm','one');
    await writeFile(path.join(bin,'codex'),`#!${process.execPath}
${APP_SERVER}const fs=require('fs'),a=process.argv.slice(2);let p='';process.stdin.on('data',d=>p+=d).on('end',()=>{if(!p.includes('Barrel.glb'))process.exit(4);fs.writeFileSync('library-files.txt','Projects/Game A/Library/Models/Barrel.glb -> art/barrel.glb\\nProjects/Game B/x.glb -> x.glb');console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'Done'}}));});
`,{mode:0o755});
    await writeFile(path.join(bin,'claude'),`#!${process.execPath}
const a=process.argv.slice(2);if(a[0]==='auth'){console.log(JSON.stringify({loggedIn:true,authMethod:'claude.ai',apiProvider:'firstParty',subscriptionType:'max'}));process.exit();}
process.stdin.resume().on('end',()=>console.log(JSON.stringify({type:'result',subtype:'success',is_error:false,result:'ARGS '+a.filter(x=>x.startsWith('--add-dir')).join('|')})));
`,{mode:0o755});
    await writeFile(path.join(data,'state.json'),JSON.stringify({projects:[{id:'a',name:'Game A',path:repo,notes:'Game A'}],tasks:[],vaults:[{id:'v',name:'Studio',path:v}],hub:'v',settings:{agents:{claude:{able:{commands:'never',web:'never',helpers:'never',addons:'never'}}}}}));
    const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));const url='http://127.0.0.1:'+port;
    child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^(ANTHROPIC|CLAUDE)/.test(k))),FORGE_PORT:String(port),FORGE_DATA_DIR:data,PATH:bin+path.delimiter+process.env.PATH},stdio:['ignore','pipe','inherit']});await new Promise((r,j)=>{child.stdout.once('data',r);child.once('exit',()=>j(Error('Server stopped')));});
    const {token}=await (await fetch(url+'/api/bootstrap')).json(),call=async(route,b)=>(await fetch(url+route,{method:b?'POST':'GET',headers:{'X-Forge-Token':token,'Content-Type':'application/json'},body:b&&JSON.stringify(b)})).json();
    const run=async b=>{const made=await call('/api/tasks',{title:'t',prompt:'use the barrel',projectId:'a',...b});await call('/api/tasks/'+made.id+'/run',{confirm:true});for(let i=0;i<150;i++){const x=(await call('/api/state')).state.tasks.find(x=>x.id===made.id);if(!['queued','running','answered'].includes(x.status))return x;await new Promise(r=>setTimeout(r,100));}throw Error('Task did not finish');};
    const edit=await run({provider:'codex',edit:true});assert.equal(edit.status,'review',edit.log);assert.equal(edit.work.files,1);assert.match(edit.answer,/Copied into the project’s copy:\n- art\/barrel\.glb/);assert.match(edit.answer,/Not copied in:\n- x\.glb/);assert.equal(await readFile(path.join(edit.work.dir,'art/barrel.glb'),'utf8'),'good');assert.ok(!existsSync(path.join(repo,'art')));
    const read=await run({provider:'claude'});assert.equal(read.status,'completed',read.log);assert.equal(read.answer,'ARGS --add-dir='+path.join(v,'Projects/Game A/Library'));
    const write=await run({provider:'claude',edit:true});assert.equal(write.answer,'ARGS ');
  }finally{if(child&&child.exitCode===null){const gone=new Promise(r=>child.once('exit',r));child.kill();await gone;}await rm(tmp,{recursive:true,force:true});}
});
