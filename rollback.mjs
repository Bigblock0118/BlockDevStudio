// Takes updates back out of the shared test branch. It adds one new version on top, so nothing is erased,
// the main branch is never touched and the push is never forced.
import {randomUUID} from 'node:crypto';
import {goodBranch} from './builds.mjs';
const fail=(message,status=409)=>Object.assign(Error(message),{status}),SHA=/^[0-9a-f]{40}$/;
const quiet=s=>s.replace(/@/g,'@\u200b');
// What to undo, newest first. Catching up with the main version always stays, or the next pull request would remove it from main.
export function plan(updates,{to,out}){
  if(to){
    const at=updates.findIndex(u=>u.sha===to);if(at<0)throw fail('That build was not found.',404);
    const list=updates.slice(0,at).filter(u=>u.kind!=='sync');if(!list.length)throw fail('There is nothing to take out after that build.');
    return {list,title:'Go back to build '+to.slice(0,7)};
  }
  const u=updates.find(u=>u.sha===out);if(!u||u.kind==='sync')throw fail('That update was not found.',404);if(u.out)throw fail('That update is already out.');
  return {list:[u],title:(u.kind!=='undo'?'Take out: '+u.title:u.title.startsWith('Take out: ')?'Put back: '+u.title.slice(10):'Undo: '+u.title).slice(0,180)};
}
export async function undo(git,dir,{branch,main,head,list,title}){
  if(!goodBranch(branch)||branch===main)throw fail('The test branch and the main branch are the same, so nothing was changed.');
  if(!list.length||[head,...list.map(u=>u.sha)].some(s=>!SHA.test(s)))throw fail('That update was not found.',404);
  const ref='refs/blockdevstudio/'+randomUUID();
  try{
    try{await git.at(dir,['fetch','--no-tags','--no-write-fetch-head','--no-recurse-submodules','origin','+refs/heads/'+branch+':'+ref],{timeout:600000,env:{GCM_INTERACTIVE:'never'}});}catch{throw fail('Git could not get “'+branch+'” from GitHub. Check that this computer is online and signed in.',502);}
    if((await git.at(dir,['rev-parse',ref])).out.trim()!==head)throw fail('Someone just added an update. Choose Check again, then look once more.');
    const commit=async(tree,parent,message)=>{try{return (await git.at(dir,['commit-tree',tree,'-p',parent,'-m',message])).out.trim();}catch(e){throw /tell me who you are|identity|empty ident/i.test(e.stderr||'')?fail('Git does not know your name yet. Set user.name and user.email in Git first.'):e;}};
    let at=head,tree=(await git.at(dir,['rev-parse',head+'^{tree}'])).out.trim();const before=tree;
    for(const u of list){
      // The update is the common start, so what it added is removed and everything added since is kept.
      let r;try{r=await git.at(dir,['merge-tree','--write-tree','--name-only','--no-messages','--merge-base='+u.sha,at,u.sha+'^1'],{ok:[0,1],timeout:120000});}catch(e){throw e.code===129?fail('Git needs an update to version 2.40 or newer for this.'):fail('Git could not work out how to take “'+u.title+'” out.');}
      const [t,...files]=r.out.trim().split('\n');if(r.code===1)throw fail('Newer updates changed the same places as “'+u.title+'”, so nothing was changed. Take the newer ones out first, or ask an agent to fix it. Files: '+files.filter(Boolean).slice(0,8).join(', '));
      tree=t;at=await commit(tree,at,'Step');
    }
    if(tree===before)throw fail('This would change no files, so nothing was done.');
    const sha=await commit(tree,head,quiet(title)+'\n\n'+list.map(u=>'Takes-out: '+u.sha).join('\n'));
    try{await git.at(dir,['push','--no-verify','origin',sha+':refs/heads/'+branch],{timeout:600000,env:{GCM_INTERACTIVE:'never'}});}
    catch(e){const why=String(e.stderr||'');throw fail(/protected|GH006|GH013/i.test(why)?'GitHub protects “'+branch+'”, so your sign-in may not change it.':/rejected|non-fast-forward|fetch first/i.test(why)?'Someone just added an update. Choose Check again, then look once more.':/auth|denied|permission|403/i.test(why)?'Git could not sign in to GitHub, or this account may not change “'+branch+'”.':'Git could not send this to GitHub.',502);}
    return {sha,title};
  }finally{await git.at(dir,['update-ref','-d',ref]).catch(()=>{});}
}
