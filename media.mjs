// Makes pictures, sound and video for the file library with tools the person already has.
// Codex and Grok Build use the person's own plan, never a key. ComfyUI is free and runs on this computer.
import {spawn as launch} from 'node:child_process';
import {createReadStream} from 'node:fs';
import {copyFile,mkdir,open,realpath,rm} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import {Readable} from 'node:stream';
import {reason} from './failures.mjs';
import {grokEnv as taskEnv,grokKit} from './grok.mjs';
import {codexWindows,outOfUsage} from './limits.mjs';
import {killTree} from './processes.mjs';
import {grokKey} from './reviewers.mjs';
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
// It speaks the same protocol as in tasks, because Grok Build 2 makes nothing in a run that cannot be asked. Its one question
// about the picture or video is answered here, since the person already pressed Make. Everything else is refused.
const GROK_NAMES={GenerateImage:'image_gen',GenerateVideo:'image_to_video',video_gen:'image_to_video',generate_video:'image_to_video'};
const grokFile=e=>e.rawOutput?.path||JSON.stringify([e.rawOutput??'',e.content??'']).match(/(?:[A-Za-z]:(?:\\\\|\/)|\/)[^"\n]*?\.(?:png|jpe?g|webp|mp4)\b/i)?.[0].replace(/\\\\/g,'\\');
export const grokEnv=env=>({...taskEnv(without(env,grokKey),null),GROK_DISABLE_API_KEY_AUTH:'1'});
export const grokMediaArgs=profile=>['--no-memory','--deny','MCPTool','--deny','Bash','--disable-web-search','agent','--no-leader','--agent-profile',profile,'stdio'];
export async function grokMedia(exe,{cwd,kind,prompt,shape='wide',seconds=6,first=null,signal},{env=process.env,spawn=launch,stop=killTree,wait=25*60e3}={}){
  const video=kind==='video',tools=!video?['image_gen']:first?['image_to_video']:['image_gen','image_to_video'],want=video?'image_to_video':'image_gen',ratio=SHAPES[shape].ratio,NOT='Do not read any file or skill, and do nothing else. ';let start='';
  if(first){start=path.join(cwd,'start'+path.extname(first).toLowerCase());await copyFile(first,start);}
  const ask=!video?'Make one picture with your image tool (image_gen, also called GenerateImage), aspect ratio "'+ratio+'", from the description below, word for word. '+NOT+'Then stop.\n\n'+prompt
    :(first?'':'First make one picture with your image tool (image_gen, also called GenerateImage), aspect ratio "'+ratio+'", as the first frame of the video described below. Then m')+(first?'M':'')+'ake one video with your video tool (image_to_video, also called GenerateVideo) from '+(first?'the picture "'+start+'"':'that picture')+', with its duration parameter set to '+seconds+' (seconds), and the description below as the motion. '+NOT+'Never try a tool twice. Then stop.\n\n'+prompt;
  const {plugin,profile}=await grokKit(path.join(cwd,'grok-kit'),null,false,false,{tools,unasked:['GenerateImage',...(video?['GenerateVideo']:[])]});
  const child=spawn(exe,grokMediaArgs(profile),{cwd,env:grokEnv(env),windowsHide:true,stdio:['pipe','pipe','pipe'],shell:false}),calls=new Map(),used={},asked=new Set();let noise='',why='',words='',live=false,refused=false,finish,failed;
  const made=new Promise((r,j)=>{finish=r;failed=j;});void made.catch(()=>{});
  child.stderr.setEncoding('utf8');child.stderr.on('data',s=>{noise=(noise+s).slice(-1500);});
  const nameOf=c=>{const n=c?._meta?.['x.ai/tool']?.name;return n?GROK_NAMES[n]||n:'';};
  const update=e=>{
    if(!live||!e)return;if(e.sessionUpdate==='agent_message_chunk'&&typeof e.content?.text==='string')words=(words+e.content.text).slice(-600);
    if(!/^tool_call/.test(e.sessionUpdate))return;
    const name=nameOf(e)||calls.get(e.toolCallId)||'';
    if(name&&!calls.has(e.toolCallId)){calls.set(e.toolCallId,name);if(tools.includes(name)){used[name]=(used[name]||0)+1;if(used[name]>1)return failed(fail('Grok’s first try did not work, so it was stopped before a second one'+(why?'. '+why:'.')));}}
    const text=(Array.isArray(e.content)?e.content:[]).map(c=>c?.content?.text).filter(t=>typeof t==='string').join(' ');
    if(e.status==='completed'&&name===want){const at=grokFile(e);if(at)finish(at);else failed(fail('Grok made it, but did not say where. Look in the .grok folder in your user folder.'));}
    else if(e.status==='completed'&&name!=='search_tool'&&!tools.includes(name)&&!asked.has(e.toolCallId))failed(fail('Grok did something other than making this without asking, so it was stopped.'));
    if(e.status==='failed'&&tools.includes(name))why=/SuperGrok|free or X Basic/i.test(text)?'Your Grok plan does not include this. It needs SuperGrok or another plan with pictures and video.':reason('Grok',text)||(text.trim()?'Grok said: '+text.replace(/\s+/g,' ').slice(0,240):'');
  };
  // The question may hold no more than a title, so the step it belongs to says what it is about.
  const permission=p=>{
    const call=p.toolCall||{},name=calls.get(call.toolCallId)||nameOf(call),own=nameOf(call),pick=k=>(p.options||[]).find(o=>o.kind===k)?.optionId,once=pick('allow_once'),file=call.rawInput?.target_file;
    const ok=!asked.has(call.toolCallId)&&(tools.includes(name)&&(!own||own===name)&&!['edit','execute','delete','move'].includes(call.kind)||!!start&&own==='read_file'&&typeof file==='string'&&path.resolve(cwd,file)===start);
    if(ok&&once){asked.add(call.toolCallId);return {outcome:{outcome:'selected',optionId:once}};}
    refused=true;const no=pick('reject_once');return {outcome:no?{outcome:'selected',optionId:no}:{outcome:'cancelled'}};
  };
  const line=talk(child,{name:'Grok',tell:(m,p)=>{if(m==='session/update')update(p.update);},asked:(m,p)=>{if(m!=='session/request_permission')throw Error();return permission(p);}});
  const abort=()=>failed(fail('You stopped this.'+(live?' It may still count toward your plan.':'')));signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();const clock=setTimeout(()=>failed(fail('Grok took too long, so it was stopped.')),wait);
  const go=async()=>{
    const hello=await line.ask('initialize',{protocolVersion:1,clientInfo:{name:'blockdevstudio',version:'1'},clientCapabilities:{}});
    if(hello._meta?.defaultAuthMethodId==='xai.api_key')throw fail('Grok Build is signed in with a key, which can cost money per use. Sign in with your Grok or Cursor account instead.');
    const {sessionId,models}=await line.ask('session/new',{cwd,mcpServers:[],_meta:{pluginDirs:[plugin]}}),model=models?.currentModelId;
    if(model&&!/^(?:grok|composer)(?:$|[-_.\d])/i.test(model))throw fail('Grok Build would use the model '+model+' from another company, which can cost money on top of your plan. Choose a Grok model in Grok Build first.');
    if(signal.aborted)return;live=true;let text=ask;
    for(let turn=0;turn<3;turn++){refused=false;await line.ask('session/prompt',{sessionId,prompt:[{type:'text',text}]});if(!refused||why||Object.keys(used).length)break;text='That step was not allowed. Go on without it, and make only what was asked for.';}
    throw fail(why||(words.trim()?'Grok made nothing. It said: '+words.trim().replace(/\s+/g,' ').slice(-240):'Grok made nothing. Try other words. Some requests are refused.'));
  };
  go().catch(e=>failed(e.status?e:fail(e.code===-32000||/not signed in/i.test(noise)?'Grok needs you to sign in first. Open Settings, then Agents.':reason('Grok',e.message)||reason('Grok',noise)||why||'Grok stopped before this was done. If this happens every time, update it.')));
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
