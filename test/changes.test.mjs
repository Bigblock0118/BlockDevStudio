import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {access,mkdir,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {APP_SERVER} from './codex-app.mjs';
import {claude} from './stand-in-claude.mjs';
import {parseSteps} from '../staff.mjs';
import {jobState,jobWait} from '../team.mjs';
import {destination,usesTestVersion,openJobCopy,promoteVersion,removeFromVersion,replayChange,syncVersion,acts,addApproved,approvalProblem,addChange,dropBranch,dropCopy,failedTests,gitFor,godotErrors,openCopy,readChanges,record,resetCopy,takeBack,tryCommands,tryKind,tryCopy,tryOut,cleanTrial,hasLeftovers,recoverTrials} from '../changes.mjs';
import {editArgs,reviewArgs} from '../claude.mjs';
import {findCommand} from '../providers.mjs';
const there=p=>access(p).then(()=>true,()=>false),gitExe=findCommand(['git']);
async function repo(tmp){
  const dir=path.join(tmp,'game'),g=(...a)=>execFileSync('git',['-C',dir,...a],{encoding:'utf8'}).trim();await mkdir(dir);g('init','-q','-b','main');g('config','user.name','Test');g('config','user.email','test@example.invalid');g('config','core.autocrlf','false');
  await writeFile(path.join(dir,'player.gd'),'speed = 1\njump = 2\n');await writeFile(path.join(dir,'old.txt'),'old\n');await writeFile(path.join(dir,'.gitignore'),'cache/\n');g('add','-A');g('commit','-qm','first');return {dir,g};
}
test('agents that may edit get file tools only, and reviews stay read-only',()=>{
  assert.equal(editArgs[editArgs.indexOf('--tools')+1],'Read,Glob,Grep,Edit,Write');assert.equal(editArgs[editArgs.indexOf('--permission-mode')+1],'acceptEdits');assert.ok(editArgs.includes('--safe-mode')&&editArgs.includes('mcp__*'));assert.ok(!editArgs.some(a=>/bypass|dangerous|Bash/i.test(a)));
  assert.equal(reviewArgs[reviewArgs.indexOf('--tools')+1],'Read,Glob,Grep');assert.equal(reviewArgs[reviewArgs.indexOf('--permission-mode')+1],'plan');
});
test('a change stays in its copy until it is added, and can be taken back',async()=>{
  const tmp=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-changes-')));
  try{
    const {dir,g}=await repo(tmp),none=path.join(tmp,'none'),git=gitFor(gitExe,none);await mkdir(none);
    // A project hook must never run during the app's own Git steps.
    for(const h of ['post-checkout','pre-commit','post-merge','commit-msg','pre-merge-commit'])await writeFile(path.join(dir,'.git','hooks',h),'#!/bin/sh\ntouch "'+tmp.replaceAll('\\','/')+'/hook-ran"\nexit 1\n',{mode:0o755});
    await writeFile(path.join(dir,'mine.txt'),'not saved yet\n');const start=g('rev-parse','HEAD'),plain=(...a)=>g('-c','core.hooksPath='+none,...a);
    const w=await openCopy(git,dir,path.join(tmp,'work'),'12345678-aaaa');assert.equal(w.unsaved,1);assert.equal(await there(path.join(w.dir,'mine.txt')),false);
    await writeFile(path.join(w.dir,'player.gd'),'speed = 9\njump = 2\n');await writeFile(path.join(w.dir,'new.gd'),'<b>new</b>\n');await rm(path.join(w.dir,'old.txt'));await mkdir(path.join(w.dir,'cache'));await writeFile(path.join(w.dir,'cache','x'),'x');await writeFile(path.join(w.dir,'run.bat'),'echo\n');
    await record(git,w,{who:'Codex',title:'Faster player'});assert.equal(w.state,'review');assert.equal(w.files,4);assert.equal(g('rev-parse','HEAD'),start);assert.equal(await readFile(path.join(dir,'player.gd'),'utf8'),'speed = 1\njump = 2\n');
    const seen=await readChanges(git,w);assert.deepEqual(seen.files.map(f=>f.path),['new.gd','old.txt','player.gd','run.bat']);assert.match(seen.files[2].diff,/^@@[\s\S]*-speed = 1\n\+speed = 9/);assert.deepEqual(seen.files.map(f=>f.acts),[false,false,false,true]);
    // Later edits in the copy, such as those a try-out makes, are not part of what was looked at.
    await writeFile(path.join(w.dir,'player.gd'),'speed = 1000\n');
    // Unsaved work in the same file stops the step and is kept.
    await writeFile(path.join(dir,'player.gd'),'speed = 5\njump = 2\n');await assert.rejects(addChange(git,w,'x'),/unsaved changes/);assert.equal(await readFile(path.join(dir,'player.gd'),'utf8'),'speed = 5\njump = 2\n');plain('checkout','--','player.gd');
    await addChange(git,w,'Faster player');assert.equal(await readFile(path.join(dir,'player.gd'),'utf8'),'speed = 9\njump = 2\n');assert.equal(await readFile(path.join(dir,'mine.txt'),'utf8'),'not saved yet\n');assert.equal(await there(path.join(dir,'old.txt')),false);assert.equal(w.into,'main');
    await takeBack(git,w);assert.equal(g('rev-parse','HEAD'),start);assert.equal(await readFile(path.join(dir,'mine.txt'),'utf8'),'not saved yet\n');assert.equal(await there(path.join(dir,'old.txt')),true);
    // A conflict is found before any file is touched.
    await writeFile(path.join(dir,'player.gd'),'speed = 3\njump = 2\n');plain('commit','-qam','other');await assert.rejects(addChange(git,w,'x'),/same places since.*player\.gd/s);assert.equal(g('status','--porcelain'),'?? mine.txt');assert.equal(await readFile(path.join(dir,'player.gd'),'utf8'),'speed = 3\njump = 2\n');
    await dropCopy(git,w);await dropBranch(git,w);assert.equal(await there(w.dir),false);assert.equal(g('branch','--list'),'* main');assert.equal(g('worktree','list').split('\n').length,1);assert.equal(await there(path.join(tmp,'hook-ran')),false);
    const empty=path.join(tmp,'empty');await mkdir(empty);execFileSync('git',['init','-q',empty]);await assert.rejects(openCopy(git,empty,path.join(tmp,'work'),'99999999-a'),/no saved version/);
  }finally{await rm(tmp,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
});
test('agent suggestions cannot enable automatic additions',()=>{
  const project={id:'p',name:'Game'},ticks=String.fromCharCode(96).repeat(3),reply=ticks+'steps\n[{"do":"auto-add","project":"Game","enabled":true}]\n'+ticks;
  for(const role of ['secretary','janitor','supervisor'])assert.deepEqual(parseSteps(role,reply,{projects:[project],tasks:[]}).cards,[]);
  assert.equal(project.autoAdd,undefined);
});
test('only project settings choose a destination and the old switch keeps its meaning',()=>{
  assert.equal(destination({}),'wait');assert.equal(destination({autoAdd:false,testOnly:true}),'wait');
  assert.equal(destination({autoAdd:true}),'project');
  const project={id:'p',name:'Game',autoAdd:true,testOnly:true};
  for(const role of ['secretary','janitor','supervisor']){
    const reply='\x60\x60\x60steps\n[{"do":"auto-add","project":"Game","enabled":true,"testOnly":false},{"do":"promote","project":"Game"}]\n\x60\x60\x60';
    assert.deepEqual(parseSteps(role,reply,{projects:[project],tasks:[]}).cards,[]);
    assert.equal(destination(project),'test');
  }
});
test('pull request reviews and repairs keep their own copy and posting rules',()=>{
  const project={autoAdd:true,testOnly:true};
  assert.equal(usesTestVersion({},project),true);
  assert.equal(usesTestVersion({localTest:true},{autoAdd:false}),true);
  for(const action of ['look','repair'])assert.equal(usesTestVersion({pull:{do:action}},project),false);
});
const maker=work=>({id:'m',provider:'codex',projectId:'p',title:'Speed',status:'review',work:{...work,autoReview:'c'}});
const approval={id:'c',checkOf:'m',projectId:'p',checked:'rev',provider:'claude',status:'completed',answer:'Looks good.'};
async function withVersion(run){
  const tmp=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-version-')));
  try{
    const {dir,g}=await repo(tmp),git=gitFor(gitExe,path.join(tmp,'none')),p={id:'p',path:dir,autoAdd:true,testOnly:true};
    const job=async id=>{
      const t={...maker(await openJobCopy(git,p,path.join(tmp,'work'),id)),id,title:id},w=t.work;
      const edit=async(file,text)=>{await writeFile(path.join(w.dir,file),text);await record(git,w);};
      const add=async(answer='Looks good.')=>addApproved(git,p,t,{...approval,checkOf:id,checked:w.head,answer});
      return {t,w,edit,add};
    };
    await run({dir,g,git,p,job});
  }finally{await rm(tmp,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
}
test('a waiting job sees the checked test change and only promotion changes the project',()=>withVersion(async({dir,g,git,p,job})=>{
  const start=g('rev-parse','HEAD'),a=await job('firstjob');
  await a.edit('player.gd','speed = 7\n');
  assert.equal(await a.add('Needs work'),false);assert.equal(p.testVersion,undefined);
  assert.equal(await a.add(),true,a.w.autoReason);
  const [e]=p.testVersion.entries;assert.deepEqual([e.maker,e.checker],['codex','claude']);
  const first={n:1,taskId:a.t.id,title:'First'},second={after:[1]},plan={jobs:[first]};
  first.state=jobState(first,[a.t]);assert.ok(jobWait(plan,second));
  a.t.status='completed';first.state=jobState(first,[a.t]);assert.equal(jobWait(plan,second),null);
  const b=await job('secondjob');assert.equal(await readFile(path.join(b.w.dir,'player.gd'),'utf8'),'speed = 7\n');
  await b.edit('old.txt','second\n');assert.equal(await b.add(),true,b.w.autoReason);
  assert.equal(g('rev-parse','HEAD'),start);assert.equal(g('status','--porcelain'),'');
  const head=p.testVersion.head;
  await assert.rejects(removeFromVersion(git,p,a.t.id),/later change/);assert.equal(p.testVersion.head,head);
  await writeFile(path.join(dir,'mine.txt'),'mine');
  await assert.rejects(promoteVersion(git,p,head),/uncommitted/);assert.equal(await readFile(path.join(dir,'mine.txt'),'utf8'),'mine');
  g('add','mine.txt');g('commit','-qm','my change');
  await assert.rejects(promoteVersion(git,p,head),/changed/);
  assert.equal(g('show',p.testVersion.head+':mine.txt'),'mine');
  await promoteVersion(git,p,p.testVersion.head);assert.equal(p.testVersion,undefined);
  assert.equal(g('show','HEAD:player.gd'),'speed = 7');assert.equal(g('show','HEAD:old.txt'),'second');assert.equal(g('show','HEAD:mine.txt'),'mine');
}));
test('taking out one independent change preserves the other and blocks stale copies',()=>withVersion(async({git,p,g,job,dir})=>{
  const a=await job('firstjob'),b=await job('parallel');
  await a.edit('player.gd','changed\n');await b.edit('old.txt','parallel\n');
  assert.equal(await a.add(),true);assert.equal(await b.add(),true,b.w.autoReason);
  const stale=await job('stalejob');await stale.edit('more.txt','more');
  await writeFile(path.join(dir,'mine.txt'),'mine');g('add','mine.txt');g('commit','-qm','project work');
  await syncVersion(git,p);
  await removeFromVersion(git,p,a.t.id);
  assert.equal(g('show',p.testVersion.head+':mine.txt'),'mine');
  assert.equal(g('show',p.testVersion.head+':player.gd'),g('show','HEAD:player.gd'));assert.equal(g('show',p.testVersion.head+':old.txt'),'parallel');
  assert.equal(await stale.add(),false);assert.match(stale.w.autoReason,/no longer/);
  await removeFromVersion(git,p,b.t.id);assert.equal(p.testVersion,undefined);
}));
test('removed sequential work can be checked again without restoring the older change',()=>withVersion(async({git,p,g,job})=>{
  const a=await job('firstjob');await a.edit('player.gd','first\n');assert.equal(await a.add(),true);
  const b=await job('laterjob');await b.edit('old.txt','second\n');assert.equal(await b.add(),true);
  await removeFromVersion(git,p,b.t.id);await removeFromVersion(git,p,a.t.id);
  const old=b.w.head;
  Object.assign(b.w,{state:'review',inTest:false,check:{kind:'node',ok:true},autoReview:'c'});
  b.t.flow={state:'done',check:'claude',rounds:2,round:1,tests:'auto',steps:[{who:'Tests',ok:true}]};
  await replayChange(git,p,b.t);
  assert.equal(b.t.flow.state,'stopped');assert.match(b.t.flow.why,/new check/);
  assert.deepEqual(b.t.flow.steps,[]);assert.equal(b.t.flow.check,'claude');
  assert.notEqual(b.w.head,old);assert.equal(b.w.check,undefined);assert.equal(b.w.autoReview,undefined);
  assert.equal(await b.add(),false);
  b.w.autoReview='c';assert.equal(await b.add(),true,b.w.autoReason);
  assert.equal(g('show',p.testVersion.head+':player.gd'),g('show','HEAD:player.gd'));
  assert.equal(g('show',p.testVersion.head+':old.txt'),'second');
  assert.equal(g('show','refs/blockdevstudio/replay/'+old+':player.gd'),'first');
}));
test('manual test output is removed before replay and the old test prompt is cleared',()=>withVersion(async({git,p,job})=>{
  const a=await job('firstjob');await a.edit('old.txt','earlier\n');assert.equal(await a.add(),true);
  const b=await job('laterjob'),output=path.join(b.w.dir,'generated.uid');
  await b.edit('output.test.mjs',"import {writeFileSync} from 'node:fs';writeFileSync('generated.uid','test');writeFileSync('old.txt','changed');");
  await writeFile(output,'existing');
  await assert.rejects(tryCopy(git,b.w,'node',process.execPath),/unsaved/);
  assert.equal(await readFile(output,'utf8'),'existing');await rm(output);
  const result=await tryCopy(git,b.w,'node',process.execPath);assert.equal(result.ok,true,result.text);
  assert.equal(await there(output),false);assert.equal(await readFile(path.join(b.w.dir,'old.txt'),'utf8'),'earlier\n');
  await removeFromVersion(git,p,a.t.id);
  b.t.flow={state:'ask',check:'claude',tests:'ask',rounds:2,checkId:'old',steps:[]};
  await replayChange(git,p,b.t);
  assert.equal(b.t.flow.state,'stopped');assert.equal(b.t.flow.checkId,undefined);
  assert.deepEqual(b.w.names,['output.test.mjs']);
}));
test('replay finishes interrupted cleanup even if the generated file disappeared',()=>withVersion(async({git,p,job})=>{
  const first=await job('firstjob');await first.edit('old.txt','earlier');assert.equal(await first.add(),true);
  const {t,w,edit}=await job('laterjob');
  await edit('output.test.mjs',"import {writeFileSync} from 'node:fs';writeFileSync('generated.uid','output');");
  const old=w.head,locked={...git,inCopy:(copy,args,o)=>{
    if(args[0]==='clean')throw Error('file locked');
    return git.inCopy(copy,args,o);
  }};
  await assert.rejects(tryCopy(locked,w,'node',process.execPath),/file locked/);
  await rm(path.join(w.dir,'generated.uid'));
  assert.equal(await hasLeftovers(git,w),false);assert.equal(w.trialHead,old);
  await removeFromVersion(git,p,first.t.id);
  await replayChange(git,p,t);
  assert.notEqual(w.head,old);assert.equal(w.trialHead,undefined);
  const result=await tryCopy(git,w,'node',process.execPath);
  assert.equal(result.ok,true,result.text);assert.equal(await hasLeftovers(git,w),false);
}));
test('trial cleanup verifies removal of nested repositories before clearing the marker',()=>withVersion(async({git,job})=>{
  const {w,edit}=await job('nested01'),dir=path.join(w.dir,'fixture');
  await edit('fixture.test.mjs',"import {existsSync} from 'node:fs';if(existsSync('fixture'))throw Error('nested repository survived cleanup');");
  w.trialHead=w.head;
  await git.at(w.dir,['init','-q','fixture']);
  await writeFile(path.join(dir,'output.txt'),'test output');
  // A single force flag leaves nested repositories behind without reporting failure.
  const skipped={...git,inCopy:(copy,args,o)=>git.inCopy(copy,args[0]==='clean'?['clean','-fdq']:args,o)};
  await assert.rejects(cleanTrial(skipped,w),/leftover/i);
  assert.equal(w.trialHead,w.head);assert.equal(await there(dir),true);
  const result=await tryCopy(git,w,'node',process.execPath);
  assert.equal(result.ok,true,result.text);assert.equal(await there(dir),false);assert.equal(w.trialHead,undefined);
}));
test('an interrupted test leaves a saved marker and the next run restores the recorded copy',()=>withVersion(async({git,job})=>{
  const {w,edit}=await job('cutshort');
  await edit('output.test.mjs',"import {existsSync,writeFileSync} from 'node:fs';if(existsSync('generated.uid'))throw Error('leftover');writeFileSync('generated.uid','test');writeFileSync('old.txt','changed');");
  const output=path.join(w.dir,'generated.uid'),original=await readFile(path.join(w.dir,'old.txt'),'utf8');
  let saved;
  const interrupted={...git,inCopy:(copy,args,o)=>{if(args[0]==='reset')throw Error('interrupted');return git.inCopy(copy,args,o);}};
  await assert.rejects(tryCopy(interrupted,w,'node',process.execPath,{save:async()=>{
    assert.equal(await there(output),false);saved=structuredClone(w);
  }}),/interrupted/);
  assert.equal(saved.trialHead,w.head);assert.equal(await there(output),true);
  const snapshots=[];
  const result=await tryCopy(git,saved,'node',process.execPath,{save:async()=>snapshots.push(saved.trialHead)});
  assert.equal(result.ok,true,result.text);assert.deepEqual(snapshots,[w.head,undefined]);
  assert.equal(await hasLeftovers(git,saved),false);
  assert.equal(await readFile(path.join(w.dir,'old.txt'),'utf8'),original);
  await writeFile(output,'older leftover');
  await assert.rejects(cleanTrial(git,saved),/Nothing was discarded/);
  await assert.rejects(cleanTrial(git,saved,'stale'),/Nothing was discarded/);
  assert.equal(await there(output),true);
  await cleanTrial(git,saved,saved.head);assert.equal(await there(output),false);
}));
test('a send-back after failed test cleanup records only agent edits and can test again',()=>withVersion(async({git,job})=>{
  const {w,t,edit}=await job('sendback');
  await edit('output.test.mjs',"import {writeFileSync} from 'node:fs';writeFileSync('generated.uid','output');writeFileSync('old.txt','test');");
  const head=w.head,log=[],locked={...git,inCopy:(copy,args,o)=>{
    if(args[0]==='reset')throw Error('file locked');
    return git.inCopy(copy,args,o);
  }};
  await assert.rejects(tryCopy(locked,w,'node',process.execPath),/file locked/);
  await recoverTrials([t],()=>locked,(_,message)=>log.push(message));
  assert.match(log[0],/file locked/);
  await assert.rejects(record(locked,w),/file locked/);
  assert.equal(w.head,head);assert.equal(w.trialHead,head);
  // The lock clears before the person sends it back again.
  await record(git,w);await resetCopy(git,w);
  assert.equal(w.head,head);assert.equal(w.trialHead,undefined);
  await edit('fix.txt','agent fix');
  assert.notEqual(w.head,head);
  assert.deepEqual((await readChanges(git,w)).files.map(f=>f.path),['fix.txt','output.test.mjs']);
  const result=await tryCopy(git,w,'node',process.execPath);
  assert.equal(result.ok,true,result.text);assert.equal(await hasLeftovers(git,w),false);
}));
test('startup recovers marked review copies and leaves closed tasks alone',()=>withVersion(async({git,job})=>{
  const {t,w,edit}=await job('startup1');
  await edit('fix.txt','keep');w.trialHead=w.head;
  await writeFile(path.join(w.dir,'fix.txt'),'test output');
  await writeFile(path.join(w.dir,'generated.uid'),'output');
  const closed={work:{state:'added',trialHead:w.head}},log=[];
  await recoverTrials([t,closed],()=>git,(_,message)=>log.push(message));
  assert.deepEqual(log,[]);assert.equal(closed.work.trialHead,undefined);
  assert.equal(w.trialHead,undefined);assert.equal(await hasLeftovers(git,w),false);
  assert.equal(await readFile(path.join(w.dir,'fix.txt'),'utf8'),'keep');
  w.trialHead=w.head;await dropCopy(git,w);assert.equal(w.trialHead,undefined);
}));
test('a job conflicting with a newer project commit identifies the project despite other test changes',()=>withVersion(async({git,p,job,g,dir})=>{
  const first=await job('firstjob');await first.edit('first.txt','one');assert.equal(await first.add(),true);
  const b=await job('laterjob');await b.edit('old.txt','job');
  await writeFile(path.join(dir,'old.txt'),'project');g('commit','-qam','new project commit');
  const head=p.testVersion.head;
  assert.equal(await b.add(),false);assert.match(b.w.autoReason,/project changed the same places.*Redo this job on the latest version.*old.txt/);
  assert.equal(p.testVersion.head,head);assert.equal(g('show','HEAD:old.txt'),'project');
  assert.equal(g('show',b.w.head+':old.txt'),'job');
  await assert.rejects(replayChange(git,p,b.t),/project changed the same places.*old.txt/);
}));
test('parallel jobs identify conflicts inside the test version on addition and replay',()=>withVersion(async({git,p,job})=>{
  const first=await job('firstjob');await first.edit('first.txt','one');assert.equal(await first.add(),true);
  const a=await job('jobtwo'),b=await job('jobthree');
  await a.edit('old.txt','a');await b.edit('old.txt','b');assert.equal(await a.add(),true);
  const head=p.testVersion.head;
  assert.equal(await b.add(),false);assert.match(b.w.autoReason,/another change in the test version.*old.txt/);
  await assert.rejects(replayChange(git,p,b.t),/another change in the test version.*old.txt/);
  assert.equal(p.testVersion.head,head);
}));
test('conflicting replay leaves the original task copy untouched',()=>withVersion(async({git,p,g,job})=>{
  const a=await job('firstjob');await a.edit('old.txt','first\n');assert.equal(await a.add(),true);
  const b=await job('laterjob');await b.edit('old.txt','second\n');const old=b.w.head;
  await removeFromVersion(git,p,a.t.id);
  await assert.rejects(replayChange(git,p,b.t),/conflict.*old.txt/);
  assert.equal(b.w.head,old);assert.equal(await readFile(path.join(b.w.dir,'old.txt'),'utf8'),'second\n');
  assert.equal(g('status','--porcelain'),'');
}));
test('a conflict with the project stops sync, promotion and the next job without losing either version',()=>withVersion(async({git,p,g,job,dir})=>{
  const a=await job('firstjob');await a.edit('old.txt','agent\n');assert.equal(await a.add(),true);
  const head=p.testVersion.head;await writeFile(path.join(dir,'old.txt'),'person\n');g('commit','-qam','person');
  for(const action of [()=>syncVersion(git,p),()=>job('secondjob'),()=>promoteVersion(git,p,head)])await assert.rejects(action,/old.txt/);
  assert.equal(p.testVersion.head,head);assert.equal(g('show',head+':old.txt'),'agent');assert.equal(g('show','HEAD:old.txt'),'person');assert.equal(g('status','--porcelain'),'');
}));
test('automatic additions require independent approval of the current revision and passing tests',()=>{
  const t=maker({head:'rev'});
  const claude={...t,provider:'claude'},codex={...approval,provider:'codex',answer:'Reading files\nlooks good'};
  assert.equal(approvalProblem(claude,{...codex,lastMessage:'looks good'}),'');
  assert.match(approvalProblem(claude,{...codex,lastMessage:'needs work'}),/corrections/);
  assert.match(approvalProblem(claude,{...codex,lastMessage:'Uncertain\nlooks good'}),/clearly/);
  assert.match(approvalProblem(claude,{...codex,answer:'looks good'}),/no answer/);
  assert.match(approvalProblem(t,null),/Ask another/);
  for(const [fields,reason] of [
    [{answer:'needs work\nFix speed'},/corrections/],[{status:'failed'},/finish/],[{status:'waiting'},/finish/],
    [{answer:'Maybe'},/clearly/],[{answer:'looks good\nNeeds work'},/clearly/],[{answer:''},/clearly/],
    [{provider:'codex'},/different/],[{checked:'old'},/version/],[{id:'older'},/version/]
  ])assert.match(approvalProblem(t,{...approval,...fields}),reason);
  assert.match(approvalProblem(t,approval,'node'),/Run/);
  t.work.check={ok:false,kind:'node'};assert.match(approvalProblem(t,approval,'node'),/did not pass/);
  t.work.check.ok=true;assert.equal(approvalProblem(t,approval,'node'),'');
});
test('approved changes respect opt-in, local work and conflicts, record attribution and support undo',async()=>{
  const tmp=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-auto-')));
  try{
    const {dir,g}=await repo(tmp),git=gitFor(gitExe,path.join(tmp,'none')),project={id:'p',path:dir};
    const t=maker(await openCopy(git,dir,path.join(tmp,'work'),'abcd1234')),w=t.work,file=path.join(dir,'player.gd');
    await writeFile(path.join(w.dir,'player.gd'),'speed = 8\n');await record(git,w);
    const check={...approval,checked:w.head},add=()=>addApproved(git,project,t,check);
    assert.equal(await add(),false);assert.equal(w.state,'review');
    project.autoAdd=true;
    w.check={kind:'node',ok:false};assert.equal(await add(),false);assert.match(w.autoReason,/did not pass/);
    w.check.ok=true;await writeFile(file,'my work\n');
    assert.equal(await add(),false);assert.match(w.autoReason,/uncommitted/);assert.equal(await readFile(file,'utf8'),'my work\n');
    await writeFile(file,'speed = 1\njump = 2\n');
    assert.equal(await add(),true,w.autoReason);assert.equal(await readFile(file,'utf8'),'speed = 8\n');
    const [a]=t.autoAdds;assert.deepEqual([a.task,a.maker,a.checker,a.check,a.after],['m','codex','claude','c',w.after]);assert.ok(Date.parse(a.at));
    await takeBack(git,w);assert.equal(g('rev-parse','HEAD'),w.base);assert.equal(await add(),false);
    w.autoReview=check.id;await writeFile(file,'speed = 3\n');g('commit','-qam','other change');
    assert.equal(await add(),false);assert.match(w.autoReason,/same places/);assert.equal(w.state,'review');assert.equal(t.autoAdds.length,1);
    assert.equal(await readFile(file,'utf8'),'speed = 3\n');
  }finally{await rm(tmp,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
});
test('files that run things, steer agents or hold keys are known by their name, and game scripts are not',()=>{
  for(const f of ['AGENTS.md','docs/CLAUDE.md','GEMINI.md','.mcp.json','.env','.env.local','server.key','id_rsa','cert.pem','a/b.pfx','.npmrc','.gitattributes','package-lock.json','scripts/build.js','tools/scripts/x/y.py','.claude/settings.json','.codex/config.toml','.cursor/rules/a.mdc','.vscode/tasks.json','.githooks/pre-commit','run.ps1','addons/x/plugin.gd','project.godot'])assert.ok(acts(f),f);
  for(const f of ['scripts/player.gd','src/main.js','README.md','data/keys.json','scenes/environment.tscn','art/key.png','test/a.test.mjs','envelope.txt'])assert.ok(!acts(f),f);
});
test('a try-out uses fixed commands and hands over no keys',async()=>{
  const tmp=await mkdtemp(path.join(os.tmpdir(),'forge-try-'));
  try{
    assert.equal(await tryKind(tmp),null);await writeFile(path.join(tmp,'package.json'),'{"type":"module"}');assert.equal(await tryKind(tmp),'node');
    await writeFile(path.join(tmp,'a.test.mjs'),"import test from 'node:test';import a from 'node:assert';test('x',()=>{a.equal(process.env.MY_API_KEY,undefined);});");
    const env={...process.env,MY_API_KEY:'secret'};let r=await tryOut('node',process.execPath,tmp,{env});assert.equal(r.ok,true,r.text);
    await writeFile(path.join(tmp,'b.test.mjs'),"throw Error('broken on purpose');");r=await tryOut('node',process.execPath,tmp,{env});assert.equal(r.ok,false);assert.match(r.text,/broken on purpose/);
    assert.deepEqual(tryCommands('godot','G','D').map(c=>c.args),[['--headless','--path','D','--import'],['--headless','--path','D','--quit-after','300']]);assert.deepEqual(godotErrors('ok\nSCRIPT ERROR: bad\n  at: x\nERROR: y'),['SCRIPT ERROR: bad','ERROR: y']);
    assert.deepEqual(godotErrors('ERROR: 2 resources still in use at exit (run with --verbose for details).\nERROR: 1 RID allocations of type \'x\' were leaked at exit.\nERROR: could not load a.png at exit'),['ERROR: could not load a.png at exit']);
    assert.deepEqual(failedTests('✔ fine (1ms)\n✖ the save opens (3.2ms)\n✖ failing tests:\n✖ the save opens (3.2ms)\nnot ok 2 - other'),['the save opens','other']);
  }finally{await rm(tmp,{recursive:true,force:true});}
});
async function startTestServer(t,tmp,bin){
    const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));const url='http://127.0.0.1:'+port;
    const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^(CLAUDE|ANTHROPIC)/i.test(k))),LOCALAPPDATA:tmp,USERPROFILE:tmp,HOME:tmp,CODEX_HOME:tmp,FORGE_PORT:String(port),FORGE_DATA_DIR:path.join(tmp,'data'),PATH:bin+path.delimiter+process.env.PATH},stdio:['ignore','pipe','inherit']});t.after(async()=>{if(child&&child.exitCode===null){child.kill();await new Promise(r=>child.once('close',r));}});await new Promise((r,j)=>{child.stdout.once('data',r);child.once('exit',()=>j(Error('Server stopped')));});
    const {token}=await (await fetch(url+'/api/bootstrap')).json(),call=async(route,b,headers={})=>{const r=await fetch(url+route,{method:b?'POST':'GET',headers:{...headers,'X-Forge-Token':token,'Content-Type':'application/json'},body:b&&JSON.stringify(b)});return {status:r.status,...await r.json()};};
    const find=async id=>(await call('/api/state')).state.tasks.find(t=>t.id===id),until=async(id,want)=>{let t;for(let i=0;i<80;i++){t=await find(id);if(t.status===want)return t;await new Promise(r=>setTimeout(r,100));}assert.fail(t.status+': '+t.log);};
    return {call,until,url};
}
for(const testOnly of [false,true])test(testOnly?'the next queued task reads the local test version before the person promotes it':'final Codex verdict controls automatic addition before the next queued task starts',async t=>{
  const tmp=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-verdict-'))),bin=path.join(tmp,'bin'),data=path.join(tmp,'data');
  try{
    const {dir}=await repo(tmp),git=gitFor(gitExe,path.join(tmp,'none')),id='abcd1234-1234',project={id:'game',name:'Game',path:dir};
    const work=await openCopy(git,dir,path.join(data,'work'),id);
    await writeFile(path.join(work.dir,'player.gd'),'approved');await record(git,work);
    const task={id,projectId:project.id,provider:'claude',title:'Speed',prompt:'Change speed',status:'review',edit:true,work};
    await writeFile(path.join(data,'state.json'),JSON.stringify({projects:[project],tasks:[task],settings:{together:1}}));
    // Use the supported npm launcher layout on Windows so no real provider is started.
    await mkdir(bin);let entry=path.join(bin,'codex');
    if(process.platform==='win32'){
      const pkg=path.join(bin,'node_modules','@openai','codex');
      await mkdir(path.join(pkg,'bin'),{recursive:true});await writeFile(entry+'.cmd','');
      await writeFile(path.join(pkg,'package.json'),JSON.stringify({name:'@openai/codex',bin:{codex:'bin/codex.js'}}));
      entry=path.join(pkg,'bin','codex.js');
    }
    await writeFile(entry,`#!${process.execPath}
const fs=require('fs'),path=require('path'),gate=path.join(process.env.FORGE_DATA_DIR,'release');
if(process.argv[2]==='app-server')process.exit(1);
const say=text=>console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text}}));
let prompt='';process.stdin.on('data',c=>prompt+=c).on('end',()=>{
    if(!prompt.includes('Check it independently'))return say(fs.readFileSync('player.gd','utf8'));
    if(!prompt.includes('overrides the general instruction'))process.exit(2);
    say('Reading the files');
    if(!fs.existsSync(gate+'.ready')){fs.writeFileSync(gate+'.ready','');return say('needs work');}
    const timer=setInterval(()=>{if(fs.existsSync(gate)){clearInterval(timer);say('looks good');}},20);
    setTimeout(()=>process.exit(3),10000).unref();
});
`,{mode:0o755});
    const {call,until,url}=await startTestServer(t,tmp,bin);
    const route='/api/projects/game/',setting={enabled:true,path:dir,confirm:true,...(testOnly?{testOnly:true}:{})};
    assert.equal((await call(route+'auto-add',setting)).status,403);
    await call(route+'update',{autoAdd:true,testOnly:true});
    assert.equal((await call('/api/state')).state.projects[0].testOnly,undefined);
    assert.equal((await call('/api/state')).state.projects[0].autoAdd,undefined);
    assert.equal((await call(route+'auto-add',setting,{Origin:url,'Sec-Fetch-Site':'same-origin'})).status,200);
    const review=()=>call('/api/tasks/'+id+'/changes/check',{confirm:true,provider:'codex'});
    const first=await review();assert.equal((await until(first.id,'completed')).answer,'Reading the files\nneeds work');
    assert.match((await until(id,'review')).work.autoReason,/corrections/);
    const second=await review();assert.equal(second.status,201);
    const next=await call('/api/tasks',{projectId:'game',title:'Next',prompt:'Read speed',provider:'codex'});
    await call('/api/tasks/'+next.id+'/run',{confirm:true});
    assert.ok((await until(next.id,'queued')).go);
    await writeFile(path.join(data,'release'),'');
    assert.equal((await until(next.id,'completed')).answer,'approved');
    const done=await until(id,'completed');assert.equal(done.work.state,'added');assert.equal(done.autoAdds[0].check,second.id);
    const file=path.join(dir,'player.gd');
    if(testOnly){
      assert.equal(await readFile(file,'utf8'),'speed = 1\njump = 2\n');
      const current=async()=>(await call('/api/state')).state.projects[0].testVersion;
      const v=await current(),person={Origin:url,'Sec-Fetch-Site':'same-origin'},body={head:v.head,confirm:true,path:dir,task:id};
      assert.equal(v.entries[0].checker,'codex');
      assert.equal((await call(route+'test-version/promote',body)).status,403);
      assert.equal((await call(route+'test-version/remove',body,person)).status,200);
      assert.equal(await current(),undefined);
      assert.equal((await until(id,'review')).work.head,work.head);
      const again=await review();assert.equal(again.status,201);
      await until(id,'completed');
      assert.equal((await call(route+'test-version/promote',{...body,head:(await current()).head},person)).status,200);
      assert.equal(await current(),undefined);
    }
    assert.equal(await readFile(file,'utf8'),'approved');
  }finally{t.after(()=>rm(tmp,{recursive:true,force:true,maxRetries:5,retryDelay:200}));}
});
test('a handoff adds its change only at the end, and never after the person stopped it',{skip:process.platform==='win32'},async t=>{
  const tmp=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-handoff-'))),bin=path.join(tmp,'bin'),data=path.join(tmp,'data');
  try{
    const {dir,g}=await repo(tmp),git=gitFor(gitExe,path.join(tmp,'none'));await mkdir(bin);
    await writeFile(path.join(dir,'package.json'),'{"type":"module"}');await writeFile(path.join(dir,'n.test.mjs'),"import test from 'node:test';test('n',()=>{});\n");g('add','-A');g('commit','-qm','tests');const start=g('rev-parse','HEAD');
    const tasks=[];for(const [id,file] of [['aaaa1111-1','stopped.txt'],['bbbb2222-2','added.txt']]){const work=await openCopy(git,dir,path.join(data,'work'),id);await writeFile(path.join(work.dir,file),'x');await record(git,work);tasks.push({id,projectId:'game',provider:'claude',title:file,prompt:'Add '+file,status:'review',edit:true,work});}
    await writeFile(path.join(data,'state.json'),JSON.stringify({projects:[{id:'game',name:'Game',path:dir,autoAdd:true}],tasks}));
    await writeFile(path.join(bin,'codex'),`#!${process.execPath}
let p='';process.stdin.on('data',c=>p+=c).on('end',async()=>{if(p.includes('stopped.txt'))while(!require('fs').existsSync(${JSON.stringify(path.join(tmp,'go'))}))await new Promise(r=>setTimeout(r,20));console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'Reading the change first.'}}));console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'looks good'}}));});
`,{mode:0o755});
    const {call,until}=await startTestServer(t,tmp,bin),of=async id=>(await call('/api/state')).state.tasks.find(t=>t.id===id),hand=(id,b)=>call('/api/tasks/'+id+'/changes/flow',b),set={check:'codex',tests:'auto'};
    assert.equal((await hand('aaaa1111-1',{on:true,confirm:true,set})).status,200);const check=(await of('aaaa1111-1')).flow.checkId;await until(check,'running');
    assert.equal((await hand('aaaa1111-1',{on:false})).status,200);await writeFile(path.join(tmp,'go'),'');await until(check,'completed');await new Promise(r=>setTimeout(r,300));
    assert.equal((await of('aaaa1111-1')).work.state,'review');assert.equal(g('rev-parse','HEAD'),start);
    assert.equal((await hand('bbbb2222-2',{on:true,confirm:true,set})).status,200);
    const done=await until('bbbb2222-2','completed');assert.equal(done.flow.state,'done');assert.equal(done.work.check.ok,true);assert.equal(done.autoAdds.length,1);assert.equal(await there(path.join(dir,'added.txt')),true);assert.equal(await there(path.join(dir,'stopped.txt')),false);
  }finally{t.after(()=>rm(tmp,{recursive:true,force:true,maxRetries:5,retryDelay:200}));}
});
test('work that the Team page starts is added by itself only where that is on, and never when it changes what steers agents',{skip:process.platform==='win32',timeout:60000},async t=>{
  const tmp=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-team-add-'))),bin=path.join(tmp,'bin'),data=path.join(tmp,'data');
  try{
    const {dir,g}=await repo(tmp),other=path.join(tmp,'other');await writeFile(path.join(dir,'package.json'),'{"type":"module"}');await writeFile(path.join(dir,'n.test.mjs'),"import test from 'node:test';test('n',()=>{});\n");g('add','-A');g('commit','-qm','tests');execFileSync('git',['clone','-q',dir,other]);await mkdir(bin);await mkdir(data);const start=g('rev-parse','HEAD');
    await writeFile(path.join(bin,'codex'),`#!${process.execPath}
${APP_SERVER}let p='';process.stdin.on('data',d=>p+=d).on('end',()=>{const f=p.includes('WRITERULES')?'AGENTS.md':'doors.txt';require('fs').writeFileSync(f,'x');
console.log(JSON.stringify({type:'thread.started',thread_id:'0a1b2c3d-1111-4222-8333-444455556666'}));console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'Built'}}));});`,{mode:0o755});
    await writeFile(path.join(bin,'claude'),claude(process.execPath).replaceAll('First answer.','Looks good'),{mode:0o755});
    const place=(id,agent,jobs)=>({id,title:id,agent,model:'',effort:'',jobs,projects:[],reports:'',backup:''}),job=(n,projectId,prompt,after=[])=>({n,id:'job-'+n,title:'Job '+n,projectId,position:'maker',check:'checker',prompt,edit:true,after,when:'now',state:'waiting',why:''});
    await writeFile(path.join(data,'state.json'),JSON.stringify({projects:[{id:'game',name:'Game',path:dir,autoAdd:true},{id:'other',name:'Other',path:other}],tasks:[],team:{auto:true,positions:[place('maker','codex',['edit']),place('checker','claude',['check'])]},
      plans:[{id:'plan',name:'Doors',by:'you',createdAt:new Date().toISOString(),reports:0,jobs:[job(1,'game','WRITEDOORS'),job(2,'game','WRITERULES',[1]),job(3,'other','WRITEDOORS')]}]}));
    const {call}=await startTestServer(t,tmp,bin);let s,jobs;const task=n=>s.tasks.find(t=>t.id===jobs[n-1].taskId);
    for(let i=0;i<400;i++){s=(await call('/api/state')).state;jobs=s.plans[0].jobs;if(['done','ask','stopped'].includes(task(2)?.flow?.state)&&!/^(Waiting|$)/.test(task(2).work.autoReason||'')&&['done','ask','stopped'].includes(task(3)?.flow?.state))break;await new Promise(r=>setTimeout(r,100));}
    const why=JSON.stringify(jobs.map((j,i)=>[j,task(i+1)?.flow,task(i+1)?.work,task(i+1)?.log?.slice(-300)]));
    assert.equal(task(1)?.work?.state,'added',why);assert.equal(task(1).auto,true);assert.equal(task(1).work.check.ok,true);assert.equal(task(1).autoAdds[0].checker,'claude');assert.equal(await there(path.join(dir,'doors.txt')),true);
    assert.equal(task(2)?.status,'review',why);assert.match(task(2).work.autoReason,/steer agents/);assert.equal(task(2).flow.state,'ask');assert.equal(task(2).work.check,undefined);assert.equal(await there(path.join(dir,'AGENTS.md')),false);assert.equal(g('rev-list','--count','--first-parent',start+'..HEAD'),'1');
    assert.equal(task(3)?.status,'review',why);assert.equal(task(3).autoAdds,undefined);assert.equal(task(3).flow.state,'ask');assert.equal(task(3).work.check,undefined);assert.equal(await there(path.join(other,'doors.txt')),false);
  }finally{t.after(()=>rm(tmp,{recursive:true,force:true,maxRetries:5,retryDelay:200}));}
});
test('the app runs an edit task in a copy, takes feedback, and adds or throws away',async t=>{
  if(process.platform==='win32'){t.skip('POSIX mock executable');return;}
  const tmp=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-edit-'))),bin=path.join(tmp,'bin');await mkdir(bin);
  try{
    const {dir,g}=await repo(tmp),session='0a1b2c3d-1111-4222-8333-444455556666';
    await writeFile(path.join(bin,'codex'),`#!${process.execPath}
${APP_SERVER}const fs=require('fs'),a=process.argv.slice(2);let p='';process.stdin.on('data',d=>p+=d).on('end',()=>{
const write=a[a.indexOf('--sandbox')+1]==='workspace-write',out=t=>{console.log(JSON.stringify({type:'thread.started',thread_id:'${session}'}));console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:t}}));};
if(write&&!p.includes('separate copy'))process.exit(5);
if(p.includes('LIMIT')){out('Half an answer');console.error('user me@home.example sk-abcdefghijklmnopqrstuv');console.log(JSON.stringify({type:'turn.failed',error:{message:'You have hit your usage limit, me@home.example'}}));return;}
if(p.includes('BREAK')){fs.writeFileSync('half.txt','half');process.exit(3);}
if(a.includes('resume')){if(!p.includes('Answer: make it 7'))process.exit(6);fs.writeFileSync('player.gd','speed = 7\\njump = 2\\n');}
else if(p.includes('Check it independently')){if(write||!p.includes('+speed = 7')||fs.readFileSync('player.gd','utf8')!=='speed = 7\\njump = 2\\n')process.exit(7);out('looks good');return;}
else if(write&&p.includes('EDIT'))fs.writeFileSync('player.gd','speed = 9\\njump = 2\\n');
out('Done in '+process.cwd());});
`,{mode:0o755});
    const {call,until}=await startTestServer(t,tmp,bin);
    const p=await call('/api/projects',{name:'Game',path:dir});
    assert.equal((await call('/api/projects/'+p.id+'/auto-add',{enabled:true,path:dir,confirm:true})).status,403);
    await call('/api/projects/'+p.id+'/update',{autoAdd:true});
    assert.equal((await call('/api/state')).state.projects.find(x=>x.id===p.id).autoAdd,undefined);
    const make=async(prompt,edit=true)=>{const t=await call('/api/tasks',{title:'Speed',prompt,provider:'codex',projectId:p.id,edit});await call('/api/tasks/'+t.id+'/run',{confirm:true});return t.id;};
    assert.equal((await call('/api/tasks',{title:'x',prompt:'x',provider:'ollama',model:'m',edit:true})).status,400);
    const a=await make('EDIT speed'),done=await until(a,'review'),base='/api/tasks/'+a;assert.equal(done.work.files,1);assert.equal(await readFile(path.join(dir,'player.gd'),'utf8'),'speed = 1\njump = 2\n');assert.match(done.answer,/work/);
    const first=await call(base+'/changes');assert.equal(first.files[0].path,'player.gd');assert.equal((await call(base+'/delete',{})).status,409);assert.equal((await call('/api/projects/'+p.id+'/remove',{})).status,409);
    assert.equal((await call(base+'/changes/more',{text:'make it 7'})).status,200);await until(a,'review');assert.equal((await call(base+'/changes/add',{confirm:true,head:first.head})).status,409); // Only what was looked at can be added.
    const second=await call(base+'/changes');assert.match(second.files[0].diff,/\+speed = 7/);const check=await call(base+'/changes/check',{confirm:true,provider:'codex'});assert.equal((await until(check.id,'completed')).answer,'looks good');
    assert.equal((await call(base+'/changes/add',{head:second.head})).status,400);assert.equal((await call(base+'/changes/add',{confirm:true,head:second.head})).status,200);assert.equal(await readFile(path.join(dir,'player.gd'),'utf8'),'speed = 7\njump = 2\n');assert.equal(await there(done.work.dir),false);
    const other=path.join(tmp,'other');await mkdir(other);assert.equal((await call('/api/projects/'+p.id+'/update',{path:other})).status,200);assert.match((await call(base+'/changes/undo',{confirm:true})).error,/uses another folder now/);assert.equal(await readFile(path.join(dir,'player.gd'),'utf8'),'speed = 7\njump = 2\n');assert.equal((await call('/api/projects/'+p.id+'/update',{path:dir})).status,200);
    assert.equal((await call(base+'/changes/undo',{confirm:true})).status,200);assert.equal(await readFile(path.join(dir,'player.gd'),'utf8'),'speed = 1\njump = 2\n');await until(a,'review');
    assert.equal((await call(base+'/changes/discard',{})).status,400);assert.equal((await call(base+'/changes/discard',{confirm:true})).status,200);assert.equal(g('branch','--list'),'* main');assert.equal((await call(base+'/delete',{})).status,200);
    const same=await until(await make('nothing to do'),'completed');assert.equal(same.work.state,'none',same.log);assert.equal(await there(same.work.dir),false);
    // Half-finished work of a failed agent is kept and shown.
    const half=await until(await make('BREAK'),'failed');assert.equal((await call('/api/tasks/'+half.id+'/changes')).files[0].path,'half.txt');
    // An answer that was cut off is a failure even when the program ends normally, and the log keeps no account details.
    const cut=await until(await make('LIMIT',false),'failed');assert.match(cut.log,/plan has nothing left/);assert.match(cut.log,/\[address hidden\]/);assert.doesNotMatch(cut.log,/home\.example|abcdefghij/);
    // Two changes to one file, and unsaved work in it, are pointed out before anything is added.
    const one=await until(await make('EDIT one'),'review'),two=await until(await make('EDIT two'),'review');let near=(await call('/api/tasks/'+one.id+'/changes')).near;assert.deepEqual([near.others.map(o=>[o.id,o.files]),near.mine],[[[two.id,['player.gd']]],[]]);
    await writeFile(path.join(dir,'player.gd'),'speed = 5\n');near=(await call('/api/tasks/'+two.id+'/changes')).near;assert.deepEqual(near.mine,['player.gd']);g('checkout','-q','--','player.gd');
    // Two started in the same moment: one runs, the other waits for its turn.
    const pair=[];for(const n of [1,2])pair.push((await call('/api/tasks',{title:'P'+n,prompt:'plain look',provider:'codex',projectId:p.id})).id);assert.deepEqual((await Promise.all(pair.map(id=>call('/api/tasks/'+id+'/run',{confirm:true})))).map(r=>r.status),[200,200]);for(const id of pair)await until(id,'completed');
    const look=await until(await make('plain look',false),'completed');assert.equal(look.work,undefined);
  }finally{t.after(()=>rm(tmp,{recursive:true,force:true,maxRetries:5,retryDelay:200}));}
});
