import {execFile} from 'node:child_process';

// Watches a shared test branch on GitHub through the official GitHub CLI and its own sign-in.
// Reading changes nothing. openPr and makeBranch are the only writes in this file, and they run only after the person confirms.
const NAME=/^[\w.-]{1,100}$/,SHA=/^[0-9a-f]{40}$/;
const fail=(message,status=409)=>Object.assign(Error(message),{status});
export const goodBranch=b=>typeof b==='string'&&/^\w[\w./-]{0,99}$/.test(b)&&!/\.\.|\/\/|\/\.|[./]$|\.lock$/.test(b);
export const PR_PREFIX='test-build/';
// Only the owner and name leave this function, never a sign-in that is part of the address.
export function repoOf(remote){const m=String(remote||'').trim().match(/^(?:https?:\/\/(?:[^@/\s]*@)?github\.com\/|(?:ssh:\/\/)?git@github\.com[:/])([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i);return m&&NAME.test(m[1])&&NAME.test(m[2])?m[1]+'/'+m[2]:null;}
// A GitHub repository the person typed: owner/name, a plain https or SSH address, or a GitHub page for that repository. A sign-in in the address is refused.
export function githubRepo(input){
  const raw=String(input||'').trim().replace(/\/+$/,'');
  if(!raw||raw.length>200||/\s/.test(raw)||/https?:\/\/[^/\s]+@/i.test(raw))return null;
  const part=s=>NAME.test(s)&&s!=='.'&&s!=='..',pair=(owner,name)=>{name=String(name||'').replace(/\.git$/i,'');return part(owner)&&part(name)?owner+'/'+name:null;};
  const named=raw.match(/^([\w.-]+)\/([\w.-]+?)(?:\.git)?$/);if(named)return pair(named[1],named[2]);
  const https=raw.match(/^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/.*)?$/i);if(https)return pair(https[1],https[2]);
  const ssh=raw.match(/^(?:ssh:\/\/)?git@github\.com[:/]([\w.-]+)\/([\w.-]+?)(?:\.git)?$/i);return ssh?pair(ssh[1],ssh[2]):null;
}
export function githubCloneUrl(input){
  const name=githubRepo(input);if(!name)return null;
  return /^(?:ssh:\/\/)?git@github\.com[:/]/i.test(String(input||'').trim())?(String(input).trim().startsWith('ssh://')?'ssh://git@github.com/'+name+'.git':'git@github.com:'+name+'.git'):'https://github.com/'+name+'.git';
}
// Clones into a new folder. The address is never run through a shell. A failed clone does not delete the folder; the caller decides that.
export function cloneRepo(git,url,dest){
  return new Promise((resolve,reject)=>{
    execFile(git,['clone','--',url,dest],{timeout:600000,windowsHide:true,shell:false,maxBuffer:1024*1024,env:{...process.env,GIT_TERMINAL_PROMPT:'0',GCM_INTERACTIVE:'never'}},(e,out,err)=>{
      if(!e)return resolve();
      reject(fail(/already exists/i.test(String(err||e.message||''))?'There is already a folder with that name there.':'The repository could not be cloned. Check the name and your Git sign-in.',409));
    });
  });
}
export async function cloneGithub(git,repo,dest){const url=githubCloneUrl(repo);if(!url)throw fail('Use a GitHub repository, such as owner/name.',400);return cloneRepo(git,url,dest);}
// The CLI keeps its own sign-in. This app never reads it.
export function ghApi(exe,{timeout=25000,host}={}){
  return (route,send,{empty=false,text=false,method='POST'}={})=>new Promise((resolve,reject)=>{
    const child=execFile(exe,['api',...(host?['--hostname',host]:[]),...(send?['-X',method,'--input','-']:[]),route],{timeout,maxBuffer:32*1024*1024,windowsHide:true,shell:false,env:{...process.env,GH_PROMPT_DISABLED:'1'}},(e,out,err)=>{
      if(!e){if(text)return resolve(String(out));if(empty&&!String(out).trim())return resolve(null);try{resolve(JSON.parse(out));}catch{reject(fail('GitHub sent an answer that could not be read.',502));}return;}
      const code=Number(String(err).match(/HTTP (\d{3})/)?.[1])||0; // The raw message may name the account, so it is not passed on.
      reject(Object.assign(fail(code===404?'GitHub could not find that.':code===401||/auth login/.test(err)?'The GitHub CLI is not signed in. Run gh auth login in a terminal.':code===403||code===429?'GitHub refused this for now. The sign-in may lack access, or the hourly limit is used up.':code===422?'GitHub did not accept that. It may already exist.':'GitHub could not be reached.',502),{code}));
    });
    child.stdin?.on('error',()=>{});child.stdin?.end(send?JSON.stringify(send):undefined);
  });
}
// A version made by going back names the updates it takes out.
const takesOf=c=>[...String(c.commit?.message||'').matchAll(/^Takes-out: ([0-9a-f]{40})$/gm)].map(m=>m[1]);
const line=c=>String(c.commit?.message||'').split('\n')[0].trim(),who=c=>c?.author?.login||c?.commit?.author?.name||'Unknown',time=c=>c.commit?.committer?.date||c.commit?.author?.date||null;
// Follows the test branch itself, so each step is one update that someone put in.
export function updatesOf(commits,head){
  const by=new Map(commits.map(c=>[c.sha,c])),list=[];
  for(let c=by.get(head);c;c=by.get(c.parents?.[0]?.sha)){
    by.delete(c.sha);let title=line(c),kind='update';const side=c.parents?.[1]&&by.get(c.parents[1].sha);
    const takes=takesOf(c);if(takes.length)kind='undo';else if(c.parents?.length>1&&!side){kind='sync';title='Caught up with the main version';}
    else if(side){const pr=c.commit.message.match(/^Merge pull request #\d+[^\n]*\n+([^\n]+)/)?.[1];let s=side;while(s&&!pr&&s.parents?.length>1)s=by.get(s.parents[0].sha);title=pr||(s?line(s):title);}
    list.push({sha:c.sha,title:title.slice(0,200),by:who(c),at:time(c),kind,...(takes.length?{takes}:{})});
  }
  return list;
}
// Which updates are no longer in a version, counted from its newest entry. Taking out a “take out” brings its updates back.
export function takenOut(updates){const out=new Set();for(const u of updates)if(u.kind==='undo'&&!out.has(u.sha))for(const s of u.takes)out.add(s);return out;}
export const inBuild=updates=>{const out=takenOut(updates);return updates.filter(u=>u.kind==='update'&&!out.has(u.sha));};
export function checkState(runs){
  const newest=new Map();for(const r of [...runs].sort((a,b)=>b.id-a.id))if(!newest.has(r.workflow_id))newest.set(r.workflow_id,r);
  const real=[...newest.values()].filter(r=>!(r.status==='completed'&&['skipped','neutral'].includes(r.conclusion)));
  if(!real.length)return 'none';if(real.some(r=>r.status==='completed'&&!['success','cancelled'].includes(r.conclusion)))return 'failed';
  if(real.some(r=>r.status!=='completed'))return 'running';return real.some(r=>r.conclusion==='cancelled')?'replaced':'passed';
}
const runView=r=>({id:r.id,name:String(r.name||'Check').slice(0,80),status:r.status,conclusion:r.conclusion||null,url:r.html_url});
async function compare(api,repo,main,head){
  let commits=[],info=null;for(let page=1;page<=5;page++){const r=await api('repos/'+repo+'/compare/'+main+'...'+head+'?per_page=100&page='+page);info||=r;commits.push(...(r.commits||[]));if(!r.commits?.length||commits.length>=r.total_commits)break;}
  return {commits,behind:info?.behind_by||0,more:commits.length<(info?.total_commits||0)};
}
const openPrs=async(api,repo,main)=>(await api('repos/'+repo+'/pulls?state=open&base='+encodeURIComponent(main)+'&per_page=100')).filter(p=>p.head?.ref?.startsWith(PR_PREFIX)&&p.head.repo?.full_name?.toLowerCase()===repo.toLowerCase()).map(p=>({number:p.number,title:p.title,url:p.html_url,sha:p.head.sha}));
// A build passes only when every expected check ran. Without a choice in Settings, that is each check that normally runs on the main version.
export const expected=runs=>[...new Set(runs.filter(r=>r.event==='push'&&r.name&&!['skipped','neutral'].includes(r.conclusion)).map(r=>String(r.name).slice(0,80)))].sort();
export async function readBuilds(api,repo,{branch,main,need=null}){
  const [tip,mainRuns,prs]=await Promise.all([api('repos/'+repo+'/branches/'+branch).catch(e=>{if(e.code===404)return null;throw e;}),api('repos/'+repo+'/actions/runs?branch='+encodeURIComponent(main)+'&per_page=30'),openPrs(api,repo,main)]);
  const runsOn=mainRuns.workflow_runs||[],latest=runsOn[0]?.head_sha,now=latest?{sha:latest,title:String(runsOn[0].display_title||'').slice(0,200),at:runsOn[0].created_at,state:checkState(runsOn.filter(r=>r.head_sha===latest)),runs:runsOn.filter(r=>r.head_sha===latest).map(runView)}:null;
  const usual=expected(runsOn),needs=need||usual,base={repo,branch,main,needs,usual:[...new Set([...usual,...needs])],exists:!!tip,now,pr:prs[0]||null,builds:[],updates:[],behind:0,checkedAt:new Date().toISOString()};if(!tip)return base;
  const head=tip.commit.sha,[{commits,behind,more},ran]=await Promise.all([compare(api,repo,main,head),api('repos/'+repo+'/actions/runs?branch='+encodeURIComponent(branch)+'&per_page=100')]);
  const updates=updatesOf(commits,head),gone=takenOut(updates),runs=(ran.workflow_runs||[]).filter(r=>r.event!=='pull_request');
  for(const u of updates)if(gone.has(u.sha))u.out=true;
  // A build is a version of the branch that GitHub tested, or its newest version.
  const starts=updates.map((u,i)=>i).filter(i=>i===0||runs.some(r=>r.head_sha===updates[i].sha));
  const builds=starts.map((i,k)=>{const mine=runs.filter(r=>r.head_sha===updates[i].sha);const state=checkState(mine),missing=needs.filter(n=>!mine.some(r=>String(r.name).slice(0,80)===n&&!['skipped','neutral'].includes(r.conclusion)));return {sha:updates[i].sha,at:updates[i].at,state:state==='passed'&&missing.length?'partial':state,missing:state==='none'?[]:missing,runs:mine.map(runView),news:updates.slice(i,starts[k+1]??updates.length),total:inBuild(updates.slice(i)).length,old:inBuild(updates.slice(i)).some(u=>gone.has(u.sha))};});
  await Promise.all(builds.filter(b=>b.state==='passed').slice(0,3).map(async b=>{
    const kept=await Promise.all(b.runs.filter(r=>r.conclusion==='success').map(r=>api('repos/'+repo+'/actions/runs/'+r.id+'/artifacts?per_page=30').then(a=>(a.artifacts||[]).filter(x=>!x.expired).map(x=>({id:x.id,name:x.name,size:x.size_in_bytes,digest:x.digest||'',url:r.url})),()=>[])));b.files=kept.flat().sort((x,y)=>y.size-x.size);
  }));
  return {...base,head,updates,builds,behind,more};
}
// Makes the shared test branch at the newest main version. An existing branch is never touched.
export async function makeBranch(api,repo,{branch='playtest',main=''}={}){
  main||=(await api('repos/'+repo)).default_branch;if(!goodBranch(branch)||!goodBranch(main)||branch===main)throw fail('Use two different branch names.',400);
  const there=await api('repos/'+repo+'/branches/'+branch).catch(e=>{if(e.code===404)return null;throw e;});if(there)return {made:false,branch,main};
  const tip=await api('repos/'+repo+'/branches/'+main).catch(e=>{if(e.code===404)throw fail('The main branch “'+main+'” was not found on GitHub.');throw e;});
  try{await api('repos/'+repo+'/git/refs',{ref:'refs/heads/'+branch,sha:tip.commit.sha});}catch(e){throw e.code===404||e.code===403?fail('Your GitHub sign-in may not add branches to '+repo+'.'):e;}
  return {made:true,branch,main};
}
// The Windows build among the files that the checks kept.
export const gameFile=b=>b.files?.find(f=>/windows/i.test(f.name))||b.files?.find(f=>f.size>1e6)||null;
export function draftPr(build,updates,now=new Date(),reports=[]){
  const from=updates.findIndex(u=>u.sha===build.sha),list=inBuild(updates.slice(from)),clean=s=>s.replace(/[<>]/g,'').replace(/@/g,'@\u200b'),day=now.toLocaleDateString('en-US',{month:'short',day:'numeric'});
  return {title:'Test build '+day+' ('+build.sha.slice(0,7)+'): '+list.length+(list.length===1?' update':' updates'),
    body:'## What and why\n\nEverything in test build `'+build.sha.slice(0,9)+'`, played and marked as working.\n\n'+list.map(u=>'- '+clean(u.title)+' ('+clean(u.by)+', `'+u.sha.slice(0,7)+'`)').join('\n')+'\n\n## How it was tested\n\n'+build.runs.filter(r=>r.conclusion==='success').map(r=>'- '+clean(r.name)+': passed').join('\n')+reports.map(r=>'\n- Played by '+clean(r.name)+': '+(r.result==='works'?'works':'found a problem')).join('')+'\n\nUse a merge commit, so the test branch and the main branch stay in step.\n'};
}
// Freezes the tested version on its own branch, so updates that arrive later stay out, then opens one pull request.
export async function openPr(api,repo,{branch,main,need},sha,{title,body},played,now=new Date()){
  if(!SHA.test(sha))throw fail('That build was not found.',404);
  const seen=await readBuilds(api,repo,{branch,main,need}),build=seen.builds.find(b=>b.sha===sha);
  if(!build)throw fail('That build is no longer waiting. It may already be on '+main+'.');
  if(build.state==='partial')throw fail('Not every check ran for this build. Missing: '+build.missing.join(', ')+'.');
  if(build.state!=='passed')throw fail('The tests for this build have not all passed.');
  if(!played)throw fail('Mark this build as played and working first.');
  if(!build.total)throw fail('This build has no updates that '+main+' does not have.');
  if(seen.pr)throw fail('Pull request '+seen.pr.number+' is still open. Finish it first, so there is only one.');
  const ref=PR_PREFIX+now.toISOString().slice(0,10)+'-'+sha.slice(0,7);
  try{await api('repos/'+repo+'/git/refs',{ref:'refs/heads/'+ref,sha});}
  catch(e){if(e.code!==422)throw e;const old=await api('repos/'+repo+'/git/ref/heads/'+ref);if(old.object?.sha!==sha)throw fail('A different branch named '+ref+' already exists.');}
  const pr=await api('repos/'+repo+'/pulls',{title,body,head:ref,base:main});return {number:pr.number,url:pr.html_url,title:pr.title};
}
