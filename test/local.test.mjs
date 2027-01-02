import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {mkdir,mkdtemp,readFile,realpath,rm,stat,symlink,writeFile} from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {doStep,findProgram,fit,keeper,putBack,runLocal,toolList} from '../local.mjs';
import {abilitiesFor} from '../abilities.mjs';
import {canPost,choices,setControl} from '../controls.mjs';

const signal=new AbortController().signal,temp=()=>mkdtemp(path.join(os.tmpdir(),'local-'));
const lines=(...events)=>new Response(events.map(e=>JSON.stringify(e)+'\n').join('')),asks=(...calls)=>lines({message:{tool_calls:calls.map(([name,args])=>({function:{name,arguments:args}}))},done:false},{message:{content:''},done:true,prompt_eval_count:5,eval_count:2}),says=t=>lines({message:{content:t},done:true,prompt_eval_count:5,eval_count:2});

test('a local model reads, searches and changes files only inside the project',async()=>{
  const top=await temp(),cwd=path.join(top,'game');await mkdir(path.join(cwd,'.git'),{recursive:true});
  try{
    await writeFile(path.join(top,'other.txt'),'outside');await writeFile(path.join(cwd,'player.gd'),'speed = 5\r\njump = 3\r\n');await writeFile(path.join(cwd,'.env'),'KEY=1');await writeFile(path.join(cwd,'.git','config'),'x');
    const o={cwd,edit:true,signal},fails=(n,i,m,extra={})=>assert.rejects(doStep(n,i,{...o,...extra}),m);
    assert.equal(await doStep('list_files',{},o),'player.gd');assert.match(await doStep('read_file',{path:'player.gd'},o),/^1\tspeed = 5\n2\tjump/);assert.equal(await doStep('search',{text:'JUMP'},o),'player.gd:2: jump = 3');
    for(const p of ['../other.txt',path.join(top,'other.txt'),'a/../../other.txt'])await fails('read_file',{path:p},/inside the project/);
    await fails('read_file',{path:'.env'},/keys/);await fails('write_file',{path:'.git/hooks/post-commit',content:'x'},/Git/);await fails('write_file',{path:'.GIT/config',content:'x'},/Git/);
    await fails('write_file',{path:'new.gd',content:'x'},/only reads/,{edit:false});await fails('run_command',{program:'node',args:[]},/switched off/);
    // A small change keeps the file's own line endings, and an unclear one is refused.
    await doStep('replace_text',{path:'player.gd',old:'speed = 5\njump',new:'speed = 9\njump'},o);assert.equal(await readFile(path.join(cwd,'player.gd'),'utf8'),'speed = 9\r\njump = 3\r\n');await fails('replace_text',{path:'player.gd',old:' = ',new:'x'},/more than once/);
    // Line numbers copied from read_file never reach a file that has none.
    const was=await readFile(path.join(cwd,'player.gd'),'utf8');await fails('replace_text',{path:'player.gd',old:'speed = 9',new:'1\tspeed = 12\n2\tjump = 3'},/line numbers/);await fails('replace_text',{path:'player.gd',old:'1\tspeed = 9',new:'speed = 12'},/line numbers/);await fails('write_file',{path:'player.gd',content:'1\tspeed = 12\njump = 3'},/line numbers/);assert.equal(await readFile(path.join(cwd,'player.gd'),'utf8'),was);
    await doStep('write_file',{path:'table.tsv',content:'1\tone\n'},o);await doStep('replace_text',{path:'table.tsv',old:'1\tone',new:'2\ttwo'},o);assert.equal(await readFile(path.join(cwd,'table.tsv'),'utf8'),'2\ttwo\n');await rm(path.join(cwd,'table.tsv'));
    if(process.platform!=='win32'){await symlink(top,path.join(cwd,'link'));await fails('read_file',{path:'link/other.txt'},/out of the project/);await fails('write_file',{path:'link/made.txt',content:'x'},/out of the project/);assert.doesNotMatch(await doStep('list_files',{},o),/other/);}
  }finally{await rm(top,{recursive:true,force:true});}
});

test('with every file on the PC open, keys, sign-ins and the app’s own data stay closed, and changes can be put back',async()=>{
  const top=await temp(),cwd=path.join(top,'game'),data=path.join(top,'data'),kept=path.join(top,'kept');for(const d of [cwd,data,path.join(top,'.ssh'),path.join(top,'.codex')])await mkdir(d);
  try{
    const list=[],k=keeper(kept,list),o={cwd,edit:true,all:true,closed:[data],signal,...k},far=path.join(top,'notes.txt'),made=path.join(top,'made.txt'),later=path.join(top,'later.txt');
    await writeFile(far,'one');await writeFile(later,'one');await writeFile(path.join(data,'state.json'),'{}');await writeFile(path.join(top,'.ssh','id_rsa'),'x');await writeFile(path.join(top,'.ssh','config'),'x');await writeFile(path.join(top,'.codex','auth.json'),'x');
    assert.match(await doStep('read_file',{path:far},o),/one/);
    for(const p of ['.ssh/id_rsa','.ssh/config','.codex/auth.json','data/state.json'])for(const [n,i] of [['read_file',{}],['write_file',{content:'x'}]])await assert.rejects(doStep(n,{path:path.join(top,p),...i},o),/closed/,p);
    const seen=await doStep('list_files',{folder:top},o);assert.match(seen,/notes\.txt/);assert.doesNotMatch(seen,/auth|id_rsa|state\.json/);
    // The closed folder under its other name, as Windows short names and links give it.
    const other=path.join(top,'other');await symlink(data,other,'junction');const by={...o,closed:[other]};await assert.rejects(doStep('read_file',{path:path.join(data,'state.json')},by),/closed/);assert.doesNotMatch(await doStep('list_files',{folder:top},by),/state\.json/);
    await doStep('write_file',{path:far,content:'two'},o);await doStep('write_file',{path:far,content:'three'},o);await doStep('write_file',{path:made,content:'new'},o);await doStep('delete_file',{path:later},o);
    assert.equal(list.length,3);const lost=path.join(top,'lost.txt');await writeFile(lost,'a');await doStep('write_file',{path:lost,content:'b'},o);await writeFile(lost,'by the person');
    const r=await putBack(kept,list);assert.equal(r.done.length,3);assert.deepEqual(r.left,[await realpath(lost)]);assert.equal(await readFile(far,'utf8'),'one');assert.equal(await readFile(later,'utf8'),'one');await assert.rejects(stat(made));assert.equal(await readFile(lost,'utf8'),'by the person');
  }finally{await rm(top,{recursive:true,force:true});}
});

test('commands are a fixed list, never a shell, and wait for the person',async()=>{
  const cwd=await temp();
  try{
    const asked=[],say=ok=>async s=>{asked.push(s);return {ok};},o={cwd,edit:true,able:{commands:'ask'},signal,find:n=>n[0]==='node'?process.execPath:n[0]==='git'?'/x/git':null},go=(program,args,extra={})=>doStep('run_command',{program,args},{...o,...extra});
    await writeFile(path.join(cwd,'a.js'),'console.log(process.argv[2],!!process.env.MY_TOKEN,!!process.env.GH_TOKEN)');
    assert.match(await go('node',['a.js','$(whoami) && x'],{approve:say(true),env:{...process.env,MY_TOKEN:'1',GH_TOKEN:'1'}}),/code 0[^]*\$\(whoami\) && x false false/);assert.match(await go('node',['a.js'],{approve:say(false)}),/said no/);assert.equal(asked.length,2);
    // By itself: ordinary ones go, code written into the command still waits.
    assert.match(await go('node',['a.js','hi'],{able:{commands:'auto'},approve:say(false)}),/hi/);assert.match(await go('node',['-e','1'],{able:{commands:'auto'},approve:say(false)}),/said no/);assert.equal(asked.at(-1).always,true);
    for(const p of ['powershell','cmd','bash','gh','curl'])await assert.rejects(go(p,[],{approve:say(true)}),/Only these programs/);
    for(const a of [['push'],['commit','-m','x'],['config','x','y'],['-c','core.pager=x','log']])await assert.rejects(go('git',a,{approve:say(true)}),/only be used to look/);
    assert.equal(findProgram('npm',{find:()=>'C:\\n\\npm.cmd',win:true}).first[0],'C:\\n\\node_modules\\npm\\bin\\npm-cli.js');assert.equal(findProgram('python',{find:()=>'C:\\p.bat',win:true}),null);
  }finally{await rm(cwd,{recursive:true,force:true});}
});

test('the conversation goes on until the model answers, and a stuck model is told',async()=>{
  const cwd=await temp();
  try{
    await writeFile(path.join(cwd,'a.txt'),'hello');const sent=[],script=[asks(['read_file',{path:'a.txt'}]),asks(['read_file',{path:'nope'}]),asks(['make_tea',{}]),asks(['make_tea',{}]),asks(['make_tea',{}]),says('It says hello.')],use=[];
    const messages=[{role:'user',content:'What is in a.txt?'}],answer=await runLocal({model:'m',messages,cwd,signal,usage:u=>use.push(u)},{fetch:async(u,o)=>{sent.push(JSON.parse(o.body));return script.shift();}});
    assert.equal(answer,'It says hello.');assert.deepEqual(use,[{input:30,cached:0,output:12}]);assert.deepEqual(sent[0].tools.map(t=>t.function.name),['list_files','read_file','search']);
    const got=sent.at(-1).messages.filter(m=>m.role==='tool').map(m=>m.content);assert.match(got[0],/hello/);assert.match(got[1],/There is no nope/);assert.match(got[2],/no step named/);assert.match(got[4],/exactly this before/);
    // A model that only thinks at the end is asked once more, and finished work is never called failed.
    const run=async(...s)=>{const m=[{role:'user',content:'x'}],a=await runLocal({model:'m',messages:m,cwd,signal},{fetch:async()=>s.shift()});return [a,m];},step=()=>asks(['read_file',{path:'a.txt'}]);
    const [a1,m1]=await run(step(),says(''),says('Done.'));assert.equal(a1,'Done.');assert.match(m1.at(-2).content,/what you did/);assert.match((await run(step(),says(''),says('')))[0],/did not say what it did/);await assert.rejects(run(says(''),says('')),/empty answer/);
    await assert.rejects(runLocal({model:'m',messages:[{role:'user',content:'x'}],signal},{fetch:async()=>new Response('{"message":{"content":"ha"},"done":false}\n')}),/stopped in the middle/);
    assert.deepEqual(toolList(true,true).map(t=>t.function.name).slice(3),['replace_text','write_file','delete_file','run_command']);
    const big=[{role:'system',content:'s'},...Array.from({length:20},()=>({role:'tool',content:'x'.repeat(9000)}))];fit(big,50000);assert.ok(big.reduce((n,m)=>n+m.content.length,0)<=50000);assert.equal(big[0].content,'s');assert.equal(big.at(-1).content.length,9000);
  }finally{await rm(cwd,{recursive:true,force:true});}
});

test('what a model has read stays the same from step to step, so that Ollama need not read it again',async()=>{
  const cwd=await temp();
  try{
    for(let i=0;i<40;i++)await writeFile(path.join(cwd,i+'.txt'),'line of text\n'.repeat(700));
    const sent=[],log=[],use=[];let n=0;const reply=(o,more)=>new Response(JSON.stringify({message:o,done:true,eval_count:5,eval_duration:2e9,...more})+'\n');
    await runLocal({model:'m',messages:[{role:'system',content:'s'},{role:'user',content:'Read them'}],cwd,signal,usage:u=>use.push(u),progress:m=>log.push(m)},{fetch:async(u,o)=>{const b=JSON.parse(o.body);sent.push(b.messages.map(m=>JSON.stringify(m)));const read=Math.round(o.body.length/3);
      return n<40?reply({tool_calls:[{function:{name:'read_file',arguments:{path:n+++'.txt'}}}]},{prompt_eval_count:read,prompt_eval_cached_count:n===5?0:read-100,prompt_eval_duration:n===5?480e9:1e9}):reply({content:'Done.'},{prompt_eval_count:read,prompt_eval_cached_count:read-100,prompt_eval_duration:1e9});}});
    const changed=sent.slice(1).filter((m,i)=>sent[i].some((x,k)=>x!==m[k])).length;assert.ok(changed>0&&changed<=12,'old steps changed '+changed+' times in 40 steps');
    assert.ok(Math.max(...sent.map(m=>m.join('').length/3))<32768,'it always fits what the model holds');
    assert.equal(log.filter(l=>/^Slow step/.test(l)).length,1);assert.match(log.join(''),/Slow step: it read [\d,]+ tokens in 8 min, 0 of them still in memory\./);assert.match(log.at(-2),/^It read [\d,]+ tokens in 8 min 40 s, [\d,]+ of them still in memory, and wrote 205 in 1 min 22 s\.\n$/);assert.ok(use[0].cached>0&&use[0].cached<use[0].input);
    log.length=0;await runLocal({model:'m',messages:[{role:'user',content:'x'}],signal,progress:m=>log.push(m)},{fetch:async()=>reply({content:'Hi.'},{prompt_eval_count:9,prompt_eval_duration:1e9})});assert.match(log[0],/does not say how many were still in memory, version 0\.33\.3/);
  }finally{await rm(cwd,{recursive:true,force:true});}
});

test('settings: only local models can be given every file, and they never post',async()=>{
  const offered=await choices(async()=>[]);assert.deepEqual(setControl({},'ollama',{reach:'pc'},offered).ollama,{reach:'pc'});assert.equal(setControl({ollama:{reach:'pc'}},'ollama',{reach:'project'},offered).ollama?.reach,undefined);
  for(const [id,reach] of [['claude','pc'],['codex','pc'],['ollama','all'],['ollama',true]])assert.throws(()=>setControl({},id,{reach},offered));assert.equal(canPost('ollama','comment'),false);assert.deepEqual(abilitiesFor({},'ollama',{edit:true}),{commands:'ask',helpers:'auto',addons:'ask'});assert.deepEqual(abilitiesFor({},'ollama'),{commands:'never',helpers:'auto',addons:'ask'});
});

test('whole tasks: a copy to look through, or your real files with a way back',async t=>{
  let script=[];const mock=http.createServer(async(req,res)=>{let d='';for await(const c of req)d+=c;res.setHeader('Content-Type','application/json');
    if(req.url==='/api/tags')return res.end('{"models":[{"name":"handy:9b","size":1},{"name":"plain:1b","size":1}]}');if(req.url==='/api/show')return res.end(JSON.stringify({capabilities:JSON.parse(d).model==='handy:9b'?['completion','tools']:['completion']}));
    const r=script.shift();res.end(await r.text());});
  if(!await new Promise(r=>{mock.once('error',()=>r(false));mock.listen(11434,'127.0.0.1',()=>r(true));})){t.skip('Ollama port already in use; real server not called.');return;}
  const tmp=await temp(),game=path.join(tmp,'game'),data=path.join(tmp,'data');await mkdir(game);const git=(...a)=>execFileSync('git',a,{cwd:game,stdio:'pipe'});await writeFile(path.join(game,'a.txt'),'one\n');git('init','-b','main');git('config','user.name','T');git('config','user.email','t@example.com');git('add','.');git('commit','-m','x');
  const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));
  const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,FORGE_PORT:String(port),FORGE_DATA_DIR:data},stdio:['ignore','pipe','pipe']});
  try{
    await new Promise((ok,no)=>{const x=setTimeout(()=>no(Error('Startup timeout')),8000);child.stdout.once('data',()=>{clearTimeout(x);ok();});});
    const url='http://127.0.0.1:'+port,{token}=await (await fetch(url+'/api/bootstrap')).json(),call=async(r,b)=>{const x=await fetch(url+r,{method:b?'POST':'GET',headers:{'X-Forge-Token':token,'Content-Type':'application/json'},...(b?{body:JSON.stringify(b)}:{})});return {status:x.status,body:await x.json()};};
    const p=(await call('/api/projects',{name:'Game',path:game})).body;const task=id=>call('/api/state').then(r=>r.body.state.tasks.find(t=>t.id===id)),done=async id=>{for(let i=0;i<100;i++){const x=await task(id);if(!['queued','running','answered'].includes(x.status))return x;await new Promise(r=>setTimeout(r,60));}throw Error('Too slow');};
    const agents=(await call('/api/task-agents')).body.filter(a=>a.provider==='ollama');assert.deepEqual(agents.map(a=>[a.model,a.tools,a.edit]),[['handy:9b',true,true],['plain:1b',false,false]]);
    const make=async(more={})=>(await call('/api/tasks',{title:'x',prompt:'change it',provider:'ollama',model:'handy:9b',projectId:p.id,edit:true,...more})).body,run=async x=>{const r=await call('/api/tasks/'+x.id+'/run',{confirm:true});assert.equal(r.status,200,JSON.stringify(r.body));return done(x.id);},change=()=>asks(['write_file',{path:'a.txt',content:'two\n'}]);
    script=[change(),says('Changed it.')];let x=await run(await make());assert.equal(x.status,'review',x.log);assert.equal(await readFile(path.join(game,'a.txt'),'utf8'),'one\n');
    // It can be sent back, in the same conversation.
    script=[asks(['read_file',{path:'a.txt'}]),says('Done again.')];assert.equal((await call('/api/tasks/'+x.id+'/changes/more',{text:'Shorter'})).status,200);x=await done(x.id);assert.equal(x.status,'review',x.log);assert.equal(x.answer,'Done again.');await call('/api/tasks/'+x.id+'/changes/discard',{confirm:true});
    // Straight on the real files, once that is chosen.
    assert.equal((await call('/api/controls',{id:'ollama',change:{reach:'pc'}})).status,200);script=[change(),says('Changed it.')];x=await run(await make());assert.equal(x.status,'completed',x.log);assert.equal(await readFile(path.join(game,'a.txt'),'utf8'),'two\n');assert.equal(x.changed.length,1);
    assert.equal((await call('/api/tasks/'+x.id+'/putback',{})).status,400);assert.equal((await call('/api/tasks/'+x.id+'/putback',{confirm:true})).body.done.length,1);assert.equal(await readFile(path.join(game,'a.txt'),'utf8'),'one\n');
    script=[says('Just words.')];x=await run(await make({edit:false,model:'plain:1b'}));assert.equal(x.answer,'Just words.');
    // A task made for the real files does not start once that is switched off, unless it can use a copy.
    const kept=await make();await call('/api/controls',{id:'ollama',change:{reach:'project'}});script=[change(),says('Changed it.')];x=await run(kept);assert.equal(x.status,'review',x.log);assert.equal(await readFile(path.join(game,'a.txt'),'utf8'),'one\n');
  }finally{child.kill();await new Promise(r=>child.once('close',r));await new Promise(r=>mock.close(r));await rm(tmp,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
});
test('a local model can send a helper that only reads, starts fresh, and cannot send its own',async()=>{
  const dir=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-helper-')));
  try{
    await writeFile(path.join(dir,'save.gd'),'func save():\n  pass\n');const asked=[],crew=[],use=(name,args)=>({message:{content:'',tool_calls:[{function:{name,arguments:args}}]}}),say=content=>({message:{content}});
    const go=(replies,o)=>{let i=0;asked.length=crew.length=0;return runLocal({model:'m',messages:[{role:'user',content:'SECRETPLAN'}],cwd:dir,edit:true,able:{helpers:'auto',commands:'auto'},signal:new AbortController().signal,crew:(id,c)=>crew.push(c.state),...o},{fetch:async(u,q)=>{asked.push(JSON.parse(q.body));return {ok:true,body:[new TextEncoder().encode(JSON.stringify({...replies[i++],done:true,prompt_eval_count:1,eval_count:1})+'\n')]};}});};
    const job=use('use_helper',{name:'Find save',job:'Where is save?'});let answer=await go([job,use('write_file',{path:'x.gd',content:'x'}),say('In save.gd'),say('Done')]);
    assert.equal(answer,'Done');assert.ok(asked[0].tools.some(t=>t.function.name==='use_helper'));assert.deepEqual(asked[1].tools.map(t=>t.function.name),['list_files','read_file','search']);assert.doesNotMatch(JSON.stringify(asked[1].messages),/SECRETPLAN/);
    assert.match(asked[2].messages.at(-1).content,/only reads/);assert.match(asked[3].messages.at(-1).content,/Report from the helper[\s\S]*In save\.gd/);assert.deepEqual([crew[0],crew.at(-1)],['working','reporting']);await assert.rejects(readFile(path.join(dir,'x.gd')));
    await go([job,say('Fine')],{able:{helpers:'ask'},approve:async()=>({ok:false})});assert.match(asked[1].messages.at(-1).content,/said no/);
    await go([job,say('Fine')],{able:{helpers:'never'}});assert.ok(!asked[0].tools.some(t=>t.function.name==='use_helper'));assert.match(asked[1].messages.at(-1).content,/no step named/);
  }finally{await rm(dir,{recursive:true,force:true});}
});
