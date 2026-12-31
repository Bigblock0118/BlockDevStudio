// Lets an agent change files in its own copy of a project (a Git worktree).
// The person's project stays as it is until a manual or approved automatic addition. Nothing here pushes.
import {execFile,spawn} from 'node:child_process';
import {mkdir,rm,stat} from 'node:fs/promises';
import path from 'node:path';
import {promisify} from 'node:util';
import {holdsKey} from './posting.mjs';
import {killTree} from './processes.mjs';
const exec=promisify(execFile);
const fail=(message,status=409)=>Object.assign(Error(message),{status});
const MAX_FILE=60000,MAX_ALL=600000;
export const EDIT_RULES='You may change files, but only inside the current folder. It is a separate copy of the project, and the person may review changes before or after they are added locally. Follow repository instructions where they fit these rules. Do not commit, push, switch branches, install dependencies, contact external services, read credentials or touch anything outside this folder. Save each new file in the folder this project already uses for that kind of file, with a plain name that says what it is. If there is none, make one clear folder for that kind. Keep the change as small as the task allows. End with a short summary: what you changed, how to check it, and what you could not check.';

// Hooks and signing are off, so the app's own Git steps never run project scripts or open a window.
export function gitFor(executable,noHooks){
  const run=async(args,{env={},timeout=30000,ok=[0]}={})=>{
    try{const {stdout}=await exec(executable,['-c','core.hooksPath='+noHooks,'-c','core.longpaths=true','-c','core.quotepath=false','-c','commit.gpgsign=false','-c','core.fsmonitor=false',...args],{env:{...process.env,GIT_TERMINAL_PROMPT:'0',...env},timeout,maxBuffer:32*1024*1024,windowsHide:true,shell:false});return {code:0,out:stdout};}
    catch(e){if(ok.includes(e.code))return {code:e.code,out:e.stdout||''};throw e;}
  };
  // The Git folder is named outright, so a changed .git file in the copy cannot point these steps elsewhere.
  const inCopy=(w,args,o)=>run(['-C',w.dir,'--git-dir='+w.gitDir,'--work-tree='+w.dir,...args],o);
  return {run,inCopy,at:(dir,args,o)=>run(['-C',dir,...args],o)};
}
const isDir=async p=>{try{return (await stat(p)).isDirectory();}catch{return false;}};

export async function openCopy(git,project,workRoot,id,from=''){
  let root,base;try{root=path.resolve((await git.at(project,['rev-parse','--show-toplevel'])).out.trim());}catch{throw fail('This project is not in Git yet, so an agent cannot get its own copy.');}
  try{base=(await git.at(root,['rev-parse','--verify',(from||'HEAD')+'^{commit}'])).out.trim();}catch{throw fail('This project has no saved version in Git yet. Make a first commit, then try again.');}
  const inside=(await git.at(project,['rev-parse','--show-prefix'])).out.trim(),unsaved=from?0:(await git.at(root,['status','--porcelain'])).out.split('\n').filter(Boolean).length;
  const dir=path.join(workRoot,id.slice(0,8)),branch='blockdevstudio/'+id.slice(0,8);await mkdir(workRoot,{recursive:true});
  if(await isDir(dir))throw fail('The folder for this agent’s copy already exists: '+dir);
  try{await git.at(root,['worktree','add','-b',branch,dir,base],{timeout:600000});}catch(e){await git.at(root,['worktree','remove','--force',dir]).catch(()=>{});await git.at(root,['branch','-D',branch]).catch(()=>{});throw fail('Git could not make a copy for the agent. '+String(e.stderr||'').trim().split('\n').at(-1).slice(0,300));}
  const gitDir=(await git.at(dir,['rev-parse','--absolute-git-dir'])).out.trim(),w={root,dir,gitDir,branch,base,head:base,inside,unsaved,state:'open',files:0};
  if(!await isDir(path.join(dir,inside))){await dropCopy(git,w);throw fail('This project’s folder is not saved in Git yet. Commit it first.');}
  return w;
}
// Records what the copy holds now. Later steps use this record, so what was reviewed is exactly what gets added.
export async function record(git,w,{who='Agent',title='Change'}={}){
  // A send-back or restarted handoff must never record output from an interrupted test.
  if(w.trialHead)await cleanTrial(git,w);
  await git.inCopy(w,['add','-A'],{timeout:120000});const tree=(await git.inCopy(w,['write-tree'])).out.trim();
  if(tree!==(await git.inCopy(w,['rev-parse',w.head+'^{tree}'])).out.trim()){
    const env=Object.fromEntries(['AUTHOR','COMMITTER'].flatMap(r=>[['GIT_'+r+'_NAME',who+' in BlockDevStudio'],['GIT_'+r+'_EMAIL','agent@blockdevstudio.invalid']]));
    w.head=(await git.inCopy(w,['commit-tree',tree,...(w.parents||[w.head]).flatMap(p=>['-p',p]),'-m',title.replace(/\s+/g,' ').slice(0,120)],{env})).out.trim();await git.inCopy(w,['update-ref','refs/heads/'+w.branch,w.head]);delete w.check;
  }
  w.files=(await list(git,w)).length;w.state=w.files?'review':'open';return w;
}
export async function list(git,w){
  const parts=(await git.at(w.root,['diff','--numstat','-z','--no-renames','--no-ext-diff','--no-textconv',w.base,w.head])).out.split('\0').filter(Boolean);
  return parts.map(l=>{const [a,d,...p]=l.split('\t');return {path:p.join('\t'),added:a==='-'?null:Number(a),removed:d==='-'?null:Number(d)};});
}
// Files that can make a computer or an AI agent do things by themselves deserve a closer look.
const ACTS=[
  /(^|\/)(\.(github|claude|codex|grok|gemini|cursor|copilot|agents|opencode|qwen|vscode|githooks|husky)|addons)\//i, // Settings, hooks, workflows and plugins.
  /(^|\/)(AGENTS(\.override)?|CLAUDE(\.local)?|GEMINI|QWEN)\.md$|(^|\/)(\.mcp\.json|\.cursorrules|\.goosehints|opencode\.jsonc?|\.aider[^/]*)$/i, // What agents are told and may start.
  /(^|\/)(package\.json|package-lock\.json|npm-shrinkwrap\.json|\.npmrc|\.gitattributes|\.gitmodules|project\.godot|override\.cfg|export_presets\.cfg)$/i,
  /(^|\/)scripts\/.*\.(js|mjs|cjs|ts|py)$/i, // Build scripts. A game's own .gd files are often in a folder with this name too.
  /\.(bat|cmd|ps1|sh|exe|dll|so|gdextension)$/i,
  /(^|\/)(\.env(\.[^/]*)?|id_(rsa|dsa|ecdsa|ed25519)[^/]*)$|\.(pem|pfx|p12|key|keystore|jks)$/i, // Keys, by their name.
];
export const keyFile=p=>ACTS.at(-1).test(p);
export const acts=p=>ACTS.some(r=>r.test(p));
export async function readChanges(git,w){
  let left=MAX_ALL;const all=await list(git,w),files=[];
  for(const f of all.slice(0,400)){
    let diff='',cut=false;if(f.added!==null&&left>0){diff=(await git.at(w.root,['diff','--no-color','--no-renames','--no-ext-diff','--no-textconv',w.base,w.head,'--',':(top,literal)'+f.path])).out.replace(/^[\s\S]*?(?=^@@)/m,'');const max=Math.min(left,MAX_FILE);if(diff.length>max){diff=diff.slice(0,max);cut=true;}left-=diff.length;}else if(f.added!==null)cut=true;
    files.push({...f,diff,cut,acts:acts(f.path)});
  }
  return {files,more:Math.max(0,all.length-400)};
}
// Who else has the same files: other changes that wait for a look, and the person's own unsaved work.
export async function touching(git,w,waiting){
  const mine=new Set((await list(git,w)).map(f=>f.path)),others=[];
  const dirty=(await git.at(w.root,['status','--porcelain','-z','--no-renames','--untracked-files=all'])).out.split('\0').filter(Boolean).map(l=>l.slice(3)).filter(p=>mine.has(p));
  for(const o of waiting.filter(o=>o.work.root===w.root).slice(0,30))try{const files=(await list(git,o.work)).map(f=>f.path).filter(p=>mine.has(p));if(files.length)others.push({id:o.id,title:o.title,files:files.slice(0,20),count:files.length});}catch{}
  return {mine:dirty.slice(0,20),others};
}
// A copy is tidied before the agent continues, because a try-out may have touched its files.
export async function resetCopy(git,w,{nested=false}={}){await git.inCopy(w,['reset','--hard',w.head],{timeout:120000});await git.inCopy(w,['clean',nested?'-ffdq':'-fdq']);}
export async function dropCopy(git,w){
  await git.at(w.root,['worktree','remove','--force','--force',w.dir],{timeout:120000}).catch(()=>{});if(await isDir(w.dir))await rm(w.dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});await git.at(w.root,['worktree','prune']).catch(()=>{});
  delete w.trialHead;
}
export async function dropBranch(git,w){await git.at(w.root,['branch','-D',w.branch]).catch(()=>{});}
// Test versions use a private local ref. Merge immutable snapshots without checking out the person's files.
export const destination=p=>p?.autoAdd===true?p.testOnly===true?'test':'project':'wait';
// Pull requests have their own base and posting permissions, independent of local additions.
export const usesTestVersion=(task,p)=>!task.pull&&(task.localTest===true||destination(p)==='test');
const ancestor=async(git,root,a,b)=>(await git.at(root,['merge-base','--is-ancestor',a,b],{ok:[0,1]})).code===0;
async function combine(git,root,left,right,context='sync',projectBase){
  if(await ancestor(git,root,left,right))return right;
  if(await ancestor(git,root,right,left))return left;
  const tree=await mergeTree(git,root,left,right,context,projectBase);
  return snapshot(git,root,tree,[left,right]);
}
async function snapshot(git,root,tree,parents){
  const env={GIT_AUTHOR_NAME:'BlockDevStudio',GIT_AUTHOR_EMAIL:'agent@blockdevstudio.invalid',GIT_COMMITTER_NAME:'BlockDevStudio',GIT_COMMITTER_EMAIL:'agent@blockdevstudio.invalid'};
  return (await git.at(root,['commit-tree',tree,...parents.flatMap(id=>['-p',id]),'-m','Update local test version'],{env})).out.trim();
}
async function keepVersion(git,p,v){
  const ref='refs/blockdevstudio/test/'+p.id;
  if(v){
    await git.at(v.root,['update-ref',ref,v.head]);
    p.testVersion=v;
  }else{
    const old=p.testVersion;
    delete p.testVersion;
    await git.at(old.root,['update-ref','-d',ref,old.head]).catch(()=>{});
  }
}
async function currentVersion(git,p,root){
  const branch=(await git.at(root,['branch','--show-current'])).out.trim(),base=(await git.at(root,['rev-parse','HEAD'])).out.trim(),v=p.testVersion;
  if(!branch||v&&(v.branch!==branch||v.root!==root))throw fail('Return to the project branch '+(v?.branch||'you want to test')+' first.');
  if(!v)return {root,branch,base,head:base,entries:[]};
  if(base===v.base)return v;
  if(!await ancestor(git,root,v.base,base))throw fail('The project history changed. Restore the original branch before continuing.');
  return {...v,base,head:await combine(git,root,base,v.head)};
}
export async function syncVersion(git,p){
  const old=p.testVersion;
  if(!old)return;
  const v=await currentVersion(git,p,old.root);
  if(v!==old)await keepVersion(git,p,v);
  return v;
}
export async function openJobCopy(git,p,workRoot,id){
  const v=destination(p)==='test'?await syncVersion(git,p):null;
  const w=await openCopy(git,p.path,workRoot,id,v?.head);
  if(v)w.testBase=true;
  return w;
}
export async function addToVersion(git,p,task,checker,guard){
  const w=task.work,v=await currentVersion(git,p,w.root);
  if(!await ancestor(git,w.root,w.base,v.head))throw fail(w.testBase?'This job used a change no longer in the test version. Choose Reapply edits to prepare a fresh check.':'This job started on a different project version. Check the branch first.');
  const head=await combine(git,w.root,v.head,w.head,v.entries.length?'job':'sync',v.base);
  const entry={task:task.id,title:task.title,maker:task.provider,checker,base:w.base,head:w.head,before:v.head,projectBase:v.base};
  if(destination(p)!=='test'||!guard())throw fail('The approval or destination changed. Check again.');
  await keepVersion(git,p,{...v,head,entries:[...v.entries,entry]});
  task.localTest=true;Object.assign(w,{state:'added',inTest:true,after:head});
}
// Give merge-tree the task's original base as the common parent. Only its own edits
// should return, never the history of changes that were taken out.
export async function replayChange(git,p,task){
  const w=task.work;
  if(destination(p)!=='test'||!w.testBase||w.state!=='review'||path.relative(path.join(w.root,w.inside||''),p.path))throw fail('Choose a test change waiting for review.');
  if(w.trialHead)await cleanTrial(git,w);
  const v=await syncVersion(git,p)||await currentVersion(git,p,w.root);
  if(await ancestor(git,w.root,w.base,v.head)){
    await mergeTree(git,w.root,v.head,w.head,v.entries.length?'job':'sync',v.base);
    throw fail('The original base is still present. No edits need to be reapplied.');
  }
  const tree=(await git.at(w.root,['rev-parse',v.head+'^{tree}'])).out.trim();
  const target=await snapshot(git,w.root,tree,[w.base]);
  const merged=await mergeTree(git,w.root,target,w.head,'replay');
  if(merged===tree)throw fail('The current version already includes these edits.');
  const head=await snapshot(git,w.root,merged,[v.head]);
  const files=await list(git,{root:w.root,base:v.head,head});
  if((await git.inCopy(w,['symbolic-ref','HEAD'])).out.trim()!=='refs/heads/'+w.branch||
    (await git.inCopy(w,['rev-parse','HEAD'])).out.trim()!==w.head||
    (await git.inCopy(w,['status','--porcelain','--untracked-files=all'])).out)throw fail('The task copy changed. Save its edits before reapplying.');
  // Preserve the original snapshot even after its branch moves. Only touch the agent copy.
  await git.at(w.root,['update-ref','refs/blockdevstudio/replay/'+w.head,w.head]);
  await git.inCopy(w,['reset','--keep',head]);
  Object.assign(w,{base:v.head,head,files:files.length,names:files.slice(0,60).map(f=>f.path),autoReason:'Edits reapplied. Ask for a new check of this version.'});
  delete w.check;delete w.autoReview;
  if(task.flow){
    const {check,rounds,tests}=task.flow;
    task.flow={check,rounds,tests,round:0,steps:[],state:'stopped',why:w.autoReason};
  }
}
export async function removeFromVersion(git,p,id){
  const v=p.testVersion,i=v.entries.findIndex(e=>e.task===id);
  if(i<0)throw fail('This change is no longer in the test version.');
  const entries=v.entries.slice(0,i),removed=v.entries[i];
  // Keep project commits synced after this entry, even when removing the newest change.
  let head=removed.before;
  const base=v.base;
  if(v.entries.length>1&&base!==removed.projectBase)head=await combine(git,v.root,base,head);
  for(const e of v.entries.slice(i+1)){
    if(!await ancestor(git,v.root,e.base,head))throw fail('“'+e.title+'” started from a version that includes this change. Take that later change out first. Nothing was removed.');
    entries.push({...e,before:head,projectBase:base});
    head=await combine(git,v.root,head,e.head,'job');
  }
  await keepVersion(git,p,entries.length?{...v,entries,head,base}:null);
}
export async function promoteVersion(git,p,expected){
  const v=await syncVersion(git,p);
  if(!v||v.head!==expected)throw fail('The test version changed. Look at it again before adding it.');
  const w={root:v.root,base:v.base,head:v.head};
  await addChange(git,w,'Add local test version',()=>p.testVersion===v,v.branch);
  await keepVersion(git,p,null);
  return w;
}
async function mergeTree(git,root,before,head,context='project',projectBase){
  let trial;try{trial=await git.at(root,['merge-tree','--write-tree','--name-only','--no-messages',before,head],{ok:[0,1],timeout:120000});}catch{throw fail('Git could not check for conflicts. It may need an update to version 2.38 or newer.');}
  if(trial.code===1){
    // A conflict with the project alone cannot be fixed by removing another test change.
    if(projectBase)await mergeTree(git,root,projectBase,head,'redo');
    const why={
      redo:'The project changed the same places. Redo this job on the latest version. Both changes are safe.',
      job:'This job conflicts with another change in the test version. Both changes are safe. Take out the conflicting change or ask the agent to resolve the conflict.',
      replay:'These edits conflict with the current test version. Your original change is still in review.',
      sync:'The test version and project changed the same places. Both versions are safe. Take out the conflicting change and redo it.',
      project:'Your project changed the same places since, so nothing was added. Ask the agent to redo it on the latest version.'
    };
    throw fail(why[context]+' Files: '+trial.out.trim().split('\n').slice(1,9).join(', '));
  }
  return trial.out.trim();
}
// Adds the reviewed change to the project's current branch on this computer. Conflicts are found first, without touching a file.
export async function addChange(git,w,title,guard,expectedBranch){
  const branch=(await git.at(w.root,['branch','--show-current'])).out.trim();if(!branch)throw fail('Your project is not on a branch right now, so the change was not added.');
  const before=(await git.at(w.root,['rev-parse','HEAD'])).out.trim();
  if(expectedBranch&&(branch!==expectedBranch||before!==w.base))throw fail('The project changed. Check the test version again.');
  for(const ref of ['MERGE_HEAD','CHERRY_PICK_HEAD','REVERT_HEAD'])if((await git.at(w.root,['rev-parse','-q','--verify',ref],{ok:[0,1]})).code===0)throw fail('Your project is in the middle of another Git step. Finish that first.');
  await mergeTree(git,w.root,before,w.head);
  if((guard||w.testBase)&&!await ancestor(git,w.root,w.base,before))throw fail('The current branch does not include the version this change started from.');
  if(guard){
    if((await git.at(w.root,['status','--porcelain','--untracked-files=all','--ignore-submodules=none'])).out)throw fail('Your project has uncommitted changes. Save them before adding this.');
    if((await git.at(w.root,['rev-parse','HEAD'])).out.trim()!==before||(await git.at(w.root,['branch','--show-current'])).out.trim()!==branch)throw fail('The project changed during the check. Check again.');
    if(!guard())throw fail('Automatic addition is no longer enabled for this check.');
  }
  try{await git.at(w.root,['merge',...(guard?['--no-overwrite-ignore']:[]),'--no-ff','--no-edit','--no-verify','--no-autostash','-m',title.replace(/\s+/g,' ').slice(0,120),w.head],{timeout:120000});}
  catch(e){
    if((await git.at(w.root,['rev-parse','-q','--verify','MERGE_HEAD'],{ok:[0,1]}).catch(()=>({code:1}))).code===0)await git.at(w.root,['merge','--abort']).catch(()=>{});
    const why=String(e.stderr||'');throw fail(/overwritten by merge|local changes/i.test(why)?'You have unsaved changes in the same files, so nothing was added. Commit them first, then try again.':/tell me who you are|identity/i.test(why)?'Git does not know your name yet, so nothing was added. Set user.name and user.email in Git first.':'Git could not add the change, so your project stays as it was. '+why.trim().split('\n').at(-1).slice(0,300));
  }
  Object.assign(w,{state:'added',into:branch,before,after:(await git.at(w.root,['rev-parse','HEAD'])).out.trim()});return w;
}
// Only the latest check requested with the option on can authorize this exact revision.
export function approvalProblem(task,check,kind){
  const w=task.work;
  if(!w.head||!w.autoReview||!check||check.id!==w.autoReview||check.checkOf!==task.id||check.projectId!==task.projectId||check.checked!==w.head)return 'Ask another agent to check this version.';
  if(task.status!=='review'||check.status!=='completed')return 'The work or its check did not finish successfully.';
  if(check.provider===task.provider)return 'A different agent must check this change.';
  if(!['claude','codex'].includes(task.provider)||!['claude','codex'].includes(check.provider))return 'Only changes by Claude or Codex that the other one checked are added automatically.';
  // Codex includes progress messages in the transcript. Only its last completed message is a verdict.
  const answer=check.provider==='codex'?check.lastMessage:check.answer;
  if(typeof answer!=='string')return 'The checker gave no answer.';
  if(/^needs work\b/i.test(answer.trim()))return 'The checker requested corrections.';
  if(!/^looks good\.?$/i.test(answer.trim()))return 'The checker did not clearly approve this change.';
  if(w.check&&w.check.ok!==true)return 'The project check did not pass.';
  if(kind&&w.check?.kind!==kind)return 'Run the project check for this version first.';
  return '';
}
export async function addApproved(git,project,task,check,{special=true,waits=()=>false}={}){
  const w=task.work;
  if(project?.autoAdd!==true||project.id!==task.projectId||w.state!=='review')return false;
  try{
    const kind=await tryKind(project.path)||await tryKind(path.join(w.dir,w.inside||''));
    w.autoReason=approvalProblem(task,check,kind);
    if(w.autoReason)return false;
    // The same files wait for a person here as before a merge or a test run by itself. Otherwise agents could change each other's rules.
    // The person can switch that off for all such files (special), and name files of their own that always wait.
    const c=await readChanges(git,w),mine=c.files.find(f=>waits(f.path));if(mine){w.autoReason='Your own rule asks you before '+mine.path+' changes, so it waits for you.';return false;}
    if(c.more>0||c.files.some(f=>special&&f.acts||f.cut||holdsKey(f.diff)||keyFile(f.path))){w.autoReason='It changes a file that can run things or steer agents, holds something like a key, or is too long to check, so it waits for you.';return false;}
    if(path.relative(path.join(w.root,w.inside||''),project.path))throw fail('The project folder changed.');
    const guard=()=>!approvalProblem(task,check,kind);
    if(destination(project)==='test')await addToVersion(git,project,task,check.provider,guard);
    else await addChange(git,w,task.title,()=>destination(project)==='project'&&guard());
    (task.autoAdds||=[]).push({task:task.id,maker:task.provider,checker:check.provider,check:check.id,head:w.head,after:w.after,at:new Date().toISOString()});
    delete w.autoReview;delete w.autoReason;
    return true;
  }catch(e){w.autoReason=e.message;return false;}
}
// Only takes back a change that is still the newest one and is not on GitHub yet. Unsaved work stays.
export async function takeBack(git,w){
  const now=(await git.at(w.root,['rev-parse','HEAD'])).out.trim(),branch=(await git.at(w.root,['branch','--show-current'])).out.trim();
  if(now!==w.after||branch!==w.into)throw fail('Your project has moved on since, so this cannot be taken back here.');
  if((await git.at(w.root,['branch','-r','--contains',w.after])).out.trim())throw fail('This change is already on GitHub, so it cannot be taken back here.');
  try{await git.at(w.root,['reset','--keep',w.before],{timeout:120000});}catch{throw fail('You have unsaved changes in the same files, so nothing was taken back.');}
  w.state='review';for(const k of ['into','before','after'])delete w[k];return w;
}

// Try-outs run code the agent wrote, so each one needs the person's click. Only these fixed commands exist.
export async function tryKind(dir){const has=async f=>{try{return (await stat(path.join(dir,f))).isFile();}catch{return false;}};return await has('project.godot')?'godot':await has('package.json')?'node':null;}
export const tryCommands=(kind,executable,dir)=>kind==='godot'?[['--headless','--path',dir,'--import'],['--headless','--path',dir,'--quit-after','300']].map(args=>({executable,args})):[{executable,args:['--test']}];
// The check stops the game after 300 frames, wherever it is, so Godot can list things it still held. That says nothing about the change.
const CUT_OFF=/^\s*ERROR: (?:\d+ resources? still in use at exit|\d+ RID allocations? of type .* (?:was|were) leaked at exit|Pages in use exist at exit in PagedAllocator)/;
export const godotErrors=text=>text.split(/\r?\n/).filter(l=>/^\s*(SCRIPT ERROR|ERROR|USER ERROR|USER SCRIPT ERROR):/.test(l)&&!CUT_OFF.test(l));
// Clean up output from manual checks and handoffs alike, only in a clean agent copy.
export const hasLeftovers=async(git,w)=>!!(await git.inCopy(w,['status','--porcelain','--untracked-files=all'])).out;
export async function cleanTrial(git,w,confirmedHead){
  if(w.state!=='review'||!w.head||(confirmedHead||w.trialHead)!==w.head||
    (await git.inCopy(w,['symbolic-ref','HEAD'])).out.trim()!=='refs/heads/'+w.branch||
    (await git.inCopy(w,['rev-parse','HEAD'])).out.trim()!==w.head)throw fail('The task copy changed. Nothing was discarded.');
  // Tests may create Git repositories. A single -f silently leaves those behind.
  await resetCopy(git,w,{nested:true});
  if(await hasLeftovers(git,w))throw fail('The task copy still has leftover files. Close any program using them and try again.');
  delete w.trialHead;
}
export async function recoverTrials(tasks,copyGit,append){
  for(const task of tasks){
    const w=task.work;if(!w?.trialHead)continue;
    if(['added','discarded','none','sent'].includes(w.state)){delete w.trialHead;continue;}
    try{await cleanTrial(await copyGit(),w);}
    catch(e){append(task,'Interrupted test cleanup will retry before the next run. '+e.message+'\n');}
  }
}
export async function tryCopy(git,w,kind,executable,{save=async()=>{},...options}={}){
  if(w.trialHead)await cleanTrial(git,w);
  if(await hasLeftovers(git,w))throw fail('The task copy has unsaved changes. Review them before choosing Discard leftover files.');
  w.trialHead=w.head;delete w.check;
  try{await save();}catch(e){delete w.trialHead;throw e;}
  try{return await tryOut(kind,executable,path.join(w.dir,w.inside||''),options);}
  finally{await cleanTrial(git,w);await save();}
}
// The names of the tests that failed, as Node prints them, so the next agent knows where to look.
export function failedTests(text){
  const names=[...text.matchAll(/^\s*(?:✖ (.+?) \([\d.]+ms\)|not ok \d+ - (.+?))\s*$/gm)].map(m=>(m[1]||m[2]).trim()).filter(n=>!/^failing tests/i.test(n));
  return [...new Set(names)];
}
const failedWhy=text=>{const n=failedTests(text);return n.length?'Failed: '+n.slice(0,3).map(x=>x.slice(0,120)).join('; ')+(n.length>3?' and '+(n.length-3)+' more':'')+'.':'It ended with an error.';};
export async function tryOut(kind,executable,dir,{signal,timeout=600000,env=process.env}={}){
  // Keys and tokens in the environment are not handed to the project's code.
  const clean=Object.fromEntries(Object.entries(env).filter(([k])=>!/KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|^NODE_TEST_CONTEXT$/i.test(k)));let text='';
  const steps=tryCommands(kind,executable,dir);
  for(const [i,step] of steps.entries()){
    const child=spawn(step.executable,step.args,{cwd:dir,env:clean,windowsHide:true,stdio:['ignore','pipe','pipe'],shell:false});let late=false,part='';const stop=()=>killTree(child),timer=setTimeout(()=>{late=true;stop();},timeout);
    signal?.addEventListener('abort',stop,{once:true});for(const s of [child.stdout,child.stderr]){s.setEncoding('utf8');s.on('data',d=>{part=(part+d).slice(-200000);});}
    const code=await new Promise(r=>{child.once('error',()=>r(-1));child.once('close',r);});clearTimeout(timer);signal?.removeEventListener('abort',stop);
    const last=i===steps.length-1;text=part;const errors=kind==='godot'&&last?godotErrors(part):[];
    if(late||signal?.aborted||code!==0||errors.length)return {ok:false,text:(errors.length?errors.slice(0,30).join('\n'):part.trim().slice(-6000)||'No details.'),why:late?'It did not finish in time.':signal?.aborted?'It was stopped.':code===-1?'It could not start.':errors.length?errors.length+(errors.length===1?' error':' errors')+' while it ran.':kind==='godot'?'It ended with an error.':failedWhy(part)};
  }
  return {ok:true,text:text.trim().slice(-3000),why:kind==='godot'?'The game started without errors.':'All its tests passed.'};
}
