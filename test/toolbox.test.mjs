import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {codexConfig,readToolbox} from '../toolbox.mjs';

test('Codex config gives names and on/off state only',()=>{
  assert.deepEqual(codexConfig('[mcp_servers.repl]\ncommand="x"\n[mcp_servers.repl.env]\nenabled = false\n[mcp_servers."my server"]\nenabled = false\n[plugins."pdf@openai"]\nenabled = true\n[other]\nenabled = false'),
    {servers:[['repl',true],['my server',false]],plugins:[['pdf',true]]});
});
test('toolbox lists add-ons, counts use per project, and leaks no private values',async()=>{
  const home=await mkdtemp(path.join(os.tmpdir(),'forge-toolbox-'));
  try{
    const game=path.join(home,'game'),put=async(file,value)=>{const f=path.join(home,...file.split('/'));await mkdir(path.dirname(f),{recursive:true});await writeFile(f,typeof value==='string'?value:JSON.stringify(value));};
    const ID='0a1b2c3d-1111-4222-8333-444455556666',OTHER='9a1b2c3d-1111-4222-8333-444455556666';
    const now=Date.now(),time=new Date(now-3600e3).toISOString(),jsonl=(...v)=>v.map(x=>JSON.stringify(x)).join('\n')+'\nnot json\n';
    await put('.claude/plugins/synced/acct/p1/.claude-plugin/plugin.json',{name:'spritecook'});
    await put('.claude/plugins/synced/acct/p1/skills/draw/SKILL.md','x');
    await put('.claude/plugins/synced/acct/p1/.mcp.json',{mcpServers:{spritecook:{url:'https://SECRET'},drawing:{}}});
    await put('.claude/mcp-needs-auth-cache.json',{'plugin:spritecook:spritecook':{},'plugin:spritecook:drawing':{}});
    await put('.claude/skills/synced/acct/pdf/SKILL.md','x');
    await put('.claude/settings.json',{hooks:{Stop:[{hooks:[{command:'node "C:/SECRET dir/hook.js" --key SECRET'}]}]}});
    await put('.claude.json',{mcpServers:{files:{env:{K:'SECRET'}}}});
    await put('.codex/config.toml','[mcp_servers.repl]\ncommand="SECRET"\n');
    await put('game/.claude/skills/run-tests/SKILL.md','x');await put('game/.agents/skills/run-tests/SKILL.md','x');
    const use=(id,name,input,cwd=path.join(game,'sub'),timestamp=time)=>({type:'assistant',timestamp,cwd,message:{content:[{type:'tool_use',id,name,input}]}});
    await put('.claude/projects/a/s.jsonl',jsonl(use('1','Skill',{skill:'spritecook:draw',args:'SECRET'}),use('1','Skill',{skill:'spritecook:draw'}),use('2','mcp__plugin_spritecook_spritecook__make',{prompt:'SECRET'}),use('3','mcp__computer-use__click',{}),
      use('4','Skill',{skill:'pdf'},home,new Date(now-40*864e5).toISOString()),use('5','Skill',{skill:'pdf'},game+'-copy'),{type:'attachment',timestamp:time,attachment:{type:'mcp_instructions_delta',addedNames:['Claude Docs','Drawing','computer-use','plugin:platform:docs',ID,OTHER],addedBlocks:['SECRET','SECRET','SECRET','SECRET','## '+ID+'\nThis connector is named "Context7". SECRET','## '+OTHER+' SECRET']}},use('6','mcp__'+ID+'__ask',{q:'SECRET'})));
    await put('.codex/sessions/2026/s.jsonl',jsonl({type:'session_meta',timestamp:time,payload:{cwd:game}},{type:'event_msg',timestamp:time,payload:{type:'item_completed',item:{type:'McpToolCall',server:'repl',arguments:'SECRET'}}},
      {type:'response_item',timestamp:time,payload:{type:'function_call',arguments:'cat .agents/skills/run-tests/SKILL.md SECRET'}},{type:'turn_context',payload:{cwd:'C:\\Codex\\2026-12-23\\some-long-chat'}},{type:'event_msg',timestamp:time,payload:{type:'item_completed',item:{type:'McpToolCall',server:'repl'}}}));
    const box=await readToolbox([{name:'Game',path:game}],{home,now});
    const item=(kind,app,name)=>box.items.find(i=>i.kind===kind&&i.app===app&&i.name===name),uses=(name,place)=>box.uses.filter(u=>u.name===name&&(!place||u.place===place)).map(u=>u.count);
    assert.ok(item('plugin','Claude Code','spritecook'));assert.equal(item('skill','Claude Code','draw').plugin,'spritecook');
    assert.equal(item('connector','Claude Code','spritecook').note,'Needs sign-in');assert.ok(item('skill','Claude Code','pdf').everywhere);
    assert.ok(item('connector','Claude Code','Claude Docs'));assert.equal(item('hook','Claude Code','hook.js').note,'1 event');
    assert.deepEqual(item('skill','Codex','run-tests').projects,['Game']);assert.equal(item('skill','Codex','run-tests').everywhere,false);
    assert.deepEqual(uses('draw','Game'),[1]);assert.deepEqual(uses('spritecook','Game'),[1]);assert.deepEqual(uses('repl','Game'),[1]);assert.deepEqual(uses('pdf'),[1]);assert.deepEqual(uses('pdf','Game'),[]);
    assert.equal(box.uses.find(u=>u.name==='run-tests').estimated,true);assert.equal(box.uses.find(u=>u.name==='computer-use').builtin,true);assert.equal(item('connector','Claude Code','computer-use'),undefined);
    assert.match(item('connector','Claude Code','drawing').note,/^Works through your Claude account/);
    assert.deepEqual(uses('Context7','Game'),[1]);assert.ok(item('connector','Claude Code','Context7'));assert.ok(item('connector','Claude Code','Unnamed connector'));
    assert.equal(item('connector','Claude Code','docs').plugin,'platform');assert.deepEqual(uses('repl','Codex chats'),[1]);
    assert.doesNotMatch(JSON.stringify(box),/SECRET|[0-9a-f]{8}-1111/);
  }finally{await rm(home,{recursive:true,force:true});}
});
test('toolbox works with nothing installed',async()=>{
  const home=await mkdtemp(path.join(os.tmpdir(),'forge-toolbox-'));
  try{const box=await readToolbox([],{home});assert.deepEqual([box.items,box.uses],[[],[]]);}finally{await rm(home,{recursive:true,force:true});}
});
