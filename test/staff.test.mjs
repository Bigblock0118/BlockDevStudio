import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {access,mkdir,mkdtemp,readFile,rm,symlink,writeFile} from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {BIN,tidy,untidy} from '../cleanup.mjs';
import {chatPrompt,facts,parseSteps} from '../staff.mjs';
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
  assert.equal(parseSteps('janitor',steps({do:'bin_files',files:['a.png']}),state,null).cards.length,0);assert.equal(parseSteps('janitor',steps({do:'bin_files',files:['a.png']}),state,{path:'/x'}).cards.length,1);
  r=parseSteps('secretary',steps({do:'bin_files',files:['a']},{do:'retry_task',task:'cccccccc'},{do:'run_task',task:'aaaaaaaa'},{do:'new_task',project:'game',agent:'claude',title:'Go',prompt:'Look'},{do:'new_task',project:'Nope',agent:'claude',title:'Go',prompt:'Look'}),state,null);
  assert.deepEqual(r.cards.map(c=>c.do),['retry_task','new_task']);assert.equal(r.cards[1].projectId,'p');assert.equal(r.dropped,3);
  // A block named json, as small local models write it, counts only with a step of this role in it.
  for(const [as,n] of [['```json',1],['```',1],['```js',0]])assert.equal(parseSteps('secretary',steps({do:'run_task',task:'dddddddd'}).replace('```steps',as),state,null).cards.length,n);
  const other=steps({name:'x'},{do:'shell'}).replace('```steps','```json');assert.deepEqual(parseSteps('secretary',other,state,null),{text:other,cards:[],dropped:0});assert.equal(parseSteps('chat',steps({do:'run_task',task:'dddddddd'}).replace('steps','json'),state,null).cards.length,0);
  assert.deepEqual(parseSteps('chat',steps({do:'run_task',task:'dddddddd'}),state,null).cards,[]);assert.equal(parseSteps('secretary','```steps\nnot json\n```',state,null).cards.length,0);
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
