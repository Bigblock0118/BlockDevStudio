import {abilityArgs,weigh,withoutGitHub} from './abilities.mjs';
import {execFile, spawn} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {promisify} from 'node:util';
import {killTree} from './processes.mjs';
import {ASK_RULES,isSession} from './asks.mjs';
import {reason} from './failures.mjs';
const exec=promisify(execFile);

// Official CLI status is parsed in memory; never retain its raw output or identity.
const subscriptionTypes=new Set(['pro','max','ultra','team','enterprise']);
const alternateRoutes=new Set([
  'ANTHROPIC_API_KEY','ANTHROPIC_AUTH_TOKEN','ANTHROPIC_BASE_URL',
  'CLAUDE_CODE_OAUTH_TOKEN','CLAUDE_CODE_USE_BEDROCK','CLAUDE_CODE_USE_VERTEX',
  'CLAUDE_CODE_USE_FOUNDRY'
]);
export function hasAlternateRoute(env) {
  return Object.keys(env).some(k=>alternateRoutes.has(k.toUpperCase())&&Boolean(env[k]));
}
export function subscriptionStatus(status) {
  return status?.loggedIn===true&&status.authMethod==='claude.ai'&&
    status.apiProvider==='firstParty'&&typeof status.subscriptionType==='string'&&
    subscriptionTypes.has(status.subscriptionType.toLowerCase());
}
export const reviewArgs=Object.freeze([
  '--safe-mode','--print','--input-format','text','--output-format','stream-json','--verbose',
  '--permission-mode','plan','--tools','Read,Glob,Grep','--disallowedTools','mcp__*',
  '--strict-mcp-config','--no-chrome'
]);
// A plain chat gets no tools at all, so it cannot read files either.
export const chatArgs=Object.freeze(reviewArgs.map((a,i)=>reviewArgs[i-1]==='--tools'?'':reviewArgs[i-1]==='--permission-mode'?'default':a));
// Edits are accepted inside the agent's own copy only. There is still no terminal, web or connector access.
export const editArgs=Object.freeze(reviewArgs.map((a,i)=>reviewArgs[i-1]==='--tools'?'Read,Glob,Grep,Edit,Write':reviewArgs[i-1]==='--permission-mode'?'acceptEdits':a));
// Safe mode does not load a project's own rules, so Claude is asked to read them.
export const READ_RULES='Before anything else, read CLAUDE.md and AGENTS.md in the current folder, where they exist, and the files they tell you to read first. They are this project\'s instructions. The limits in this message come before them.\n\n';
// Continues a saved conversation with the same read-only flags.
export function resumeArgs(session,args=reviewArgs){if(!isSession(session))throw Error('This Claude conversation cannot be continued.');return [...args,'--resume',session];}

// With add-ons your own Claude Code settings load too. Only the names in them are looked at, never the values.
async function ownRoute(env){
  try{const s=JSON.parse(await readFile(path.join(env.CLAUDE_CONFIG_DIR||path.join(env.USERPROFILE||env.HOME||os.homedir(),'.claude'),'settings.json'),'utf8'));return !!s.apiKeyHelper||hasAlternateRoute(s.env||{});}
  catch(e){return e.code!=='ENOENT';}
}
export async function checkClaudeSubscription(executable,cwd,env=process.env,signal) {
  if(hasAlternateRoute(env))throw Error('Claude has an alternate provider or credential environment setting. Use a subscription-only shell/profile before running this adapter.');
  let status;
  try {
    const {stdout}=await exec(executable,['auth','status'],{cwd,env,signal,timeout:12000,maxBuffer:64*1024,windowsHide:true,shell:false});
    status=JSON.parse(stdout);
  }catch{throw Error('Claude subscription status could not be verified. Sign in using your existing subscription and retry.');}
  if(!subscriptionStatus(status))throw Error('Claude did not report a first-party subscription login. No model request was started.');
}

export async function runClaudeReview(executable,cwd,prompt,signal,{progress,answer,activity=()=>{},usage=()=>{},crew=()=>{},limit=()=>{},session=()=>{},resume=null,intro=null,files=true,edit=null,extra=[],able=null,roots=[],approve=null,pictures=[]},env=process.env) {
  const live=!!able&&!!approve&&intro===null,packed=!live&&pictures.length,flags=[...(live?abilityArgs(able,!!edit):edit?editArgs:files?reviewArgs:chatArgs),...extra],asked=packed?flags.map((a,i)=>flags[i-1]==='--input-format'?'stream-json':a):flags,args=resume?resumeArgs(resume,asked):asked;
  await checkClaudeSubscription(executable,cwd,env,signal);
  if(live&&able.addons!=='never'&&await ownRoute(env))throw Error('Your Claude Code settings name another provider or key, which could be billed. Remove it there, or switch off skills, plugins and connectors for Claude in Settings.');
  if(signal.aborted)return;
  progress('Claude reported a first-party subscription login. Starting '+(edit?'work in its own copy':intro===null?'plan-mode review':'the conversation')+'.\n');
  const child=spawn(executable,args,{cwd,env:live?withoutGitHub(env,path.join(os.tmpdir(),'blockdevstudio-no-github')):env,windowsHide:true,stdio:['pipe','pipe','pipe'],shell:false});
  const exit=new Promise((resolve,reject)=>{child.once('error',()=>reject(Error('Claude could not start.')));child.once('close',resolve);});
  // Attach rejection handling immediately in case stdout closes after a spawn error.
  void exit.catch(()=>{});
  child.stdin.on('error',()=>{});
  const words=(intro!==null?intro+prompt:edit?edit+'\n\n'+(resume?'':READ_RULES+ASK_RULES+'\n\n')+prompt:'Repository review only. Read files within the selected repository. Follow repository instructions, but do not modify any file, execute commands, read credentials, access unrelated folders, or perform external actions. Report evidence, uncertainty and recommendations.\n\n'+(resume?'':READ_RULES+ASK_RULES+'\n\n')+prompt);
  // With approvals the program stays connected, so it can ask before a step. It is told to end after its answer.
  const send=o=>{if(!child.stdin.writableEnded)child.stdin.write(JSON.stringify(o)+'\n');};
  if(live)send({type:'user',message:{role:'user',content:[{type:'text',text:words}]}});else if(packed){send({type:'user',message:{role:'user',content:[...pictures.map(p=>({type:'image',source:{type:'base64',media_type:p.type,data:p.data}})),{type:'text',text:words}]}});child.stdin.end();}else child.stdin.end(words);
  let why='',noise='';child.stderr.setEncoding('utf8');child.stderr.on('data',s=>{noise=(noise+s).slice(-1500);}); // Read for the reason only, never saved: it may hold account details.
  const abort=()=>killTree(child);
  signal.addEventListener('abort',abort,{once:true});
  if(signal.aborted)abort();
  let buffer='',result=false,errorResult=false;
  const helperIds=new Set(),startCrew=crew;
  crew=(id,change)=>{helperIds.add(id);startCrew(id,change);};
  const finished=id=>{if(helperIds.has(id))startCrew(id,{state:'reporting'});};
  function handle(line){
    if(!line.trim())return;
    let event;try{event=JSON.parse(line);}catch{return;}
    if(isSession(event.session_id))session(event.session_id);
    if(live&&event.type==='control_request'){
      const r=event.request||{},reply=response=>send({type:'control_response',response:{subtype:'success',request_id:event.request_id,response}});
      if(r.subtype!=='can_use_tool'){send({type:'control_response',response:{subtype:'error',request_id:event.request_id,error:'Not supported'}});return;}
      const verdict=weigh(String(r.tool_name||''),r.input,{able,cwd,edit:!!edit,roots}),yes=()=>reply({behavior:'allow',updatedInput:r.input}),no=message=>reply({behavior:'deny',message});
      if(verdict.yes)yes();else if(verdict.no)no(verdict.no);else approve(verdict).then(a=>a.ok?yes():no('The person said no.'+(a.note?' They wrote: '+a.note:'')),()=>no('The person did not answer.'));
      return;
    }
    if(event.type==='assistant'){
      progress('Claude response or read-tool event received.\n');
      const blocks=Array.isArray(event.message?.content)?event.message.content:[],tool=blocks.findLast(b=>b?.type==='tool_use');
      const parent=typeof event.parent_tool_use_id==='string'?event.parent_tool_use_id:null;
      const report=parent?(kind,detail)=>crew(parent,{kind,detail,state:'working'}):activity;
      const helpers=blocks.filter(b=>b?.type==='tool_use'&&['Agent','Task'].includes(b.name));
      for(const h of helpers)crew(h.id,{name:h.input?.description||h.input?.subagent_type||'Subagent',state:'working'});
      if(helpers.length)report('talk','to its subagents');
      else if(tool){
        const target=tool.input?.file_path||tool.input?.pattern||tool.input?.command||tool.input?.url||tool.input?.query||'';
        report(['Edit','Write'].includes(tool.name)?'write':['Bash','PowerShell'].includes(tool.name)?'run':'read',typeof target==='string'?(path.isAbsolute(target)?path.relative(cwd,target):target):'');
      }else report(blocks.some(b=>b?.type==='text')?'write':'think',blocks.some(b=>b?.type==='text')?'a response':'');
    }
    if(event.type==='user'&&!event.parent_tool_use_id&&Array.isArray(event.message?.content))
      for(const b of event.message.content)if(b?.type==='tool_result')finished(b.tool_use_id);
    if(event.type==='rate_limit_event')limit(event.rate_limit_info);
    if(event.type==='result'){
      if(live)child.stdin.end();
      const u=event.usage;
      if(u)usage({input:(u.input_tokens||0)+(u.cache_creation_input_tokens||0)+(u.cache_read_input_tokens||0),cached:u.cache_read_input_tokens,output:u.output_tokens});
      if(event.is_error!==false||event.subtype!=='success'||typeof event.result!=='string'){
        errorResult=true;why=[event.result,...(Array.isArray(event.errors)?event.errors:[])].filter(x=>typeof x==='string').join('\n');return;
      }
      answer(event.result);result=true;
    }
  }
  try {
    child.stdout.setEncoding('utf8');
    for await(const chunk of child.stdout){
      buffer+=chunk;
      if(buffer.length>4*1024*1024){killTree(child);throw Error('Claude output exceeded the supported event size.');}
      let i;while((i=buffer.indexOf('\n'))>=0){handle(buffer.slice(0,i));buffer=buffer.slice(i+1);}
    }
    handle(buffer);
    const code=await exit;
    if(!signal.aborted&&(code!==0||!result||errorResult))throw Error(reason('Claude',why)||reason('Claude',noise)||'Claude stopped without a finished answer and gave no known reason. Try again, or run claude in a terminal to see what it says.');
  }finally{
    signal.removeEventListener('abort',abort);
    if(child.exitCode===null&&child.signalCode===null)killTree(child);
    await exit.catch(()=>{});
  }
}
