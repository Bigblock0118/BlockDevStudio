import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {mkdir,mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {cloneGithub,cloneRepo,expected,checkState,draftPr,githubCloneUrl,githubRepo,goodBranch,makeBranch,openPr,readBuilds,repoOf,updatesOf} from '../builds.mjs';
import {existsSync} from 'node:fs';
import {keepNote,layOut,notesFor,shareProject} from '../hub.mjs';
const id=n=>String(n).padStart(40,'0'),who={block:{login:'block'},kyle:{login:'kyle'}};
const commit=(n,message,parents,by='block')=>({sha:id(n),commit:{message,author:{name:by,date:'2026-12-29T01:00:00Z'},committer:{date:'2026-12-29T0'+(n%10)+':00:00Z'}},author:who[by],parents:parents.map(p=>({sha:id(p)}))});
// main: 1 to 2. playtest: 1, 12 (Block's branch 11), 13 (main), 15 (Kyle's branch 14), 16 (plain).
const commits=[commit(11,'Bigger broom',[1]),commit(12,"Merge branch 'claude/x' into playtest",[1,11]),commit(13,"Merge branch 'main' into playtest",[12,2]),commit(14,'Fix <b>rain</b> @everyone',[1],'kyle'),commit(15,"Merge branch 'kyle/y' into playtest",[13,14],'kyle'),commit(16,'Newest thing',[15],'kyle')];
const run=(i,sha,conclusion,workflow=1,status='completed')=>({id:i,workflow_id:workflow,name:workflow===1?'Smoke test':'Windows export',head_sha:id(sha),status,conclusion,event:'push',html_url:'https://github.com/o/r/actions/runs/'+i,created_at:'2026-12-29T05:00:00Z',display_title:'t'});
function fake({runs=[run(1,12,'success'),run(2,15,'success'),run(3,15,'success',2),run(4,16,null,1,'in_progress')],prs=[],missing=false}={}){
  const sent=[],api=async(route,body)=>{
    if(body){sent.push([route,body]);return route.endsWith('/pulls')?{number:7,html_url:'https://github.com/o/r/pull/7',title:body.title}:{};}
    if(route.includes('/branches/')){if(missing)throw Object.assign(Error('no'),{code:404});return {commit:{sha:id(16)}};}
    if(route.includes('/compare/'))return {total_commits:commits.length,behind_by:1,commits};
    if(route.includes('/artifacts'))return {artifacts:[{name:'game-windows',size_in_bytes:3e8,expired:false},{name:'old',size_in_bytes:1,expired:true}]};
    if(route.includes('runs?branch=main'))return {workflow_runs:[run(9,2,'success')]};
    if(route.includes('runs?branch='))return {workflow_runs:runs};
    if(route.includes('/pulls?'))return prs;throw Error('unexpected '+route);};
  return {api,sent};
}
const where={branch:'playtest',main:'main'};
test('only the owner and name are taken from a GitHub address',()=>{
  for(const r of ['https://github.com/o/r.git','https://user:SECRET@github.com/o/r','git@github.com:o/r.git','ssh://git@github.com/o/r\n'])assert.equal(repoOf(r),'o/r',r);
  for(const r of ['','https://github.com.evil.test/o/r','https://gitlab.com/o/r','https://github.com/o','https://evil.test/github.com/o/r'])assert.equal(repoOf(r),null,r);
  for(const r of ['o/r','o/r.git','https://github.com/o/r','https://github.com/o/r.git','https://github.com/o/r/tree/main','git@github.com:o/r.git','ssh://git@github.com/o/r'])assert.equal(githubRepo(r),'o/r',r);
  for(const r of ['','https://user:SECRET@github.com/o/r','http://github.com/o/r','https://gitlab.com/o/r','o/r/extra','../r'])assert.equal(githubRepo(r),null,r);
  assert.equal(githubCloneUrl('o/r'),'https://github.com/o/r.git');assert.equal(githubCloneUrl('git@github.com:o/r.git'),'git@github.com:o/r.git');assert.equal(githubCloneUrl('ssh://git@github.com/o/r'),'ssh://git@github.com/o/r.git');assert.equal(githubCloneUrl('https://user:SECRET@github.com/o/r'),null);
  for(const b of ['playtest','a/b-1','v1.2'])assert.ok(goodBranch(b));for(const b of ['-x','a..b','a b','a/','/a','x?y','x.lock','a//b','',null])assert.ok(!goodBranch(b),String(b));
});
test('a repository is cloned into a new folder, and GitHub linking refuses anything else',async()=>{
  const home=await mkdtemp(path.join(os.tmpdir(),'forge-clone-')),origin=path.join(home,'origin'),dest=path.join(home,'game');
  try{
    await mkdir(origin);execFileSync('git',['init','-q','-b','main'],{cwd:origin});execFileSync('git',['config','user.name','T'],{cwd:origin});execFileSync('git',['config','user.email','t@t.invalid'],{cwd:origin});await writeFile(path.join(origin,'readme.txt'),'game\n');execFileSync('git',['add','.'],{cwd:origin});execFileSync('git',['commit','-qm','one'],{cwd:origin});
    await cloneRepo('git',origin,dest);assert.ok(existsSync(path.join(dest,'.git')));assert.match(await readFile(path.join(dest,'readme.txt'),'utf8'),/^game\r?\n$/);
    await assert.rejects(cloneRepo('git',origin,dest),/already|could not be cloned/);assert.match(await readFile(path.join(dest,'readme.txt'),'utf8'),/^game\r?\n$/);
    await assert.rejects(cloneGithub('git','https://gitlab.com/o/r',path.join(home,'nope')),/GitHub repository/);
  }finally{await rm(home,{recursive:true,force:true});}
});
test('updates follow the test branch and name who added each one',()=>{
  assert.deepEqual(updatesOf(commits,id(16)).map(u=>[u.title,u.by,u.kind]),[['Newest thing','kyle','update'],['Fix <b>rain</b> @everyone','kyle','update'],['Caught up with the main version','block','sync'],['Bigger broom','block','update']]);
});
test('test results are never shown as better than they are',()=>{
  assert.equal(checkState([]),'none');assert.equal(checkState([run(1,1,'success'),run(2,1,'failure',2)]),'failed');assert.equal(checkState([run(1,1,'success'),run(2,1,null,2,'queued')]),'running');
  assert.equal(checkState([run(1,1,'success'),run(2,1,'cancelled',2)]),'replaced');assert.equal(checkState([run(1,1,'failure'),run(2,1,'success')]),'passed');assert.equal(checkState([run(1,1,'skipped')]),'none');assert.equal(checkState([run(1,1,'timed_out')]),'failed');
});
test('builds list what is new, and a missing branch is not an error',async()=>{
  const seen=await readBuilds(fake().api,'o/r',where);
  assert.deepEqual(seen.builds.map(b=>[b.sha.slice(-2),b.state,b.news.length,b.total]),[['16','running',1,3],['15','passed',2,2],['12','passed',1,1]]);assert.equal(seen.builds[1].files[0].name,'game-windows');assert.equal(seen.builds[1].files.length,2);assert.equal(seen.behind,1);
  const none=await readBuilds(fake({missing:true}).api,'o/r',where);assert.equal(none.exists,false);assert.equal(none.now.state,'passed');
  const d=draftPr(seen.builds[1],seen.updates);assert.match(d.title,/2 updates$/);assert.ok(!d.body.includes('Newest thing')&&!d.body.includes('@everyone')&&!d.body.includes('<b>'));
});
test('a build that skipped an expected check is not shown as passed and cannot go into a pull request',async()=>{
  const f=fake();const api=async(route,send)=>route.includes('runs?branch=main')?{workflow_runs:[run(9,2,'success'),run(8,2,'success',2),{...run(7,2,'success',3),name:'Old PR check',event:'pull_request'}]}:f.api(route,send);
  assert.deepEqual(expected([run(1,1,'skipped')]),[]);const seen=await readBuilds(api,'o/r',where);assert.deepEqual(seen.needs,['Smoke test','Windows export']);
  const short=seen.builds.find(b=>b.state==='partial');assert.ok(short);assert.ok(short.missing.length);assert.ok(!seen.builds.some(b=>b.state==='passed'&&b.missing.length));
  await assert.rejects(openPr(api,'o/r',where,short.sha,{title:'T',body:'B'},true),/Not every check ran.*Windows export|Not every check ran.*Smoke test/);assert.deepEqual(f.sent,[]);
  const chosen=await readBuilds(api,'o/r',{...where,need:['Smoke test']});assert.ok(chosen.builds.some(b=>b.state==='passed'));
});
test('one pull request opens only for a passed, played build, from a frozen branch',async()=>{
  const words={title:'T',body:'B'},go=(o,sha,played=true)=>{const f=fake(o);return openPr(f.api,'o/r',where,id(sha),words,played,new Date('2026-12-30T00:00:00Z')).then(r=>({r,sent:f.sent}),e=>({e,sent:f.sent}));};
  const ok=await go({},15);assert.equal(ok.r.number,7);assert.deepEqual(ok.sent,[['repos/o/r/git/refs',{ref:'refs/heads/test-build/2026-12-30-0000000',sha:id(15)}],['repos/o/r/pulls',{title:'T',body:'B',head:'test-build/2026-12-30-0000000',base:'main'}]]);
  const open=[{number:5,title:'x',html_url:'u',head:{ref:'test-build/old',sha:id(12),repo:{full_name:'o/r'}}}];
  for(const [o,sha,played,why] of [[{},16,true,/not all passed/],[{},15,false,/played/],[{},99,true,/no longer waiting/],[{prs:open},15,true,/5 is still open/]]){const x=await go(o,sha,played);assert.match(x.e.message,why);assert.deepEqual(x.sent,[]);}
});
test('the test branch is made once, from the newest main version',async()=>{
  const f=(has,refuse)=>{const sent=[];return {sent,api:async(route,body)=>{if(body){if(refuse)throw Object.assign(Error('no'),{code:refuse});sent.push([route,body]);return {};}if(route==='repos/o/r')return {default_branch:'master'};if(route.endsWith('/branches/playtest')){if(has)return {commit:{sha:id(5)}};throw Object.assign(Error('no'),{code:404});}if(route.endsWith('/branches/master'))return {commit:{sha:id(9)}};throw Error(route);}};};
  const a=f(false);assert.deepEqual(await makeBranch(a.api,'o/r'),{made:true,branch:'playtest',main:'master'});assert.deepEqual(a.sent,[['repos/o/r/git/refs',{ref:'refs/heads/playtest',sha:id(9)}]]);
  const b=f(true);assert.equal((await makeBranch(b.api,'o/r')).made,false);assert.deepEqual(b.sent,[]);
  await assert.rejects(makeBranch(f(false,403).api,'o/r'),/may not add branches/);await assert.rejects(makeBranch(a.api,'o/r',{main:'playtest'}),/two different/);await assert.rejects(makeBranch(a.api,'o/r',{branch:'../x'}),/two different/);
});
test('an agent gets Everyone and its own project, never another project',async()=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'forge-hub-'));
  try{
    await writeFile(path.join(root,'Start here.md'),'MINE');await layOut(root,'Studio');assert.equal(await readFile(path.join(root,'Start here.md'),'utf8'),'MINE');
    await shareProject(root,'Game A');await shareProject(root,'Game B');for(const n of ['..','a/b','con','.x'])await assert.rejects(shareProject(root,n),undefined,n);
    await writeFile(path.join(root,'Everyone','Style.md'),'EVERYONE');await writeFile(path.join(root,'Projects','Game A','Rain.md'),'RAIN_A');await writeFile(path.join(root,'Projects','Game B','Rain.md'),'SECRET_B');await writeFile(path.join(root,'Loose.md'),'LOOSE');await mkdir(path.join(root,'Projects','Game A','Archive'));await writeFile(path.join(root,'Projects','Game A','Archive','Rain.md'),'OLD_RAIN');
    const n=await notesFor(root,'Game A','fix the rain');assert.match(n.text,/EVERYONE/);assert.match(n.text,/RAIN_A/);assert.ok(!/SECRET_B|LOOSE|MINE|OLD_RAIN/.test(n.text));assert.equal(n.given[0],'Projects/Game A/Start here.md');assert.equal(n.given[1],'Everyone/Rules for shared files.md');assert.equal(n.given[2],'Projects/Game A/Rain.md');
    await writeFile(path.join(root,'Everyone','Long.md'),'x'.repeat(500));const small=await notesFor(root,'Game A','rain',200);assert.deepEqual(small.left.sort(),['Everyone/Long.md','Everyone/Rules for shared files.md']);assert.ok(small.text.includes('did not fit'));
    assert.equal(await keepNote(root,'Game A','../../What: now?','one'),'Projects/Game A/Reports/What now.md');assert.equal(await keepNote(root,'Game A','../../What: now?','two'),'Projects/Game A/Reports/What now 2.md');
  }finally{await rm(root,{recursive:true,force:true});}
});
test('the server shares notes, remembers what was played and needs a yes for the pull request',async t=>{
  if(process.platform==='win32'){t.skip('POSIX mock executables.');return;}
  const home=await mkdtemp(path.join(os.tmpdir(),'forge-builds-')),bin=path.join(home,'bin'),repo=path.join(home,'game');await mkdir(bin);execFileSync('git',['init','-q',repo]);execFileSync('git',['-C',repo,'remote','add','origin','https://me:SECRET@github.com/o/r.git']);
  await writeFile(path.join(bin,'gh'),`#!${process.execPath}
const a=process.argv.slice(2),r=a.at(-1),fs=require('fs');if(a[0]!=='api')process.exit(9);
if(a.includes('POST')){fs.appendFileSync(${JSON.stringify(path.join(home,'sent'))},r+' '+fs.readFileSync(0,'utf8')+'\\n');console.log(JSON.stringify({number:7,html_url:'https://github.com/o/r/pull/7',title:'T'}));process.exit();}
const c=${JSON.stringify(commits)},runs=${JSON.stringify([run(2,16,'success')])};
if(r.includes('/branches/gone')){console.error('gh: Not Found (HTTP 404) SECRET_ACCOUNT');process.exit(1);}
console.log(JSON.stringify(r.includes('/branches/')?{commit:{sha:'${id(16)}'}}:r.includes('/compare/')?{total_commits:c.length,behind_by:0,commits:c}:r.includes('/artifacts')?{artifacts:[]}:r.includes('branch=playtest')?{workflow_runs:runs}:r.includes('/pulls?')?[]:{workflow_runs:[]}));`,{mode:0o755});
  await writeFile(path.join(bin,'codex'),`#!/bin/sh
cat > ${JSON.stringify(path.join(home,'prompt'))}
printf '%s\\n' '{"type":"item.completed","item":{"type":"agent_message","text":"Rain is fixed."}}'`,{mode:0o755});
  const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));
  const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,PATH:bin+path.delimiter+process.env.PATH,FORGE_PORT:String(port),FORGE_DATA_DIR:path.join(home,'data')},stdio:'ignore'}),base='http://127.0.0.1:'+port;
  try{
    let boot;for(let i=0;i<100&&!boot;i++){await new Promise(r=>setTimeout(r,50));boot=await fetch(base+'/api/bootstrap').then(r=>r.ok?r.json():null).catch(()=>null);}
    const call=async(url,b)=>{const r=await fetch(base+url,{method:b?'POST':'GET',headers:{'X-Forge-Token':boot.token,'Content-Type':'application/json'},body:b?JSON.stringify(b):undefined});return {status:r.status,data:await r.json()};};
    const p=(await call('/api/projects',{name:'Game A',path:repo})).data,at='/api/projects/'+p.id;assert.equal((await call(at+'/share',{on:true})).status,409);
    const v=(await call('/api/hub',{name:'Studio',parent:home})).data;assert.equal((await call('/api/hub',{name:'Studio',parent:home})).status,409);assert.equal((await call(at+'/share',{on:true})).data.notes,'Game A');
    await writeFile(path.join(home,'Studio','Everyone','Style.md'),'EVERYONE_NOTE');await mkdir(path.join(home,'Studio','Projects','Game B'));await writeFile(path.join(home,'Studio','Projects','Game B','x.md'),'SECRET_B');
    const task=(await call('/api/tasks',{provider:'codex',projectId:p.id,title:'Rain: fix',prompt:'Look at rain'})).data;await call('/api/tasks/'+task.id+'/run',{confirm:true});
    let done;for(let i=0;i<100;i++){await new Promise(r=>setTimeout(r,50));done=(await call('/api/state')).data.state.tasks[0];if(done.status!=='running')break;}
    assert.equal(done.status,'completed');assert.ok(done.notes.given.includes('Everyone/Style.md'));const prompt=await readFile(path.join(home,'prompt'),'utf8');assert.match(prompt,/EVERYONE_NOTE/);assert.ok(!prompt.includes('SECRET_B'));
    const kept=(await call('/api/tasks/'+task.id+'/keep',{})).data.path;assert.equal(kept,'Projects/Game A/Reports/Rain fix.md');assert.match(await readFile(path.join(home,'Studio',kept),'utf8'),/Rain is fixed/);
    const seen=await call(at+'/builds');assert.equal(seen.data.builds[0].state,'passed');assert.ok(!JSON.stringify(seen.data).includes('SECRET'));const sha=id(16),pr={sha,title:'T',body:'B'};
    assert.equal((await call(at+'/builds/pr',pr)).status,400);assert.equal((await call(at+'/builds/pr',{...pr,confirm:true})).status,409);
    assert.equal((await call(at+'/builds/played',{sha,result:'problem'})).status,400);assert.equal((await call(at+'/builds/played',{sha,result:'works'})).status,400);
    const reports=path.join(home,'Studio','Projects','Game A','Playtests');assert.equal((await call(at+'/builds/played',{sha,result:'works',name:'Block',areas:{Sound:'minor'}})).data.kept,true);assert.deepEqual(await readdir(reports),['2026-12-29 0000000 Block.md']);
    // Someone else's file arrives by sync. It is shown next to yours and never changed from here.
    const theirs=['---','build: '+sha,'tester: "Kyle"','by: 11111111-2222','result: problem','at: 2026-12-29T07:00:00Z','---','- Sound: Failed','','## Notes','','No rain sound.',''].join('\n'),file=path.join(reports,'2026-12-29 0000000 Kyle.md');await writeFile(file,theirs);
    const both=(await call(at+'/builds')).data;assert.deepEqual(both.builds[0].reports.map(r=>[r.name,r.result,r.areas.Sound,r.mine||false]),[['Block','works','minor',true],['Kyle','problem','failed',false]]);assert.deepEqual(both.people,['Block','Kyle']);assert.match(both.builds[0].draft.body,/Played by Block: works\n- Played by Kyle: found a problem/);assert.ok(!JSON.stringify(both).includes('11111111'));
    assert.equal((await call(at+'/builds/played',{sha,result:'works',name:'Kyle'})).status,409);assert.equal(await readFile(file,'utf8'),theirs);assert.equal((await call(at+'/builds')).data.me,'Block');
    assert.deepEqual((await call(at+'/builds/areas',{areas:['Rain',' rain ','Sweeping']})).data.areas,['Rain','Sweeping']);assert.deepEqual((await call(at+'/builds')).data.areas,['Rain','Sweeping']);assert.equal((await call(at+'/builds/undo',{to:sha,head:sha})).status,400);
    const refused=await call(at+'/builds/pr',{...pr,confirm:true});assert.equal(refused.status,409);assert.match(refused.data.error,/Kyle found a problem/);
    assert.equal((await call(at+'/builds/pr',{...pr,confirm:true,despite:true})).data.number,7);assert.equal((await readFile(path.join(home,'sent'),'utf8')).trim().split('\n').length,2);
    assert.equal((await call(at+'/builds/setup',{branch:'a..b',main:'main'})).status,400);await call(at+'/builds/setup',{branch:'gone',main:'main'});assert.equal((await call(at+'/builds')).data.exists,false);
    await call('/api/vaults/'+v.id+'/remove',{});assert.equal((await call('/api/state')).data.state.hub,undefined);
  }finally{const gone=new Promise(r=>child.once('exit',r));child.kill();await gone;await rm(home,{recursive:true,force:true});}
});
