import path from 'node:path';
import {execFile} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {lstat,mkdir,readFile,realpath,writeFile} from 'node:fs/promises';
import {promisify} from 'node:util';
import {makeBranch,repoOf} from './builds.mjs';

const exec=promisify(execFile),main='main',branch='playtest',sha=/^[a-f0-9]{40}$/;
const fail=message=>Object.assign(Error(message),{status:409});
const absent=async(action,codes=[404])=>{try{return await action();}catch(e){if(codes.includes(e.code))return null;throw e;}};
const fileAt=async name=>{try{return await lstat(name,{bigint:true});}catch(e){if(e.code==='ENOENT')return null;throw e;}};
const same=(a,b)=>String(a).toLowerCase()===String(b).toLowerCase();
const identity=info=>[String(info.dev),String(info.ino)].join(':');
const gitEnv={GIT_DIR:undefined,GIT_COMMON_DIR:undefined,GIT_WORK_TREE:undefined,GIT_INDEX_FILE:undefined,GIT_OBJECT_DIRECTORY:undefined,GIT_ALTERNATE_OBJECT_DIRECTORIES:undefined,GIT_NAMESPACE:undefined};
const repoPath=plan=>`repos/${plan.form.owner}/${plan.form.repo}`;
const reference=id=>`Created with BlockDevStudio (${id})`;
const mainMessage=id=>`Start project\n\nBlockDevStudio creation: ${id}`;
const filesMessage=id=>`Add project starter files\n\nBlockDevStudio creation: ${id}`;

export async function cloneProject(gh,repo,dir){
  const args=['repo','clone','https://github.com/'+repo,dir,'--','--branch',main,'--no-tags','--no-checkout','--template='];
  try{await exec(gh,args,{timeout:180000,windowsHide:true,shell:false,env:{...process.env,...gitEnv,GH_PROMPT_DISABLED:'1',GIT_TERMINAL_PROMPT:'0',GCM_INTERACTIVE:'never'}});}
  catch{throw fail('GitHub could not be copied to the project folder. Check the GitHub CLI sign-in and try again.');}
}

async function ownedRepo(api,plan,job){
  const found=await absent(()=>api(repoPath(plan)));
  if(!found)throw fail('The repository made for this session could not be found. Check the GitHub sign-in and repository name.');
  if(!same(found.full_name,`${plan.form.owner}/${plan.form.repo}`)||found.id!==job.repoId)throw fail('That repository belongs to another project. Choose a different repository name.');
  if(found.private!==(plan.form.visibility==='private'))throw fail('Repository visibility has changed. Restore the approved visibility before retrying.');
  return found;
}

async function branchHead(api,route,name){
  const head=(await absent(()=>api(`${route}/branches/${encodeURIComponent(name)}`),[404,409]))?.commit?.sha;
  if(head&&!sha.test(head))throw fail('GitHub did not return a valid branch version.');
  return head||null;
}

// GitHub can need a moment before a new branch shows up.
async function settled(read,good){
  let value=await read();
  for(let i=0;i<5&&!good(value);i++){await new Promise(done=>setTimeout(done,settle.wait));value=await read();}
  return value;
}
export const settle={wait:1000};

async function bootstrap({plan,job,api,save,readme}){
  const {form,githubAccount,githubOwner}=plan,route=repoPath(plan);
  await verifyParent(plan);
  if(await fileAt(plan.path))throw fail('That folder already exists. Move it aside or choose a different folder.');
  const account=await api('user');
  if(!same(account.login,githubAccount.login)||String(account.id)!==String(githubAccount.id))throw fail(`Sign in to GitHub as ${githubAccount.login} to create this project.`);
  if(githubOwner.type==='org'&&String((await api(`orgs/${form.owner}`)).id)!==String(githubOwner.id))throw fail('The GitHub organization changed. Check the selected owner again.');
  if(!job.repoId){
    let repo=await absent(()=>api(route));
    if(!repo){
      const endpoint=githubOwner.type==='org'?`orgs/${form.owner}/repos`:'user/repos';
      repo=await api(endpoint,{name:form.repo,description:reference(job.id),private:form.visibility==='private',auto_init:false});
    }
    if(!repo?.id||!same(repo.full_name,`${form.owner}/${form.repo}`)||repo.description!==reference(job.id)||githubOwner.id!==null&&String(repo.owner?.id)!==String(githubOwner.id))throw fail('That repository already exists or its owner changed. Pick a different repository name.');
    job.repoId=repo.id;
    await save();
  }
  const repo=await ownedRepo(api,plan,job);
  if(!job.initialBranch){
    if(typeof repo.default_branch!=='string'||!repo.default_branch)throw fail('GitHub did not report its initial branch. Try again.');
    job.initialBranch=repo.default_branch;
    await save();
  }
  if(!job.mainHead){
    const initial=job.initialBranch;
    if(!await branchHead(api,route,initial)){
      await api(`${route}/contents/README.md`,{message:mainMessage(job.id),content:Buffer.from(readme).toString('base64')},{method:'PUT'});
    }
    const tip=await settled(()=>branchHead(api,route,initial),Boolean);
    if(!tip)throw fail('GitHub has not made the first branch yet. Try again.');
    const commit=await api(`${route}/commits/${tip}`);
    const entry=await api(`${route}/contents/README.md?ref=${tip}`);
    if(commit.commit?.message!==mainMessage(job.id)||commit.parents?.length!==0||entry.encoding!=='base64'||Buffer.from(entry.content||'','base64').toString()!==readme)throw fail('GitHub has a different first commit. This session cannot use it.');
    const mainTip=await branchHead(api,route,main);
    if(mainTip&&mainTip!==tip)throw fail('GitHub already has a different main branch. This session cannot use it.');
    if(!mainTip)await api(`${route}/git/refs`,{ref:'refs/heads/'+main,sha:tip});
    if(repo.default_branch!==main)await api(route,{default_branch:main},{method:'PATCH'});
    job.mainHead=tip;
    await save();
  }
}

async function verifyParent(plan){
  const current=await fileAt(plan.form.parent);
  if(!current?.isDirectory()||current.isSymbolicLink()||path.resolve(plan.form.parent,plan.form.name)!==plan.path||await realpath(plan.form.parent)!==plan.form.parent||plan.parentIdentity&&identity(current)!==identity(plan.parentIdentity))throw fail('The parent folder changed. Restore it and try again.');
}

async function verifyLocation(plan,job){
  await verifyParent(plan);
  const info=await fileAt(plan.path);
  if(!info?.isDirectory()||info.isSymbolicLink()||identity(info)!==job.folder)throw fail('The folder made for this session was moved or replaced. Restore it before trying again.');
}

async function openFolder({plan,job,save,api,git,gitStart,clone}){
  if(!job.folder){
    await verifyParent(plan);
    try{await mkdir(plan.path);}catch(e){if(e.code==='EEXIST')throw fail('That folder already exists. Move it aside or choose a different folder.');throw fail('The project folder could not be made. Check access and free space.');}
    job.folder=identity(await lstat(plan.path,{bigint:true}));
    await save();
  }
  await verifyLocation(plan,job);
  const dir=path.join(plan.path,'.git'),info=await fileAt(dir);
  if(info&&(!info.isDirectory()||info.isSymbolicLink()))throw fail('The Git folder is unexpected. Restore the project folder before retrying.');
  if(info&&!job.startGit)throw fail('A Git repository was added to this folder outside this session. Move it aside before trying again.');
  if(!job.startGit){job.startGit=true;await save();}
  if(plan.form.github){
    const repo=await ownedRepo(api,plan,job);
    if(!info)await clone(repo.full_name,plan.path);
    await verifyOrigin(git,plan);
    if(await head(git,plan.path,`refs/heads/${main}`)!==job.mainHead)throw fail('The local copy does not have the approved first GitHub commit.');
  }else if(!info){
    if(gitStart)await gitStart(plan.path,{emptyTemplate:true});
    else await git.at(plan.path,['init','--template=']);
  }
  const current=await fileAt(dir);
  if(!current?.isDirectory()||current.isSymbolicLink())throw fail('Git did not make a project repository. Try again.');
  if(job.gitFolder&&job.gitFolder!==identity(current))throw fail('The Git folder was replaced. Restore it before trying again.');
  job.gitFolder=identity(current);
  await save();
}

async function verifyGit(plan,job){
  await verifyLocation(plan,job);
  const info=await fileAt(path.join(plan.path,'.git'));
  if(!info?.isDirectory()||info.isSymbolicLink()||identity(info)!==job.gitFolder)throw fail('The Git folder was replaced. Restore it before trying again.');
}

async function verifyOrigin(git,plan){
  const actual=`${plan.form.owner}/${plan.form.repo}`;
  for(const direction of [[],['--push']]){
    const remote=await git.at(plan.path,['remote','get-url',...direction,'--all','origin'],{ok:[0,2,128]});
    if(remote.code!==0||!same(repoOf(remote.out.trim()),actual))throw fail('The Git copy is incomplete or its remote changed. If cloning was interrupted, move the partial .git folder aside and try again.');
  }
}

const head=async(git,dir,ref)=>{
  const result=await git.at(dir,['rev-parse','--verify',ref],{ok:[0,128]});
  return result.code===0?result.out.trim():null;
};

async function keepFolder(root,relative){
  const parent=path.join(root,relative);
  try{await mkdir(parent);}catch(e){if(e.code!=='EEXIST')throw fail(`Could not make ${relative}. Check project folder access.`);}
  const found=await fileAt(parent);
  if(!found?.isDirectory()||found.isSymbolicLink())throw fail(`${relative} already exists and is not a project folder.`);
}

async function keepFile(root,{path:relative,content}){
  const target=path.join(root,relative);
  try{await writeFile(target,content,{flag:'wx'});}
  catch(e){
    if(e.code!=='EEXIST')throw fail(`Could not save ${relative}. Check project folder access.`);
    if(!(await fileAt(target))?.isFile()||!(await readFile(target)).equals(Buffer.from(content)))throw fail(`${relative} already exists with different content. Move it aside before trying again.`);
  }
}

async function ownCommit(git,dir,tip,message,parent){
  const details=(await git.at(dir,['show','-s','--format=%P%n%B',tip])).out.trimEnd();
  if(details!==`${parent||''}\n${message}`)throw fail('An unexpected Git commit was found. Restore the project branch before trying again.');
}

async function approvedFiles(git,dir,tip,files){
  const names=(await git.at(dir,['ls-tree','-r','--name-only','-z',tip])).out.split('\0').filter(Boolean);
  const expected=new Set(files.map(file=>file.path));
  if(names.length!==files.length||names.some(name=>!expected.has(name)))throw fail('The commit contains a different list of files from the preview.');
  for(const file of files){
    const {out}=await git.at(dir,['show',tip+':'+file.path]);
    if(out!==file.content)throw fail(`${file.path} in the commit differs from the approved preview.`);
  }
}

async function commitFiles(git,dir,files,message){
  const names=files.map(file=>file.path);
  await git.at(dir,['-c','core.autocrlf=false','add','-f','--',...names]);
  await git.at(dir,['-c','user.name=BlockDevStudio','-c','user.email=blockdevstudio@users.noreply.github.com','-c','core.autocrlf=false','commit','--only','-m',message,'--',...names]);
}

async function firstLocalCommit({plan,job,git,save,readme}){
  await verifyGit(plan,job);
  const file={path:'README.md',content:readme};
  if(!await head(git,plan.path,`refs/heads/${main}`)){
    if(await head(git,plan.path,'HEAD'))throw fail('There is already a Git commit in this folder.');
    await git.at(plan.path,['symbolic-ref','HEAD',`refs/heads/${main}`]);
    await keepFile(plan.path,file);
    await commitFiles(git,plan.path,[file],mainMessage(job.id));
  }
  const tip=await head(git,plan.path,`refs/heads/${main}`);
  await ownCommit(git,plan.path,tip,mainMessage(job.id),null);
  await approvedFiles(git,plan.path,tip,[file]);
  job.mainHead=tip;
  await save();
}

async function testBranch({plan,job,api,git}){
  await verifyGit(plan,job);
  if(plan.form.github){
    await ownedRepo(api,plan,job);
    const route=repoPath(plan),tip=await branchHead(api,route,branch);
    if(tip&&tip!==job.mainHead)throw fail('The GitHub playtest branch already has different work. The app will not replace it.');
    if(!tip){
      if(await branchHead(api,route,main)!==job.mainHead)throw fail('GitHub main changed before playtest could be made.');
      await makeBranch(api,route.slice(6),{branch,main});
      if(await settled(()=>branchHead(api,route,branch),tip=>tip===job.mainHead)!==job.mainHead)throw fail('The new GitHub playtest branch has a different first commit.');
    }
  }
  const ref=`refs/heads/${branch}`,tip=await head(git,plan.path,ref);
  if(tip&&tip!==job.mainHead)throw fail('The local playtest branch already has different work.');
  if(!tip)await git.at(plan.path,['update-ref',ref,job.mainHead,'0'.repeat(40)]);
  await git.at(plan.path,['symbolic-ref','HEAD',ref]);
  await git.at(plan.path,['read-tree',job.mainHead]);
}

async function starter({plan,job,git,save}){
  await verifyGit(plan,job);
  const ref=`refs/heads/${branch}`,current=(await git.at(plan.path,['symbolic-ref','HEAD'])).out.trim();
  if(current!==ref)throw fail('Switch back to the playtest branch to continue setup.');
  let tip=await head(git,plan.path,ref);
  if(tip===job.mainHead){
    for(const folder of plan.folders)await keepFolder(plan.path,folder);
    for(const file of plan.files)await keepFile(plan.path,file);
    await commitFiles(git,plan.path,plan.files,filesMessage(job.id));
    tip=await head(git,plan.path,ref);
  }
  await ownCommit(git,plan.path,tip,filesMessage(job.id),job.mainHead);
  await approvedFiles(git,plan.path,tip,plan.files);
  job.starterHead=tip;
  await save();
}

async function publish({plan,job,api,git}){
  await verifyGit(plan,job);
  await ownedRepo(api,plan,job);
  const tip=await branchHead(api,repoPath(plan),branch);
  if(tip===job.starterHead)return;
  if(tip!==job.mainHead)throw fail('GitHub playtest changed. The app will not replace it.');
  await verifyOrigin(git,plan);
  if(await head(git,plan.path,`refs/heads/${branch}`)!==job.starterHead)throw fail('Local playtest changed before it was sent. Restore the starter commit before trying again.');
  try{await git.at(plan.path,['push','--no-verify','--no-follow-tags','--recurse-submodules=no','origin',`${job.starterHead}:refs/heads/${branch}`],{timeout:180000,env:{GCM_INTERACTIVE:'never'}});}
  catch{throw fail('Git could not send playtest to GitHub. Check Git access to GitHub and try again. For HTTPS, use gh auth setup-git in a terminal.');}
  if(await settled(()=>branchHead(api,repoPath(plan),branch),tip=>tip===job.starterHead)!==job.starterHead)throw fail('GitHub has not confirmed the starter commit on playtest. Try again.');
}

async function registerReady({plan,job,git},register){
  await verifyGit(plan,job);
  const {out}=await git.at(plan.path,['symbolic-ref','HEAD'],{ok:[0,1,128]});
  if(out.trim()!==`refs/heads/${branch}`)throw fail('Switch back to the playtest branch to finish adding this project.');
  await register(plan,job);
}

const live=new WeakSet();
export async function createProject(session,{save,api,git,gitStart,clone,register,share,card}){
  if(live.has(session))throw fail('This project is already being created.');
  const plan=session.preview?.plan;
  if(!plan||plan.problems.length)throw fail('Check the project preview before creating it.');
  const job=session.creation||={id:randomUUID(),projectId:randomUUID(),completed:[],cards:plan.form.jobs.map(title=>({id:randomUUID(),title}))};
  if(job.status==='done')return job;
  const readme=plan.files.find(file=>file.path==='README.md').content;
  const cleanGit={at:(dir,args,options)=>git.at(dir,args,{...options,env:{...gitEnv,...options?.env}})};
  const context={plan,job,api,git:cleanGit,gitStart,clone,save,readme};
  const steps=[
    ...(plan.form.github?[['Create GitHub repository',()=>bootstrap(context)]]:[]),
    [plan.form.github?'Copy GitHub repository':'Create local Git folder',()=>openFolder(context)],
    ...(!plan.form.github?[['Save the first main commit',()=>firstLocalCommit(context)]]:[]),
    ['Make playtest',()=>testBranch(context)],
    ['Save starter files',()=>starter(context)],
    ...(plan.form.github?[['Push playtest',()=>publish(context)]]:[]),
    ['Add the project',()=>registerReady(context,register)],
    ...(plan.form.share?[['Share notes',()=>share(plan,job)]]:[]),
    ...job.cards.map((item,index)=>[`Add Board card ${index+1}`,()=>card(plan,job,item)])
  ];
  live.add(session);
  try{
    job.status='running';
    delete job.error;
    for(const [label,run] of steps){
      if(job.completed.includes(label))continue;
      job.step=label;
      await save();
      await run();
      job.completed.push(label);
      await save();
    }
    job.status='done';
    job.step='';
    await save();
  }catch(e){
    job.status='failed';
    job.error=e.status?e.message:'This step did not finish. Check the project folder and try again.';
    await save();
  }finally{live.delete(session);}
  return job;
}
