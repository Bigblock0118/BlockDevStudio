import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {mkdir,mkdtemp,realpath,rm,writeFile} from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {abilitiesFor,abilityArgs,risky,weigh,withoutGitHub} from '../abilities.mjs';
import {choices,setControl} from '../controls.mjs';

const cwd=path.resolve('/work/copy'),all={commands:'auto',web:'auto',helpers:'auto',addons:'auto'};
test('each agent has the abilities its program supports, and reading tasks never get commands',async()=>{
  const offered=await choices(async()=>[]);for(const id of ['codex','gemini','copilot'])assert.deepEqual(offered[id].able,['commands','web','helpers','addons']);assert.deepEqual(offered.ollama.able,['commands','helpers','addons']);assert.deepEqual(offered.codex.levels.commands,['ask','auto']);assert.deepEqual([offered.codex.first.web,offered.codex.first.commands,offered.copilot.first.commands,offered.gemini.first.commands],['never','auto','ask','ask']);assert.equal(offered.claude.first.commands,'ask');
  assert.deepEqual(abilitiesFor({},'ollama',{edit:true}),{commands:'ask',helpers:'auto',addons:'ask'});assert.equal(abilitiesFor({codex:{able:{commands:'never'}}},'codex',{edit:true}).commands,'auto');assert.equal(abilitiesFor({},'copilot').commands,'never');assert.equal(abilitiesFor({},'claude').commands,'never');assert.equal(abilitiesFor({},'claude',{edit:true}).commands,'ask');
  let set={};for(const what of offered.claude.able)set=setControl(set,'claude',{able:{what,level:'never'}},offered);assert.equal(abilitiesFor(set,'claude',{edit:true}),null);
  assert.equal(setControl(set,'claude',{able:{what:'web',level:'ask'}},offered).claude.able.web,undefined);
  for(const [id,a] of [['codex',{what:'commands',level:'never'}],['copilot',{what:'addons',level:'yes'}],['ollama',{what:'web',level:'auto'}],['claude',{what:'merge',level:'auto'}],['claude',{what:'web',level:'yes'}]])assert.throws(()=>setControl({},id,{able:a},offered),/cannot be given/);
});
test('every step goes through this app, and your own setup loads only with add-ons',()=>{
  const plain=abilityArgs({...all,addons:'never',commands:'never'},true),full=abilityArgs(all,true);
  assert.ok(plain.includes('--safe-mode')&&plain.includes('--strict-mcp-config'));assert.doesNotMatch(plain[plain.indexOf('--tools')+1],/Bash|Skill/);assert.ok(!full.includes('--safe-mode'));
  for(const a of [plain,full]){assert.equal(a[a.indexOf('--permission-mode')+1],'manual');assert.equal(a[a.indexOf('--permission-prompt-tool')+1],'stdio');assert.ok(!a.some(x=>/dangerously|bypass/i.test(x)));assert.equal(a[a.indexOf('--setting-sources')+1],'user');assert.ok(JSON.parse(a[a.indexOf('--settings')+1]).permissions.ask.includes('Bash'));}
});
test('commands that reach outside the copy always ask, whatever was chosen',()=>{
  for(const c of ['npm test','node --check server.mjs','git status','git diff HEAD~1','python tools/build.py','cat src/a.js','npm start','npm run format','git status 2>&1','git diff | Select-Object -First 5','git log | head -n 5','npm test 2>&1 | tail -20','cat "'+path.join(cwd,'my dir','a.txt')+'"','cd '+cwd+' && npm test'])assert.equal(risky(c,cwd),false,c);
  if(process.platform==='win32')assert.equal(risky('cd /'+cwd[0].toLowerCase()+cwd.slice(2).replaceAll('\\','/')+' && npm test',cwd),false);
  for(const c of ['','git push','git -C x commit','git status; git push','git diff --output=x','rm -rf x','cd .. && ls','cat ~/.ssh/id_rsa','cat /etc/passwd','type C:\\Users\\x\\a.txt','curl http://x','npm install x','npx x','echo $HOME','echo %USERPROFILE%','powershell -enc AAAA','C:\\Windows\\System32\\reg.exe add x','echo `gh auth token`','taskkill /im x','start calc.exe','ls; format c:','cd /etc && ls','git diff | sh','git log | head -5; rm x','npm test > /etc/x','cat "/etc/my file"'])assert.equal(risky(c,cwd),true,c);
  const go=(name,input,more)=>weigh(name,input,{able:all,cwd,edit:true,...more});
  assert.ok(go('Bash',{command:'npm test'}).yes);assert.equal(go('Bash',{command:'rm x'}).always,true);for(const c of ['git push','npm test && git -C . push origin main','gh pr merge 3','& "C:\\Program Files\\Git\\cmd\\git.exe" push','"C:\\x y\\gh.exe" pr create','C:\\x\\gh.exe auth token'])assert.match(go('Bash',{command:c}).no,/GitHub/,c);assert.equal(go('Bash',{command:'npm test'},{able:{...all,commands:'ask'}}).what,'run a command');assert.ok(go('Bash',{command:'ls'},{able:{...all,commands:'never'}}).no);
});
test('files outside the copy, unknown tools and connectors are never let through quietly',()=>{
  const go=(name,input,more)=>weigh(name,input,{able:all,cwd,edit:true,...more});
  assert.ok(go('Write',{file_path:path.join(cwd,'a.gd')}).yes);for(const f of ['../x','.git/hooks/pre-commit',path.resolve('/etc/x')])assert.ok(go('Edit',{file_path:f}).no,f);assert.ok(go('Edit',{file_path:'a'},{edit:false}).no);assert.ok(go('Write',{}).no);
  assert.ok(go('Read',{file_path:'a'}).yes);assert.ok(go('Read',{file_path:path.resolve('/notes/a.md')}).what);assert.ok(go('Read',{file_path:path.resolve('/notes/a.md')},{roots:[path.resolve('/notes')]}).yes);
  const saved=(dir,...rest)=>path.join(os.homedir(),'.claude','projects',dir.replace(/[^a-zA-Z0-9]/g,'-'),...rest),id='0b1c2d3e-1111';
  assert.ok(go('Read',{file_path:saved(cwd,id,'tool-results','a.txt')}).yes);
  for(const f of [saved(cwd,id+'.jsonl'),saved(cwd+'2',id,'tool-results','a.txt'),saved(cwd,id,'tool-results')])assert.ok(go('Read',{file_path:f}).what,f);
  assert.ok(go('Read',{file_path:saved(cwd,id,'tool-results','a.txt')},{edit:false}).what);
  assert.ok(go('mcp__github__merge_pull_request',{}).no);assert.ok(go('mcp__github__list_issues',{}).what);assert.ok(go('mcp__notes__merge',{}).what);const env=withoutGitHub({PATH:'p',GH_TOKEN:'x',GITHUB_TOKEN:'x',SSH_AUTH_SOCK:'x'},'/none');assert.ok(!env.GH_TOKEN&&!env.GITHUB_TOKEN&&!env.SSH_AUTH_SOCK);assert.deepEqual([env.PATH,env.GH_CONFIG_DIR,env.GIT_CONFIG_KEY_0,env.GIT_CONFIG_VALUE_0],['p','/none','credential.helper','']);assert.ok(go('CronCreate',{}).no);assert.equal(go('WebFetch',{url:'https://a.b/c'},{able:{...all,web:'ask'}}).again,'WebFetch a.b');
});
test('Claude waits for your yes, a no reaches it, and stopping counts as no',{skip:process.platform==='win32'},async()=>{
  const tmp=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-able-'))),bin=path.join(tmp,'bin'),dir=path.join(tmp,'game');let child;
  try{
    await mkdir(bin);await mkdir(dir);const g=(...a)=>execFileSync('git',['-C',dir,...a],{stdio:'ignore'});g('init','-q','-b','main');g('config','user.name','T');g('config','user.email','t@t.invalid');await writeFile(path.join(dir,'a.gd'),'1\n');g('add','.');g('commit','-qm','one');
    // Stands in for Claude Code. It asks for each command in turn, then answers with what it was told.
    await writeFile(path.join(bin,'claude'),`#!${process.execPath}
const out=o=>console.log(JSON.stringify(o)),a=process.argv.slice(2);
if(a[0]==='auth'){out({loggedIn:true,authMethod:'claude.ai',apiProvider:'firstParty',subscriptionType:'max'});process.exit();}
if(a[0]==='--version'){console.log('2.1.358');process.exit();}
const list=['npm test','npm test','rm -rf build'],said=[];let n=0;const next=()=>n<list.length?out({type:'control_request',request_id:'r'+n,request:{subtype:'can_use_tool',tool_name:'Bash',input:{command:list[n++]}}}):out({type:'result',subtype:'success',is_error:false,result:said.join('|')});
require('readline').createInterface({input:process.stdin}).on('line',l=>{const m=JSON.parse(l);if(m.type==='user'){if(!m.message.content[0].text.includes('run commands'))process.exit(5);}else{const r=m.response.response;said.push(r.behavior+(r.message?':'+r.message:''));}next();}).on('close',()=>process.exit());`,{mode:0o755});
    const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));const url='http://127.0.0.1:'+port;
    child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,FORGE_PORT:String(port),FORGE_DATA_DIR:path.join(tmp,'data'),PATH:bin+path.delimiter+process.env.PATH,ANTHROPIC_API_KEY:undefined,ANTHROPIC_BASE_URL:undefined},stdio:['ignore','pipe','inherit']});await new Promise((r,j)=>{child.stdout.once('data',r);child.once('exit',()=>j(Error('Server stopped')));});
    const {token}=await (await fetch(url+'/api/bootstrap')).json(),call=async(route,b)=>{const r=await fetch(url+route,{method:b?'POST':'GET',headers:{'X-Forge-Token':token,'Content-Type':'application/json'},body:b&&JSON.stringify(b)});return {status:r.status,...await r.json()};};
    const p=await call('/api/projects',{name:'Game',path:dir}),start=async()=>{const t=await call('/api/tasks',{title:'Speed',prompt:'Go',provider:'claude',projectId:p.id,edit:true});await call('/api/tasks/'+t.id+'/run',{confirm:true});return t.id;};
    const until=async fn=>{for(let i=0;i<80;i++){const d=await call('/api/state'),x=fn(d);if(x)return x;await new Promise(r=>setTimeout(r,100));}throw Error('Timed out: '+JSON.stringify((await call('/api/state')).state.tasks.map(t=>[t.status,t.log])));};
    const id=await start(),a=await until(d=>d.asks[0]);assert.deepEqual([a.task,a.what,a.text],[id,'run a command','npm test']);assert.equal((await call('/api/tasks/'+id+'/allow',{ask:a.id,do:'always'})).status,400);assert.equal((await call('/api/tasks/'+id+'/allow',{ask:'other',do:'once'})).status,409);
    assert.equal((await call('/api/tasks/'+id+'/allow',{ask:a.id,do:'task'})).status,200);const b=await until(d=>d.asks[0]);assert.equal(b.text,'rm -rf build','the same command is not asked twice');assert.equal(b.always,true);
    await call('/api/tasks/'+id+'/allow',{ask:b.id,do:'no',note:'Leave that to me'});const t=await until(d=>d.state.tasks.find(t=>t.id===id&&!['queued','running'].includes(t.status)));assert.equal(t.answer,'allow|allow|deny:The person said no. They wrote: Leave that to me',t.log);assert.match(t.log,/You allowed: run a command/);
    const two=await start();await until(d=>d.asks[0]);await call('/api/tasks/'+two+'/cancel',{});await until(d=>d.state.tasks.find(t=>t.id===two&&t.status==='cancelled')&&!d.asks.length);
  }finally{if(child){child.kill();await new Promise(r=>child.once('close',r));}await rm(tmp,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
});
