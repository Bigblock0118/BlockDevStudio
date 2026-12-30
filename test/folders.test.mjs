import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {mkdir,mkdtemp,realpath,rm,writeFile} from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
test('changing a project folder never sends waiting work or old cleanup steps to the new one',async()=>{
  const tmp=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-folder-'))),old=path.join(tmp,'old'),next=path.join(tmp,'next');let child;
  try{
    for(const d of [old,next,path.join(tmp,'data'),path.join(old,'art')])await mkdir(d);await writeFile(path.join(old,'art','a.png'),'old');await writeFile(path.join(next,'a.png'),'new');
    const task=(id,x)=>({id,title:id,prompt:'x',projectId:'p',provider:'claude',createdAt:'2026-01-01T00:00:00Z',log:'',answer:'',...x}),card=(id,x)=>({id,do:'move_files',moves:[{from:'a.png',to:'art'}],label:'Move',...x});
    await writeFile(path.join(tmp,'data','state.json'),JSON.stringify({projects:[{id:'p',name:'Game',path:old}],tasks:[task('saved',{status:'queued'})],chats:[{id:'c',role:'janitor',title:'x',provider:'claude',place:{project:'p'},session:'0a1b2c3d-1111-4222-8333-444455556666',status:'idle',messages:[{from:'agent',text:'x',at:'t',cards:[card('1',{status:'open'}),card('2',{status:'done',undo:{moves:[['a.png','art/a.png']]}})]}]}]}));
    const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));const url='http://127.0.0.1:'+port;
    child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,FORGE_PORT:String(port),FORGE_DATA_DIR:path.join(tmp,'data')},stdio:['ignore','pipe','inherit']});await new Promise((r,j)=>{child.stdout.once('data',r);child.once('exit',()=>j(Error('Server stopped')));});
    const {token}=await (await fetch(url+'/api/bootstrap')).json(),call=async(route,b)=>{const r=await fetch(url+route,{method:b?'POST':'GET',headers:{'X-Forge-Token':token,'Content-Type':'application/json'},body:b&&JSON.stringify(b)});return {status:r.status,data:await r.json()};},read=async()=>(await call('/api/state')).data.state;
    assert.equal((await call('/api/projects/p/update',{path:next,style:'nope'})).status,400);assert.equal((await read()).projects[0].path,old);
    assert.equal((await call('/api/projects/p/update',{path:next})).status,200);const now=await read(),c=now.chats[0],cards=c.messages[0].cards;
    assert.equal(now.projects[0].path,next);assert.equal(now.tasks[0].status,'queued');assert.equal(c.session,null);assert.deepEqual(cards.map(k=>k.status),['skipped','done']);
    assert.equal((await call('/api/chats/c/card',{at:'t',card:'2',choice:'undo'})).status,200);assert.ok(existsSync(path.join(old,'a.png')));assert.ok(!existsSync(path.join(old,'art','a.png')));
  }finally{if(child&&child.exitCode===null){const gone=new Promise(r=>child.once('exit',r));child.kill();await gone;}await rm(tmp,{recursive:true,force:true});}
});
