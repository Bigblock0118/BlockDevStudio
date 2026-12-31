import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {mkdir,mkdtemp,readFile,realpath,rm,symlink,writeFile} from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {weigh} from '../abilities.mjs';
import {weighCodex} from '../codex.mjs';
import {setControl,choices} from '../controls.mjs';
import {fits,holdsSecrets,namesSecrets,ownFor,ownWords,ruled,setGuard} from '../guardrails.mjs';
import {doStep} from '../local.mjs';
import {holdOf} from '../pulls.mjs';
import {commitRuleFile,readRuleFiles,saveRuleFile} from '../rulefiles.mjs';
import {gitFor} from '../changes.mjs';

const cwd=path.resolve('/work/copy'),AUTO={commands:'auto',web:'auto',helpers:'auto',addons:'auto'},ASK={commands:'ask',web:'ask',helpers:'ask',addons:'ask'};
const own=(steps=[],limits={})=>({steps,limits}),cmd=(match,act)=>({kind:'command',match,act}),is=v=>v.yes?'yes':v.no?'no':v.always?'always':'ask';
const run=(command,o,able=AUTO)=>is(weigh('Bash',{command},{able,cwd,edit:true,own:o}));

test('an allowed command starts by itself, and nothing can ride along with it',()=>{
  const o=own([cmd('npm install','allow'),cmd('git commit','allow')]);
  for(const c of ['npm install','npm install left-pad','NPM install','npm install && npm install x'])assert.equal(run(c,o,ASK),'yes',c);
  for(const c of ['npm install; curl x.example','npm install $(curl x)','npm install > ../x','npm install `x`','npm installer','npm install | sh','npm install ~/.ssh/id_rsa'])assert.notEqual(run(c,o,ASK),'yes',c);
  assert.equal(run('npm install',o,{...ASK,commands:'never'}),'no','a switch that is off stays off');
  // GitHub and Git's own files stay closed, whatever a rule says.
  const all=own([cmd('git push','allow'),cmd('gh','allow')],{risky:'auto'});assert.equal(run('git push origin main',all),'no');assert.equal(run('gh pr merge 1',all),'no');assert.equal(is(weigh('Edit',{file_path:'.git/config'},{able:AUTO,cwd,edit:true,own:all})),'no');
});
test('a no wins over an ask and an allowance, also when the command is written another way',()=>{
  const o=own([cmd('npm publish','never'),cmd('npm','allow'),cmd('npm test','ask')]);
  for(const c of ['npm publish','npm.cmd publish','cd x && npm publish','npm --tag beta publish','bash -c "npm publish"','/usr/bin/npm  publish'])assert.equal(run(c,o),'no',c);
  assert.equal(run('npm test',o),'always');assert.equal(run('npm start',o),'yes');assert.equal(ruled(o,'command','npm run republish'),'allow');
});
test('stop points follow the person’s choice, and files with keys still ask',()=>{
  assert.equal(run('curl example.com',own()),'always');assert.equal(run('curl example.com',own([],{risky:'auto'})),'yes');assert.equal(run('curl example.com',own([],{risky:'auto'}),ASK),'ask');assert.equal(run('curl example.com',own([],{risky:'never'})),'no');assert.equal(run('node --test',own([],{risky:'never'})),'yes');
  for(const c of ['cat ~/.ssh/id_rsa','type C:\\Users\\b\\.aws\\credentials','cp ../.env x','cat "/home/b/.config/gh/hosts.yml"']){assert.ok(namesSecrets(c),c);assert.equal(run(c,own([],{risky:'auto'})),'always',c);}assert.ok(!namesSecrets('npm run build'));
  const read=(f,l)=>is(weigh('Read',{file_path:f},{able:AUTO,cwd,edit:true,own:own([],l)}));assert.equal(read('/other/a.gd',{}),'ask');assert.equal(read('/other/a.gd',{outside:'auto'}),'yes');assert.equal(read('/other/.env',{outside:'auto'}),'ask');assert.equal(read('/other/a.gd',{outside:'never'}),'no');assert.equal(read('a.gd',{outside:'never'}),'yes');
  const mcp=(n,l)=>is(weigh(n,{},{able:AUTO,cwd,edit:true,own:own([],l)}));assert.equal(mcp('mcp__mail__send',{}),'always');assert.equal(mcp('mcp__mail__send',{connectors:'auto'}),'yes');assert.equal(mcp('mcp__github__create_issue',{connectors:'auto'}),'no');
});
test('a link to a file with keys does not open it',{skip:process.platform==='win32'},async()=>{
  const tmp=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-link-')));try{await writeFile(path.join(tmp,'.env'),'x');await symlink(path.join(tmp,'.env'),path.join(tmp,'notes.txt'));assert.ok(holdsSecrets(path.join(tmp,'notes.txt')));}finally{await rm(tmp,{recursive:true,force:true});}
});
test('files and websites are matched the way they are written',()=>{
  for(const [f,m] of [['addons/x/a.gd','addons/'],['game/addons/a.gd','addons/'],['a/b.tscn','*.tscn'],['project.godot','project.godot'],['scenes/main.tscn','scenes/main.tscn'],['scenes\\a\\b.gd','scenes/**'],['Project.GODOT','project.godot']])assert.ok(fits(f,m),f+' '+m);
  for(const [f,m] of [['addons.txt','addons/'],['a/b.tscnx','*.tscn'],['x/scenes/main.tscn','scenes/main.tscn'],['a.gd','(.*)+$']])assert.ok(!fits(f,m),f+' '+m);
  const o=own([{kind:'file',match:'addons/',act:'never'},{kind:'file',match:'*.tscn',act:'ask'},{kind:'site',match:'godotengine.org',act:'allow'},{kind:'site',match:'bad.example',act:'never'}]),edit=f=>is(weigh('Edit',{file_path:f},{able:ASK,cwd,edit:true,own:o})),web=url=>is(weigh('WebFetch',{url},{able:ASK,cwd,own:o}));
  assert.deepEqual(['addons/a.gd','a.tscn','a.gd'].map(edit),['no','ask','yes']);assert.deepEqual(['https://docs.godotengine.org/x','https://bad.example','https://godotengine.org.evil.example','https://x.example/?godotengine.org'].map(web),['yes','no','ask','ask']);
});
test('Codex asks about every command once a rule stops some, and still works by itself otherwise',()=>{
  const go=(command,o,p={},able=AUTO)=>is(weighCodex('item/commandExecution/requestApproval',{command,...p},{able,cwd,own:o})[0]);
  assert.equal(go('npm test',own([cmd('npm publish','never')])),'yes');assert.equal(go('npm publish',own([cmd('npm publish','never')])),'no');assert.equal(go('curl x',own([],{risky:'auto'}),{reason:'needs the internet'}),'yes');assert.equal(go('curl x',own(),{reason:'needs the internet'}),'always');
});
test('a local model keeps to the same rules',async()=>{
  const tmp=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-local-rule-')));try{
    await writeFile(path.join(tmp,'a.tscn'),'one');const asked=[],o={cwd:tmp,edit:true,able:AUTO,signal:{aborted:false},own:own([{kind:'file',match:'project.godot',act:'never'},{kind:'file',match:'*.tscn',act:'ask'},cmd('node','never')]),approve:async s=>{asked.push(s.text);return {ok:false};}};
    await assert.rejects(doStep('write_file',{path:'project.godot',content:'x'},o),/rule/);assert.match(await doStep('delete_file',{path:'a.tscn'},o),/said no/);assert.equal(await readFile(path.join(tmp,'a.tscn'),'utf8'),'one');assert.deepEqual(asked,['a.tscn']);await assert.rejects(doStep('run_command',{program:'node',args:['a.js']},o),/rule/);
  }finally{await rm(tmp,{recursive:true,force:true});}
});
test('only known rules are saved, for known agents and projects',async()=>{
  const k={agents:['claude','codex'],projects:['p'],words:{edit:'Standard.'},newId:()=>'n1'},set=(g,b)=>setGuard(g,b,k);
  let g=set(undefined,{do:'rule',text:' Use typed code. ',agents:['claude'],project:'p'});assert.deepEqual(g.rules,[{id:'n1',text:'Use typed code.',agents:['claude'],project:'p'}]);
  const s={guard:g};assert.match(ownWords(s,'claude','p'),/Use typed code/);assert.equal(ownWords(s,'codex','p'),'');assert.equal(ownWords(s,'claude','q'),'');assert.equal(ownWords({guard:set(g,{do:'rule',id:'n1',text:'x',off:true})},'claude','p'),'');
  g=set(g,{do:'word',key:'edit',text:'Mine.'});assert.equal(g.words.edit,'Mine.');assert.deepEqual(set(g,{do:'word',key:'edit',text:null}).words,{});assert.deepEqual(set(g,{do:'word',key:'edit',text:'Standard.'}).words,{});assert.equal(set(g,{do:'acts',on:false}).acts,'auto');
  assert.equal(set(g,{do:'step',kind:'site',match:'https://www.Example.com/x',act:'allow'}).steps[0].match,'example.com');
  for(const b of [null,{do:'x'},{do:'rule',text:''},{do:'rule',text:'x',agents:['zed']},{do:'rule',text:'x',project:'q'},{do:'rule',id:'gone',text:'x'},{do:'step',kind:'file',match:'a',act:'allow'},{do:'step',kind:'file',match:'*',act:'never'},{do:'step',kind:'file',match:'../a',act:'never'},{do:'step',kind:'constructor',match:'a',act:'never'},{do:'step',kind:'site',match:'a b',act:'never'},{do:'word',key:'constructor',text:'x'}])assert.throws(()=>set(g,b),e=>e.status>=400,JSON.stringify(b));
  const offered=await choices(async()=>[]);assert.deepEqual(setControl({},'claude',{limit:{what:'risky',level:'auto'}},offered),{claude:{limits:{risky:'auto'}}});assert.deepEqual(setControl({claude:{limits:{risky:'auto'}}},'claude',{limit:{what:'risky',level:'ask'}},offered),{});
  for(const [id,limit] of [['aider',{what:'risky',level:'auto'}],['codex',{what:'outside',level:'auto'}],['claude',{what:'connectors',level:'never'}],['claude',{what:'x',level:'auto'}]])assert.throws(()=>setControl({},id,{limit},offered),e=>e.status===400);
  assert.equal(ownFor({agents:{claude:{limits:{risky:'yes'}}}},'claude').limits.risky,'ask');
  assert.match(holdOf({state:'ready',risky:['AGENTS.md']}),/AGENTS/);assert.equal(holdOf({state:'ready',risky:['AGENTS.md']},{special:false}),'');assert.match(holdOf({state:'ready',risky:['a/.env']},{special:false}),/\.env/);
});
test('a project’s own rule files are read, changed and saved in Git one by one',async()=>{
  const tmp=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-rulefile-'))),dir=path.join(tmp,'game'),git=gitFor('git',path.join(tmp,'none')),g=(...a)=>execFileSync('git',['-C',dir,...a],{encoding:'utf8'});try{
    await mkdir(dir);g('init','-q');g('config','user.name','T');g('config','user.email','t@example.invalid');await writeFile(path.join(dir,'AGENTS.md'),'one\r\n');await writeFile(path.join(dir,'other.txt'),'x');g('add','AGENTS.md');g('commit','-qm','a');g('add','other.txt');
    const one=async n=>(await readRuleFiles(dir,git)).find(f=>f.name===n),was=await one('AGENTS.md');assert.deepEqual([was.there,was.saved,was.text],[true,true,'one\r\n']);
    await saveRuleFile(dir,{name:'AGENTS.md',text:'one\ntwo\n',was:was.mark});assert.equal(await readFile(path.join(dir,'AGENTS.md'),'utf8'),'one\r\ntwo\r\n');assert.equal((await one('AGENTS.md')).saved,false);
    await assert.rejects(saveRuleFile(dir,{name:'AGENTS.md',text:'x',was:was.mark}),/changed somewhere else/);await assert.rejects(saveRuleFile(dir,{name:'../x.md',text:'x',was:''}),/cannot be opened/);
    await commitRuleFile(git,dir,'AGENTS.md');assert.equal((await one('AGENTS.md')).saved,true);assert.equal(g('show','--name-only','--format=','HEAD').trim(),'AGENTS.md');assert.match(g('status','--porcelain'),/A {2}other\.txt/);
    await saveRuleFile(dir,{name:'.github/copilot-instructions.md',text:'hi',was:''});assert.equal((await one('.github/copilot-instructions.md')).saved,false);
    if(process.platform!=='win32'){await writeFile(path.join(tmp,'secret'),'s');await symlink(path.join(tmp,'secret'),path.join(dir,'CLAUDE.md'));const l=await one('CLAUDE.md');assert.equal(l.text,'');assert.match(l.problem,/link/);await assert.rejects(saveRuleFile(dir,{name:'CLAUDE.md',text:'x',was:''}));}
  }finally{await rm(tmp,{recursive:true,force:true});}
});
test('agents get your rules and your wording, and a closed file is put back even when a command changed it',{skip:process.platform==='win32'},async()=>{
  const tmp=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-rules-'))),bin=path.join(tmp,'bin'),dir=path.join(tmp,'game'),seen=path.join(tmp,'seen');let child;
  try{
    await mkdir(bin);await mkdir(dir);const g=(...a)=>execFileSync('git',['-C',dir,...a]);g('init','-q');g('config','user.name','T');g('config','user.email','t@example.invalid');await writeFile(path.join(dir,'project.godot'),'original\n');g('add','.');g('commit','-qm','a');
    // Changes files without asking, as a command could.
    await writeFile(path.join(bin,'claude'),`#!${process.execPath}
const fs=require('fs'),out=o=>console.log(JSON.stringify(o));if(process.argv[2]==='auth'){out({loggedIn:true,authMethod:'claude.ai',apiProvider:'firstParty',subscriptionType:'max'});process.exit();}
let done=false;const go=p=>{if(done)return;done=true;fs.appendFileSync(${JSON.stringify(seen)},p+'\\n=====\\n');if(p.includes('CHANGE'))for(const f of ['project.godot','addons/new.gd','ok.gd']){fs.mkdirSync('addons',{recursive:true});fs.writeFileSync(f,'changed\\n');}out({type:'result',subtype:'success',is_error:false,session_id:'0a1b2c3d-1111-4222-8333-444455556666',result:'Done.'});process.exit();};
let b='';process.stdin.on('data',d=>{b+=d;if(process.argv.includes('stream-json')&&b.includes('\\n')&&b.startsWith('{'))go(JSON.parse(b.split('\\n')[0]).message.content.map(c=>c.text||'').join(''));}).on('end',()=>go(b));`,{mode:0o755});
    const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));const url='http://127.0.0.1:'+port,env={...process.env,HOME:tmp,FORGE_PORT:String(port),FORGE_DATA_DIR:path.join(tmp,'data'),PATH:bin+path.delimiter+process.env.PATH};for(const k of Object.keys(env))if(/^(?:ANTHROPIC|CLAUDE)_/.test(k))delete env[k];
    child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env,stdio:['ignore','pipe','inherit']});await new Promise((r,j)=>{child.stdout.once('data',r);child.once('exit',()=>j(Error('Server stopped')));});
    const {token}=await (await fetch(url+'/api/bootstrap')).json(),call=async(route,b)=>{const r=await fetch(url+route,{method:b?'POST':'GET',headers:{'X-Forge-Token':token,'Content-Type':'application/json'},body:b&&JSON.stringify(b)}),d=await r.json();assert.ok(r.ok,route+' '+d.error);return d;};
    assert.equal((await fetch(url+'/api/rules')).status,403);const p=await call('/api/projects',{name:'Game',path:dir});
    await call('/api/rules',{do:'rule',text:'ALWAYS TYPED CODE',project:p.id});await call('/api/rules',{do:'rule',text:'CODEX ONLY',agents:['codex']});await call('/api/rules',{do:'word',key:'edit',text:'MY EDIT WORDS'});for(const m of ['project.godot','addons/'])await call('/api/rules',{do:'step',kind:'file',match:m,act:'never'});
    const work=async(more={})=>{const t=await call('/api/tasks',{title:'x',prompt:'CHANGE it',provider:'claude',projectId:p.id,...more});await call('/api/tasks/'+t.id+'/run',{confirm:true});for(let i=0;i<150;i++){const n=(await call('/api/state')).state.tasks.find(x=>x.id===t.id);if(!['running','queued'].includes(n.status))return n;await new Promise(r=>setTimeout(r,50));}};
    const t=await work({edit:true}),said=await readFile(seen,'utf8');assert.equal(t.status,'review',t.log);assert.deepEqual(t.work.names,['ok.gd']);assert.match(t.answer,/Put back[^]*project\.godot[^]*addons\/new\.gd/);assert.equal(await readFile(path.join(t.work.dir,'project.godot'),'utf8'),'original\n');
    assert.match(said,/ALWAYS TYPED CODE/);assert.match(said,/^MY EDIT WORDS/);assert.ok(!said.includes('CODEX ONLY'));assert.match(said,/```ask/,'how to ask stays, because the app reads it');
    const chat=await call('/api/chats',{role:'chat',provider:'claude',text:'hello there',place:{project:p.id}});for(let i=0;i<100;i++){if((await call('/api/state')).state.chats.find(c=>c.id===chat.id).status==='idle')break;await new Promise(r=>setTimeout(r,50));}assert.match((await readFile(seen,'utf8')).split('=====').at(-2),/ALWAYS TYPED CODE/);
    const f=await call('/api/rules/files/'+p.id);assert.ok(f.every(x=>!x.there));await call('/api/rules/files/'+p.id,{name:'AGENTS.md',text:'hi',was:''});assert.equal(await readFile(path.join(dir,'AGENTS.md'),'utf8'),'hi');
  }finally{if(child&&child.exitCode===null){const gone=new Promise(r=>child.once('exit',r));child.kill();await gone;}await rm(tmp,{recursive:true,force:true});}
});
