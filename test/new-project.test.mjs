// The whole way through the real server: agents and GitHub are stand-ins, and the project is made on this disk only.
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {mkdir,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {claude,codex} from './stand-in-brainstorm.mjs';

test('a brainstorm becomes a brief, a preview and a project on playtest',{skip:process.platform==='win32',timeout:60000},async()=>{
  const tmp=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-new-'))),bin=path.join(tmp,'bin'),games=path.join(tmp,'games');let child;
  try{
    await mkdir(bin);await mkdir(games);
    await writeFile(path.join(bin,'claude'),claude(process.execPath,path.join(tmp,'claude.log')),{mode:0o755});
    await writeFile(path.join(bin,'codex'),codex(process.execPath,path.join(tmp,'codex.log')),{mode:0o755});
    const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));
    const url='http://127.0.0.1:'+port,env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^(CLAUDE|ANTHROPIC|OPENAI)/.test(k)));
    child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...env,HOME:tmp,FORGE_PORT:String(port),FORGE_DATA_DIR:path.join(tmp,'data'),PATH:bin+path.delimiter+process.env.PATH},stdio:['ignore','pipe','inherit']});
    await new Promise((r,j)=>{child.stdout.once('data',r);child.once('exit',()=>j(Error('Server stopped')));});
    const {token}=await (await fetch(url+'/api/bootstrap')).json();
    const call=async(route,b)=>{const r=await fetch(url+'/api'+route,{method:b?'POST':'GET',headers:{'X-Forge-Token':token,'Content-Type':'application/json'},body:b&&JSON.stringify(b)});return {...await r.json(),code:r.status};};
    const until=async(id,...states)=>{for(let i=0;i<200;i++){const x=await call('/brainstorm/'+id);if(states.includes(x.status))return x;await new Promise(r=>setTimeout(r,50));}throw Error('Timed out');};
    assert.equal((await fetch(url+'/newproject')).status,200);assert.equal((await fetch(url+'/api/brainstorm')).status,403);
    await call('/settings',{myName:'Tester'});

    const {agents}=await call('/brainstorm/agents'),reason=Object.fromEntries(agents.map(a=>[a.id,a.reason]));
    assert.equal(reason.claude,'');assert.equal(reason.codex,'');assert.ok(reason.copilot,'an agent that is not here says so');
    const made=await call('/brainstorm',{name:'Next game',idea:'A factory in space'});assert.equal(made.code,201,made.error);
    const go=(what,b={})=>call('/brainstorm/'+made.id+'/'+what,b);
    assert.equal((await go('write',{writer:'claude'})).code,400,'there is nothing to write from yet');
    assert.equal((await go('start',{agents:['claude','codex'],writer:'claude'})).code,200);
    const done=await until(made.id,'done','failed');assert.equal(done.status,'done',JSON.stringify(done.runs));
    assert.deepEqual(done.runs.map(r=>r.phase+' '+r.agent+' '+r.status),['ideas claude done','ideas codex done','review claude done','review codex done','brief claude done']);
    assert.equal(done.suggestedName,'Long Haul');assert.deepEqual(done.firstJobs,['Make one wreck','Pull out a fuse']);
    // Every agent was told to think only, and round 1 kept the others' words out.
    const heard=(await readFile(path.join(tmp,'claude.log'),'utf8')).split('\n').filter(Boolean).map(l=>JSON.parse(l));
    assert.equal(heard.length,3);assert.ok(!heard[0].prompt.includes('Codex says'));assert.ok(heard[1].prompt.includes('Codex says'));
    const launch=(await readFile(path.join(tmp,'codex.log'),'utf8')).split('\n').filter(Boolean).map(l=>JSON.parse(l)).find(x=>x.turn);assert.equal(launch.turn.sandboxPolicy.type,'readOnly');assert.equal(launch.turn.approvalPolicy,'never');

    // Nothing is made before Create, and an old preview makes nothing either.
    const form={name:'Long Haul',parent:games,type:'godot',jobs:['Make one wreck']},preview=await go('preview',form);assert.deepEqual(preview.preview.plan.problems,[]);
    const target=path.join(games,'Long Haul');await assert.rejects(readFile(path.join(target,'README.md')));
    assert.equal((await go('create',{token:'old'})).code,409);await assert.rejects(readFile(path.join(target,'README.md')));
    await mkdir(target);const blocked=await go('create',{token:preview.preview.token});assert.ok(blocked.previewChanged);assert.match(blocked.preview.plan.problems.join(),/already exists/);assert.equal(blocked.creation,undefined);
    await rm(target,{recursive:true});const again=await go('preview',form),created=await go('create',{token:again.preview.token});assert.equal(created.creation?.status,'done',created.creation?.error||created.error);
    const git=(...a)=>execFileSync('git',['-C',target,...a],{encoding:'utf8'}).trim();
    assert.equal(git('branch','--show-current'),'playtest');assert.equal(git('status','--porcelain'),'');assert.equal(git('ls-tree','--name-only','main'),'README.md');assert.match(await readFile(path.join(target,'docs','Project brief.md'),'utf8'),/Long Haul/);
    const {state}=await call('/state'),p=state.projects.find(p=>p.path===target);assert.ok(p);assert.equal(state.brainstorms,undefined);
    const cards=(await call('/board')).cards.filter(c=>c.projectId===p.id);assert.deepEqual(cards.map(c=>c.title),['Make one wreck']);
    assert.equal((await go('create',{token:again.preview.token})).creation.status,'done');assert.equal((await call('/board')).cards.length,1,'pressing again makes nothing twice');

    assert.equal((await go('remove',{})).code,400);assert.equal((await go('remove',{confirm:true})).code,200);assert.equal((await call('/brainstorm/'+made.id)).code,404);
    assert.equal(git('branch','--show-current'),'playtest','the project stays');
  }finally{if(child){child.kill();await new Promise(r=>child.once('close',r));}await rm(tmp,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
});
