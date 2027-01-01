import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {mkdtemp,rm,writeFile,mkdir,readFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {findCommand,nativeExecutable,findProviderExecutable,providers,resolveCodexLaunch} from '../providers.mjs';
test('provider executable detection',()=>{assert.ok(findCommand(['node']));assert.equal(findCommand(['definitely-not-installed-forge-test']),null);assert.equal(nativeExecutable('example.cmd'),false);assert.equal(nativeExecutable('example.exe'),true);});
test('local server rejects cross-origin requests, queues and executes a mocked read-only Codex task, persists tasks',async t=>{
  const tmp=await mkdtemp(path.join(os.tmpdir(),'forge-test-'));
  const bin=path.join(tmp,'bin'),project=path.join(tmp,'repo');await mkdir(bin);await mkdir(project);
  execFileSync('git',['init','-q',project]);
  // Tests use a mock CLI, never real AI accounts.
  if(process.platform==='win32'){await rm(tmp,{recursive:true,force:true});t.skip('POSIX mock executable; Windows integration is covered by separate adapter tests.');return;}
  const session='0a1b2c3d-1111-4222-8333-444455556666',ask=text=>'Found two ways.\n```ask\n'+JSON.stringify({question:text,options:[{label:'Keep',detail:'Slower'},'Drop']})+'\n```';
  await writeFile(path.join(bin,'codex'),`#!/bin/sh
  if test "$1" = "app-server"; then
    read a; echo '{"id":1,"result":{}}'; read b; read c
    echo '{"id":2,"result":{"accountId":"SENSITIVE_MOCK_ID","rateLimits":{"planType":"plus","primary":{"usedPercent":42,"windowDurationMins":300,"resetsAt":1900000000},"secondary":{"usedPercent":8,"windowDurationMins":10080,"resetsAt":1900000000}}}}'
    cat >/dev/null; exit 0
  fi
  if test "$9" = "resume"; then
    test "$1 $2 $3 $4 $5 $6 $7 $8 \${10} \${11}" = "--ask-for-approval never exec --sandbox read-only --json -c web_search=\\"disabled\\" ${session} -" || exit 7
    grep -q '^Answer: Keep' || exit 6
    printf '%s\\n' '{"type":"item.completed","item":{"type":"agent_message","text":"Codex kept them."}}' '{"type":"turn.completed","usage":{"input_tokens":150,"cached_input_tokens":90,"output_tokens":12}}'; exit 0
  fi
  test "$1" = "--ask-for-approval" && test "$2" = "never" && test "$3" = "exec" && test "$4" = "--sandbox" && test "$5" = "read-only" && test "$6" = "--json" && test "$7 $8 $9" = "-c web_search=\\"disabled\\" -" || exit 8
  if grep -q ASK_ME; then
    printf '%s\\n' '{"type":"thread.started","thread_id":"${session}"}' '${JSON.stringify({type:'item.completed',item:{type:'agent_message',text:ask('Codex: keep old saves?')}})}' '{"type":"turn.completed","usage":{"input_tokens":100,"cached_input_tokens":40,"output_tokens":7}}'; exit 0
  fi
  printf '%s\\n' '{"type":"item.completed","item":{"type":"error","message":"Mock notice"}}'
  printf '%s\\n' '{"type":"item.completed","item":{"type":"agent_message","text":"Mock audit completed."}}'
  printf '%s\\n' '{"type":"turn.completed","usage":{"input_tokens":100,"cached_input_tokens":40,"output_tokens":7}}'
  `,{mode:0o755});
  const claudeArgs=JSON.stringify(['--safe-mode','--print','--input-format','text','--output-format','stream-json','--verbose','--permission-mode','plan','--tools','Read,Glob,Grep','--disallowedTools','mcp__*','--strict-mcp-config','--no-chrome']);
  await writeFile(path.join(bin,'claude'),`#!${process.execPath}
const args=process.argv.slice(2);
if(JSON.stringify(args)===JSON.stringify(['auth','status'])){
  console.log(JSON.stringify({loggedIn:true,authMethod:'claude.ai',apiProvider:'firstParty',subscriptionType:'pro',email:'SENSITIVE_MOCK_IDENTITY'}));
}else if(JSON.stringify(args)===${JSON.stringify(claudeArgs)}){
  let prompt='';process.stdin.on('data',x=>prompt+=x);process.stdin.on('end',()=>{
    if(!prompt.includes('Review repository'))process.exit(8);
    if(prompt.includes('ASK_ME')){console.log(JSON.stringify({type:'result',subtype:'success',is_error:false,session_id:'${session}',result:${JSON.stringify(ask('Claude: keep old saves?'))}}));return;}
    console.error('SENSITIVE_MOCK_STDERR');
    console.log(JSON.stringify({type:'assistant',message:{content:[{type:'tool_use',name:'Read',input:{file_path:process.cwd()+'/src/player.gd'}}]}}));
    console.log(JSON.stringify({type:'rate_limit_event',rate_limit_info:{status:'allowed',utilization:0.31,rateLimitType:'five_hour',resetsAt:1900000000}}));
    setTimeout(()=>{
      console.log(JSON.stringify({type:'assistant',message:{content:[{type:'tool_use',id:'sub1',name:'Agent',input:{description:'Check saves'}}]}}));
      console.log(JSON.stringify({type:'assistant',parent_tool_use_id:'sub1',message:{content:[{type:'tool_use',id:'x',name:'Read',input:{file_path:process.cwd()+'/save.gd'}}]}}));
    },300);
    setTimeout(()=>console.log(JSON.stringify({type:'user',message:{content:[{type:'tool_result',tool_use_id:'sub1'}]}})),600);
    setTimeout(()=>{
    console.log(JSON.stringify({type:'result',subtype:'success',is_error:false,result:'Mock Claude review completed.',usage:{input_tokens:5,cache_creation_input_tokens:20,cache_read_input_tokens:75,output_tokens:9}}));},900);
  });
}else if(JSON.stringify(args)===${JSON.stringify(JSON.stringify([...JSON.parse(claudeArgs),'--resume',session]))}){
  let prompt='';process.stdin.on('data',x=>prompt+=x);process.stdin.on('end',()=>{
    if(!prompt.includes('Answer: My own words'))process.exit(7);
    console.log(JSON.stringify({type:'result',subtype:'success',is_error:false,session_id:'${session}',result:'Claude used your words.'}));});
}else process.exit(9);
`,{mode:0o755});
  const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));
  const url='http://127.0.0.1:'+port;
  const env={...process.env,FORGE_PORT:String(port),FORGE_DATA_DIR:path.join(tmp,'data'),PATH:bin+path.delimiter+process.env.PATH};
  for(const k of Object.keys(env))if(/^(ANTHROPIC_API_KEY|ANTHROPIC_AUTH_TOKEN|ANTHROPIC_BASE_URL|CLAUDE_CODE_OAUTH_TOKEN|CLAUDE_CODE_USE_BEDROCK|CLAUDE_CODE_USE_VERTEX|CLAUDE_CODE_USE_FOUNDRY)$/i.test(k))delete env[k];
  let child;
  async function launch(){
    child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env,stdio:['ignore','pipe','pipe']});
    await new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(Error('Server startup timeout')),5000);child.stdout.once('data',()=>{clearTimeout(timeout);resolve();});child.once('error',reject);child.once('exit',code=>reject(Error('Server exited '+code)));});
  }
  async function stop(){if(child&&child.exitCode===null){child.kill();await new Promise(r=>child.once('close',r));}}
  try{
    await launch();
    const first=await fetch(url+'/api/bootstrap');assert.equal(first.status,200);let {token}=await first.json();
    async function request(route,method='GET',data,headers={}){return fetch(url+route,{method,headers:{'X-Forge-Token':token,...(data?{'Content-Type':'application/json'}:{}),...headers},body:data?JSON.stringify(data):undefined});}
    assert.equal((await fetch(url+'/api/state')).status,403);
    assert.equal((await request('/api/state','GET',undefined,{Origin:'https://attacker.example'})).status,403);
    assert.equal((await request('/api/projects','POST',{name:'bad',path:'relative'})).status,400);
    const projectResponse=await request('/api/projects','POST',{name:'Test project',path:project});assert.equal(projectResponse.status,201);const p=await projectResponse.json();
    assert.equal((await request('/api/projects','POST',{name:'duplicate',path:project})).status,409);
    const git=await (await request('/api/project-status?id='+p.id)).json();assert.equal(git.available,true);
    assert.equal((await request('/api/tasks','POST',{title:'Unavailable',prompt:'review',provider:'cursor',projectId:p.id})).status,400);
    const taskResponse=await request('/api/tasks','POST',{title:'Test review',prompt:'Review repository',provider:'codex',projectId:p.id});assert.equal(taskResponse.status,201);const task=await taskResponse.json();
    assert.equal((await request('/api/tasks/'+task.id+'/run','POST',{})).status,400);
    assert.equal((await request('/api/tasks/'+task.id+'/run','POST',{confirm:true})).status,200);
    let result;
    for(let i=0;i<40;i++){await new Promise(r=>setTimeout(r,100));result=await (await request('/api/state')).json();if(result.state.tasks[0].status==='completed')break;}
    assert.equal(result.state.tasks[0].status,'completed');assert.match(result.state.tasks[0].answer,/Mock audit completed/);assert.match(result.state.tasks[0].log,/Codex reported: Mock notice/);assert.deepEqual(result.state.tasks[0].usage,{input:100,cached:40,output:7});
    // With every extra ability off, Claude keeps its fixed read-only flags. test/abilities.test.mjs covers the rest.
    for(const what of ['commands','web','helpers','addons'])assert.equal((await request('/api/controls','POST',{id:'claude',change:{able:{what,level:'never'}}})).status,200);
    const claudeResponse=await request('/api/tasks','POST',{title:'Claude test',prompt:'Review repository',provider:'claude',projectId:p.id});
    assert.equal(claudeResponse.status,201);const claude=await claudeResponse.json();
    assert.equal((await request('/api/tasks/'+claude.id+'/run','POST',{})).status,400);
    assert.equal((await request('/api/tasks/'+claude.id+'/run','POST',{confirm:true})).status,200);
    let seen=null;const crew=[];
    for(let i=0;i<40;i++){await new Promise(r=>setTimeout(r,100));result=await (await request('/api/state')).json();const mine=result.running[claude.id];if(mine?.activity.kind==='read')seen=mine.activity;crew.push(...(mine?.crew||[]));if(result.state.tasks[0].status==='completed')break;}
    assert.equal(result.state.tasks[0].status,'completed');assert.equal(result.state.tasks[0].answer,'Mock Claude review completed.');
    assert.equal(seen?.detail,path.join('src','player.gd'));assert.deepEqual(result.running,{});
    assert.ok(crew.some(c=>c.name==='Check saves'&&c.kind==='read'&&c.detail==='save.gd'&&c.state==='working'));assert.ok(crew.some(c=>c.state==='reporting'));
    const limits=await (await request('/api/limits')).json();
    assert.deepEqual(limits.codex.windows.map(w=>[w.label,w.used]),[['5 hours',42],['7 days',8]]);assert.deepEqual(limits.claude.windows.map(w=>[w.label,w.used]),[['5 hours',31]]);assert.equal(limits.codex.out,false);
    assert.doesNotMatch(JSON.stringify(limits),/SENSITIVE_MOCK|plus/);
    assert.deepEqual(result.state.tasks[0].usage,{input:100,cached:75,output:9});
    for(const page of ['/live','/live.css','/live.js','/office.js'])assert.equal((await fetch(url+page)).status,200);
    assert.doesNotMatch(JSON.stringify(result),/SENSITIVE_MOCK/);
    // Projects can be restyled, renamed and moved, and only known looks are saved.
    const edit=async(what,data)=>(await request('/api/projects/'+p.id+'/'+what,'POST',data)).status;
    assert.equal(await edit('update',{name:'Renamed',style:'cabin',layout:'files-top-flip'}),200);assert.equal(await edit('update',{style:'<b>'}),400);assert.equal(await edit('move',{by:-1}),200);
    assert.equal((await request('/api/look','POST',{sky:'day',office:'castle'})).status,200);assert.equal((await request('/api/look','POST',{sky:'x'})).status,400);
    result=await (await request('/api/state')).json();assert.deepEqual([result.state.projects[0].name,result.state.projects[0].style,result.state.look],['Renamed','cabin',{sky:'day',office:'castle'}]);
    // Rooms are switched off and arranged for the building or one project. Picking a layout replaces a project's own arrangement.
    const rooms=async b=>(await request('/api/rooms','POST',b)).status,mine=[['work','lounge'],['meeting','files']],lookBefore=(await (await request('/api/state')).json()).state.look;
    assert.deepEqual([await rooms({off:['film']}),await rooms({projectId:p.id,rows:mine,off:['meeting']}),await rooms({off:['office']}),await rooms({projectId:'nope',off:[]}),await rooms({projectId:p.id,rows:[['work']]})],[200,200,400,404,400]);
    let kept=(await (await request('/api/state')).json()).state;assert.deepEqual([kept.look.rooms,kept.projects[0].rooms],[{off:['film']},{rows:mine,off:['meeting']}]);
    assert.equal((await request('/api/projects/'+p.id+'/update','POST',{layout:'files-top'})).status,200);assert.equal((await request('/api/projects/'+p.id+'/move','POST',{swap:'nope'})).status,404);kept=(await (await request('/api/state')).json()).state;assert.deepEqual(kept.projects[0].rooms,{off:['meeting']});
    const cols=[[['office'],['work@'+p.id,'files@'+p.id]],[['chat','vault']]];assert.deepEqual([await rooms({cols}),await rooms({cols:[[['office'],['work@nope']]]})],[200,400]);assert.deepEqual((await (await request('/api/state')).json()).state.look.rooms.cols,cols);assert.equal(await rooms({cols:null}),200);
    assert.deepEqual([await rooms({off:[]}),await rooms({projectId:p.id,off:[]})],[200,200]);assert.deepEqual((await (await request('/api/state')).json()).state.look,lookBefore);
    // Room labels: only real rooms, tidied text, and an empty one goes back to the standard name.
    const label=async b=>(await request('/api/labels','POST',b)).status;
    assert.deepEqual([await label({room:'pr',name:'  Loading\n bay '}),await label({room:'work',name:'Forge'}),await label({projectId:p.id,room:'work',name:'W'.repeat(60)}),await label({projectId:p.id,room:'files',name:'Attic'}),await label({projectId:p.id,room:'files',name:' '})],[200,200,200,200,200]);
    assert.equal(await label({room:'chat',name:'C'.repeat(23)+'🚀'}),200);assert.equal((await (await request('/api/state')).json()).state.look.labels.chat,'C'.repeat(23));assert.equal(await label({room:'chat',name:''}),200);
    assert.deepEqual([await label({room:'__proto__',name:'x'}),await label({room:'pr',name:4}),await label({projectId:p.id,room:'pr',name:'x'}),await label({projectId:'nope',room:'work',name:'x'})],[400,400,400,404]);
    result=await (await request('/api/state')).json();assert.deepEqual([result.state.look.labels,result.state.projects[0].labels],[{pr:'Loading bay',work:'Forge'},{work:'W'.repeat(24)}]);
    const icon=await fetch(url+'/favicon.ico');assert.equal(icon.status,200);assert.equal(icon.headers.get('content-type'),'image/png');
    // Settings are checked, saved, and put into every page so it opens in the chosen colors.
    assert.doesNotMatch(await (await fetch(url+'/vault')).text(),/data-theme/);assert.equal((await request('/api/settings','POST',{theme:'dark',notify:false})).status,200);
    for(const page of ['/','/live','/chats','/vault','/builds','/toolbox','/settings','/setup']){const html=await (await fetch(url+page)).text();assert.match(html,/<html lang="en" data-theme="dark">/);assert.match(html,/theme\.css/);}
    assert.equal((await request('/api/settings','POST',{theme:'"><script>'})).status,400);assert.equal((await request('/api/settings','POST',{next:'yes'})).status,400);const prefs=await (await request('/api/settings')).json();assert.deepEqual([prefs.theme,prefs.notify,prefs.next,prefs.desktop],['dark',false,true,false]);await request('/api/settings','POST',{theme:'system'});
    assert.equal((await request('/api/projects/pick','POST',{})).status,501);assert.equal((await request('/api/agents/claude/install','POST',{})).status,400);
    // Both agents ask, wait, and carry on with the answer. An answer given while another agent works is queued.
    const make=async(provider,prompt)=>{const t=await (await request('/api/tasks','POST',{title:provider,prompt,provider,projectId:p.id})).json();assert.equal((await request('/api/tasks/'+t.id+'/run','POST',{confirm:true})).status,200);return t.id;};
    const until=async(id,...want)=>{let t;for(let i=0;i<60;i++){t=(await (await request('/api/state')).json()).state.tasks.find(t=>t.id===id);if(want.includes(t.status))return t;await new Promise(r=>setTimeout(r,100));}assert.fail('Task stayed '+t.status+': '+t.log);};
    const codexAsk=await make('codex','ASK_ME'),asked=await until(codexAsk,'waiting','completed','failed');
    assert.equal(asked.status,'waiting',asked.log);assert.equal(asked.ask.question,'Codex: keep old saves?');assert.deepEqual(asked.ask.options,[{label:'Keep',detail:'Slower'},{label:'Drop',detail:''}]);assert.equal(asked.ask.context,'Found two ways.');
    const claudeAsk=await make('claude','Review repository ASK_ME');await until(claudeAsk,'waiting');
    assert.equal((await request('/api/tasks/'+codexAsk+'/answer','POST',{text:' '})).status,400);
    await stop();await launch();({token}=await (await fetch(url+'/api/bootstrap')).json());await until(codexAsk,'waiting'); // Questions survive a restart.
    assert.equal((await request('/api/settings','POST',{together:1})).status,200); // The line is tested with one place. test/together.test.mjs covers several.
    const busy=await make('claude','Review repository');
    assert.equal((await request('/api/tasks/'+codexAsk+'/answer','POST',{text:'Keep'})).status,200);await until(codexAsk,'answered');
    assert.equal((await request('/api/tasks/'+codexAsk+'/answer','POST',{text:'Drop'})).status,409);
    const done=await until(codexAsk,'completed','failed');assert.equal(done.status,'completed',done.log);assert.equal(done.answer,'Codex kept them.');assert.deepEqual(done.usage,{input:150,cached:90,output:12});assert.equal(done.ask,undefined);assert.equal(done.talk[0].answer,'Keep');await until(busy,'completed');
    assert.equal((await request('/api/tasks/'+claudeAsk+'/answer','POST',{text:'My own words'})).status,200);assert.equal((await until(claudeAsk,'completed','failed')).answer,'Claude used your words.');
    // Tasks started while an agent is busy run in turn. Taking one out of line, or a restart, keeps it saved but not started.
    const one=await make('claude','Review repository'),two=await make('codex','next'),three=await make('codex','not now');assert.ok((await until(two,'queued')).go);
    assert.equal((await request('/api/tasks/'+three+'/cancel','POST',{})).status,200);assert.equal((await until(three,'queued')).go,undefined);await until(one,'completed');assert.equal((await until(two,'completed','failed')).status,'completed');await until(three,'queued');
    const hold=await make('claude','Review repository');await make('codex','after restart');await stop();await launch();({token}=await (await fetch(url+'/api/bootstrap')).json());await until(hold,'interrupted');
    const left=(await (await request('/api/state')).json()).state.tasks.filter(t=>t.status==='queued');assert.equal(left.length,2);assert.ok(left.every(t=>!t.go));for(const t of left)await request('/api/tasks/'+t.id+'/delete','POST',{});await request('/api/tasks/'+hold+'/delete','POST',{});
    // A failed task can be tried again or dismissed.
    const broken=await make('claude','Unexpected');await until(broken,'failed');assert.equal((await request('/api/tasks/'+broken+'/retry','POST',{})).status,400);
    assert.equal((await request('/api/tasks/'+broken+'/retry','POST',{confirm:true})).status,200);await until(broken,'failed');assert.equal((await request('/api/tasks/'+broken+'/dismiss','POST',{})).status,200);
    assert.equal((await request('/api/tasks/'+broken+'/answer','POST',{text:'x'})).status,409);assert.equal((await request('/api/tasks/'+broken+'/delete','POST',{})).status,200);
    await stop();await launch();
    ({token}=await (await fetch(url+'/api/bootstrap')).json());result=await (await request('/api/state')).json();assert.equal(result.state.tasks[0].status,'completed');
    await request('/api/tasks','POST',{title:'open',prompt:'x',provider:'codex',projectId:p.id});assert.equal((await request('/api/projects/'+p.id+'/remove','POST',{})).status,409);
    result=await (await request('/api/state')).json();await request('/api/tasks/'+result.state.tasks[0].id+'/delete','POST',{});
    assert.equal((await request('/api/projects/'+p.id+'/remove','POST',{})).status,200);assert.deepEqual((await (await request('/api/state')).json()).state.projects,[]);
  }finally{await stop();await rm(tmp,{recursive:true,force:true});}
});
test('Ollama discovery and stream completion via mock local endpoint', async t=>{
  const http=await import('node:http');
  const mock=http.createServer(async(req,res)=>{
    res.setHeader('Content-Type','application/json');
    if(req.url==='/api/tags')return res.end(JSON.stringify({models:[{name:'mock:9b',size:123},{name:'mock:cloud',size:0}]}));
    if(req.url==='/api/chat'){let data='';for await(const c of req)data+=c;assert.equal(JSON.parse(data).model,'mock:9b');res.write('{"message":{"content":"Mock "},"done":false}\n');if(data.includes('CUT_OFF'))return res.end();return res.end('{"message":{"content":"local response"},"done":true,"prompt_eval_count":12,"eval_count":3}\n');}
    res.statusCode=404;res.end();
  });
  const bound=await new Promise(resolve=>{mock.once('error',()=>resolve(false));mock.listen(11434,'127.0.0.1',()=>resolve(true));});
  if(!bound){t.skip('Ollama port already in use; real server not called.');return;}
  const tmp=await mkdtemp(path.join(os.tmpdir(),'forge-ollama-'));
  const socket=net.createServer();await new Promise(r=>socket.listen(0,'127.0.0.1',r));const port=socket.address().port;await new Promise(r=>socket.close(r));
  const url='http://127.0.0.1:'+port;
  const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,FORGE_PORT:String(port),FORGE_DATA_DIR:tmp},stdio:['ignore','pipe','pipe']});
  try{
    await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Startup timeout')),5000);child.stdout.once('data',()=>{clearTimeout(timer);resolve();});child.once('error',reject);});
    const {token}=await (await fetch(url+'/api/bootstrap')).json();
    const req=(route,method='GET',body)=>fetch(url+route,{method,headers:{'X-Forge-Token':token,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
    const providers=await (await req('/api/providers')).json();
    assert.deepEqual(providers.find(p=>p.id==='ollama').models.map(m=>m.name),['mock:9b']);
    assert.equal(providers.find(p=>p.id==='ollama').ready,true);
    for(const id of ['codex','claude','gemini','copilot','grok']){
      const provider=providers.find(p=>p.id===id);
      assert.equal(provider.ready,false);
      assert.equal(provider.authentication,'unverified');
    }
    for(const id of ['gemini','copilot','grok']){
      assert.equal((await req('/api/tasks','POST',{title:'Not enabled',prompt:'Review',provider:id})).status,400);
    }
    const task=await (await req('/api/tasks','POST',{title:'Mock Ollama',prompt:'Hello',provider:'ollama',model:'mock:9b'})).json();
    assert.equal((await req('/api/tasks/'+task.id+'/run','POST',{confirm:true})).status,200);
    let result;
    for(let i=0;i<30;i++){await new Promise(r=>setTimeout(r,100));result=await (await req('/api/state')).json();if(result.state.tasks[0].status==='completed')break;}
    assert.equal(result.state.tasks[0].answer,'Mock local response');assert.deepEqual(result.state.tasks[0].usage,{input:12,cached:0,output:3});assert.equal(result.state.tasks[0].status,'completed');
    // A local model in the list of who can lead is ready, and can take over.
    const lead=(await (await req('/api/team')).json()).leads.find(l=>l.agent==='ollama');assert.equal(lead.model,'mock:9b');assert.equal(lead.why,'');
    const led=await (await req('/api/team','POST',{do:'lead',agent:'ollama',model:'mock:9b'})).json();assert.equal(led.team.positions.find(p=>p.id===led.team.supervisor).model,'mock:9b');
    // Half an answer is not a finished task.
    const half=await (await req('/api/tasks','POST',{title:'Half',prompt:'CUT_OFF',provider:'ollama',model:'mock:9b'})).json();await req('/api/tasks/'+half.id+'/run','POST',{confirm:true});let t2;for(let i=0;i<30;i++){await new Promise(r=>setTimeout(r,100));t2=(await (await req('/api/state')).json()).state.tasks[0];if(t2.status!=='running')break;}assert.equal(t2.status,'failed');assert.match(t2.log,/stopped in the middle/);
  }finally{child.kill();await new Promise(r=>child.once('close',r));await new Promise(r=>mock.close(r));await rm(tmp,{recursive:true,force:true});}
});

test('Grok Build is found by its own name, never by the generic agent name',async()=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'forge-provider-'));
  try{
    const ext=process.platform==='win32'?'.exe':'',env={PATH:dir},grok=providers.find(p=>p.id==='grok');assert.ok(!providers.some(p=>p.id==='cursor'));
    await writeFile(path.join(dir,'agent'+ext),'mock',{mode:0o755});assert.equal(findProviderExecutable(grok,env),null);
    await writeFile(path.join(dir,'grok'+ext),'mock',{mode:0o755});assert.equal(findProviderExecutable(grok,env),path.join(dir,'grok'+ext));
  }finally{await rm(dir,{recursive:true,force:true});}
});
async function freePort(){
  const server=net.createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port;await new Promise(r=>server.close(r));return port;
}
test('duplicate startup cannot rewrite the first instance state',async()=>{
  const tmp=await mkdtemp(path.join(os.tmpdir(),'forge-instance-'));
  const port=await freePort();let otherPort=await freePort();while(otherPort===port)otherPort=await freePort();
  const env={...process.env,FORGE_PORT:String(port),FORGE_DATA_DIR:tmp};
  const first=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env,stdio:['ignore','pipe','pipe']});
  try{
    await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Startup timeout')),5000);first.stdout.once('data',()=>{clearTimeout(timer);resolve();});first.once('error',reject);});
    const statePath=path.join(tmp,'state.json'),before=await readFile(statePath,'utf8');
    for(const [target,expected] of [[port,/already in use/],[otherPort,/already locked/]]){
      const duplicate=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...env,FORGE_PORT:String(target)},stdio:['ignore','pipe','pipe']});
      let errors='';duplicate.stderr.setEncoding('utf8');duplicate.stderr.on('data',x=>errors+=x);
      const exit=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>{duplicate.kill();reject(Error('Duplicate process did not exit'));},5000);duplicate.once('error',reject);duplicate.once('close',code=>{clearTimeout(timer);resolve(code);});});
      assert.equal(exit,1);assert.match(errors,expected);assert.equal(await readFile(statePath,'utf8'),before);
    }
  }finally{first.kill();await new Promise(r=>first.once('close',r));await rm(tmp,{recursive:true,force:true});}
});

test('priority provider setup instructions and Copilot discovery',async()=>{
  assert.deepEqual(providers.slice(0,4).map(p=>p.id),['claude','codex','gemini','copilot']);
  for(const p of providers.slice(0,4)){
    assert.ok(p.setup.verify.endsWith('--version'));
    assert.match(p.setup.docs,/^https:\/\//);
  }
  const copilot=providers.find(p=>p.id==='copilot');
  assert.equal(copilot.runnable,true);
  const dir=await mkdtemp(path.join(os.tmpdir(),'forge-copilot-'));
  try{
    const file=path.join(dir,'copilot'+(process.platform==='win32'?'.exe':''));
    await writeFile(file,'mock',{mode:0o755});
    assert.equal(findProviderExecutable(copilot,{PATH:dir}),file);
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('Windows fixed locations work without PATH and prefer standalone Copilot',async()=>{
  const tmp=await mkdtemp(path.join(os.tmpdir(),'forge-win-paths-'));
  try{
    const env={USERPROFILE:path.join(tmp,'profile'),LOCALAPPDATA:path.join(tmp,'local'),PATH:path.join(tmp,'shim')};
    const fixtures={
      claude:path.join(env.USERPROFILE,'.local','bin','claude.exe'),
      gemini:path.join(env.LOCALAPPDATA,'agy','bin','agy.exe'),
      copilot:path.join(env.LOCALAPPDATA,'GitHubCopilotCLI','copilot.exe')
    };
    for(const file of [...Object.values(fixtures),path.join(env.PATH,'copilot.exe')]){
      await mkdir(path.dirname(file),{recursive:true});
      await writeFile(file,'mock',{mode:0o755});
    }
    for(const [id,file] of Object.entries(fixtures)){
      assert.equal(findProviderExecutable(providers.find(p=>p.id===id),env,true),file);
    }
  }finally{await rm(tmp,{recursive:true,force:true});}
});

test('Windows npm Codex resolves only the fixed official JS entrypoint; never the cmd shim',async()=>{
  const tmp=await mkdtemp(path.join(os.tmpdir(),'forge-npm-codex-'));
  try{
    const env={APPDATA:tmp,PATH:''};
    const npm=path.join(tmp,'npm'),pkg=path.join(npm,'node_modules','@openai','codex'),entry=path.join(pkg,'bin','codex.js');
    await mkdir(path.dirname(entry),{recursive:true});
    await writeFile(path.join(npm,'codex.cmd'),'do not execute',{mode:0o755});
    assert.equal(resolveCodexLaunch(env,true),null);
    await writeFile(entry,'console.log(JSON.stringify(process.argv.slice(2)));');
    await writeFile(path.join(pkg,'package.json'),JSON.stringify({name:'@openai/codex',bin:{codex:'bin/codex.js'}}));
    const launch=resolveCodexLaunch(env,true);
    assert.deepEqual(launch,{command:process.execPath,prefix:[entry],kind:'npm'});
    assert.deepEqual(JSON.parse(execFileSync(launch.command,[...launch.prefix,'exec','--sandbox','read-only'],{encoding:'utf8',shell:false})),['exec','--sandbox','read-only']);
    await writeFile(path.join(pkg,'package.json'),JSON.stringify({name:'@openai/codex',bin:{codex:'other.js'}}));
    assert.equal(resolveCodexLaunch(env,true),null);
  }finally{await rm(tmp,{recursive:true,force:true});}
});
