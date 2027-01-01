import assert from 'node:assert/strict';
import {lstat,mkdir,mkdtemp,realpath,rm,symlink} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {githubOwners,projectPreview} from '../project-preview.mjs';

const absent={code:'ENOENT'};
const http=(code,message)=>Object.assign(Error(message),{code});

async function workspace(t){
  const parent=await realpath(os.tmpdir());
  const root=await mkdtemp(path.join(parent,'project-preview-'));
  assert.equal(path.dirname(await realpath(root)),parent);
  t.after(()=>rm(root,{recursive:true,force:true}));
  return root;
}

test('previews a complete Godot tree and its notes without making anything',async t=>{
  const root=await workspace(t);
  const vault=path.join(root,'Vault');
  await mkdir(vault);
  const plan=await projectPreview({name:'Tiny Mine',parent:root,type:'godot',share:true,jobs:['Place one rock']},'Dig for ore.',{
    git:true,godotVersion:'4.8.stable',vault:{id:'v',path:vault},me:{id:'me'}
  });
  assert.deepEqual(plan.problems,[]);
  assert.equal(plan.path,path.join(root,'Tiny Mine'));
  assert.match(plan.parentIdentity.ino,/^\d+$/);
  assert.equal(plan.vaultPath,vault);
  assert.equal(plan.boardPerson,'me');
  assert.deepEqual(plan.form.jobs,['Place one rock']);
  assert.deepEqual(plan.folders,['docs','scenes','scripts','art','audio','tests']);
  const files=Object.fromEntries(plan.files.map(file=>[file.path,file.content]));
  assert.deepEqual(Object.keys(files).sort(),[
    '.gitattributes','.gitignore','AGENTS.md','README.md','art/.gitkeep','audio/.gitkeep',
    'docs/Project brief.md','project.godot','scenes/main.tscn','scripts/.gitkeep','tests/.gitkeep'
  ]);
  assert.match(files['project.godot'],/config\/features=PackedStringArray\("4\.8", "GL Compatibility"\)/);
  assert.match(files['project.godot'],/run\/main_scene="res:\/\/scenes\/main\.tscn"/);
  assert.equal(files['scenes/main.tscn'],'[gd_scene format=3]\n\n[node name="Main" type="Node3D"]\n');
  assert.equal(files['docs/Project brief.md'],'Dig for ore.\n');
  assert.equal(plan.vaultFiles[0].path,path.join(vault,'Projects','Tiny Mine','Start here.md'));
  assert.match(plan.vaultFiles[0].content,/^# Tiny Mine/);
  assert.deepEqual(plan.vaultFiles[1],{path:path.join(vault,'Projects','Tiny Mine','Project brief.md'),content:files['docs/Project brief.md']});
  await assert.rejects(lstat(plan.path),absent);
  await assert.rejects(lstat(path.join(vault,'Projects')),absent);
});

test('rejects unusable names, missing parents and occupied destinations, including links',async t=>{
  const root=await workspace(t);
  await mkdir(path.join(root,'Here'));
  await symlink(path.join(root,'Here'),path.join(root,'Linked'),process.platform==='win32'?'junction':'dir');
  const f={name:'Mine',parent:root,type:'empty'};
  const plan=(changes,options)=>projectPreview({...f,...changes},'Brief',{git:true,...options});
  for(const name of ['../escape','CON.txt','Bad:Name'])assert.match((await plan({name})).problems.join('\n'),/folder name/);
  assert.match((await plan({parent:'relative'})).problems.join('\n'),/full path/);
  assert.match((await plan({parent:path.join(root,'Missing')})).problems.join('\n'),/was not found/);
  for(const name of ['Here','Linked'])assert.match((await plan({name})).problems.join('\n'),/path already exists/);
  assert.match((await plan({}, {projects:[{path:path.join(root,'Mine')}]})).problems.join('\n'),/path already exists/);
  const canonical=await plan({parent:path.join(root,'Linked')});
  assert.deepEqual(canonical.problems,[]);
  assert.equal(canonical.path,path.join(root,'Here','Mine'));
  assert.deepEqual(canonical.files.map(f=>f.path),['README.md','docs/Project brief.md']);
  await assert.rejects(lstat(canonical.path),absent);
});

test('checks GitHub sign-in, organization visibility and existing repositories using reads only',async t=>{
  const root=await workspace(t);
  const org={state:'active',role:'member',organization:{id:2,login:'studio'}};
  const api=async(route,data)=>{
    assert.equal(data,undefined);
    if(route==='user')return {id:1,login:'tester'};
    if(route.startsWith('user/memberships/orgs?'))return [
      org,
      {state:'pending',role:'admin',organization:{id:3,login:'pending'}},
      {state:'active',role:'member',organization:{id:4,login:'locked'}}
    ];
    if(route==='user/memberships/orgs/studio')return org;
    if(route==='orgs/studio')return {members_can_create_private_repositories:true,members_can_create_public_repositories:false};
    if(route==='orgs/locked')return {members_can_create_repositories:false};
    if(route==='repos/studio/existing')return {id:5};
    if(route==='repos/studio/game')throw http(404,'Repository missing');
    assert.fail(route);
  };
  assert.deepEqual((await githubOwners(api)).owners,[
    {login:'tester',id:1,type:'user',private:true,public:true},
    {login:'studio',id:2,type:'org',private:true,public:false}
  ]);
  const f={name:'Tiny Mine',parent:root,github:true,owner:'studio',repo:'game'};
  const plan=(changes,github=api)=>projectPreview({...f,...changes},'Brief',{git:true,github});
  const good=await plan({});
  assert.deepEqual(good.problems,[]);
  assert.equal(good.form.visibility,'private');
  assert.deepEqual(good.githubAccount,{login:'tester',id:1});
  assert.deepEqual(good.githubOwner,{login:'studio',id:2,type:'org'});
  assert.match((await plan({repo:'existing'})).problems.join('\n'),/repository already has that name/);
  assert.match((await plan({repo:'bad/name'})).problems.join('\n'),/repository name of up to 100/);
  assert.match((await plan({visibility:'public'})).problems.join('\n'),/lets you create public/);
  assert.match((await plan({},async()=>{throw http(401,'Sign-in required');})).problems.join('\n'),/gh auth login/);
  await assert.rejects(lstat(good.path),absent);
});
