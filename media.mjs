// Makes pictures, sound and video for the file library with tools the person already has.
// Codex and Grok Build use the person's own plan, never a key. ComfyUI is free and runs on this computer.
import {spawn as launch} from 'node:child_process';
import {createReadStream} from 'node:fs';
import {copyFile,mkdir,open,realpath,rm,writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import {Readable} from 'node:stream';
import {reason} from './failures.mjs';
import {codexWindows,outOfUsage} from './limits.mjs';
import {killTree} from './processes.mjs';
import {leave,talk} from './talk.mjs';

const fail=(message,status=409)=>Object.assign(Error(message),{status});
export const SHAPES=Object.freeze({square:{name:'Square',ratio:'1:1'},wide:{name:'Wide',ratio:'16:9'},tall:{name:'Tall',ratio:'9:16'}});
export const MAKERS=Object.freeze({
  codex:{name:'Codex',kinds:['picture'],made:'Codex, on a ChatGPT plan',source:'Codex (OpenAI)',license:'ai'},
  grok:{name:'Grok',kinds:['picture','video'],made:'Grok Imagine, through Grok Build',source:'Grok Imagine (xAI)',license:'ai',note:'It carries a Grok watermark. Its rules do not allow removing it.'},
  comfy:{name:'ComfyUI',kinds:['picture','sound','video'],made:'ComfyUI',source:'ComfyUI on this computer'}});
// Reads the first bytes, because a name can be wrong.
export function kindOfBytes(b){
  if(b.length<12)return '';if(b.readUInt32BE(0)===0x89504e47)return 'png';if(b[0]===0xff&&b[1]===0xd8&&b[2]===0xff)return 'jpg';
  if(b.toString('latin1',0,4)==='RIFF'&&b.toString('latin1',8,12)==='WEBP')return 'webp';if(b.toString('latin1',0,4)==='GIF8')return 'gif';return b.toString('latin1',4,8)==='ftyp'?'mp4':'';
}
const inside=(root,at)=>{const r=path.relative(root,at);return !!r&&!r.startsWith('..')&&!path.isAbsolute(r);};
// A path an agent names is used only if it is a real picture or video in that program's own folder.
async function ownFile(file,root,types){
  const at=typeof file==='string'&&path.isAbsolute(file)?await realpath(file).catch(()=>null):null,home=await realpath(root).catch(()=>null);if(!at||!home||!inside(home,at))return null;
  const f=await open(at,'r');try{const b=Buffer.alloc(16);await f.read(b,0,16,0);const type=kindOfBytes(b);return types.includes(type)?{type,from:()=>createReadStream(at)}:null;}finally{await f.close();}
}

// ---- Codex: one picture, through the same app-server its editor extensions use.
// Everything but its picture tool is off, and any other step ends it.
const OFF=['multi_agent','shell_tool','unified_exec','apps','plugins','hooks','view_image','browser_use','computer_use'];
export const codexPictureArgs=Object.freeze(['app-server','-c','web_search="disabled"',...OFF.flatMap(f=>['-c','features.'+f+'=false'])]);
const without=(env,test)=>Object.fromEntries(Object.entries(env).filter(([k])=>!test(k.toUpperCase())));
export const codexEnv=env=>without(env,k=>/^(OPENAI|CODEX)_(API_KEY|BASE_URL)$/.test(k));
const QUIET=new Set(['userMessage','reasoning','agentMessage','plan','imageGeneration','contextCompaction']);
export async function codexPicture(exe,{cwd,prompt,shape='square',clear=false,signal},{env=process.env,spawn=launch,stop=killTree,wait=15*60e3}={}){
  const child=spawn(exe.command,[...exe.prefix,...codexPictureArgs],{cwd,env:codexEnv(env),windowsHide:true,stdio:['pipe','pipe','pipe'],shell:false});
  let noise='',me='',why='',count=0,words='',finish,failed;child.stderr.setEncoding('utf8');child.stderr.on('data',s=>{noise=(noise+s).slice(-1500);});
  const made=new Promise((r,j)=>{finish=r;failed=j;});void made.catch(()=>{});
  const tell=(method,p)=>{
    if(p.threadId!==me)return;const i=p.item;
    if(method==='item/started'||method==='item/completed'){
      if(!QUIET.has(i?.type))return failed(fail('Codex tried something other than making the picture, so it was stopped.'));
      if(i.type==='agentMessage'&&method==='item/completed')words=String(i.text||'').replace(/\s+/g,' ').trim().slice(0,300);
      if(i.type==='imageGeneration'){
        if(method==='item/started'){if(++count>1)failed(fail('Codex tried to make a second picture, so it was stopped. The first one did not work.'));return;}
        if(i.failure?.type==='usageLimitExceeded')return failed(fail('Your ChatGPT plan has no pictures left right now. Try again later.'));
        finish(i);
      }
    }
    if(method==='error'&&typeof p.error?.message==='string')why=p.error.message;
    if(method==='turn/completed')failed(p.turn?.status==='completed'?fail('Codex made no picture'+(words?'. It said: '+words:'. Your plan may not include pictures.')):Error(p.turn?.error?.message||why||'stopped'));
  };
  const line=talk(child,{name:'Codex',tell,max:96*1024*1024,asked:method=>/requestApproval$/.test(method)?{decision:'decline'}:Promise.reject(Error())});
  child.once('close',()=>failed(Error('')));child.once('error',()=>failed(Error('could not start')));
  const abort=()=>{stop(child);failed(Error('stopped'));};signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();
  const clock=setTimeout(()=>failed(fail('Codex took too long, so it was stopped.')),wait);let started=false;
  try{
    await line.ask('initialize',{clientInfo:{name:'blockdevstudio',title:'BlockDevStudio',version:'1'}});line.say('initialized');
    // Only a ChatGPT plan. A key, or a plan that bills per use, would cost money each time.
    const {account}=await line.ask('account/read',{refreshToken:false});
    if(!account)throw fail('Codex needs you to sign in first. Open Settings, then Agents.');
    if(account.type!=='chatgpt'||/usage_based|consumption/.test(account.planType||''))throw fail('Codex is set up in a way that costs money for each use. The app makes pictures only on a ChatGPT plan with a fixed price.');
    // When the plan is used up, Codex would go on with credits that were bought.
    const said=await line.ask('account/rateLimits/read').catch(e=>{if(signal.aborted)throw e;throw fail('Codex did not say how much of your plan is left, so nothing was started. Bought credits could be used without your yes. Try again in a minute.');}),limits=codexWindows(said.rateLimits);if(outOfUsage(limits).out)throw fail('Your Codex limit is used up. The app does not use bought credits by itself. Try again when the limit starts over.');
    const t=await line.ask('thread/start',{cwd,approvalPolicy:'untrusted',approvalsReviewer:'user',sandbox:'read-only',ephemeral:true});me=t.thread?.id;
    started=true;await line.ask('turn/start',{threadId:me,input:[{type:'text',text_elements:[],text:'Make exactly one picture with your image generation tool, then stop. Do nothing else: no files, no commands, no web. The shape is '+SHAPES[shape].name.toLowerCase()+' ('+SHAPES[shape].ratio+').'+(clear?' The background must be transparent.':'')+' This is what the picture shows:\n\n'+prompt}]});
    const i=await made;
    if(typeof i.result==='string'&&i.result){const b=Buffer.from(i.result.replace(/^data:[^,]*,/,''),'base64'),type=kindOfBytes(b);if(type&&type!=='mp4')return {type,from:()=>Readable.from([b])};}
    const file=await ownFile(i.savedPath,path.join(env.CODEX_HOME||path.join(os.homedir(),'.codex'),'generated_images'),['png','jpg','webp','gif']);if(file)return file;
    throw fail('Codex made the picture, but the app could not read it. Look in the generated_images folder of Codex.');
  }catch(e){
    if(signal.aborted)throw fail('You stopped this.'+(started?' It may still count toward your plan.':''));if(e.status)throw e;
    throw fail(reason('Codex',why||e.message)||reason('Codex',noise)||'Codex stopped before the picture was done. If this happens every time, update Codex.');
  }finally{clearTimeout(clock);signal.removeEventListener('abort',abort);if(signal.aborted)stop(child);else await leave(child,stop,1500);}
}

// ---- Grok Build: its own picture and video tools, and nothing else. A video always starts from a picture.
// Names checked against Grok Build 1.0.122. What is not allowed here is refused, because nobody can be asked.
// Version 2 can keep its files elsewhere in its own folder and, by its guide, show other tool names. That part is untried.
const GROK_NAMES={GenerateImage:'image_gen',GenerateVideo:'image_to_video'};
const grokFile=e=>e.rawOutput?.path||JSON.stringify([e.rawOutput??'',e.content??'']).match(/(?:[A-Za-z]:(?:\\\\|\/)|\/)[^"\n]*?\.(?:png|jpe?g|webp|mp4)\b/i)?.[0].replace(/\\\\/g,'\\');
export const grokEnv=env=>({...without(env,k=>/^(XAI_API_KEY|GROK_CODE_XAI_API_KEY|GROK_XAI_API_BASE_URL|GROK_CONFIG|GROK_CONFIG_PATH)$/.test(k)),GROK_DISABLE_API_KEY_AUTH:'1'});
export const grokMediaArgs=(file,tools)=>['--prompt-file',file,'--verbatim','--output-format','streaming-json','--tools',tools.join(','),...tools.flatMap(t=>['--allow',t]),'--disallowed-tools','search_tool,use_tool','--deny','MCPTool','--max-turns','4','--no-subagents','--no-memory','--no-plan','--disable-web-search','--no-auto-update'];
export async function grokMedia(exe,{cwd,kind,prompt,shape='wide',seconds=6,first=null,signal},{env=process.env,spawn=launch,stop=killTree,wait=25*60e3}={}){
  const video=kind==='video',tools=!video?['image_gen']:first?['image_to_video']:['image_gen','image_to_video'],want=video?'image_to_video':'image_gen',ask=path.join(cwd,'ask.txt'),ratio=SHAPES[shape].ratio;let start='';
  if(first){start=path.join(cwd,'start'+path.extname(first).toLowerCase());await copyFile(first,start);}
  await writeFile(ask,!video?'Call the image_gen tool once with aspect_ratio "'+ratio+'" and the description below, word for word. Then stop.\n\n'+prompt
    :(first?'':'First call the image_gen tool once with aspect_ratio "'+ratio+'" to make the first frame of the video described below. Then c')+(first?'C':'')+'all the image_to_video tool once with '+(first?'image "'+start+'"':'that image')+', duration '+seconds+', and the description below as the motion. Then stop. Never try a tool twice.\n\n'+prompt);
  const child=spawn(exe,grokMediaArgs(ask,tools),{cwd,env:grokEnv(env),windowsHide:true,stdio:['ignore','pipe','pipe'],shell:false}),calls=new Map(),used={};let noise='',buffer='',why='',finish,failed;
  const made=new Promise((r,j)=>{finish=r;failed=j;});void made.catch(()=>{});
  child.stderr.setEncoding('utf8');child.stderr.on('data',s=>{noise=(noise+s).slice(-1500);});child.stdout.setEncoding('utf8');
  const read=l=>{
    let e;try{e=JSON.parse(l);}catch{return;}
    if(e.type==='tool_call'){const name=GROK_NAMES[e.toolName]||e.toolName;calls.set(e.toolCallId,name);used[name]=(used[name]||0)+1;if(!tools.includes(name))failed(fail('Grok tried something other than making this, so it was stopped.'));else if(used[name]>1)failed(fail('Grok’s first try did not work, so it was stopped before a second one'+(why?'. '+why:'.')));}
    if(e.type==='tool_call_update'){
      const name=calls.get(e.toolCallId),text=(Array.isArray(e.content)?e.content:[]).map(c=>c?.content?.text).filter(t=>typeof t==='string').join(' ');
      if(e.status==='completed'&&name===want){const at=grokFile(e);if(at)finish(at);else failed(fail('Grok made it, but did not say where. Look in the .grok folder in your user folder.'));}
      if(e.status==='failed')why=/SuperGrok|free or X Basic/i.test(text)?'Your Grok plan does not include this. It needs SuperGrok or another plan with pictures and video.':reason('Grok',text)||'Grok said: '+text.replace(/\s+/g,' ').slice(0,240);
    }
    if(e.type==='error')failed(fail(reason('Grok',e.message)||'Grok stopped before this was done.'));
    if(e.type==='end')failed(fail(why||'Grok made nothing. Try other words. Some requests are refused.'));
  };
  child.stdout.on('data',s=>{buffer+=s;let i;while((i=buffer.indexOf('\n'))>=0){read(buffer.slice(0,i));buffer=buffer.slice(i+1);}if(buffer.length>32*1024*1024)failed(fail('Grok sent more than the app can read.'));});
  child.once('close',()=>failed(fail(/not signed in/i.test(noise)?'Grok needs you to sign in first. Open Settings, then Agents.':reason('Grok',noise)||why||'Grok stopped before this was done. If this happens every time, update it.')));child.once('error',()=>failed(fail('Grok could not start.')));
  const abort=()=>failed(fail('You stopped this. It may still count toward your plan.'));signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();const clock=setTimeout(()=>failed(fail('Grok took too long, so it was stopped.')),wait);
  try{
    const file=await ownFile(await made,env.GROK_HOME||path.join(os.homedir(),'.grok'),video?['mp4']:['png','jpg','webp']);
    if(!file)throw fail('Grok made it, but the app could not read the file. Look in the .grok folder in your user folder.');return file;
  }finally{clearTimeout(clock);signal.removeEventListener('abort',abort);stop(child);}
}

// ---- The list of what is being made.
export function createMedia({dir,jobs,save,keep,codex,grok,comfy,recipe,told=()=>{},now=()=>new Date().toISOString(),makePicture=codexPicture,makeGrok=grokMedia}){
  const working=new Map();
  async function make(job,first,signal){
    if(job.tool==='comfy')return comfyJob(job,signal);
    const cwd=path.join(dir,job.id);await mkdir(cwd,{recursive:true});
    try{if(signal.aborted)throw fail('');const o={cwd,kind:job.kind,prompt:job.prompt,shape:job.shape,clear:job.clear,seconds:job.seconds,first,signal},got=job.tool==='codex'?await makePicture(codex(),o):await makeGrok(grok(),o);if(signal.aborted)throw fail('You stopped this. It may still count toward your plan.');job.paths=[(await keep(job,got.type,got.from())).path];}
    finally{await rm(cwd,{recursive:true,force:true,maxRetries:3}).catch(()=>{});}
  }
  async function comfyJob(job,signal){
    if(!job.ref){const flow=await recipe(job);job.ref=await comfy.start(flow,signal);if(signal.aborted&&signal.reason!=='closing')await comfy.stop(job.ref);await save();}
    const files=await comfy.wait(job.ref,signal);if(!files.length)throw fail('ComfyUI finished without a file. The workflow needs a part that saves its result.');job.paths=[];
    for(const f of files){const got=await comfy.fetchFile(f,signal);job.paths.push((await keep(job,got.type,got.from)).path);}
  }
  function follow(job,first){
    const stop=working.get(job.id)||new AbortController();working.set(job.id,stop);
    void make(job,first,stop.signal).then(()=>{job.status='done';delete job.error;},e=>{if(stop.signal.reason==='closing')return;job.status=stop.signal.aborted?'stopped':'failed';job.error=stop.signal.aborted&&job.tool==='comfy'?'':e.status?e.message:'Something went wrong while making this.';})
      .finally(async()=>{working.delete(job.id);if(stop.signal.reason==='closing')return;await save().catch(()=>{});if(job.status!=='stopped')told(job);});
  }
  async function start({tool,kind,prompt,name,to,shape='square',clear=false,seconds=6,recipe:id=null,recipeName='',license='',first=null}){
    if(!MAKERS[tool]?.kinds.includes(kind))throw fail('This tool cannot make that.',400);if(!SHAPES[shape]||![6,10].includes(seconds))throw fail('Unknown choice',400);
    if(tool==='codex'&&!codex())throw fail('Codex was not found. Check it in Settings.');if(tool==='grok'&&!grok())throw fail('Grok Build was not found. Check it in Settings.');
    if(working.size>=3)throw fail('Three things are being made already. Wait for one to finish.');
    const job={id:randomUUID(),tool,kind,prompt,name,to,shape,clear:!!clear,seconds,recipe:id,recipeName,license,status:'making',createdAt:now()};
    working.set(job.id,new AbortController());jobs.unshift(job);const old=jobs.slice(60).filter(j=>!working.has(j.id));for(const j of old)jobs.splice(jobs.indexOf(j),1);
    try{await save();}catch(e){working.delete(job.id);jobs.splice(jobs.indexOf(job),1);throw e;}follow(job,first);return job;
  }
  const find=id=>{const j=jobs.find(j=>j.id===id);if(!j)throw fail('That one is not in the list.',404);return j;};
  async function stop(id){const j=find(id);if(!working.has(id))throw fail('This one is not being made now.');working.get(id).abort('person');if(j.tool==='comfy'&&j.ref)await comfy.stop(j.ref);}
  async function forget(id){const j=find(id);if(working.has(id))throw fail('This one is still being made.');jobs.splice(jobs.indexOf(j),1);await save();}
  // ComfyUI goes on by itself while the app is closed, so its results are picked up again. The others end with the app.
  async function resume(){for(const j of jobs)if(j.status==='making'){if(j.tool==='comfy'&&j.ref)follow(j);else{j.status='failed';j.error='The app was closed before this was done.'+(j.tool==='comfy'?'':' It may still count toward your plan.');}}await rm(dir,{recursive:true,force:true}).catch(()=>{});await save();}
  return {start,stop,forget,resume,close(){for(const s of working.values())s.abort('closing');},busy:()=>working.size};
}
