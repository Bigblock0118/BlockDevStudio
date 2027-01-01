import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {mkdir,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

test('linking refuses a repository that is not on GitHub, keeps an existing folder, and can clone, share notes and register the project',async()=>{
  const home=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-link-'))),origin=path.join(home,'origin'),parent=path.join(home,'games'),taken=path.join(parent,'Taken');
  await mkdir(origin);await mkdir(parent);await mkdir(taken);await writeFile(path.join(taken,'keep.txt'),'stay\n');
  execFileSync('git',['init','-q','-b','main'],{cwd:origin});execFileSync('git',['config','user.name','T'],{cwd:origin});execFileSync('git',['config','user.email','t@t.invalid'],{cwd:origin});
  await writeFile(path.join(origin,'readme.txt'),'game\n');execFileSync('git',['add','.'],{cwd:origin});execFileSync('git',['commit','-qm','one'],{cwd:origin});
  const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));
  const rewrite=origin.replaceAll('\\','/'),child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,FORGE_PORT:String(port),FORGE_DATA_DIR:path.join(home,'data'),GIT_CONFIG_COUNT:'2',GIT_CONFIG_KEY_0:'url.'+rewrite+'.insteadOf',GIT_CONFIG_VALUE_0:'https://github.com/o/Greed-Below.git',GIT_CONFIG_KEY_1:'url.'+rewrite+'.insteadOf',GIT_CONFIG_VALUE_1:'git@github.com:o/Greed-Below.git'},stdio:'ignore'}),base='http://127.0.0.1:'+port;
  try{
    let boot;for(let i=0;i<100&&!boot;i++){await new Promise(r=>setTimeout(r,50));boot=await fetch(base+'/api/bootstrap').then(r=>r.ok?r.json():null).catch(()=>null);}
    const call=async(url,b)=>{const r=await fetch(base+url,{method:b?'POST':'GET',headers:{'X-Forge-Token':boot.token,'Content-Type':'application/json'},body:b?JSON.stringify(b):undefined});return {status:r.status,data:await r.json()};};
    assert.equal((await call('/api/projects/link',{repo:'https://gitlab.com/o/r',parent:home})).status,400);
    assert.equal((await call('/api/projects/link',{repo:'https://user:SECRET@github.com/o/r',parent:home})).status,400);
    assert.equal((await call('/api/projects/link',{repo:'o/r',parent:'relative'})).status,400);
    const kept=await call('/api/projects/link',{repo:'o/Taken',parent});assert.equal(kept.status,409);assert.equal(await readFile(path.join(taken,'keep.txt'),'utf8'),'stay\n');
    const hub=await call('/api/hub',{name:'Studio',parent:home});assert.equal(hub.status,201);
    const linked=await call('/api/projects/link',{repo:'https://github.com/o/Greed-Below/tree/main',name:'Goblinworks',parent,testBranch:true});
    assert.equal(linked.status,201,linked.data.error);assert.equal(linked.data.name,'Goblinworks');assert.equal(linked.data.repo,'o/Greed-Below');
    assert.match(await readFile(path.join(parent,'Greed-Below','readme.txt'),'utf8'),/^game\r?\n$/);
    assert.equal(linked.data.vault.notes,'Goblinworks');assert.ok(linked.data.branch?.problem);
    assert.ok(existsSync(path.join(home,'Studio','Projects','Goblinworks','Start here.md')));
    assert.ok(existsSync(path.join(home,'Studio','Projects','Goblinworks','Library','Pictures')));
    const state=(await call('/api/state')).data.state,p=state.projects.find(x=>x.id===linked.data.id);
    assert.equal(p.notes,'Goblinworks');assert.equal(p.path,path.join(parent,'Greed-Below'));
    assert.equal((await call('/api/project-status?id='+p.id)).data.available,true);
    assert.equal((await call('/api/projects/link',{repo:'o/Greed-Below',parent})).status,409);
    assert.match(await readFile(path.join(parent,'Greed-Below','readme.txt'),'utf8'),/^game\r?\n$/);
  }finally{const gone=new Promise(r=>child.once('exit',r));child.kill();await gone;await rm(home,{recursive:true,force:true});}
});
