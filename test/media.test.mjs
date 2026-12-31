import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {mkdir,mkdtemp,readFile,readdir,realpath,rm,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {checkFile} from '../assets.mjs';
import {createComfy,fillWorkflow,readWorkflow} from '../comfy.mjs';
import {codexEnv,codexPicture,codexPictureArgs,createMedia,grokEnv,grokMedia,grokMediaArgs} from '../media.mjs';
const PNG='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const temp=async()=>realpath(await mkdtemp(path.join(os.tmpdir(),'forge-media-'))),still=()=>new AbortController().signal,size=async g=>{let n=0;for await(const c of g.from())n+=c.length;return n;};
// Answers in the shapes that Codex 0.180.0 sent when it ran against a pretend service.
const CODEX=`#!/usr/bin/env node
const say=o=>console.log(JSON.stringify(o)),mode=process.env.FAKE||'';let b='';process.stdin.on('data',d=>{b+=d;let i;while((i=b.indexOf('\\n'))>=0){const m=JSON.parse(b.slice(0,i));b=b.slice(i+1);if(m.id===undefined)continue;
const r={initialize:{},'account/read':{account:mode==='key'?{type:'apiKey'}:mode==='out'?null:{type:'chatgpt',planType:mode==='usage'?'enterprise_cbp_usage_based':'plus'}},'account/rateLimits/read':{rateLimits:{primary:{usedPercent:mode==='full'?100:12,windowDurationMins:300,resetsAt:4102444800}}},'thread/start':{thread:{id:'t'}},'turn/start':{}}[m.method];say({id:m.id,result:r});
if(m.method==='turn/start'){const p={threadId:'t'},it=(method,item)=>say({method,params:{...p,item}});require('fs').writeFileSync('asked.json',JSON.stringify({text:m.params.input[0].text,args:process.argv.slice(2),key:process.env.OPENAI_API_KEY||''}));
if(mode==='steps')return it('item/started',{type:'commandExecution',id:'x'});if(mode==='none'){it('item/completed',{type:'agentMessage',id:'a',text:'I cannot draw that.'});return say({method:'turn/completed',params:{...p,turn:{status:'completed'}}});}
it('item/started',{type:'imageGeneration',id:'i',result:''});if(mode==='hang')return;it('item/completed',{type:'imageGeneration',id:'i',status:'completed',result:mode==='limit'?'':'${PNG}',failure:mode==='limit'?{type:'usageLimitExceeded',limitId:'x'}:null});}}});`;
// Answers in the shapes that Grok Build 2.0.25 sent on a real PC: its question about a picture holds only a title.
const GROK=`#!/usr/bin/env node
const fs=require('fs'),path=require('path'),out=o=>console.log(JSON.stringify({jsonrpc:'2.0',...o})),a=process.argv.slice(2),mode=process.env.FAKE||'',seen={a,texts:[],answers:[],key:process.env.XAI_API_KEY||'',off:process.env.GROK_DISABLE_API_KEY_AUTH},note=()=>fs.writeFileSync(path.join(process.env.GROK_HOME,'asked.json'),JSON.stringify(seen));
const up=u=>out({method:'session/update',params:{sessionId:'s',update:u}}),meta=name=>({'x.ai/tool':{name,kind:name}}),wait=new Map();let n=100,turn;
const call=(id,name,rawInput={})=>up({sessionUpdate:'tool_call',toolCallId:id,title:name,rawInput,_meta:meta(name)}),end=(id,o)=>up({sessionUpdate:'tool_call_update',toolCallId:id,...o}),stop=stopReason=>out({id:turn,result:{stopReason}});
const ask=toolCall=>new Promise(r=>{const id=n++;wait.set(id,r);out({id,method:'session/request_permission',params:{sessionId:'s',toolCall,options:[{optionId:'web-allow',kind:'allow_once'},{optionId:'web-reject',kind:'reject_once'}]}});}).then(o=>{seen.answers.push(o.optionId);note();return o.optionId==='web-allow';});
const file=name=>{const f=mode==='away'?path.join(process.cwd(),'x.jpg'):path.join(process.env.GROK_HOME,'agent-host','projects','my game','assets',name==='image_gen'?'ball.png':'ball.mp4');fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,name==='image_gen'?Buffer.from('${PNG}','base64'):Buffer.concat([Buffer.from([0,0,0,24]),Buffer.from('ftypmp42video')]));return f;};
async function work(text){
  if(mode==='talk'){up({sessionUpdate:'agent_message_chunk',content:{type:'text',text:'I cannot draw that.'}});return stop('end_turn');}
  if(mode==='quiet'){call('q','run_terminal_command');return end('q',{status:'completed'});}
  if(mode==='nosy'&&seen.texts.length===1){for(const c of [{kind:'read',rawInput:{variant:'ReadFile',target_file:'/etc/passwd'},_meta:meta('read_file')},{kind:'edit',rawInput:{file_path:'x'},_meta:meta('search_replace')},{kind:'edit',_meta:meta('image_gen')},{title:'Generate image: x'}])await ask({toolCallId:'n'+n,...c});return stop('cancelled');}
  call('look','search_tool');end('look',{status:'completed'});
  if(mode==='start')await ask({toolCallId:'r',kind:'read',rawInput:{variant:'ReadFile',target_file:'start.png'},_meta:meta('read_file')});
  for(const name of /Make one video/.test(text)?['image_to_video']:/First make/.test(text)?['image_gen','image_to_video']:['image_gen']){
    call(name,name,{prompt:'x'});if(!await ask({toolCallId:name,title:'Generate image: x'}))return stop('cancelled');
    if(mode==='plan'){end(name,{status:'failed',content:[{type:'content',content:{type:'text',text:'Image generation is a SuperGrok feature and is not available on the free or X Basic tier.'}}]});return stop('end_turn');}
    if(mode==='again'){end(name,{status:'failed'});return call('second',name);}
    end(name,{status:'completed',rawOutput:mode==='lost'?{}:{type:'ImageGen',path:file(name)},_meta:meta(name)});
  }
}
require('readline').createInterface({input:process.stdin}).on('line',l=>{const m=JSON.parse(l);if(!m.method){const w=wait.get(m.id);wait.delete(m.id);return w(m.result.outcome);}
  if(m.method==='initialize')return out({id:m.id,result:{_meta:{defaultAuthMethodId:mode==='key'?'xai.api_key':'cached'}}});
  if(m.method==='session/new'){const at=path.join(m.params._meta.pluginDirs[0],'hooks','hooks.json');seen.matcher=JSON.parse(fs.readFileSync(at,'utf8')).hooks.PreToolUse[0].matcher;note();return out(mode==='out'?{id:m.id,error:{code:-32000,message:'Authentication required'}}:{id:m.id,result:{sessionId:'s',models:{currentModelId:mode==='model'?'opus-x':'grok-4.7'}}});}
  turn=m.id;seen.texts.push(m.params.prompt[0].text);note();work(m.params.prompt[0].text);});setTimeout(()=>{},9e4);`;
async function program(dir,name,text){const f=path.join(dir,name);await writeFile(f,text,{mode:0o755});const js=path.join(dir,name+'.cjs');await writeFile(js,text);return {exe:f,run:{command:process.execPath,prefix:[js]},spawn:(c,args,o)=>spawn(process.execPath,[js,...args],o)};}

test('Codex makes one picture on a ChatGPT plan, without a key or other tools',async()=>{
  const dir=await temp();try{
    const {run}=await program(dir,'codex',CODEX),go=(FAKE,more={})=>codexPicture(run,{cwd:dir,prompt:'a barrel',shape:'wide',clear:true,signal:still(),...more},{env:{...process.env,FAKE,OPENAI_API_KEY:'secret'}});
    const got=await go('');assert.equal(got.type,'png');assert.equal(await size(got),70);
    const asked=JSON.parse(await readFile(path.join(dir,'asked.json'),'utf8'));assert.equal(asked.key,'');assert.match(asked.text,/16:9[\s\S]*transparent[\s\S]*a barrel$/);assert.deepEqual(asked.args,[...codexPictureArgs]);assert.ok(asked.args.includes('features.shell_tool=false'));
    await rm(path.join(dir,'asked.json'));for(const [mode,why] of [['key',/costs money for each use/],['usage',/costs money for each use/],['out',/sign in/],['full',/limit is used up/]]){await assert.rejects(go(mode),why);assert.ok(!(await readdir(dir)).includes('asked.json'),mode+' starts nothing');}
    await assert.rejects(go('steps'),/other than making the picture/);await assert.rejects(go('none'),/I cannot draw that/);await assert.rejects(go('limit'),/no pictures left/);
    const c=new AbortController(),wait=go('hang',{signal:c.signal});setTimeout(()=>c.abort(),400);await assert.rejects(wait,/You stopped this/);
  }finally{await rm(dir,{recursive:true,force:true,maxRetries:10,retryDelay:200});}
  assert.deepEqual(codexEnv({PATH:'x',OPENAI_API_KEY:'a',CODEX_API_KEY:'b',OPENAI_BASE_URL:'c'}),{PATH:'x'});
});
test('Grok makes a picture or a video on the plan, tries once, and only its own files are read',async()=>{
  const dir=await temp();try{
    const g=await program(dir,'grok',GROK),go=(FAKE,o={})=>grokMedia('grok',{cwd:dir,kind:'picture',prompt:'a barrel',signal:still(),...o},{env:{...process.env,FAKE,GROK_HOME:dir,XAI_API_KEY:'secret'},spawn:g.spawn}),asked=async()=>JSON.parse(await readFile(path.join(dir,'asked.json'),'utf8'));
    assert.equal((await go('')).type,'png');let a=await asked();assert.equal(a.key,'');assert.equal(a.off,'1');assert.deepEqual(a.answers,['web-allow']);assert.match(a.texts[0],/16:9[\s\S]*a barrel$/);assert.doesNotMatch(a.a.join(' '),/always-approve|yolo|--allow/);
    const asks=n=>new RegExp(a.matcher).test(n);assert.deepEqual(['GenerateImage','GetDynamicTools','GenerateVideo','GenerateImages','Generate','Shell',''].map(asks),[false,false,true,true,true,true,true]);
    assert.equal((await go('',{kind:'video',seconds:10})).type,'mp4');a=await asked();assert.deepEqual(a.answers,['web-allow','web-allow']);assert.match(a.texts[0],/duration parameter set to 10 /);assert.ok(!asks('GenerateVideo'));
    const first=path.join(dir,'My art.png');await writeFile(first,Buffer.from(PNG,'base64'));assert.equal((await go('start',{kind:'video',first})).type,'mp4');a=await asked();assert.deepEqual(a.answers,['web-allow','web-allow'],'the start picture may be read');assert.ok(a.texts[0].includes(path.join(dir,'start.png'))&&!a.texts[0].includes('My art'));
    assert.equal((await go('nosy')).type,'png');a=await asked();assert.deepEqual(a.answers,['web-reject','web-reject','web-reject','web-reject','web-allow'],'anything else is refused, and Grok goes on');
    for(const [mode,why] of [['out',/sign in/],['plan',/SuperGrok/],['again',/before a second one/],['quiet',/without asking/],['lost',/did not say where/],['talk',/I cannot draw that/],['key',/cost money/],['model',/another company/]]){await rm(path.join(dir,'asked.json'),{force:true});await assert.rejects(go(mode),why,mode);if(['key','model'].includes(mode))assert.equal((await asked().catch(()=>({texts:[]}))).texts.length,0,mode+' starts nothing');}
    const out=await temp();try{await assert.rejects(go('away',{cwd:out}),/could not read the file/);}finally{await rm(out,{recursive:true,force:true,maxRetries:10,retryDelay:200});}
  }finally{await rm(dir,{recursive:true,force:true,maxRetries:10,retryDelay:200});}
  assert.equal(grokEnv({XAI_API_KEY:'x',GROK_XAI_API_BASE_URL:'y'}).XAI_API_KEY,undefined);assert.match(grokMediaArgs('p.md').join(' '),/--deny MCPTool --deny Bash --disable-web-search agent/);
});
const FLOW={3:{class_type:'KSampler',inputs:{seed:5,positive:['6',0],negative:['7',0]}},7:{class_type:'CLIPTextEncode',inputs:{text:'blurry'}},6:{class_type:'CLIPTextEncode',inputs:{text:'a cat'},_meta:{title:'Words'}},9:{class_type:'SaveImage',inputs:{images:['3',0],filename_prefix:'x'}}};
test('a ComfyUI workflow is read, and the words go in the right box',()=>{
  const r=readWorkflow(JSON.stringify(FLOW));assert.equal(r.kind,'picture');assert.equal(r.box,'["6","text"]');assert.equal(r.boxes.length,2);
  const out=fillWorkflow(r.flow,r.box,'a $& barrel',()=>42);assert.equal(out[6].inputs.text,'a $& barrel');assert.equal(out[7].inputs.text,'blurry');assert.equal(out[3].inputs.seed,42);assert.equal(r.flow[6].inputs.text,'a cat');
  const music=readWorkflow(JSON.stringify({1:{class_type:'TextEncodeAceStepAudio',inputs:{tags:'x',lyrics:'about {prompt}!'}},2:{class_type:'SaveAudio',inputs:{audio:['1',0]}}}));assert.equal(music.kind,'sound');assert.equal(fillWorkflow(music.flow,music.box,'rain')[1].inputs.lyrics,'about rain!');
  assert.throws(()=>readWorkflow('{"nodes":[],"links":[]}'),/Export Workflow \(API\)/);for(const bad of ['x','[]','{}','{"a":1}'])assert.throws(()=>readWorkflow(bad),/not a ComfyUI workflow/);
});
test('ComfyUI runs only free workflows on this computer, and gives back its files',async()=>{
  let paid=false,ended=false,sent=null,polls=0;
  const server=http.createServer((q,r)=>{let b='';q.on('data',d=>b+=d).on('end',()=>{const u=new URL(q.url,'http://x'),j=(o,c=200)=>{r.writeHead(c,{'Content-Type':'application/json'});r.end(JSON.stringify(o));};
    if(u.pathname==='/system_stats')return j({system:{comfyui_version:'0.9'},devices:[{name:'cuda:0 NVIDIA Card : native',vram_total:12*1024**3}]});if(u.pathname.startsWith('/object_info/')){const t=decodeURIComponent(u.pathname.slice(13));return j(t==='Nope'?{}:{[t]:{api_node:paid&&t==='KSampler',display_name:t}});}
    if(u.pathname==='/prompt'){sent=JSON.parse(b);return sent.prompt[6].inputs.text==='bad'?j({error:{message:'Prompt outputs failed validation'},node_errors:{4:{errors:[{message:'Value not in list',details:'ckpt_name'}]}}},400):j({prompt_id:'p-1'});}
    if(u.pathname==='/queue')return j({queue_running:[[0,'p-1']],queue_pending:[]});if(u.pathname==='/history/p-1')return j(++polls<2?{}:{'p-1':ended?{status:{status_str:'error',messages:[['execution_error',{exception_message:'Out of memory'}]]},outputs:{}}:{status:{status_str:'success'},outputs:{9:{images:[{filename:'a.png',subfolder:'s',type:'output'},{filename:'b.png',type:'temp'}],text:['hi']}}}});
    if(u.pathname==='/view'&&u.searchParams.get('subfolder')==='s')return r.end(Buffer.from(PNG,'base64'));j({},404);});}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
  try{
    const c=createComfy({ports:[1,server.address().port],pause:10});assert.deepEqual(await c.state(),{state:'ready',version:'0.9',card:'NVIDIA Card',memory:12});
    const id=await c.start(FLOW,still());assert.equal(id,'p-1');assert.equal(sent.extra_data,undefined);const files=await c.wait(id,still());assert.deepEqual(files.map(f=>f.filename),['a.png']);const got=await c.fetchFile(files[0],still());assert.equal(got.type,'png');assert.equal(await size({from:()=>got.from}),70);
    ended=true;await assert.rejects(c.wait(id,still()),/Out of memory/);await assert.rejects(c.start({...FLOW,6:{class_type:'CLIPTextEncode',inputs:{text:'bad'}}},still()),/Value not in list \(ckpt_name\)/);await assert.rejects(c.start({1:{class_type:'Nope',inputs:{}}},still()),/does not have the part/);
    sent=null;paid=true;await assert.rejects(c.start(FLOW,still()),/costs credits/);assert.equal(sent,null);
    assert.deepEqual(await createComfy({ports:[1]}).state(),{state:'missing'});
  }finally{server.closeAllConnections();server.close();}
});
test('the list keeps going after a stop, a failure and a restart',async()=>{
  const dir=await temp(),kept=[],told=[],settle=async m=>{for(let i=0;i<300&&m.busy();i++)await new Promise(r=>setTimeout(r,5));};
  const build=(jobs,more={})=>createMedia({dir:path.join(dir,'work'),jobs,save:async()=>{},codex:()=>({}),grok:()=>null,recipe:async()=>FLOW,told:j=>told.push(j.status),keep:async(j,type)=>{kept.push(j.name+'.'+type);return {path:'Pictures/'+j.name+'.'+type};},
    comfy:{start:async()=>'ref',wait:async()=>[{},{}],fetchFile:async()=>({type:'png',from:null}),stop:async()=>{}},makePicture:async(_,o)=>{if(o.prompt==='bad')throw Object.assign(Error('No.'),{status:409});if(o.prompt==='slow')await new Promise(r=>o.signal.addEventListener('abort',r));return {type:'png',from:()=>null};},...more});
  try{
    const jobs=[],m=build(jobs),o={tool:'codex',kind:'picture',to:'a'};await assert.rejects(m.start({...o,kind:'video',prompt:'x',name:'V'}),/cannot make that/);await assert.rejects(m.start({...o,tool:'grok',prompt:'x',name:'V'}),/not found/);
    await m.start({...o,prompt:'good',name:'A'});await m.start({...o,prompt:'bad',name:'B'});const slow=await m.start({...o,prompt:'slow',name:'C'});await assert.rejects(m.start({...o,prompt:'x',name:'D'}),/Three things/);await assert.rejects(m.forget(slow.id),/still being made/);await m.stop(slow.id);await settle(m);
    assert.deepEqual(jobs.map(j=>[j.name,j.status]),[['C','stopped'],['B','failed'],['A','done']]);assert.deepEqual(kept,['A.png']);assert.deepEqual(told.sort(),['done','failed']);
    const old=[{id:'1',name:'E',tool:'codex',kind:'picture',status:'making'},{id:'2',name:'F',tool:'comfy',kind:'picture',status:'making',ref:'ref'}],n=build(old);await n.resume();await settle(n);assert.deepEqual(old.map(j=>j.status),['failed','done']);assert.deepEqual(old[1].paths,['Pictures/F.png','Pictures/F.png']);
  }finally{await rm(dir,{recursive:true,force:true,maxRetries:10,retryDelay:200});}
});
test('sound effects are real WAV files a game can open, the same each time',async()=>{
  const dir=await temp();try{
    await writeFile(path.join(dir,'synth.mjs'),await readFile(new URL('../public/synth.js',import.meta.url)));const {PRESETS,KNOBS,render,soundOf,vary,wav}=await import('file://'+path.join(dir,'synth.mjs').replaceAll('\\','/'));
    for(const [id,p] of Object.entries(PRESETS)){const s=render(p),f=path.join(dir,id+'.wav');assert.ok(s.every(Number.isFinite)&&Math.max(...s.map(Math.abs))<=.85&&Math.max(...s.map(Math.abs))>.5,id);assert.deepEqual(render(p),s);await writeFile(f,wav(s));assert.ok((await checkFile(f)).every(c=>c.level==='ok'),id);}
    for(const roll of [()=>0,()=>1]){const v=vary(soundOf(PRESETS.hit),roll);for(const [k,[,lo,hi]] of Object.entries(KNOBS))assert.ok(v[k]>=lo&&v[k]<=hi);assert.ok(render(v).every(Number.isFinite));}assert.ok(render({pitch:'x',length:99,wave:'y'}).length<=2.5*44100);
  }finally{await rm(dir,{recursive:true,force:true,maxRetries:10,retryDelay:200});}
});
test('the page starts nothing without a yes, and the library note says where a picture came from',{skip:process.platform==='win32'},async()=>{
  const dir=await temp(),data=path.join(dir,'data'),vault=path.join(dir,'vault'),bin=path.join(dir,'bin'),port=20000+Math.floor(Math.random()*20000);await mkdir(data);await mkdir(vault);await mkdir(bin);await program(bin,'codex',CODEX);
  await writeFile(path.join(data,'state.json'),JSON.stringify({projects:[{id:'a',name:'Game A',path:dir,notes:'Game A'}],tasks:[],vaults:[{id:'v',name:'Studio',path:vault}],hub:'v'}));
  const child=spawn(process.execPath,[new URL('../server.mjs',import.meta.url).pathname],{env:{...process.env,FORGE_DATA_DIR:data,FORGE_PORT:String(port),PATH:bin+path.delimiter+process.env.PATH},stdio:'ignore'}),at='http://127.0.0.1:'+port;
  try{
    let token='';for(let i=0;i<80&&!token;i++){await new Promise(r=>setTimeout(r,100));token=await fetch(at+'/api/bootstrap').then(r=>r.json()).then(d=>d.token||'',()=>'');}
    const post=async(url,b)=>{const r=await fetch(at+url,{method:'POST',headers:{'X-Forge-Token':token},body:JSON.stringify(b)});return {code:r.status,...await r.json()};},get=async()=>(await fetch(at+'/api/media',{headers:{'X-Forge-Token':token}})).json();
    const ask={tool:'codex',kind:'picture',name:'Oak barrel',prompt:'an oak barrel',to:'a',shape:'square',seconds:6};
    assert.match((await post('/api/media/make',ask)).error,/Agree/);assert.equal((await get()).jobs.length,0);assert.equal((await post('/api/media/make',{...ask,tool:'comfy',confirm:true})).code,400);assert.equal((await post('/api/media/make',{...ask,first:{from:'project/a',path:'x.png'},confirm:true})).code,400);
    const made=await post('/api/media/make',{...ask,confirm:true});assert.equal(made.code,201,made.error);let j;for(let i=0;i<80;i++){j=(await get()).jobs[0];if(j.status!=='making')break;await new Promise(r=>setTimeout(r,100));}assert.equal(j.status,'done',j.error);
    const note=await readFile(path.join(vault,'Projects','Game A','Library','Pictures','Oak barrel.png.md'),'utf8');assert.match(note,/asset-status: "new"/);assert.match(note,/asset-license: "ai"/);assert.match(note,/asset-source: "Codex \(OpenAI\)"/);assert.match(note,/Asked for: an oak barrel/);
    const text=JSON.stringify(FLOW),read=await post('/api/media/workflow',{text});assert.equal(read.kind,'picture');assert.equal((await post('/api/media/workflow',{text,name:'Icons',box:'nope',kind:'picture',license:''})).code,400);const {id}=await post('/api/media/workflow',{text,name:'Icons',box:read.box,kind:'picture',license:'nc'});assert.equal((await get()).recipes[0].name,'Icons');assert.equal((await post('/api/media/'+id+'/drop',{})).code,200);assert.equal((await get()).recipes.length,0);
  }finally{child.kill();await new Promise(r=>child.once('close',r));await rm(dir,{recursive:true,force:true,maxRetries:10,retryDelay:200});}
});
