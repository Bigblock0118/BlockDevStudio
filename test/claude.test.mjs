import {test} from 'node:test';
import assert from 'node:assert/strict';
import {subscriptionStatus,hasAlternateRoute,resumeArgs,reviewArgs,checkClaudeSubscription} from '../claude.mjs';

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
