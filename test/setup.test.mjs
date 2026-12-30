import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,rm,utimes,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {agentStates,findProjects,LOOKS,ROOMS,remoteName,terminalArgs} from '../setup.mjs';
test('finding projects groups copies, skips worktrees and never shows a remote token',async()=>{
  const home=await mkdtemp(path.join(os.tmpdir(),'forge-setup-'));
  try{
    const games=path.join(home,'games'),repo=async(name,url,age)=>{const git=path.join(games,name,'.git');await mkdir(git,{recursive:true});await writeFile(path.join(git,'config'),url?'[remote "origin"]\n\turl = '+url+'\n':'');await writeFile(path.join(git,'HEAD'),'x');const t=Date.now()/1000-age;await utimes(path.join(git,'HEAD'),t,t);return path.join(games,name);};
    const main=await repo('game','https://user:SECRET@github.com/me/game.git',10),old=await repo('game-old','git@github.com:Me/Game.git',500),mine=await repo('mine','',5),solo=await repo('solo','',50);
    const deep=await repo('group/more/inner','git@github.com:me/inner.git',900),copy=await repo('inner-test','git@github.com:me/inner.git',1);await mkdir(path.join(games,'dust'));await writeFile(path.join(games,'dust','project.godot'),'');
    for(const v of ['v1','v2']){await mkdir(path.join(home,'Documents',v,'broom'),{recursive:true});await writeFile(path.join(home,'Documents',v,'broom','project.godot'),'');}await repo('_archive/ancient','',1);await mkdir(path.join(games,'tree'));await writeFile(path.join(games,'tree','.git'),'gitdir: elsewhere');await mkdir(path.join(games,'plain'));
    await writeFile(path.join(home,'.claude.json'),JSON.stringify({projects:{[main]:{}}}));
    const found=await findProjects([mine],{home});
    const twins=found.filter(p=>p.name.startsWith('broom'));assert.deepEqual(twins.map(p=>p.name).sort(),['broom (v1)','broom (v2)']);for(const t of twins)found.splice(found.indexOf(t),1);assert.equal(found.pop().name,'ancient');
    assert.deepEqual(found.map(p=>[p.name,p.path,p.remote,p.copies.map(c=>c.path)]),[['dust',path.join(games,'dust'),'',[]],['game',main,'me/game',[old]],['solo',solo,'',[]],['inner',deep,'me/inner',[copy]]]);assert.equal(found[0].git,false);assert.doesNotMatch(JSON.stringify(found),/SECRET/);
    assert.equal(remoteName('url = https://TOKEN@host.example/a/b'),'a/b');
  }finally{await rm(home,{recursive:true,force:true});}
});
test('agent states come from the official status commands and keep no account details',async()=>{
  const calls=[],states=async(claude,codex,env={})=>{const list=await agentStates({env,launch:id=>['claude','codex','copilot',...(env.IN?['gemini']:[])].includes(id)?{command:id,prefix:[]}:null,models:async()=>[{name:'m'}],exec:async(file,args)=>{calls.push([file,...args].join(' '));return file==='claude'?claude:file==='gemini'?{ok:env.IN==='1',out:'SECRET',err:''}:codex;}});assert.doesNotMatch(JSON.stringify(list),/SECRET/);return Object.fromEntries(list.map(a=>[a.id,a.state]));};
  const good={ok:true,out:JSON.stringify({loggedIn:true,authMethod:'claude.ai',apiProvider:'firstParty',subscriptionType:'pro',email:'SECRET'}),err:''};
  assert.deepEqual(await states(good,{ok:true,out:'',err:'Logged in using ChatGPT SECRET'}),{claude:'ready',codex:'ready',gemini:'missing',copilot:'unchecked',ollama:'ready',grok:'missing',goose:'missing',opencode:'missing',qwen:'missing',aider:'missing'});
  assert.deepEqual(calls,['claude auth status','codex login status']);
  let s=await states({ok:false,out:'',err:'x'},{ok:false,out:'',err:'Not logged in'});assert.deepEqual([s.claude,s.codex],['signin','signin']);
  s=await states({ok:true,out:'{"loggedIn":true,"authMethod":"api_key"}',err:''},{ok:true,out:'Logged in using an API key - SECRET',err:''});assert.deepEqual([s.claude,s.codex],['other','other']);
  assert.equal((await states(good,good,{ANTHROPIC_API_KEY:'x'})).claude,'other');
  assert.equal((await states(good,good,{IN:'1'})).gemini,'ready');assert.equal((await states(good,good,{IN:'0'})).gemini,'signin');
  s=await states(good,good,{IN:'1',gemini_api_key:'x',COPILOT_PROVIDER_BASE_URL:'x'});assert.deepEqual([s.gemini,s.copilot],['other','other']);
});
test('Grok Build tells a plan from a key and keeps no account details',async()=>{
  const at=async(out,env={},ok=true)=>{const list=await agentStates({env,launch:id=>id==='grok'?{command:id,prefix:[]}:null,models:async()=>[],exec:async(file,args)=>{assert.deepEqual([file,...args],['grok','models']);return {ok,out,err:''};}});assert.doesNotMatch(JSON.stringify(list),/SECRET/);return list.find(a=>a.id==='grok').state;};
  assert.equal(await at('You are logged in with SECRET.\n'),'ready');assert.equal(await at('You are using XAI_API_KEY.\n'),'other');assert.equal(await at('You are not authenticated.\n'),'signin');assert.equal(await at('',{},false),'signin');assert.equal(await at('You are logged in with SECRET.',{xai_api_key:'x'}),'other');
});
test('terminal steps are fixed commands and refuse unsafe paths',()=>{
  const at=command=>({launch:()=>({command,prefix:[]})});
  assert.deepEqual(terminalArgs('claude','signin',at('C:\\Program Files\\claude.exe')).slice(-3),['C:\\Program Files\\claude.exe','auth','login']);
  assert.deepEqual(terminalArgs('codex','install').slice(-4),['npm.cmd','install','-g','@openai/codex']);assert.ok(terminalArgs('claude','install')[3].includes(' '));
  assert.equal(terminalArgs('claude','signin',at('C:\\a&calc\\claude.exe')),null);assert.deepEqual(terminalArgs('grok','install').slice(-6),['powershell.exe','-NoProfile','-Command','iex','(irm','https://x.ai/cli/unified/install.ps1)']);assert.deepEqual(terminalArgs('grok','signin',at('C:\\g\\grok.exe')).slice(-2),['C:\\g\\grok.exe','login']);assert.equal(terminalArgs('gemini','install'),null);assert.equal(terminalArgs('constructor','signin',at('x')),null);
});
test('every saved look exists in the drawing code',async()=>{
  const code=await readFile(new URL('../public/office.js',import.meta.url),'utf8');globalThis.matchMedia=()=>({matches:true});
  const Office=new Function(code+';return Office;')();assert.deepEqual(Office.styles.map(s=>s.id),[...LOOKS.styles]);assert.deepEqual(Office.skies.map(s=>s.id),[...LOOKS.skies]);
  for(const room of [...ROOMS.shared,...ROOMS.project])assert.ok(Office.labelOf(room),room);assert.equal(Office.labelOf('pr'),'Shipping');
  assert.equal(Office.labelOf('work',{labels:{work:'Forge'}},{labels:{work:'Smithy'}}),'Smithy');assert.equal(Office.labelOf('work',{labels:{work:'Forge'}},{}),'Forge');
});
