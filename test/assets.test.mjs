import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir,mkdtemp,readFile,readdir,realpath,rm,symlink,utimes,writeFile} from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {Readable} from 'node:stream';
import {checkFile,decide,imageSize,inspect,readLog,readReview,writeReview} from '../assets.mjs';
import {layOut,shareProject} from '../hub.mjs';
import {bringFiles,libraryFor,openLibrary,readLibrary,saveToLibrary} from '../library.mjs';
const temp=async()=>realpath(await mkdtemp(path.join(os.tmpdir(),'forge-assets-')));
function glb(json,extra=Buffer.alloc(0)){let j=Buffer.from(JSON.stringify(json));j=Buffer.concat([j,Buffer.alloc((4-j.length%4)%4,32)]);const n=b=>{const x=Buffer.alloc(4);x.writeUInt32LE(b);return x;},bin=extra.length?Buffer.concat([n(extra.length),Buffer.from('BIN\0'),extra]):Buffer.alloc(0);return Buffer.concat([Buffer.from('glTF'),n(2),n(20+j.length+bin.length),n(j.length),Buffer.from('JSON'),j,bin]);}
function png(w,h){const b=Buffer.alloc(40);b.writeUInt32BE(0x89504e47,0);b.writeUInt32BE(0x0d0a1a0a,4);b.write('IHDR',12);b.writeUInt32BE(w,16);b.writeUInt32BE(h,20);return b;}
const barrel=n=>({asset:{version:'2.0'},nodes:[{mesh:0},{mesh:0}],meshes:[{primitives:[{attributes:{POSITION:0}}]}],accessors:[{count:n}],images:[{bufferView:0}],bufferViews:[{byteLength:40}]});
const setUp=async()=>{const root=await temp();await layOut(root,'Studio');for(const p of ['A','B'])await shareProject(root,p);const put=(name,data,more={})=>saveToLibrary(root,'A',{name,from:Readable.from([data]),date:'2026-12-30',...more});return {root,put,dir:await openLibrary(root,'A')};};
test('the note keeps what a person wrote',()=>{
  const t='---\ntags: [prop]\nasset-status: approved\nmine: a---\n---\n# Barrel\n\nWords\n',n=writeReview(t,{status:'refused',source:'a "b": c\\d',license:''});
  assert.equal(n,'---\ntags: [prop]\nasset-status: "refused"\nmine: a---\nasset-source: "a \\"b\\": c\\\\d"\n---\n# Barrel\n\nWords\n');assert.equal(readReview(n).source,'a "b": c\\d');assert.equal(readReview(n).status,'refused');
  assert.equal(readReview("---\r\nasset-status: 'approved'\r\n---\r\n").status,'approved');assert.equal(readReview('---\nasset-status: toString\n---\n').status,'new');assert.equal(readReview('asset-status: approved').status,'new');assert.equal(writeReview('---\n---\nx',{status:'new'}),'---\nasset-status: "new"\n---\nx');
});
test('checks say what a game can open',async()=>{
  const dir=await temp(),look=async(name,data,o)=>{const f=path.join(dir,name);await writeFile(f,data);return (await checkFile(f,o)).map(c=>c.level+' '+c.text).join('\n');};
  try{
    assert.deepEqual(imageSize(png(64,32)),[64,32]);assert.deepEqual(imageSize(Buffer.from('ffd8ffe000040000ffc0001108002000400301220002110103110100','hex')),[64,32]);
    const good=await look('a.glb',glb(barrel(3000),png(512,512)));assert.match(good,/ok 2,000 triangles/);assert.match(good,/ok Largest texture is 512 px/);assert.doesNotMatch(good,/bad|warn/);
    assert.match(await look('b.glb',glb(barrel(300000),png(8192,8192))),/warn 200,000 triangles[\s\S]*warn Its largest texture is 8,192/);
    assert.match(await look('c.glb',glb({...barrel(3),extensionsRequired:['KHR_draco_mesh_compression']})),/bad Its shape is compressed/);assert.match(await look('d.glb',glb({...barrel(3),images:[{uri:'wood.png'}]})),/bad It needs a file that is not inside it: wood\.png/);
    assert.match(await look('e.glb',glb(barrel(3)).subarray(0,60)),/bad This model is cut off/);assert.match(await look('f.png',Buffer.from('ffd8ffe00010aabbccddeeff0011','hex')),/bad The name says PNG, but inside it is JPG/);assert.match(await look('g.png','hello there, friend'),/bad This does not look like a real PNG/);
    assert.match(await look('h.psd',Buffer.concat([Buffer.from('8BPS'),Buffer.alloc(20)])),/bad Godot cannot import PSD.*export PNG/);assert.doesNotMatch(await look('h.psd',Buffer.concat([Buffer.from('8BPS'),Buffer.alloc(20)]),{godot:false}),/Godot|bad/);
    const wav=(how,ch)=>{const b=Buffer.alloc(60);b.write('RIFF');b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(how,20);b.writeUInt16LE(ch,22);b.writeUInt32LE(44100,24);return b;};
    assert.match(await look('i.wav',wav(1,2)),/ok 44,100 Hz, 2 channels/);assert.match(await look('j.wav',wav(2,1)),/bad Godot cannot import this kind of WAV/);assert.match(await look('k.wav',wav(1,6)),/6 channels/);assert.match(await look('l.ogg',Buffer.from('OggS'+'\0'.repeat(24)+'OpusHead')),/bad This OGG holds Opus/);await look('m.glb','glTF');await look('n.png','');
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('approval needs a license, counts for one exact file, and is logged',async()=>{
  const {root,put,dir}=await setUp(),game=await temp(),projects=[{name:'Game',path:game}];
  try{
    await put('Barrel.png',png(64,64),{about:'For the smithy',madeWith:'Meshy'});const rel='Pictures/Barrel.png',at=path.join(dir,rel),see=()=>inspect(dir,rel,projects),act=async(c,o)=>decide(dir,rel,{file:(await see()).file,...c},o);
    let d=await see();assert.deepEqual(d.review,{status:'new',license:'',source:'Meshy',credit:''});assert.ok(d.checks.some(c=>c.level==='need'));
    await assert.rejects(act({status:'approved'}),/Choose the license/);await assert.rejects(act({status:'approved',license:'ccby'}),/needs credit/);await assert.rejects(act({status:'approved',license:'nc'}),/does not allow/);await assert.rejects(act({status:'works',license:'own'}),/Approve this file first/);await assert.rejects(act({status:'changes'}),/what should change/);await assert.rejects(act({status:'fine'}),/listed/);await assert.rejects(decide(dir,rel,{file:'old',status:'refused'}),/changed while/);
    await act({status:'approved',license:'ccby',credit:'Jo\nSmith',comment:'Nice\n## Reviews'});d=await see();assert.deepEqual(d.review,{status:'approved',license:'ccby',source:'Meshy',credit:'Jo Smith'});assert.equal(d.log.length,1);assert.match(d.log[0],/Approved\. License: CC BY, needs credit\. Credit changed\. Nice ## Reviews\.$/);
    const note=await readFile(at+'.md','utf8');assert.match(note,/For the smithy/);assert.equal((await readLibrary(dir)).files[0].about,'For the smithy · Made with: Meshy · Added: 2026-12-30');assert.equal((await readLibrary(dir)).files[0].review.status,'approved');
    await assert.rejects(act({license:''}),/Choose the license/);
    await mkdir(path.join(game,'art'));await writeFile(path.join(game,'art','b.png'),png(64,64));assert.deepEqual((await see()).uses,[{project:'Game',path:'art/b.png',engine:''}]);
    await writeFile(path.join(game,'art','b.png.import'),'[remap]\nvalid=false\n');d=await see();assert.equal(d.uses[0].engine,'failed');assert.ok(d.checks.some(c=>c.level==='bad'));await act({status:'works'});assert.equal((await see()).review.status,'works');
    // Same size, and even an old date: the approval is for the content.
    const other=png(64,65);await writeFile(at,other);await utimes(at,1,1);assert.equal((await see()).review.status,'changed');await writeFile(at,png(65,64));assert.equal((await readLibrary(dir)).files[0].review.status,'changed');
    await put('Copy.png',png(65,64));assert.ok((await see()).checks.some(c=>/same file twice.*Copy\.png/.test(c.text)));
    await act({status:'approved',license:'nc',anyway:true});assert.match((await see()).log[0],/with a known problem/);assert.equal((await see()).log.length,3);assert.equal(readLog(await readFile(at+'.md','utf8')).length,3);
    for(const bad of ['../../../Start here.md','Pictures/.x','',null,'/etc/passwd'])await assert.rejects(inspect(dir,bad,[]),e=>e.status===404);
    const out=path.join(game,'secret.txt');await writeFile(out,'x');let links=true;try{await symlink(out,path.join(dir,'Other','l.txt'));await writeFile(path.join(dir,'Other','m.txt'),'m');await symlink(out,path.join(dir,'Other','m.txt.md'));}catch{links=false;}
    if(links){await assert.rejects(inspect(dir,'Other/l.txt',[]),e=>e.status===404);await assert.rejects(inspect(dir,'Other/m.txt',[]),/cannot be used/);assert.equal(await readFile(out,'utf8'),'x');}
    assert.ok(!(await readdir(path.join(dir,'Pictures'))).some(n=>n.startsWith('.')));
  }finally{await rm(root,{recursive:true,force:true});await rm(game,{recursive:true,force:true});}
});
test('agents bring only approved files into a game, and never refused ones',async()=>{
  const {root,put,dir}=await setUp(),work=await temp();
  try{
    for(const [i,n] of ['Good.png','New.png','No.png','Edited.png'].entries())await put(n,png(10+i,10));const act=async(n,c)=>decide(dir,'Pictures/'+n,{file:(await inspect(dir,'Pictures/'+n,[])).file,...c});
    await act('Good.png',{status:'approved',license:'own'});await act('Edited.png',{status:'approved',license:'own'});await act('No.png',{status:'refused'});await writeFile(path.join(dir,'Pictures','Edited.png'),png(99,10));
    const told=(await libraryFor(root,'A','x',{edit:true,onlyApproved:true})).text;assert.match(told,/Good\.png .*\[approved\]/);assert.match(told,/New\.png .*\[not approved\]/);assert.match(told,/Edited\.png .*\[not approved\]/);assert.doesNotMatch(told,/No\.png/);assert.match(told,/Only files marked approved/);
    const ask=n=>'Projects/A/Library/Pictures/'+n+' -> '+n,all=['Good.png','New.png','No.png','Edited.png'].map(ask).join('\n'),list=path.join(work,'library-files.txt');
    await writeFile(list,all);let r=await bringFiles(root,'A',work,null,{onlyApproved:true});assert.deepEqual(r.done,['Good.png']);assert.match(r.refused.join('\n'),/New\.png: a person has not approved it yet\nNo\.png: a person marked it as not to be used\nEdited\.png: it changed after/);
    await writeFile(list,all);r=await bringFiles(root,'A',work);assert.deepEqual(r.done,['New.png','Edited.png']);assert.equal(r.refused.length,2);
    // What the person added to the task themselves needs no approval.
    const added=path.join(work,'mine');await mkdir(added);await writeFile(path.join(added,'x.png'),png(5,5));await writeFile(list,'Added/x.png -> x.png\n'+ask('New.png').replace('-> New','-> New2'));r=await bringFiles(root,'A',work,added,{onlyApproved:true});assert.deepEqual(r.done,['x.png']);assert.equal(r.refused.length,1);
  }finally{await rm(root,{recursive:true,force:true});await rm(work,{recursive:true,force:true});}
});
test('the page reviews a file only with the token, and the approval rule is a setting',async()=>{
  const {root,put}=await setUp(),tmp=await temp(),data=path.join(tmp,'data'),game=path.join(tmp,'game');let child;
  try{
    await mkdir(data);await mkdir(game);await writeFile(path.join(game,'project.godot'),'');await put('Cover.psd',Buffer.concat([Buffer.from('8BPS'),Buffer.alloc(20)]));await writeFile(path.join(data,'state.json'),JSON.stringify({projects:[{id:'a',name:'Game A',path:game,notes:'A'}],tasks:[],vaults:[{id:'v',name:'Studio',path:root}],hub:'v'}));
    const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));const url='http://127.0.0.1:'+port;
    child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,FORGE_PORT:String(port),FORGE_DATA_DIR:data},stdio:['ignore','pipe','inherit']});await new Promise((r,j)=>{child.stdout.once('data',r);child.once('exit',()=>j(Error('Server stopped')));});
    const {token}=await (await fetch(url+'/api/bootstrap')).json(),post=async(at,b,h={'X-Forge-Token':token})=>{const r=await fetch(url+at,{method:'POST',headers:{'Content-Type':'application/json',...h},body:JSON.stringify(b)});return {code:r.status,...await r.json()};},file={path:'Documents/../Other/Cover.psd'};
    file.path='Pictures/Cover.psd';assert.equal((await post('/api/asset/a',file,{})).code,403);assert.equal((await post('/api/asset/nope',file)).code,404);assert.equal((await post('/api/asset/a',{path:'../x'})).code,404);
    const d=await post('/api/asset/a',file);assert.equal(d.code,200);assert.ok(d.checks.some(c=>c.level==='bad'&&/PSD/.test(c.text)));assert.ok(d.licenses.own&&d.statuses.approved);
    const yes={...file,file:d.file,status:'approved',license:'own'};assert.equal((await post('/api/asset/a/decide',yes)).code,409);const done=await post('/api/asset/a/decide',{...yes,anyway:true});assert.equal(done.review.status,'approved');
    const get=async()=>(await fetch(url+'/api/settings',{headers:{'X-Forge-Token':token}})).json();assert.equal((await get()).approved,true);await post('/api/settings',{approved:false});assert.equal((await get()).approved,false);assert.equal((await fetch(url+'/review.js')).status,200);
  }finally{if(child&&child.exitCode===null){const gone=new Promise(r=>child.once('exit',r));child.kill();await gone;}await rm(tmp,{recursive:true,force:true});await rm(root,{recursive:true,force:true});}
});
