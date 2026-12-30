import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {draftPr,inBuild,takenOut,updatesOf} from '../builds.mjs';
import {gitFor} from '../changes.mjs';
import {plan,undo} from '../rollback.mjs';
// A real repository with a real upstream, so what reaches the shared branch is what is checked.
async function studio(fn){
  const tmp=await mkdtemp(path.join(os.tmpdir(),'forge-undo-')),dir=path.join(tmp,'game'),far=path.join(tmp,'far.git');
  try{
    await mkdir(dir);const g=(...a)=>execFileSync('git',['-C',dir,...a],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();execFileSync('git',['init','-q','--bare',far]);
    g('init','-q','-b','main');g('config','user.name','T');g('config','user.email','t@t.invalid');g('config','commit.gpgsign','false');g('config','core.autocrlf','false');g('remote','add','origin',far);
    const put=async(file,text,title)=>{await writeFile(path.join(dir,file),text);g('add','.');g('commit','-qm',title);return g('rev-parse','HEAD');};
    await put('a.gd','one\ntwo\nthree\nfour\nfive\nsix\nseven\n','Start');g('branch','playtest');const main2=await put('main.gd','from main','Main fix');g('checkout','-q','playtest');
    g('checkout','-qb','kyle');await put('rain.gd','rain','Rain part 1');await put('rain.gd','rain!','Rain');g('checkout','-q','playtest');g('merge','-q','--no-ff','-m',"Merge branch 'kyle' into playtest",'kyle');const rain=g('rev-parse','HEAD');
    g('merge','-q','--no-ff','-m',"Merge branch 'main' into playtest",'main');const broom=await put('a.gd','ONE\ntwo\nthree\nfour\nfive\nsix\nseven\n','Bigger broom @kyle'),traps=await put('a.gd','ONE\ntwo\nthree\nfour\nfive\nsix\nSEVEN\n','Traps');
    g('push','-q','origin','main','playtest');g('checkout','-q','main');
    const git=gitFor('git',path.join(tmp,'none')),look=()=>{const commits=execFileSync('git',['-C',far,'log','--format=%H%x1f%P%x1f%B%x1e','main..playtest'],{encoding:'utf8'}).split('\x1e').map(s=>s.trim()).filter(Boolean).map(s=>{const [sha,p,message]=s.split('\x1f');return {sha,parents:p.split(' ').map(sha=>({sha})),commit:{message,author:{name:'T'}}};});
      const head=execFileSync('git',['-C',far,'rev-parse','playtest'],{encoding:'utf8'}).trim(),updates=updatesOf(commits,head),out=takenOut(updates);for(const u of updates)if(out.has(u.sha))u.out=true;return {head,updates};};
    const go=async ask=>{const {head,updates}=look();return undo(git,dir,{branch:'playtest',main:'main',head,...plan(updates,ask)});},files=()=>execFileSync('git',['-C',far,'ls-tree','-r','--name-only','playtest'],{encoding:'utf8'}).trim().split('\n'),show=f=>execFileSync('git',['-C',far,'show','playtest:'+f],{encoding:'utf8'}).split('\n').filter(Boolean),names=()=>inBuild(look().updates).map(u=>u.title);
    await fn({g,git,dir,far,look,go,files,show,names,put,rain,broom,traps,main2});
  }finally{await rm(tmp,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
}
test('one update comes out and goes back in, and everything else stays',()=>studio(async({g,look,go,show,names,files,broom,rain,traps})=>{
  const first=look().head,mine=[g('rev-parse','HEAD'),g('status','--porcelain')];await go({out:broom});assert.deepEqual([show('a.gd')[0],show('a.gd')[6]],['one','SEVEN']);assert.deepEqual(names(),['Traps','Rain']);
  const u=look().updates[0];assert.equal(u.kind,'undo');assert.match(u.title,/^Take out: Bigger broom/);assert.ok(!u.title.includes('@k'));await assert.rejects(go({out:broom}),/already out/);
  await go({out:rain});assert.ok(!files().includes('rain.gd')&&files().includes('main.gd'));assert.deepEqual(names(),['Traps']);
  const d=draftPr({sha:look().head,runs:[]},look().updates);assert.match(d.title,/1 update$/);assert.ok(!/Rain|broom|Take out/.test(d.body));
  await go({out:u.sha});assert.equal(show('a.gd')[0],'ONE');assert.match(look().updates[0].title,/^Put back: Bigger broom/);assert.deepEqual(names().map(n=>n.slice(0,6)),['Traps','Bigger']);
  assert.ok(look().updates.some(x=>x.sha===first),'nothing was erased');assert.deepEqual([g('rev-parse','HEAD'),g('status','--porcelain')],mine);assert.equal(g('for-each-ref','refs/blockdevstudio'),'');assert.ok(look().updates.some(x=>x.sha===traps));
}));
test('going back keeps what came from the main version, and can be undone',()=>studio(async({far,look,go,show,files,names,rain,main2})=>{
  const before=execFileSync('git',['-C',far,'rev-parse','playtest^{tree}'],{encoding:'utf8'});await go({to:rain});assert.deepEqual([show('a.gd')[0],show('a.gd')[6]],['one','seven']);assert.ok(files().includes('main.gd')&&files().includes('rain.gd'));assert.deepEqual(names(),['Rain']);
  await assert.rejects(go({to:look().head}),/nothing to take out/);await go({out:look().head});assert.equal(execFileSync('git',['-C',far,'rev-parse','playtest^{tree}'],{encoding:'utf8'}),before);assert.equal(names().length,3);assert.equal(execFileSync('git',['-C',far,'rev-parse','main'],{encoding:'utf8'}).trim(),main2);
}));
test('nothing changes when newer work overlaps, someone was faster, or the branch is main',()=>studio(async({g,git,dir,look,go,put,broom})=>{
  g('checkout','-q','playtest');await put('a.gd','one again\ntwo\nthree\nfour\nfive\nsix\nSEVEN\n','Same line');g('push','-q','origin','playtest');const {head,updates}=look();
  await assert.rejects(go({out:broom}),/same places.*a\.gd/s);assert.equal(look().head,head);
  const list=[updates[0]];await assert.rejects(undo(git,dir,{branch:'playtest',main:'main',head:updates[1].sha,list,title:'x'}),/just added/);await assert.rejects(undo(git,dir,{branch:'main',main:'main',head,list,title:'x'}),/are the same/);
  assert.equal(look().head,head);const sync=updates.find(u=>u.kind==='sync');assert.throws(()=>plan(updates,{out:sync.sha}),/not found/);assert.throws(()=>plan(updates,{to:'f'.repeat(40)}),/not found/);
}));
