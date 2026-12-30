import {test} from 'node:test';
import assert from 'node:assert/strict';
import {subscriptionStatus,hasAlternateRoute,reviewArgs,editArgs,buildClaudeArgs,buildClaudeOllamaEnv,checkClaudeSubscription} from '../claude.mjs';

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
});
test('Claude edit args allow Edit/Write in isolated worktrees while blocking MCP and bash',()=>{
  assert.equal(editArgs[editArgs.indexOf('--permission-mode')+1],'acceptEdits');
  assert.equal(editArgs[editArgs.indexOf('--tools')+1],'Read,Glob,Grep,Edit,Write');
  assert.equal(editArgs[editArgs.indexOf('--disallowedTools')+1],'mcp__*');
  assert.ok(!editArgs.includes('--dangerously-skip-permissions'));
  assert.deepEqual(buildClaudeArgs({mode:'edit',model:'qwen3:8b'}).slice(-2),['--model','qwen3:8b']);
});
test('Claude Ollama profile clears cloud credentials and points only to local Ollama',()=>{
  const env=buildClaudeOllamaEnv({PATH:'x',ANTHROPIC_API_KEY:'secret',CLAUDE_CODE_USE_BEDROCK:'1'},'http://127.0.0.1:11434');
  assert.equal(env.ANTHROPIC_BASE_URL,'http://127.0.0.1:11434');
  assert.equal(env.ANTHROPIC_AUTH_TOKEN,'ollama');
  assert.equal(env.ANTHROPIC_API_KEY,'');
  assert.equal(env.CLAUDE_CODE_USE_BEDROCK,undefined);
});
