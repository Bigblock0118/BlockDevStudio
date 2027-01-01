import {constants} from 'node:fs';
import {access,lstat,realpath,stat} from 'node:fs/promises';
import path from 'node:path';
import {badName,PROJECTS} from './hub.mjs';

const LOGIN=/^[a-z\d](?:[a-z\d-]{0,38})$/i;
const REPO=/^[a-z\d_.-]{1,100}$/i;
const SIGN_IN='Sign in to the GitHub CLI with gh auth login, or turn off GitHub.';
const text=value=>typeof value==='string'?value.trim():'';
const samePath=(left,right)=>path.relative(left,right)==='';
const identity=directory=>({dev:String(directory.dev),ino:String(directory.ino)});
const knownId=id=>Number.isSafeInteger(id)?id:null;
const accountOf=person=>({login:person.login,id:knownId(person.id)});
const personal=person=>({...accountOf(person),type:'user',private:true,public:true});

async function signedIn(api){
  if(!api)return {problem:'Install the GitHub CLI and run gh auth login, or turn off GitHub.'};
  try{
    const user=await api('user');
    if(LOGIN.test(user?.login||''))return {user};
  }catch(error){
    if(![0,401].includes(error.code)&&!/not signed in|auth login/i.test(error.message))
      return {problem:'The GitHub account could not be checked. Check your CLI sign-in and try again.'};
    if(error.code===0&&!/not signed in|auth login/i.test(error.message))
      return {problem:'GitHub could not be reached. Check your connection and try again.'};
  }
  return {problem:SIGN_IN};
}

async function organization(api,membership){
  const login=membership?.organization?.login;
  if(membership?.state!=='active'||!LOGIN.test(login||''))return null;
  const owner={...accountOf(membership.organization),type:'org'};
  if(membership.role==='admin')return {...owner,private:true,public:true};
  const policy=await api('orgs/'+login);
  const kind=policy.members_allowed_repository_creation_type;
  const all=kind?kind==='all':policy.members_can_create_repositories===true;
  return {...owner,
    private:policy.members_can_create_private_repositories??(all||kind==='private'),
    public:policy.members_can_create_public_repositories??all};
}

export async function githubOwners(api){
  const {user,problem}=await signedIn(api);
  if(!user)return {owners:[],problem};
  const owners=[personal(user)];
  let incomplete=false;
  try{
    for(let page=1;page<=5;page++){
      const memberships=await api('user/memberships/orgs?state=active&per_page=100&page='+page);
      if(!Array.isArray(memberships))throw Error('Organization memberships are unavailable.');
      for(let i=0;i<memberships.length;i+=10){
        const group=await Promise.allSettled(memberships.slice(i,i+10).map(member=>organization(api,member)));
        for(const info of group){
          if(info.status==='rejected')incomplete=true;
          else if(info.value?.private||info.value?.public)owners.push(info.value);
        }
      }
      if(memberships.length<100)break;
      if(page===5)incomplete=true;
    }
  }catch{incomplete=true;}
  return {owners,problem:incomplete?'Some organizations could not be checked. Check your GitHub CLI organization access.':''};
}

async function githubCheck(form,api,problems){
  let githubAccount=null,githubOwner=null;
  const {user,problem}=await signedIn(api);
  if(!user){problems.push(problem);return {githubAccount,githubOwner};}
  githubAccount=accountOf(user);
  if(!LOGIN.test(form.owner)){
    problems.push('Choose your GitHub account or an organization that lets you create repositories.');
  }else{
    try{
      const owner=form.owner.toLowerCase()===user.login.toLowerCase()
        ?personal(user)
        :await organization(api,await api('user/memberships/orgs/'+form.owner));
      if(owner?.[form.visibility]&&owner.login.toLowerCase()===form.owner.toLowerCase()){
        form.owner=owner.login;
        githubOwner={login:owner.login,type:owner.type,id:owner.id};
      }else problems.push('Choose an owner that lets you create '+form.visibility+' repositories.');
    }catch(error){
      if(error.code===404)problems.push('Choose an organization you belong to, or use your own account.');
      else problems.push('GitHub could not check this owner. Check your CLI sign-in and organization access.');
    }
  }
  if(!REPO.test(form.repo)||/^\.+$|\.git$/i.test(form.repo)){
    problems.push('Use a GitHub repository name of up to 100 letters, numbers, periods, underscores or hyphens. Avoid names ending in .git.');
  }else if(githubOwner){
    try{
      await api('repos/'+form.owner+'/'+form.repo);
      problems.push('A repository already has that name. Choose another name or owner.');
    }catch(error){
      if(error.code!==404)problems.push('GitHub could not check the repository name. Check your sign-in and try again.');
    }
  }
  return {githubAccount,githubOwner};
}

async function entry(file,options){
  try{return await lstat(file,options);}catch(error){if(error.code==='ENOENT')return null;throw error;}
}

async function projectPath(form,projects,problems){
  const nameOK=!!form.name&&form.name.length<=80&&!badName(form.name)&&!/^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(form.name);
  if(!nameOK)problems.push('Use a project name of up to 80 characters that can also be a new folder name.');
  if(!path.isAbsolute(form.parent)||form.parent.length>2000){
    problems.push('Enter the full path of an existing parent folder.');
    return {target:'',parentIdentity:null};
  }
  let parentIdentity;
  try{
    const parent=await realpath(form.parent);
    const directory=await stat(parent,{bigint:true});
    if(!directory.isDirectory())throw Error('Not a folder');
    parentIdentity=identity(directory);
    form.parent=parent;
  }catch{
    problems.push('The parent folder was not found on this computer. Choose an existing folder.');
    return {target:'',parentIdentity:null};
  }
  if(!nameOK)return {target:'',parentIdentity};
  const target=path.join(form.parent,form.name);
  try{
    if(await entry(target)||projects.some(project=>project.path&&samePath(project.path,target)))
      problems.push('That project path already exists. Change the project name or choose another parent folder.');
    else await access(form.parent,constants.W_OK);
  }catch{problems.push('The parent folder could not be checked for writing. Choose a folder you can write to.');}
  return {target,parentIdentity};
}

const unshared=()=>({vaultId:null,vaultPath:null,vaultIdentity:null,vaultParentIdentity:null,vaultFolders:[],vaultFiles:[]});
async function vaultPlan(form,brief,target,vault,projects,problems){
  if(!form.share)return unshared();
  if(!vault?.path||!vault.id){
    problems.push('Set up the studio vault in Settings before sharing notes, or leave sharing off.');
    return unshared();
  }
  try{
    const vaultPath=await realpath(vault.path);
    const vaultRoot=await stat(vaultPath,{bigint:true});
    const projectsDir=path.join(vaultPath,PROJECTS);
    const existingParent=await entry(projectsDir,{bigint:true});
    if(!vaultRoot.isDirectory()||existingParent&&!existingParent.isDirectory())throw Error('Invalid vault folder');
    await access(existingParent?projectsDir:vaultPath,constants.W_OK);
    const notesDir=path.join(projectsDir,form.name);
    if(samePath(target,notesDir))problems.push('Choose a project folder apart from its shared notes folder.');
    if(projects.some(project=>project.notes?.toLowerCase()===form.name.toLowerCase())||await entry(notesDir))
      problems.push('A shared notes folder already uses that name. Change the project name or leave sharing off.');
    return {vaultId:vault.id,vaultPath,vaultIdentity:identity(vaultRoot),vaultParentIdentity:existingParent?identity(existingParent):null,
      vaultFolders:[...(!existingParent?[projectsDir]:[]),notesDir,...(form.jobs.length?[path.join(notesDir,'Board')]:[])],
      vaultFiles:[{path:path.join(notesDir,'Start here.md'),content:'# '+form.name+'\n\nWhat an agent should know before it works on this project.\n'},
        {path:path.join(notesDir,'Project brief.md'),content:brief}]};
  }catch{
    problems.push('The studio vault could not be checked for writing. Check its folder in Settings, or leave sharing off.');
    return unshared();
  }
}

function starterFiles(form,brief,godotVersion){
  const folders=['docs'];
  const files=[{path:'README.md',content:'# '+form.name+'\n'},
    {path:'docs/Project brief.md',content:brief}];
  if(form.type==='godot'){
    const version=text(godotVersion).match(/^(\d+)\.(\d+)\b/)?.[0]||'4.0';
    const older=version.startsWith('3.');
    const projectConfig=older
      ?'config_version=4\n\n[application]\n\nconfig/name='+JSON.stringify(form.name)+'\nrun/main_scene="res://scenes/main.tscn"\n\n[rendering]\n\nquality/driver/driver_name="GLES2"\n'
      :'config_version=5\n\n[application]\n\nconfig/name='+JSON.stringify(form.name)+'\nrun/main_scene="res://scenes/main.tscn"\nconfig/features=PackedStringArray("'+version+'", "GL Compatibility")\n\n[rendering]\n\nrenderer/rendering_method="gl_compatibility"\nrenderer/rendering_method.mobile="gl_compatibility"\n';
    const assetDirs=['scripts','art','audio','tests'];
    folders.push('scenes',...assetDirs);
    files.push(
      {path:'project.godot',content:projectConfig},
      {path:'scenes/main.tscn',content:'[gd_scene format='+ (older?'2':'3') +']\n\n[node name="Main" type="'+(older?'Spatial':'Node3D')+'"]\n'},
      {path:'.gitignore',content:'.godot/\n.import/\nexport_credentials.cfg\n'},
      {path:'.gitattributes',content:'* text=auto eol=lf\n'},
      {path:'AGENTS.md',content:'# Project rules\n\n- Read docs/Project brief.md before starting work.\n- Keep changes small and in scope. Check that the game opens after editing it.\n- Keep keys, generated files and local settings out of Git.\n- Work on playtest and send changes to main for review. Never push to main.\n'},
      ...assetDirs.map(dir=>({path:dir+'/.gitkeep',content:''}))
    );
  }
  return {folders,files};
}

// Read-only. Creation uses this exact plan after validating it again against the same inputs.
export async function projectPreview(input,brief,{git,github,vault,godotVersion,projects=[],me}={}){
  input??={};
  const problems=[];
  const rawJobs=Array.isArray(input.jobs)?input.jobs:[];
  const jobs=[...new Set(rawJobs.map(text))];
  if(jobs.length>20||jobs.some(job=>!job||job.length>120))
    problems.push('Choose up to 20 first jobs with titles of 1 to 120 characters each.');
  if(jobs.length&&me===null)problems.push('Set your name in Settings for the Board, or leave the first jobs unchecked.');
  const form={name:text(input.name),parent:text(input.parent),github:input.github===true,
    owner:input.github===true?text(input.owner):'',repo:input.github===true?text(input.repo):'',
    visibility:input.visibility==='public'?'public':'private',
    type:input.type==='empty'?'empty':'godot',jobs,share:input.share===true};
  if(!git)problems.push('Install Git and restart BlockDevStudio before creating a project.');
  if(!text(brief))problems.push('Write or generate a brief before creating a project.');
  const {target,parentIdentity}=await projectPath(form,projects,problems);
  const briefFile=text(brief)+'\n';
  const vaultInfo=target?await vaultPlan(form,briefFile,target,vault,projects,problems):unshared();
  const githubInfo=form.github?await githubCheck(form,github,problems):{githubAccount:null,githubOwner:null};
  return {form,path:target,parentIdentity,...starterFiles(form,briefFile,godotVersion),...vaultInfo,...githubInfo,boardPerson:jobs.length?me?.id||null:null,problems};
}
