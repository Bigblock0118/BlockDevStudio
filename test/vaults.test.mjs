import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir,mkdtemp,rm,symlink,writeFile} from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {describeNote,findVaults,listVault,vaultFile} from '../vaults.mjs';
const freePort=async()=>{const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const p=s.address().port;await new Promise(r=>s.close(r));return p;};
async function sample(){
  const home=await mkdtemp(path.join(os.tmpdir(),'forge-vault-')),root=path.join(home,'Game vault');
  for(const d of ['.obsidian','art','notes'])await mkdir(path.join(root,d),{recursive:true});
  await writeFile(path.join(root,'art','Big Broom.png'),'0123456789');await writeFile(path.join(root,'art','clip.mp4'),'v');await writeFile(path.join(root,'art','sweep.wav'),'s');
  await writeFile(path.join(root,'notes','Tools.md'),'---\ntags: [design, "tools"]\n---\n# Tool ideas\nA **wide** [[Broom|broom]] #sweeping\n![[Big Broom.png|200]]');
  await writeFile(path.join(root,'.obsidian','app.json'),'{}');await writeFile(path.join(root,'.hidden.md'),'SECRET');await writeFile(path.join(root,'run.exe'),'x');await writeFile(path.join(home,'outside.md'),'SECRET');
  return {home,root};
}
test('a vault lists pictures, videos, sounds and notes, and leaves out hidden and other files',async()=>{
  const {home,root}=await sample();
  try{
    const {items,more}=await listVault(root),by=Object.fromEntries(items.map(i=>[i.path,i]));assert.equal(more,false);
    assert.deepEqual(items.map(i=>[i.path,i.kind]).sort(),[['art/Big Broom.png','picture'],['art/clip.mp4','video'],['art/sweep.wav','sound'],['notes/Tools.md','note']]);
    const n=by['notes/Tools.md'];assert.equal(n.title,'Tool ideas');assert.equal(n.text,'A wide broom sweeping');assert.deepEqual(n.tags.sort(),['design','sweeping','tools']);assert.equal(n.picture,'art/Big Broom.png');
    assert.equal(describeNote('![x](https://a.example/x.png)','n').picture,'');
    assert.deepEqual(await findVaults([path.join(home,'x')],{home,appData:''}),[{name:'Game vault',path:root}]);
  }finally{await rm(home,{recursive:true,force:true});}
});
test('a file is opened only when it is really inside the vault',async()=>{
  const {home,root}=await sample();
  try{
    assert.equal((await vaultFile(root,'art/Big Broom.png')).kind,'picture');
    for(const p of ['../outside.md','notes/../../outside.md','/etc/passwd','C:\\x.md','.hidden.md','.obsidian/app.json','run.exe','art','','a\0.md',null])assert.equal(await vaultFile(root,p),null,String(p));
    if(process.platform!=='win32'){await symlink(path.join(home,'outside.md'),path.join(root,'link.md'));assert.equal(await vaultFile(root,'link.md'),null);}
  }finally{await rm(home,{recursive:true,force:true});}
});
test('the vault pages need the right key, send parts of a file and never change the vault',async()=>{
  const {home,root}=await sample(),port=await freePort(),base='http://127.0.0.1:'+port;
  const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,FORGE_PORT:String(port),FORGE_DATA_DIR:path.join(home,'data')},stdio:'ignore'});
  try{
    let boot;for(let i=0;i<100&&!boot;i++){await new Promise(r=>setTimeout(r,50));boot=await fetch(base+'/api/bootstrap').then(r=>r.ok?r.json():null).catch(()=>null);}
    const api=(url,b,key=boot.token)=>fetch(base+url,{method:b?'POST':'GET',headers:{'X-Forge-Token':key,'Content-Type':'application/json'},body:b?JSON.stringify(b):undefined});
    assert.equal((await api('/api/vaults',{name:'G',path:root},'wrong')).status,403);assert.equal((await api('/api/vaults',{name:'G',path:'relative'})).status,400);
    const v=await (await api('/api/vaults',{name:'G',path:root})).json();assert.equal((await api('/api/vaults',{name:'G',path:root})).status,409);
    assert.equal((await (await api('/api/vaults/'+v.id+'/items')).json()).items.length,4);
    assert.match((await (await api('/api/vaults/'+v.id+'/note?path=notes/Tools.md')).json()).text,/Tool ideas/);assert.equal((await api('/api/vaults/'+v.id+'/note?path=../outside.md')).status,404);
    const page=await fetch(base+'/vault'),cookie=page.headers.get('set-cookie');assert.match(cookie,/HttpOnly; SameSite=Strict/);assert.ok(!cookie.includes(boot.token));
    const file=base+'/vault-files/'+v.id+'?path='+encodeURIComponent('art/Big Broom.png'),Cookie=cookie.split(';')[0];
    assert.equal((await fetch(file)).status,403);assert.equal((await fetch(file,{headers:{Cookie,'Sec-Fetch-Site':'cross-site'}})).status,403);
    const part=await fetch(file,{headers:{Cookie,Range:'bytes=2-4'}});assert.equal(part.status,206);assert.equal(await part.text(),'234');assert.equal(part.headers.get('content-range'),'bytes 2-4/10');assert.match(part.headers.get('content-security-policy'),/sandbox/);
    assert.equal((await fetch(file,{headers:{Cookie,Range:'bytes=50-'}})).status,416);
    assert.equal((await fetch(base+'/vault-files/'+v.id+'?path=notes/Tools.md',{headers:{Cookie}})).status,404);
    for(const name of ['../x','a/b','.git','con','x.'])assert.equal((await api('/api/projects/new',{name,parent:home})).status,400,name);
    const p=await (await api('/api/projects/new',{name:'New game',parent:home})).json();assert.equal(p.note,'');assert.equal((await api('/api/projects/new',{name:'New game',parent:home})).status,409);assert.equal((await (await api('/api/project-status?id='+p.id)).json()).available,true);assert.equal((await api('/api/projects/'+p.id+'/git',{confirm:true})).status,409);
    // The Studio shows models and media from projects and vaults, never notes, code or anything outside.
    const game=path.join(home,'New game');await writeFile(path.join(game,'tree.glb'),'glTF');await writeFile(path.join(game,'main.gd'),'x');await writeFile(path.join(game,'plan.md'),'x');
    const from=async id=>api('/api/studio/items?from='+encodeURIComponent(id)),list=async id=>(await (await from(id)).json()).items.map(i=>i.path);assert.deepEqual(await list('project/'+p.id),['tree.glb']);assert.ok(!(await list('vault/'+v.id)).some(x=>x.endsWith('.md')));
    for(const bad of ['project/'+v.id,'vault/'+p.id,'x','project/../x'])assert.equal((await from(bad)).status,404,bad);
    const studio=await fetch(base+'/studio'),mine=studio.headers.get('set-cookie');assert.match(mine,/Path=\/studio-files; HttpOnly; SameSite=Strict/);assert.match(studio.headers.get('content-security-policy'),/script-src 'self';/);assert.doesNotMatch((await fetch(base+'/vault')).headers.get('content-security-policy'),/blob:/);
    const glb=base+'/studio-files/project/'+p.id+'?path=',keyed={headers:{Cookie:mine.split(';')[0]}};assert.equal((await fetch(glb+'tree.glb')).status,403);assert.equal(await (await fetch(glb+'tree.glb',keyed)).text(),'glTF');for(const bad of ['main.gd','plan.md','../data/state.json','.git/config'])assert.equal((await fetch(glb+encodeURIComponent(bad),keyed)).status,404,bad);
    await api('/api/vaults/'+v.id+'/remove',{});assert.equal((await vaultFile(root,'notes/Tools.md')).kind,'note');
  }finally{const gone=new Promise(r=>child.once('exit',r));child.kill();await gone;await rm(home,{recursive:true,force:true});}
});
