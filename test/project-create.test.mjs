import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {lstat,mkdir,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import {createProject,settle} from '../project-create.mjs';

settle.wait=1;
const exec=promisify(execFile),missing=()=>Object.assign(Error('Not found.'),{code:404});
const failure=()=>Object.assign(Error('Simulated failure.'),{status:409});

async function fixture(t,{github=true,defaultBranch='main'}={}){
  const home=await mkdtemp(path.join(await realpath(os.tmpdir()),'project-create-'));
  t.after(()=>rm(home,{recursive:true,force:true}));
  const local=path.join(home,'Garden'),seed=path.join(home,'seed'),info=await lstat(home,{bigint:true});
  const plan={path:local,parentIdentity:{dev:String(info.dev),ino:String(info.ino)},problems:[],
    form:{name:'Garden',parent:home,github,owner:'gardener',repo:'garden',visibility:'private',type:'empty',jobs:['Plant a seed'],share:true},
    files:[{path:'README.md',content:'# Garden\n'},{path:'docs/Project brief.md',content:'# First milestone\n'}],
    folders:['docs'],githubAccount:{login:'gardener',id:42},githubOwner:{login:'gardener',id:42,type:'user'}};
  const state={preview:{plan}},snapshots=[],calls=[],bumps=new Set(),effects={repos:0,clone:0,refs:0,push:0,register:new Set(),share:new Set(),cards:new Set()};
  const trip=name=>{if(bumps.delete(name))throw failure();};
  const git=async(dir,args,{env,ok=[0]}={})=>{
    const vars={...process.env,...env,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:path.join(home,'no-git-config'),GIT_TERMINAL_PROMPT:'0'};
    try{const {stdout}=await exec('git',['-C',dir,'-c','core.autocrlf=false','-c','user.name=Tests','-c','user.email=tests@example.invalid',...args],{env:vars,windowsHide:true});return {code:0,out:stdout};}
    catch(e){if(ok.includes(e.code))return {code:e.code,out:e.stdout};throw e;}
  };
  const readHead=async(dir,ref)=>(await git(dir,['rev-parse','--verify',ref])).out.trim();
  let repository,readme,firstMessage,first;
  const heads=new Map();
  const api=async(route,send,options)=>{
    calls.push([route,send,options]);
    if(route==='user')return {id:42,login:'gardener'};
    if(route==='user/repos'){
      if(repository)throw Error('Tried to create a second repository.');
      effects.repos++;
      repository={id:1,owner:{id:42},full_name:'gardener/garden',private:send.private,description:send.description,default_branch:defaultBranch};
      assert.equal(send.auto_init,false);
      trip('repo');
      return {...repository};
    }
    if(route==='repos/gardener/garden'){
      if(!repository)throw missing();
      if(send){assert.equal(options.method,'PATCH');repository.default_branch=send.default_branch;}
      return {...repository};
    }
    if(route==='repos/gardener/garden/contents/README.md'){
      assert.equal(options.method,'PUT');
      assert.equal(first,undefined);
      readme=send.content;
      firstMessage=send.message;
      await mkdir(seed);
      await git(seed,['init','--template=','-b',defaultBranch]);
      await writeFile(path.join(seed,'README.md'),Buffer.from(readme,'base64'));
      await git(seed,['add','README.md']);
      await git(seed,['commit','-m',firstMessage]);
      first=await readHead(seed,'HEAD');
      heads.set(defaultBranch,first);
      trip('README');
      return {commit:{sha:first}};
    }
    if(route===`repos/gardener/garden/contents/README.md?ref=${first}`)return {encoding:'base64',content:readme};
    if(route===`repos/gardener/garden/commits/${first}`)return {parents:[],commit:{message:firstMessage}};
    if(route.startsWith('repos/gardener/garden/branches/')){
      const ref=heads.get(decodeURIComponent(route.split('/').at(-1)));
      if(!ref)throw missing();
      return {commit:{sha:ref}};
    }
    if(route==='repos/gardener/garden/git/refs'){
      const name=send.ref.split('/').at(-1);
      assert.equal(heads.has(name),false);
      assert.equal(send.sha,first);
      heads.set(name,first);
      await git(seed,['update-ref',send.ref,first]);
      if(name==='playtest'){effects.refs++;trip('branch');}
      return {};
    }
    assert.fail(`Unexpected GitHub call ${route}`);
  };
  const ops={api,save:async()=>snapshots.push(structuredClone(state.creation)),
    git:{at:async(dir,args,opts)=>{
      if(args[0]==='push'){
        const ref=args.at(-1),[commit,where]=ref.split(':');
        assert.equal(where,'refs/heads/playtest');
        assert.equal(commit,await readHead(local,where));
        assert.equal(args.some(arg=>arg.includes('force')),false);
        effects.push++;
        heads.set('playtest',commit);
        trip('push');
        return {code:0,out:''};
      }
      const result=await git(dir,args,opts);
      if(args.includes('commit')&&args.some(arg=>arg.startsWith('Add project starter files')))trip('starter');
      return result;
    }},
    clone:async(repo,dir)=>{
      assert.equal(repo,'gardener/garden');
      effects.clone++;
      await git(home,['clone','--no-checkout','--template=','--branch','main',seed,dir]);
      await git(dir,['remote','set-url','origin','https://github.com/gardener/garden.git']);
      trip('clone');
    },
    register:async(approved,job)=>{assert.equal(approved.path,local);effects.register.add(job.projectId);trip('register');},
    share:async(approved,job)=>{assert.equal(approved.form.share,true);effects.share.add(job.projectId);trip('share');},
    card:async(approved,job,item)=>{assert.deepEqual(approved.form.jobs,[item.title]);effects.cards.add(item.id);trip('card');}
  };
  return {state,ops,bumps,effects,heads,local,git,calls,snapshots,first:()=>first,repo: value=>{repository=value;}};
}

test('creation resumes all stages after their effects and pushes only the exact playtest commit',async t=>{
  const f=await fixture(t,{defaultBranch:'trunk'});
  const failures=[['repo','Create GitHub repository'],['README','Create GitHub repository'],['clone','Copy GitHub repository'],['branch','Make playtest'],['starter','Save starter files'],['push','Push playtest'],['register','Add the project'],['share','Share notes'],['card','Add Board card 1']];
  for(const [stage] of failures)f.bumps.add(stage);
  for(const [,step] of failures){
    const result=await createProject(f.state,f.ops);
    assert.equal(result.status,'failed',JSON.stringify(result));
    assert.equal(result.step,step,JSON.stringify(result));
    f.state.creation=structuredClone(f.snapshots.at(-1));
  }
  const result=await createProject(f.state,f.ops);
  assert.equal(result.status,'done',JSON.stringify(result));
  assert.equal((await createProject(f.state,f.ops)).status,'done');
  assert.equal(f.effects.repos,1);
  assert.equal(f.effects.clone,1);
  assert.equal(f.effects.refs,1);
  assert.equal(f.effects.push,1);
  assert.deepEqual([...f.effects.register],[result.projectId]);
  assert.deepEqual([...f.effects.share],[result.projectId]);
  assert.deepEqual([...f.effects.cards],[result.cards[0].id]);
  assert.equal(f.heads.get('main'),f.first());
  assert.equal(f.heads.get('trunk'),f.first());
  assert.equal(f.heads.get('playtest'),result.starterHead);
  assert.equal((await f.git(f.local,['rev-list','--count','playtest'])).out.trim(),'2');
  assert.equal(await readFile(path.join(f.local,'docs','Project brief.md'),'utf8'),'# First milestone\n');
});

test('an existing repository or folder is never adopted or replaced',async t=>{
  const remote=await fixture(t);
  remote.repo({id:17,owner:{id:42},full_name:'gardener/garden',private:true,description:'Existing project',default_branch:'main'});
  const blocked=await createProject(remote.state,remote.ops);
  assert.match(blocked.error,/repository already exists/i);
  assert.equal(remote.effects.repos,0);
  await assert.rejects(lstat(remote.local),{code:'ENOENT'});
  const disk=await fixture(t);
  await mkdir(disk.local);
  await writeFile(path.join(disk.local,'README.md'),'My own notes');
  const exists=await createProject(disk.state,disk.ops);
  assert.match(exists.error,/folder already exists/i);
  assert.equal(disk.effects.repos,0);
  assert.equal(await readFile(path.join(disk.local,'README.md'),'utf8'),'My own notes');
});

test('local creation leaves two commits on playtest and preserves a conflicting file during retry',async t=>{
  const f=await fixture(t,{github:false});
  let blocked=false;
  const save=f.ops.save;
  f.ops.save=async()=>{
    if(f.state.creation.step==='Save starter files'&&!blocked){
      blocked=true;
      await mkdir(path.join(f.local,'docs'));
      await writeFile(path.join(f.local,'docs','Project brief.md'),'Existing notes');
    }
    await save();
  };
  const failed=await createProject(f.state,f.ops);
  assert.match(failed.error,/already exists with different content/);
  assert.equal(await readFile(path.join(f.local,'docs','Project brief.md'),'utf8'),'Existing notes');
  await rm(path.join(f.local,'docs','Project brief.md'));
  const result=await createProject(f.state,f.ops);
  assert.equal(result.status,'done',JSON.stringify(result));
  assert.equal(f.calls.length,0);
  assert.equal((await f.git(f.local,['rev-list','--count','main'])).out.trim(),'1');
  assert.equal((await f.git(f.local,['rev-list','--count','playtest'])).out.trim(),'2');
  assert.equal((await f.git(f.local,['status','--porcelain'])).out.trim(),'');
});
