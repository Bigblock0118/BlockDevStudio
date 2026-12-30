import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chmod,mkdtemp,rm,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {subscriptionStatus,hasAlternateRoute,resumeArgs,reviewArgs,runClaudeReview,checkClaudeSubscription} from '../claude.mjs';

test('Claude subscription preflight fails closed for missing, API, local, and third-party routes',async()=>{
  const status={loggedIn:true,authMethod:'claude.ai',apiProvider:'firstParty',subscriptionType:'pro'};
  assert.equal(subscriptionStatus(status),true);
  assert.equal(subscriptionStatus({...status,subscriptionType:'team'}),true);
  for(const patch of [{loggedIn:false},{authMethod:'api_key'},{authMethod:'oauth_token'},{apiProvider:'bedrock'},{subscriptionType:null},{subscriptionType:'console'}]){
    assert.equal(subscriptionStatus({...status,...patch}),false);
  }
  assert.equal(subscriptionStatus(null),false);
  assert.equal(hasAlternateRoute({ANTHROPIC_BASE_URL:'local gateway'}),true);
  assert.equal(hasAlternateRoute({anthropic_api_key:'mock'}),true);
  assert.equal(hasAlternateRoute({PATH:'test'}),false);
  await assert.rejects(checkClaudeSubscription('never-executed',process.cwd(),{ANTHROPIC_API_KEY:'mock'}),/alternate provider/);
});
test('Claude review uses only fixed read-only flags and disables external tool routes',()=>{
  assert.equal(reviewArgs[reviewArgs.indexOf('--permission-mode')+1],'plan');
  assert.equal(reviewArgs[reviewArgs.indexOf('--tools')+1],'Read,Glob,Grep');
  assert.equal(reviewArgs[reviewArgs.indexOf('--disallowedTools')+1],'mcp__*');
  assert.ok(reviewArgs.includes('--safe-mode'));
  assert.ok(reviewArgs.includes('--strict-mcp-config'));
  assert.ok(!reviewArgs.includes('--dangerously-skip-permissions'));
  const id='0a1b2c3d-1111-4222-8333-444455556666';
  assert.deepEqual(resumeArgs(id),[...reviewArgs,'--resume',id]);for(const bad of [undefined,'','--dangerously-skip-permissions',id+' x'])assert.throws(()=>resumeArgs(bad));
});
test('Claude is told to read the project rules, which safe mode leaves out, once per task and never in a chat',{skip:process.platform==='win32'},async()=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'forge-claude-')),exe=path.join(dir,'claude');
  try{
    await writeFile(exe,`#!${process.execPath}
if(process.argv[2]==='auth')console.log(JSON.stringify({loggedIn:true,authMethod:'claude.ai',apiProvider:'firstParty',subscriptionType:'max'}));
else{let p='';process.stdin.on('data',d=>p+=d).on('end',()=>console.log(JSON.stringify({type:'result',subtype:'success',is_error:false,result:p})));}`);await chmod(exe,0o755);
    const run=async more=>{let said='';await runClaudeReview(exe,dir,'THE TASK',new AbortController().signal,{progress(){},answer:a=>{said=a;},...more},{PATH:process.env.PATH});return said;};
    for(const more of [{},{edit:'EDIT RULES'}]){const said=await run(more);assert.match(said,/read CLAUDE\.md and AGENTS\.md/);assert.ok(said.endsWith('THE TASK'));}
    assert.doesNotMatch(await run({resume:'00000000-0000-4000-8000-000000000001'}),/CLAUDE\.md/);assert.equal(await run({intro:''}),'THE TASK');
  }finally{await rm(dir,{recursive:true,force:true});}
});
