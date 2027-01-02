import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {access,mkdir,mkdtemp,readFile,rm,symlink,writeFile} from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {BIN,tidy,untidy} from '../cleanup.mjs';
import {agentFacts,chatPrompt,facts,localTalk,parseSteps} from '../staff.mjs';
import {CHARACTERS,cleanDesign,setCharacter} from '../setup.mjs';
import {chatArgs,reviewArgs} from '../claude.mjs';
const steps=(...list)=>'Sure.\n```steps\n'+JSON.stringify(list)+'\n```';
const task=(id,status,title='T')=>({id:id.repeat(8)+'-0',status,title,provider:'codex',projectId:'p',createdAt:'2026-01-01T00:00:00Z'});
const state={projects:[{id:'p',name:'Game'}],tasks:[task('a','completed','Old'),task('b','running'),task('c','failed'),task('d','queued')]};
const there=p=>access(p).then(()=>true,()=>false);
const freePort=async()=>{const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const p=s.address().port;await new Promise(r=>s.close(r));return p;};
test('the janitor can only suggest cleanup, and the secretary cannot suggest file changes',()=>{
  let r=parseSteps('janitor',steps({do:'new_task',project:'Game',agent:'codex',title:'x',prompt:'y'},{do:'run_task',task:'dddddddd'},{do:'shell',command:'x'}),state,{path:'/x'});assert.deepEqual([r.text,r.cards,r.dropped],['Sure.',[],3]);
  r=parseSteps('janitor',steps({do:'clear_tasks',tasks:['aaaaaaaa','bbbbbbbb','dddddddd']}),state,null);assert.deepEqual(r.cards[0].tasks,[state.tasks[0].id]);
  const active={...state,tasks:[{...state.tasks[0],status:'completed',work:{state:'added',inTest:true}}]};
  assert.equal(parseSteps('janitor',steps({do:'clear_tasks',tasks:['aaaaaaaa']}),active,null).cards.length,0);
  assert.equal(parseSteps('janitor',steps({do:'bin_files',files:['a.png']}),state,null).cards.length,0);assert.equal(parseSteps('janitor',steps({do:'bin_files',files:['a.png']}),state,{path:'/x'}).cards.length,1);
  r=parseSteps('secretary',steps({do:'bin_files',files:['a']},{do:'retry_task',task:'cccccccc'},{do:'run_task',task:'aaaaaaaa'},{do:'new_task',project:'game',agent:'claude',title:'Go',prompt:'Look'},{do:'new_task',project:'Nope',agent:'claude',title:'Go',prompt:'Look'}),state,null,{agents:[{provider:'claude',model:null,name:'Claude'}]});
  assert.deepEqual(r.cards.map(c=>c.do),['retry_task','new_task']);assert.equal(r.cards[1].projectId,'p');assert.equal(r.dropped,3);
  // A block named json, as small local models write it, counts only with a step of this role in it.
  for(const [as,n] of [['```json',1],['```',1],['```js',0]])assert.equal(parseSteps('secretary',steps({do:'run_task',task:'dddddddd'}).replace('```steps',as),state,null).cards.length,n);
  const other=steps({name:'x'},{do:'shell'}).replace('```steps','```json');assert.deepEqual(parseSteps('secretary',other,state,null),{text:other,cards:[],dropped:0});assert.equal(parseSteps('chat',steps({do:'run_task',task:'dddddddd'}).replace('steps','json'),state,null).cards.length,0);
  assert.deepEqual(parseSteps('chat',steps({do:'run_task',task:'dddddddd'}),state,null).cards,[]);assert.equal(parseSteps('secretary','```steps\nnot json\n```',state,null).cards.length,0);
});
test('the secretary passes work only to agents that may do it, and only the person’s own words can skip the click',()=>{
  const agents=[{provider:'codex',model:null,name:'Codex',edit:true,keepOut:['q']},{provider:'gemini',model:null,name:'Gemini (reads only)',edit:false},{provider:'ollama',model:'qwen3.5:9b',name:'qwen3.5:9b (on this PC)',edit:true,reach:'pc'},{provider:'ollama',model:'gpt-oss:20b',name:'gpt-oss:20b (on this PC)',edit:true,reach:'project'}];
  const s={...state,projects:[...state.projects,{id:'q',name:'Other'}],tasks:[...state.tasks,{...task('e','waiting'),ask:{question:'Red or blue?',at:'T1'}},{...task('f','waiting'),ask:{question:'Hm?',at:'T2',helper:'h'}}]};
  const job=x=>({do:'new_task',project:'Game',agent:'codex',title:'Go',prompt:'Look',asked:true,...x}),read=(said,...list)=>parseSteps('secretary',steps(...list),s,null,{agents,said}).cards;
  assert.deepEqual(read('Tell Codex: look.',job()).map(c=>[c.provider,c.edit,c.told]),[['codex',false,true]]);assert.equal(read('Have someone look',job())[0].told,undefined);assert.equal(read('codex?',job({asked:false}))[0].told,undefined);assert.equal(read('the codexes',job())[0].told,undefined);
  assert.deepEqual(read('x',job({project:'Other'}),job({agent:'gemini',edit:true}),job({agent:'ollama'}),job({agent:'nobody'})),[]);
  const real=read('Tell qwen3.5 to fix it',job({agent:'ollama/qwen3.5:9b',edit:true}))[0];assert.deepEqual([real.model,real.real,real.told],['qwen3.5:9b',true,undefined]);assert.match(real.detail,/real files at once/);
  assert.deepEqual(read('Ask gpt-oss to fix it.',job({agent:'gpt-oss:20b',edit:true})).map(c=>[c.model,c.real,c.told]),[['gpt-oss:20b',undefined,true]]);
  const a=read('Tell codex blue',{do:'answer_task',task:'eeeeeeee',text:'Blue',asked:true},{do:'answer_task',task:'ffffffff',text:'Blue',asked:true},{do:'answer_task',task:'bbbbbbbb',text:'Blue',asked:true});assert.deepEqual(a.map(c=>[c.task,c.text,c.askedAt,c.told]),[[s.tasks[4].id,'Blue','T1',true]]);
  assert.match(agentFacts(agents,s.projects),/- codex \| Codex \| may change files \| kept out of Other\n- gemini[^\n]*only reads\n- ollama\/qwen3\.5:9b/);
});
test('a design is only names, colors and rectangles',async()=>{
  const good={do:'add_style',name:'Moss',walls:['#112233','#445566','#778899'],marks:[{x:1,y:2,w:3,h:4,color:'#ABCDEF',stepX:10,evil:'x'}]};
  const r=parseSteps('designer',steps(good,{...good,walls:['red','#445566','#778899']},{...good,marks:[{color:'url(x)'}]},{do:'add_sky',name:'Storm',bands:['#112233']},{do:'clear_tasks',tasks:['aaaaaaaa']}),state,null);
  assert.deepEqual(r.cards.map(c=>c.label),['Moss','Storm']);assert.equal(r.dropped,3);assert.deepEqual(r.cards[0].design.marks,[{x:1,y:2,w:3,h:4,color:'#abcdef',stepX:10,stepY:0}]);assert.equal(cleanDesign('style',{...good,marks:Array(99).fill({w:9e9,h:-1,color:'#000000',stepX:0})}).marks.length,40);
});
test('prompts carry the role once, then fresh facts, and leave out paths and logs',()=>{
  const s={...state,projects:[{id:'p',name:'Game',path:'/secret/path'}],tasks:[{...state.tasks[0],log:'LOGTEXT',prompt:'PROMPTTEXT',answer:'ANSWERTEXT'}]},known=facts('secretary',s,{codex:{windows:[{label:'5 hours',used:40}]}});
  assert.match(known,/40% used/);assert.doesNotMatch(known,/secret|LOGTEXT|PROMPTTEXT|ANSWERTEXT/);assert.equal(facts('chat',s),'');
  const chat={role:'janitor',session:null,messages:[{from:'you',text:'one'},{from:'agent',text:'two'},{from:'you',text:'three'}]};assert.match(chatPrompt(chat,'',''),/only job is cleaning[\s\S]*Person: one[\s\S]*You: two[\s\S]*says:\nthree/);assert.doesNotMatch(chatPrompt({...chat,session:'x'},'',''),/You: two/);assert.match(chatPrompt({...chat,session:'x'},'',''),/only job is cleaning/);
  assert.equal(chatArgs[chatArgs.indexOf('--tools')+1],'');assert.equal(chatArgs.length,reviewArgs.length);assert.ok(chatArgs.includes('--safe-mode'));
});
test('tidying moves files inside one folder, keeps links working and can be undone',async()=>{
  const home=await mkdtemp(path.join(os.tmpdir(),'forge-tidy-')),root=path.join(home,'v'),put=async(f,t='x')=>{await mkdir(path.dirname(path.join(root,f)),{recursive:true});await writeFile(path.join(root,f),t);};
  try{
    await put('loose.png');await put('old.tmp');await put('art/taken.png');await put('taken.png');await put('art/used.png');await put('named.png');await put('note.md','See ![](art/used.png) and [[named.png]]');await put('.hidden/x.png');await writeFile(path.join(home,'out.png'),'x');
    const no=async(job,why)=>{await assert.rejects(tidy(root,job),why);};
    await no({moves:[{from:'../out.png',to:'art'}]},/Hidden and unusual/);await no({moves:[{from:'loose.png',to:'../..'}]},/Hidden and unusual/);await no({moves:[{from:'loose.png',to:path.join(home,'z')}]},/not a file inside|unusual/);await no({moves:[{from:'.hidden/x.png',to:'art'}]},/Hidden/);await no({bin:['art']},/not a single file/);
    await no({moves:[{from:'taken.png',to:'art'}]},/already exists/);await no({moves:[{from:'art/used.png',to:'pictures'}]},/still links/);await no({bin:['named.png']},/still links/);
    if(process.platform!=='win32'){await symlink(home,path.join(root,'escape'));await no({moves:[{from:'loose.png',to:'escape'}]},/cannot be used/);await no({bin:['escape/out.png']},/outside/);}
    const moves=await tidy(root,{moves:[{from:'loose.png',to:'art/new'},{from:'named.png',to:'art'}],bin:['old.tmp']});assert.ok(await there(path.join(root,'art/new/loose.png'))&&await there(path.join(root,'art/named.png'))&&!await there(path.join(root,'old.tmp')));assert.equal(await readFile(path.join(root,BIN,'.gitignore'),'utf8'),'*\n');
    await untidy(root,moves);assert.ok(await there(path.join(root,'loose.png'))&&await there(path.join(root,'old.tmp')));
    execFileSync('git',['init','-q'],{cwd:root});execFileSync('git',['add','loose.png'],{cwd:root});await assert.rejects(tidy(root,{moves:[{from:'loose.png',to:'art'}]},{git:true}),/part of the project in Git/);await tidy(root,{bin:['old.tmp']},{git:true});
  }finally{await rm(home,{recursive:true,force:true});}
});
test('characters accept only known parts and colors, and match the drawing code',async()=>{
  let p=setCharacter(undefined,'manager',{hat:'crown',color:'#ABCDEF',name:'  Block '});assert.deepEqual(p.manager,{hat:'crown',color:'#abcdef',name:'Block'});p=setCharacter(p,'codex',{hat:'bow'});assert.equal(p.agents.codex.hat,'bow');assert.deepEqual(setCharacter(p,'manager',{reset:true}).manager,undefined);
  for(const [who,c] of [['manager',{hat:'x'}],['manager',{color:'red;'}],['janitor',{item:'cat'}],['__proto__',{hat:'cap'}],['codex',{hair:'bun'}],['nobody',{color:'#000000'}],['manager',null]])assert.throws(()=>setCharacter({},who,c));
  globalThis.matchMedia=()=>({matches:true});const Office=new Function(await readFile(new URL('../public/office.js',import.meta.url),'utf8')+';return Office;')();
  for(const [k,v] of Object.entries(CHARACTERS.options))assert.deepEqual(Office.parts[k].map(x=>x[0]),v);assert.deepEqual(Office.agentHats.map(x=>x[0]),CHARACTERS.agentHats);
});
test('a conversation runs without tools, continues, and does a step only after a click',{skip:process.platform==='win32'},async()=>{
  const home=await mkdtemp(path.join(os.tmpdir(),'forge-chat-')),bin=path.join(home,'bin'),port=await freePort(),base='http://127.0.0.1:'+port,id='0a1b2c3d-1111-4222-8333-444455556666';await mkdir(bin);await mkdir(path.join(home,'data'));
  await writeFile(path.join(bin,'claude'),`#!${process.execPath}
const a=process.argv.slice(2),fs=require('fs');if(a[0]==='auth'){console.log(JSON.stringify({loggedIn:true,authMethod:'claude.ai',apiProvider:'firstParty',subscriptionType:'pro'}));}else{let p='';process.stdin.on('data',x=>p+=x).on('end',()=>{fs.appendFileSync(${JSON.stringify(path.join(home,'calls'))},JSON.stringify({tools:a[a.indexOf('--tools')+1],resume:a.includes('--resume'),cwd:process.cwd(),p})+'\\n');
console.log(JSON.stringify({type:'result',subtype:'success',is_error:false,session_id:'${id}',result:p.includes('tidy up')?'One old task.\\n\`\`\`steps\\n[{"do":"clear_tasks","tasks":["aaaaaaaa"]},{"do":"run_task","task":"dddddddd"}]\\n\`\`\`':'Hello.'}));});}`,{mode:0o755});
  await writeFile(path.join(home,'data','state.json'),JSON.stringify(state));const env={...process.env,FORGE_PORT:String(port),FORGE_DATA_DIR:path.join(home,'data'),PATH:bin+path.delimiter+process.env.PATH};for(const k of Object.keys(env))if(/^(ANTHROPIC_|CLAUDE_CODE_)/i.test(k))delete env[k];
  const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env,stdio:'ignore'});
  try{
    let boot;for(let i=0;i<100&&!boot;i++){await new Promise(r=>setTimeout(r,50));boot=await fetch(base+'/api/bootstrap').then(r=>r.ok?r.json():null).catch(()=>null);}
    const call=async(url,b)=>{const r=await fetch(base+url,{method:b?'POST':'GET',headers:{'X-Forge-Token':boot.token,'Content-Type':'application/json'},body:b?JSON.stringify(b):undefined});return {status:r.status,data:await r.json()};},read=async()=>(await call('/api/state')).data.state,settled=async c=>{for(let i=0;i<100;i++){const x=(await read()).chats.find(x=>x.id===c);if(!['running','queued'].includes(x.status))return x;await new Promise(r=>setTimeout(r,50));}throw Error('No reply');};
    assert.equal((await call('/api/chats',{role:'boss',provider:'claude',text:'x'})).status,400);
    const c=(await call('/api/chats',{role:'chat',provider:'claude',text:'Hi'})).data.id;let x=await settled(c);assert.equal(x.error,'');assert.equal(x.messages.at(-1).text,'Hello.');await call('/api/chats/'+c+'/say',{text:'Again'});await settled(c);
    const calls=(await readFile(path.join(home,'calls'),'utf8')).trim().split('\n').map(JSON.parse);assert.deepEqual(calls.map(k=>[k.tools,k.resume]),[['',false],['',true]]);assert.match(calls[0].cwd,/chat-room$/);
    const j=(await call('/api/chats',{role:'janitor',provider:'claude',text:'Please tidy up'})).data.id;x=await settled(j);const m=x.messages.at(-1);assert.equal(m.cards.length,1);assert.equal(m.dropped,1);assert.equal((await read()).tasks.length,4);
    assert.equal((await call('/api/chats/'+j+'/card',{at:m.at,card:'1',choice:'do'})).status,200);assert.equal((await read()).tasks.length,3);assert.equal((await call('/api/chats/'+j+'/card',{at:m.at,card:'1',choice:'do'})).status,409);
    await call('/api/chats/'+j+'/card',{at:m.at,card:'1',choice:'undo'});assert.equal((await read()).tasks.length,4);
  }finally{const gone=new Promise(r=>child.once('exit',r));child.kill();await gone;await rm(home,{recursive:true,force:true});}
});

test('the secretary hands a prompt to another agent after a click, or at once where that is switched on',{skip:process.platform==='win32'},async()=>{
  const home=await mkdtemp(path.join(os.tmpdir(),'forge-pass-')),bin=path.join(home,'bin'),dir=path.join(home,'game'),port=await freePort(),base='http://127.0.0.1:'+port;for(const d of [bin,dir,path.join(home,'data')])await mkdir(d);
  await writeFile(path.join(dir,'a.txt'),'one\n');execFileSync('git',['init','-q',dir]);execFileSync('git',['-C',dir,'add','.']);execFileSync('git',['-C',dir,'-c','user.name=t','-c','user.email=t@t','commit','-qm','one']);
  // As the secretary it answers with the step in the message. As a worker it asks once, then finishes.
  await writeFile(path.join(bin,'claude'),`#!${process.execPath}
const a=process.argv.slice(2),fs=require('fs');if(a[0]==='auth'){console.log(JSON.stringify({loggedIn:true,authMethod:'claude.ai',apiProvider:'firstParty',subscriptionType:'pro'}));}else{let p='',over=false;const live=a.includes('--input-format');process.stdin.on('data',x=>{p+=x;if(live)go();}).on('end',()=>go());function go(){if(over)return;over=true;fs.appendFileSync(${JSON.stringify(path.join(home,'calls'))},JSON.stringify(p)+'\\n');
const step=p.match(/.*STEP(\\w+)END/s);const result=p.includes('You are the secretary')?'On it.\\n\`\`\`steps\\n['+(step?Buffer.from(step[1],'hex').toString():'')+']\\n\`\`\`':p.includes('QUESTION')&&!a.includes('--resume')?${JSON.stringify('```ask\n{"question":"Red or blue?","options":[]}\n```')}:'Done.';
console.log(JSON.stringify({type:'result',subtype:'success',is_error:false,session_id:'0a1b2c3d-1111-4222-8333-444455556666',result}));if(live)process.exit(0);}}`,{mode:0o755});
  await writeFile(path.join(home,'data','state.json'),JSON.stringify({projects:[{id:'p',name:'Game',path:dir}],tasks:[]}));const env={...process.env,FORGE_PORT:String(port),FORGE_DATA_DIR:path.join(home,'data'),PATH:bin+path.delimiter+process.env.PATH};for(const k of Object.keys(env))if(/^(ANTHROPIC_|CLAUDE_CODE_)/i.test(k))delete env[k];
  const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env,stdio:'ignore'});
  try{
    let boot;for(let i=0;i<100&&!boot;i++){await new Promise(r=>setTimeout(r,50));boot=await fetch(base+'/api/bootstrap').then(r=>r.ok?r.json():null).catch(()=>null);}
    const call=async(url,b)=>{const r=await fetch(base+url,{method:b?'POST':'GET',headers:{'X-Forge-Token':boot.token,'Content-Type':'application/json'},body:b?JSON.stringify(b):undefined});return {status:r.status,data:await r.json()};},read=async()=>(await call('/api/state')).data.state;
    const until=async f=>{let s;for(let i=0;i<200;i++){s=await read();if(f(s))return s;await new Promise(r=>setTimeout(r,50));}throw Error('Never happened: '+JSON.stringify([s.tasks.map(t=>[t.status,t.log]),s.chats.map(c=>c.error)]));};
    const ask=async(words,step)=>{const id=(await call('/api/chats',{role:'secretary',provider:'claude',text:words+' STEP'+Buffer.from(JSON.stringify(step)).toString('hex')+'END'})).data.id,s=await until(s=>{const c=s.chats.find(c=>c.id===id);return !['running','queued'].includes(c.status)&&!c.messages.at(-1).cards?.some(k=>k.status==='busy');}),c=s.chats.find(c=>c.id===id),m=c.messages.at(-1);assert.equal(c.error,'');return {id,at:m.at,card:m.cards?.[0]};};
    const job={do:'new_task',project:'Game',agent:'claude',title:'Pick a color',prompt:'QUESTION which color',edit:true,asked:true};
    let r=await ask('Tell Claude to pick a color.',job);assert.equal(r.card.status,'open');assert.equal((await read()).tasks.length,0);assert.match(await readFile(path.join(home,'calls'),'utf8'),/- claude \| Claude \| may change files/);
    assert.equal((await call('/api/chats/'+r.id+'/card',{at:r.at,card:'1',choice:'do'})).status,200);let s=await until(s=>s.tasks[0]?.status==='waiting');assert.deepEqual([s.tasks.length,s.tasks[0].edit,s.tasks[0].prompt],[1,true,job.prompt]);
    assert.equal((await call('/api/settings',{passOn:'yes'})).status,400);assert.equal((await call('/api/settings',{passOn:true})).data.passOn,true);
    r=await ask('Someone should look.',{...job,prompt:'Look'});assert.equal(r.card.status,'open');assert.equal((await read()).tasks.length,1);
    r=await ask('Tell Claude blue.',{do:'answer_task',task:s.tasks[0].id.slice(0,8),text:'Blue',asked:true});assert.deepEqual([r.card.status,r.card.result],['done','Passed on.']);s=await until(s=>s.tasks[0].status==='completed');assert.equal(s.tasks[0].talk[0].answer,'Blue');
    r=await ask('Tell Claude to look.',{...job,prompt:'Look',edit:false});assert.deepEqual([r.card.status,r.card.result],['done','Started.']);await until(s=>s.tasks.length===2&&s.tasks[0].status==='completed');
    await call('/api/controls',{id:'claude',change:{allow:{what:'task',on:false}}});r=await ask('Tell Claude to look.',job);assert.equal(r.card,undefined);assert.equal((await read()).tasks.length,2);
  }finally{const gone=new Promise(r=>child.once('exit',r));child.kill();await gone;await rm(home,{recursive:true,force:true});}
});

test('a local model gets what stays the same first, each thing once, and old messages leave in groups',()=>{
  const talk=n=>localTalk({role:'supervisor',messages:Array.from({length:n},(_,i)=>({from:i%2?'agent':'you',text:'m'+i}))},'FACTS '+n,''),a=talk(5),b=talk(7);
  assert.match(a[0].content,/You are the supervisor/);assert.equal(a[0].role,'system');assert.deepEqual(a.slice(1,-1).map(m=>m.content),['m0','m1','m2','m3']);assert.equal(a.at(-1).content,'FACTS 5\n\nThe person says:\nm4');
  assert.deepEqual(b.slice(0,5),a.slice(0,5));assert.equal(talk(31).length,32);assert.deepEqual([talk(33)[1].content,talk(51)[1].content,talk(53)[1].content],['m20','m20','m40']);
  assert.match(localTalk({role:'chat',messages:[{from:'app',text:'done'}]},'','Game')[1].content,/^The app reports/);
});
