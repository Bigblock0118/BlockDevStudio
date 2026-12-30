import {goodBranch} from './builds.mjs';

// What agents may post to GitHub. An agent never posts by itself: it writes what it wants to post in
// its answer, and this app does the posting with your GitHub sign-in, within the choice you made for it.
// Repairing and merging pull requests are started from the Pull requests page (pulls.mjs), never by a request in an answer.
// Pushing to the main branch, force-pushing, settings and deleting are not on the list and cannot be chosen.
const fail=(message,status=409)=>Object.assign(Error(message),{status});
export const POSTS=Object.freeze({branch:'Its change, on a branch of its own',pr:'Pull requests',test:'Its change, into the shared test branch',comment:'Comments on pull requests and issues',issue:'New issues',repair:'Repairs, on the branch of a pull request',merge:'Merging pull requests'});
export const LEVELS=Object.freeze(['never','ask','auto']);
const FILES=['branch','pr','test','repair']; // These put the agent's files on GitHub.
export const levelOf=(agents,id,what)=>{const v=agents?.[id]?.posts?.[what];return LEVELS.includes(v)?v:'ask';};
export const needsFiles=kind=>FILES.includes(kind);

const words={branch:'{"kind":"branch"} puts your change on a branch of its own.',pr:'{"kind":"pr","title":"...","body":"..."} opens a pull request with your change.',test:'{"kind":"test"} puts your change into the shared test branch, so it is tested and built.',
  comment:'{"kind":"comment","number":12,"body":"..."} comments on pull request or issue 12.',issue:'{"kind":"issue","title":"...","body":"..."} opens a new issue.'};
// The offer an agent gets. Empty when it may post nothing here.
export function postRules(agents,id,{edit=false}={}){
  const list=Object.keys(words).filter(k=>levelOf(agents,id,k)!=='never'&&(edit||!needsFiles(k)));if(!list.length)return '';
  return 'You cannot reach GitHub yourself. If the task asks for something to be posted there, end your reply with one block, and the app posts it for you or asks the person first:\n```github\n[{"kind":"..."}]\n```\nYou may ask for:\n'+list.map(k=>'- '+words[k]).join('\n')+'\nAsk only for what the task needs. Everyone who can see the repository can read it, so leave out private details, keys and folder paths. Do not say that something is posted, because it is not yet.';
}
const one=(v,max)=>typeof v==='string'?v.replace(/\s+/g,' ').trim().slice(0,max):'';
const many=(v,max)=>typeof v==='string'?v.replace(/\r\n/g,'\n').replace(/[^\S\n\t]+$/gm,'').trim().slice(0,max):'';
export function parsePosts(reply){
  const m=String(reply||'').match(/(?:^|\n)```github[ \t]*\r?\n((?:(?!\n```[ \t]*(?:\r?\n|$))[\s\S])*)\n```[ \t]*(?=\r?\n|$)/);if(!m)return null;
  let list;try{list=JSON.parse(m[1]);}catch{return {posts:[],text:reply,unclear:true};}
  const posts=[];
  for(const v of (Array.isArray(list)?list:[list]).slice(0,5)){
    const kind=Object.hasOwn(words,v?.kind)?v.kind:null;if(!kind)continue;const p={kind};
    if(kind==='pr'||kind==='issue'){p.title=one(v.title,200);p.body=many(v.body,20000);if(!p.title)continue;}
    if(kind==='comment'){p.number=Number(v.number);p.body=many(v.body,20000);if(!Number.isInteger(p.number)||p.number<1||p.number>1e7||!p.body)continue;}
    if(posts.some(x=>x.kind===kind&&kind!=='comment'&&kind!=='issue'))continue;posts.push(p);
  }
  return {posts,text:(reply.slice(0,m.index)+reply.slice(m.index+m[0].length)).trim(),unclear:!posts.length};
}
// Common forms of keys. It catches mistakes, not every secret, so it only ever stops a post.
const KEYS=/-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|sk-[A-Za-z0-9_-]{24,}|xai-[A-Za-z0-9]{24,}|AKIA[0-9A-Z]{16}|AIza[\w-]{30,}|xox[abprs]-[\w-]{12,}|msy_[A-Za-z0-9]{20,})\b/;
export const holdsKey=text=>KEYS.test(String(text||''));
// Mentions would notify people, so they are switched off in what an agent writes.
const quiet=s=>s.replace(/@(?=[A-Za-z0-9])/g,'@\u200b');
export const signed=(body,who)=>(quiet(body)+'\n\n---\n_Written by '+who+' in BlockDevStudio_').trim();
export const branchFor=(id,title)=>'agents/'+(String(title).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,40).replace(/-$/,'')||'change')+'-'+String(id).slice(0,8);

// Does one post. push(branch, commit) sends exactly the commit that was looked at, to a new or own branch.
export async function post(p,{api,repo,who,task,head,base,test='playtest',push}){
  if(holdsKey([p.title,p.body].join('\n')))throw fail('This looks like it holds a key or token, so it was not posted.');
  if(p.kind==='comment'){const c=await api('repos/'+repo+'/issues/'+p.number+'/comments',{body:signed(p.body,who)});return {url:c.html_url,text:'Comment on #'+p.number};}
  if(p.kind==='issue'){const i=await api('repos/'+repo+'/issues',{title:quiet(p.title),body:signed(p.body,who)});return {url:i.html_url,text:'Issue #'+i.number};}
  if(!head)throw fail('This task has no change to post.');
  const main=base||(await api('repos/'+repo)).default_branch,branch=branchFor(task.id,task.title);if(!goodBranch(branch)||branch===main||branch===test)throw fail('That branch name cannot be used.');
  if(p.kind==='test'){
    if(test===main)throw fail('The test branch and the main branch are the same, so nothing was posted.');
    await api('repos/'+repo+'/branches/'+test).catch(e=>{throw e.code===404?fail('The shared test branch “'+test+'” does not exist yet. Make it on the Test builds page first.'):e;});
  }
  await push(branch,head);const web='https://github.com/'+repo;
  if(p.kind==='branch')return {url:web+'/tree/'+branch,text:'Branch '+branch,branch};
  if(p.kind==='test'){
    let m;try{m=await api('repos/'+repo+'/merges',{base:test,head,commit_message:quiet(task.title)+'\n\nBy '+who+' in BlockDevStudio'},{empty:true});}
    catch(e){throw e.code===409?fail('The test branch changed the same places, so this did not go in. Ask the agent to redo it on the newest version.'):e.code===404||e.code===403?fail('Your GitHub sign-in may not change “'+test+'”.'):e;}
    return {url:m?.html_url||web+'/commits/'+test,text:m?'In '+test:'Already in '+test,branch};
  }
  const open=await api('repos/'+repo+'/pulls?state=open&head='+encodeURIComponent(repo.split('/')[0]+':'+branch)),old=open?.[0];
  if(old)return {url:old.html_url,text:'Pull request '+old.number+', updated',branch};
  const pr=await api('repos/'+repo+'/pulls',{title:quiet(p.title),body:signed(p.body,who),head:branch,base:main});return {url:pr.html_url,text:'Pull request '+pr.number,branch};
}
