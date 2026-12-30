import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,realpath,rm,symlink,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {copilotLiveArgs,stepsOf} from '../acp.mjs';
import {abilitiesFor,weigh} from '../abilities.mjs';
import {codexConnectors,copilotConnectors,findSkills,projectConnectors,readSkill} from '../addons.mjs';
import {codexAbilityArgs,weighCodex} from '../codex.mjs';
import {runLocal,toolList} from '../local.mjs';

const cwd=path.resolve('/work/copy'),ask={commands:'ask',web:'never',helpers:'never',addons:'ask'},off={...ask,addons:'never'};
const temp=async fn=>{const dir=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-addons-')));try{await fn(dir);}finally{await rm(dir,{recursive:true,force:true});}};
const put=async(dir,f,t)=>{const p=path.join(dir,f);await mkdir(path.dirname(p),{recursive:true});await writeFile(p,typeof t==='string'?t:JSON.stringify(t));};
test('only the names of connectors are taken from Codex and Copilot, and odd names are left out',async()=>{
  const calls=[],codex=await codexConnectors({command:'codex',prefix:['x']},async(...a)=>{calls.push(a);return JSON.stringify([{name:'notes',enabled:true,transport:{env:{KEY:'secret'}}},{name:'off',enabled:false},{name:'a.b="x"',enabled:true}]);});
  assert.deepEqual(codex,['notes']);assert.deepEqual(calls,[['codex',['x','mcp','list','--json']]]);assert.equal(await codexConnectors({command:'c',prefix:[]},async()=>'no list'),null);
  assert.deepEqual(await copilotConnectors('copilot',async()=>JSON.stringify({mcpServers:{notes:{source:'user'},'computer-use':{source:'builtin'},repo:{source:'workspace'},off:{source:'user',enabled:false}}})),['notes']);assert.equal(await copilotConnectors('c',async()=>''),null);
});
test('Codex keeps its add-ons out when they are off, and asks about each connector step when it should',()=>{
  const none=codexAbilityArgs(off,['notes']);for(const s of ['features.plugins=false','features.apps=false','skills.include_instructions=false','mcp_servers.notes.enabled=false'])assert.equal(none[none.indexOf(s)-1],'-c',s);
  assert.ok(codexAbilityArgs(ask,['notes']).includes('mcp_servers.notes.default_tools_approval_mode="prompt"'));assert.ok(!codexAbilityArgs({...ask,addons:'auto'},['notes']).some(a=>/mcp_servers/.test(a)));
  // With everything off it is still told so, because it would load its add-ons by itself.
  assert.deepEqual(abilitiesFor({codex:{able:{web:'never',helpers:'never',addons:'never'}}},'codex'),{commands:'never',web:'never',helpers:'never',addons:'never'});
  const step=(able,message='Allow paint?')=>weighCodex('mcpServer/elicitation/request',{serverName:'notes',mode:'form',message,_meta:{codex_approval_kind:'mcp_tool_call'}},{able,cwd,edit:false})[0];
  assert.match(step(off).no,/switched off/);assert.equal(step(ask).always,true);assert.notEqual(step(ask).again,step(ask,'Allow erase?').again);
  // A task that only reads changes nothing, whatever Codex asks.
  const only={able:{...ask,commands:'never'},cwd,edit:false};assert.ok(weighCodex('item/fileChange/requestApproval',{},{...only,changes:[{path:path.join(cwd,'a')}]})[0].no);assert.ok(weighCodex('item/commandExecution/requestApproval',{command:'touch a',reason:'x',cwd},only)[0].no);
});
test('Copilot gets the person’s connectors only, and a command cannot pass as one',()=>{
  const args=copilotLiveArgs(ask,true,null,{connectors:['notes','twin'],keepOut:['repo','twin']});for(const a of ['--available-tools=skill','--available-tools=notes','--disable-mcp-server=repo','--disable-mcp-server=twin','--disable-builtin-mcps'])assert.ok(args.includes(a),a);assert.ok(!args.includes('--available-tools=twin'));
  const none=copilotLiveArgs(off,true,null,{connectors:['notes']});assert.ok(!none.includes('--available-tools=skill')&&none.includes('--disable-mcp-server=notes'));
  const from={id:'copilot',connectors:['notes','notes-big'],first:'notes-big-add'};assert.deepEqual(stepsOf({kind:'other',title:'add',rawInput:{a:1}},from),[['mcp__notes-big__add',{a:1}]]);
  assert.equal(stepsOf({kind:'execute',title:'x',rawInput:{command:'rm x'}},from)[0][0],'Bash');assert.deepEqual(stepsOf({kind:'other',title:'x',rawInput:{}},{...from,first:'else-add'}),[]);assert.equal(stepsOf({kind:'other',rawInput:{skill:'barrel'}},{...from,first:'Using skill: barrel'})[0][0],'Skill');
});
test('Gemini’s add-on steps are shown in its own words, never let through by themselves',()=>{
  const [step]=stepsOf({kind:'other',toolCallId:'t1',title:'notes/add',rawInput:{a:1}},{id:'gemini'}),go=(able,s=step)=>weigh(...s,{able,cwd,edit:true});assert.equal(step[0],'AddOn');
  const v=go({...ask,addons:'auto'});assert.match(v.what,/notes\/add/);assert.equal(v.always,true);assert.equal(v.again,null);assert.ok(go(off).no);assert.match(go(ask,['AddOn',{title:'github/create_issue',input:{}}]).no,/GitHub/);
  assert.deepEqual(stepsOf({kind:'other',toolCallId:'interaction_1',title:'Which one?'},{id:'gemini'}),[]);assert.deepEqual(stepsOf({kind:'other',title:''},{id:'gemini'}),[]);
});
test('connectors a project brings are found by name',()=>temp(async dir=>{
  await put(dir,'.mcp.json',{mcpServers:{one:{}}});await put(dir,'game/.vscode/mcp.json',{servers:{two:{}}});await put(dir,'other/.mcp.json',{mcpServers:{three:{}}});assert.deepEqual(await projectConnectors(dir,path.join(dir,'game')),['one','two']);
}));
test('a local model finds your skills, asks before one, and reads nothing outside it',()=>temp(async dir=>{
  await put(dir,'.claude/skills/barrel/SKILL.md','---\nname: barrel-maker\ndescription: >-\n  How we make\n  barrels\n---\nUse oak.');await put(dir,'.claude/skills/barrel/sizes.md','Big');await put(dir,'.claude/skills/hidden/SKILL.md','---\ndisable-model-invocation: true\n---\nx');await put(dir,'.claude/secret.txt','KEY');
  const plug=path.join(dir,'plug');await put(plug,'skills/paint/SKILL.md','Paint');await put(dir,'.claude/plugins/installed_plugins.json',{plugins:{'art@m':[{installPath:plug}],'gone@m':[{installPath:path.join(dir,'none')}]}});
  const skills=await findSkills({home:dir});assert.deepEqual(skills.map(s=>[s.name,s.about]),[['barrel-maker','How we make barrels'],['paint','']]);
  await put(dir,'.claude/settings.json',{enabledPlugins:{'art@m':false}});assert.deepEqual((await findSkills({home:dir})).map(s=>s.name),['barrel-maker']);
  assert.match(await readSkill(skills[0]),/Use oak[\s\S]*sizes\.md/);assert.equal(await readSkill(skills[0],'sizes.md'),'Big');await assert.rejects(readSkill(skills[0],'../../secret.txt'));await assert.rejects(readSkill(skills[0],path.join(dir,'.claude/secret.txt')));
  if(process.platform!=='win32'){await symlink(path.join(dir,'.claude/secret.txt'),path.join(dir,'.claude/skills/barrel/l.md'));await assert.rejects(readSkill(skills[0],'l.md'));}
  assert.ok(!toolList(false,false).some(t=>t.function.name==='use_skill'));
  const say=o=>new Response(JSON.stringify({message:o,done:true})+'\n'),use=args=>say({content:'',tool_calls:[{function:{name:'use_skill',arguments:args}}]}),asks=[],go=async(ok,able=ask)=>{const script=[use({name:'barrel-maker'}),use({name:'barrel-maker',file:'sizes.md'}),say({content:'Done.'})],messages=[{role:'user',content:'x'}];await runLocal({model:'m',messages,cwd:dir,skills,able,approve:async s=>{asks.push(s.text);return {ok};},signal:new AbortController().signal},{fetch:async()=>script.shift()});return messages.filter(m=>m.role==='tool').map(m=>m.content);};
  const yes=await go(true);assert.match(yes[0],/Use oak/);assert.equal(yes[1],'Big');assert.equal(asks.length,1,'one yes covers the whole skill');assert.match((await go(false))[0],/said no/);asks.length=0;await go(true,{...ask,addons:'auto'});assert.equal(asks.length,0);
}));
