// Copilot, Gemini and Grok Build working with your live yes or no. Their official programs speak the Agent Client Protocol:
// before a command, a change or a web page the program asks this app, which allows it, refuses it, or shows it to you.
import {spawn as start} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {weigh,withoutGitHub} from './abilities.mjs';
import {isSession} from './asks.mjs';
import {reason} from './failures.mjs';
import {grokArgs,grokEnv,grokKit} from './grok.mjs';
import {isLocal,localEnv,localKit,LOCALS,localSteps,roomy,sameStep} from './locals.mjs';
import {killTree} from './processes.mjs';
import {paidRoute} from './reviewers.mjs';
import {decide,leave,talk} from './talk.mjs';

const on=(able,w)=>!!able?.[w]&&able[w]!=='never';
// Copilot is told about these tools only. Ones that type into a running command are left out, since they may not ask.
const shells=['bash','powershell'],COPILOT={read:['view','grep','glob'],edit:['create','edit','apply_patch'],commands:shells.flatMap(s=>[s,...['read','stop','list'].map(v=>v+'_'+s)]),web:['web_fetch'],helpers:['task','read_agent','list_agents']};
// Of the add-ons only the person's own connectors are named, and ones the project brings are kept from starting.
export function copilotLiveArgs(able,edit,use,{connectors=[],keepOut=[]}={}){
  const tools=[...COPILOT.read,...(edit?COPILOT.edit:[]),...['commands','web','helpers'].filter(w=>on(able,w)).flatMap(w=>COPILOT[w]),...(on(able,'addons')?['skill',...connectors.filter(c=>!keepOut.includes(c))]:[])];
  const not=[...(edit?[]:['write']),...(on(able,'commands')?[]:['shell']),...(on(able,'web')?[]:['url']),'memory'];
  return ['--acp','--model',use?.model||'auto',...(use?.effort?['--reasoning-effort',use.effort]:[]),...tools.map(t=>'--available-tools='+t),...not.map(t=>'--deny-tool='+t),'--disable-builtin-mcps',...(on(able,'addons')?keepOut:[...new Set([...connectors,...keepOut])]).map(n=>'--disable-mcp-server='+n),'--disallow-temp-dir','--no-auto-update','--secret-env-vars=COPILOT_GITHUB_TOKEN'];
}
// Its sandbox keeps commands inside the copy and off the internet.
export const geminiLiveArgs=dirs=>['acp','--sandbox',...dirs.map(d=>'--add-dir='+d)];

const word=(o,...names)=>{for(const n of names)if(typeof o?.[n]==='string'&&o[n].trim())return o[n];return '';};
// A program may read ~ as your home folder, so it must not pass for a folder in the project.
const place=p=>{if(/^~(?=$|[\\/])/.test(p))return path.join(os.homedir(),p.slice(1));if(!/^file:/i.test(p))return p;try{return fileURLToPath(p);}catch{return p;}};
// Grok adds the name of the hook that asked to its titles.
const titleOf=c=>String(c?.title||'').replace(/ — hook '[\s\S]*$/,'');
// The places a search for files can reach: a pattern like {a,b}/*.gd is written out first, so each part is judged by itself.
// One that could lead out of its folder in a way a path does not show gives nothing, so it is refused.
export function globbed(pattern){
  let all=[pattern];
  for(let i=0;i<all.length;){
    const m=all[i].match(/\{([^{}]*,[^{}]*)\}/);if(!m){i++;continue;}
    all.splice(i,1,...m[1].split(',').map(p=>all[i].slice(0,m.index)+p+all[i].slice(m.index+m[0].length)));if(all.length>60)return [];
  }
  // Left over: ".." after a wildcard, groups like @(a|b), dots or slashes in [ ], unclear braces, and a colon that is not a drive's.
  const unclear=p=>/[*?[].*\.\.|[?*+@!]\(|\[[^\]]*[.\\/~:]|[{}]/.test(p)||p.slice(2).includes(':');
  all=[...new Set(all)];return all.some(unclear)?[]:all;
}
// Puts a step in the words the app's own rules use. What cannot be read clearly gives an empty list, which means no.
// first is what the program called the step when it began: Copilot names a connector only there, as "name-step".
export function stepsOf(call,{id='',connectors=[],first=''}={}){
  const raw=call?.rawInput&&typeof call.rawInput==='object'?call.rawInput:{},title=titleOf(call).slice(0,200);
  const files=[...new Set([word(raw,'fileName','file_path','filePath','path','TargetFile','AbsolutePath','target_file'),...(Array.isArray(call?.locations)?call.locations:[]).map(l=>l?.path),...(Array.isArray(call?.content)?call.content:[]).filter(c=>c?.type==='diff').map(c=>c.path)].filter(p=>typeof p==='string'&&p.trim()).map(place))];
  const tool=call?._meta?.['x.ai/tool'];
  if(id==='grok'){ // It names its steps more exactly than the protocol does. A step passes as its own only by what the program says, never by the model's words.
    if(['plan','background_task_action'].includes(tool?.kind))return [['Own',{}]]; // Its own list, and commands it started itself.
    if(tool?.name==='search_tool')return [['Own',{}]]; // Looks up which tools there are. Using one is a step of its own.
    if(tool?.name==='spawn_subagent')return [['Agent',{description:word(raw,'description')||title}]];
    if(tool?.kind==='list'||raw.variant==='ListDir')return globbed(word(raw,'target_directory')||'.').map(p=>['Read',{file_path:place(p)}]);
    if(call.kind==='search'&&typeof raw.pattern==='string')return [['Read',{file_path:place(word(raw,'path')||'.')}]];
  }
  if(id==='copilot'&&call?.kind==='other'){
    const from=connectors.filter(c=>first.startsWith(c+'-')).sort((a,b)=>b.length-a.length)[0];if(from)return [['mcp__'+from+'__'+first.slice(from.length+1),raw]];
    if(/^Using skill/.test(first)&&typeof raw.skill==='string')return [['Skill',{skill:raw.skill}]];
  }
  switch(call?.kind){
    case 'execute':{const command=word(raw,'command','CommandLine','command_line','commandLine');return command?[['Bash',{command,description:word(raw,'description')||(title===command?'':title)}]]:[];}
    case 'edit':case 'delete':case 'move':return files.map(f=>['Edit',{file_path:f}]);
    case 'read':case 'search':if(files.length)return files.map(f=>['Read',{file_path:f}]);
    // falls through: some programs count a web search as a search
    case 'fetch':{const url=word(raw,'url','Url','URL'),query=word(raw,'query','Query');return url?[['WebFetch',{url}]]:query&&call.kind!=='read'?[['WebSearch',{query}]]:[];}
    default:return /sub-?agent/i.test(title+' '+word(raw,'agent_type','subagent_type'))||word(raw,'agent_type','subagent_type')?[['Agent',{description:word(raw,'description')||title}]]
      // Gemini does not say which add-on a step belongs to, so its own words are shown. Its questions to a person come this way too and are no step.
      :id==='gemini'&&title.trim()&&(!call?.kind||call.kind==='other')&&!/^interaction_/.test(String(call?.toolCallId||''))?[['AddOn',{title:title.trim(),input:raw}]]:[];
  }
}
const KINDS={
  copilot:{name:'Copilot',signIn:'Copilot is not signed in for this. Open a terminal, run copilot login, then try again. A sign-in that comes only from GitHub’s own command line does not count here, because agents get no access to it.'},
  gemini:{name:'Gemini',signIn:'Gemini needs you to sign in again. Open Settings, then Agents.'},
  grok:{name:'Grok',signIn:'Grok Build needs you to sign in again. Open Settings, then Agents.'}
};
const tagged=o=>o?._meta?.['github.com/copilot']?.agentId;
export async function runLive(id,executable,cwd,prompt,signal,{able,edit=false,own:rules=null,connectors=[],keepOut=[],approve,roots=[],pictures=[],use=null,resume=null,trusted=false,kit='',files=true,textOnly=false,progress=()=>{},answer=()=>{},activity=()=>{},usage=()=>{},session=()=>{},crew=()=>{}},{env=process.env,spawn=start,stop=killTree,ready=roomy}={}){
  const mineToo=isLocal(id),{name,signIn}=mineToo?{name:LOCALS[id],signIn:LOCALS[id]+' asked for a sign-in, which it does not need here. Check that Ollama is running, then try again.'}:KINDS[id];
  if(!mineToo&&paidRoute[id](env))throw Error(name+' is set up with a key or another provider, which can cost money per use. BlockDevStudio only runs it on your own plan.');
  if(resume&&!isSession(resume))throw Error('This '+name+' conversation cannot be continued.');if(signal.aborted)return;
  const grok=id==='grok',kitted=grok?await grokKit(kit,able,edit,files):null,own=mineToo?await localKit(id,kit,await ready(use.model),able,edit):null;if(signal.aborted)return;
  const mine=own?localEnv(env,own.env):withoutGitHub(grok?grokEnv(env,able):Object.fromEntries(Object.entries(env).filter(([k])=>!/^COPILOT_(?:ALLOW_ALL|ASSISTED_APPROVAL)$/i.test(k))),path.join(os.tmpdir(),'blockdevstudio-no-github'));
  progress('Starting '+name+(edit?' in its own copy. It asks before each step you did not allow already.\n':' to read and report.\n'));
  const child=spawn(own?executable.command:executable,own?[...executable.prefix,...own.args]:id==='copilot'?copilotLiveArgs(able,edit,use,{connectors,keepOut}):grok?grokArgs(able,edit,use,kitted.profile):geminiLiveArgs(roots),{cwd,env:mine,windowsHide:true,stdio:['pipe','pipe','pipe'],shell:false});
  let noise='';child.stderr.setEncoding('utf8');child.stderr.on('data',s=>{noise=(noise+s).slice(-1500);}); // Read for the reason only, never saved.
  let live=false,said='',last='',me='',broken=null,refused=[],counted=[0,0,0];const calls=new Map(),helpers=new Set(),passed=new Set(),shown=new Set(),named=new Set();
  const names=new Map(),known=callId=>({id,connectors:connectors.filter(c=>!keepOut.includes(c)),first:names.get(callId)||''});
  // These agents are free to run any version, so a step that was done without a question stops them.
  const read=c=>own?localSteps(id,c,cwd):stepsOf(c,known(c.toolCallId)),join=(was,now)=>own?sameStep(was,now):{...was,...now};let nudged=false;
  // Grok asks before every step. One that was done without a question means the app's hook did not hold.
  const unasked=(call,c)=>{const [what]=stepsOf(c,{id})[0]||[];if(broken||passed.has(call)||c.status!=='completed'||!['Bash','Edit','Read','Agent','WebFetch'].includes(what)&&!(what==='WebSearch'&&!on(able,'web')))return;broken=Error('Grok took a step without asking first, so it was stopped. Its version may be too old or too new for this app. Look at the changes before you use them.');stop(child);};
  const merged=u=>{const c=join(calls.get(u.toolCallId),Object.fromEntries(Object.entries(u).filter(([,v])=>v!==null&&v!==undefined)));calls.set(u.toolCallId,c);return c;};
  // Small models can say that a refused step was done, so the app says first what was not.
  const denied=new Set(),told=c=>{const [what,i]=read(c)[0]||[];return String(i?.command||i?.file_path&&(what==='Edit'?'Change ':'Read ')+i.file_path||i?.url||c.title||'A step').replace(/\s+/g,' ').slice(0,200);};let noes=0;
  const show=()=>{const words=said.trim()||last;answer(denied.size&&words?'Not done, because it was refused:\n'+[...denied].map(d=>'- '+d).join('\n')+'\n\n'+words:words);};
  const update=u=>{
    if(!live||!u||signal.aborted)return; // Stopped means stopped, also while the program is still closing. A conversation that is carried on is first played back.
    const agent=tagged(u);
    if(own&&u._meta?.usage){const n=u._meta.usage;usage({input:Number(n.inputTokens)||0,cached:Number(n.cachedReadTokens)||0,output:Number(n.outputTokens)||0});} // Qwen Code counts with its words, the others at the end.
    if(u.sessionUpdate==='agent_message_chunk'){
      // Copilot also sends notes about files this way, without a message id. A subagent's words are for its own agent.
      if(agent||id==='copilot'&&!u.messageId||u.content?.type!=='text')return;said+=u.content.text;show();activity('write','a response');return;
    }
    if(u.sessionUpdate!=='tool_call'&&u.sessionUpdate!=='tool_call_update')return;
    if(textOnly){broken=Error(name+' attempted a tool during a text-only brainstorm and was stopped.');stop(child);return;}
    if(own)u={...u,locations:u.locations||[]};const was=calls.get(u.toolCallId),c=merged(u);if(grok)unasked(u.toolCallId,c);if(!was)names.set(u.toolCallId,String(u.title||''));
    const step=read(c)[0],what=step?.[0],done=['completed','failed'].includes(c.status);
    if(!was&&!agent&&said.trim()){last=said.trim();said='';}
    if(own&&!broken&&c.status==='completed'&&!passed.has(u.toolCallId)&&(['Bash','Edit','WebFetch'].includes(what)||id==='goose')){broken=Error(name+' took a step without asking first, so it was stopped. Its version may be too new for this app. Look at the changes before you use them.');stop(child);}
    if(!own&&what==='Bash'&&['completed'].includes(c.status)&&!passed.has(u.toolCallId)){
      passed.add(u.toolCallId);progress('Ran without asking: '+String(step[1].command).replace(/\s+/g,' ').slice(0,300)+'\n');
      // Copilot asks before every command. If one ran anyway, something answered for the person.
      if(id==='copilot'&&!trusted){broken=Error('Copilot ran a command without asking first, so it was stopped. A hook or a saved approval may have answered for you. Look at the changes before you use them.');stop(child);}
    }
    if(what==='Agent'){helpers.add(u.toolCallId);crew(u.toolCallId,done?{state:'reporting'}:{name:step[1].description||'Subagent',state:'working'});if(!agent)activity('talk','to its subagents');return;}
    const fresh=grok?!!c.kind&&!named.has(u.toolCallId):own?!!what&&!shown.has(u.toolCallId):!was;if(grok&&fresh)named.add(u.toolCallId); // Grok and the free agents say what a step is a moment after they name it.
    if(!fresh&&!done)return;shown.add(u.toolCallId);
    const target=what==='Bash'?step[1].command:step?.[1].file_path?path.relative(cwd,path.resolve(cwd,step[1].file_path)):step?.[1].url||step?.[1].query||'',kind=what==='Edit'?'write':what==='Bash'?'run':['Read','WebFetch','WebSearch'].includes(what)||['read','search'].includes(c.kind)?'read':'think';
    if(agent)crew(agent,{kind:done?'think':kind,detail:done?'':target,state:'working'});else activity(done?'think':kind,done?'':target);
    if(fresh)progress(name+': '+(kind==='write'?'changing a file':kind==='run'?'running a command':kind==='read'?'reading':'a step')+'\n');
  };
  const permission=async p=>{
    const call=join(calls.get(p.toolCall?.toolCallId),p.toolCall||{}),pick=k=>(p.options||[]).find(o=>o.kind===k)?.optionId;
    if(textOnly||!live||broken)return {outcome:{outcome:'cancelled'}}; // Stopping takes a moment on Windows, and no more questions may come up meanwhile.
    // Grok Build 2 asks about a search for files as if it read a folder, and leaves the pattern out. The step itself said it, so both count.
    const was=calls.get(call.toolCallId),listing=grok&&was?.rawInput?.variant==='ListDir'&&call.rawInput?.variant==='ReadFile',found=listing?read(was):[];
    const steps=listing?found.length?[...(call.rawInput.target_file===''?[]:read(call)),...found]:[]:read(call);
    const verdict=signal.aborted?{ok:false}:await decide(steps.map(([n,i])=>n==='Own'?{yes:true}:weigh(n,i,{able,cwd,edit,roots,own:rules})),approve).catch(()=>({ok:false,why:''}));
    if(signal.aborted)return {outcome:{outcome:'cancelled'}};
    if(verdict.why)progress('Refused: '+(titleOf(call)||'a step').replace(/\s+/g,' ').slice(0,200)+'. '+verdict.why+'\n');
    // Only ever for this one step. "Always" would be saved in the agent's own program.
    const once=pick('allow_once');if(verdict.ok&&once){passed.add(call.toolCallId);if(own)denied.delete(told(call));return {outcome:{outcome:'selected',optionId:once}};}
    refused.push((titleOf(call)||'A step').replace(/\s+/g,' ').slice(0,200)+': '+(verdict.why||'The person said no.'+(verdict.note?' They wrote: '+verdict.note:'')));
    if(own){
      denied.add(told(call));if(said||last)show();
      if(++noes>=6&&!broken){broken=Error(name+' kept trying steps that were refused, so it was stopped.');stop(child);}
    }
    const no=pick('reject_once');return no?{outcome:{outcome:'selected',optionId:no}}:{outcome:{outcome:'cancelled'}};
  };
  const line=talk(child,{name,tell:(m,p)=>{if(m!=='session/update')return;if(!me||p.sessionId===me)update(p.update);else if(grok&&live&&!signal.aborted&&/^tool_call/.test(p.update?.sessionUpdate))unasked(p.update.toolCallId,merged(p.update));},asked:(m,p)=>{if(m!=='session/request_permission')throw Error();return permission(p);}});
  const abort=()=>stop(child);signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();
  try{
    const hello=await line.ask('initialize',{protocolVersion:1,clientInfo:{name:'blockdevstudio',version:'1'},clientCapabilities:{}}),can=hello.agentCapabilities||{};
    if(resume&&!can.loadSession)throw Error('This '+name+' version cannot carry on a conversation. Update it, or start the task again.');
    if(hello._meta?.defaultAuthMethodId==='xai.api_key')throw Error('Grok Build is signed in with a key, which can cost money per use. Sign in with your Grok or Cursor account instead.');
    // A version that cannot take the hook refuses to start here, so nothing runs without your yes.
    const place={cwd,mcpServers:[],...(grok?{_meta:{pluginDirs:[kitted.plugin]}}:{})},made=resume?await line.ask('session/load',{sessionId:resume,...place}):await line.ask('session/new',place).catch(e=>{throw grok&&e.code!==undefined&&e.code!==-32000&&!reason(name,e.message)?Error('Grok Build did not accept the way this app asks you first, so nothing was started. Update Grok Build, then try again.'):e;});me=resume||made.sessionId;
    if(!isSession(me))progress('This conversation has no name the app can keep, so it cannot be carried on later.\n');else session(me);
    const options=Array.isArray(made.configOptions)?made.configOptions:[],free=options.find(o=>o.id==='allow_all');
    if(free&&free.currentValue!=='off'&&free.currentValue!==false)await line.ask('session/set_config_option',{sessionId:me,configId:'allow_all',value:'off'});
    const offers=(made.models?.availableModels||[]).map(m=>m?.modelId).filter(Boolean);if(grok&&use?.model&&offers.length&&!offers.includes(use.model))throw Error('Grok Build does not offer the model '+use.model+'. It offers '+offers.slice(0,12).join(', ')+'. Choose one in Settings, or leave it empty.');
    // Other companies' models can be billed on top of the plan, at the price per use.
    const model=grok&&(use?.model||made.models?.currentModelId);if(model&&!/^(?:grok|composer)(?:$|[-_.\d])/i.test(model))throw Error('Grok Build would use the model '+model+' from another company, which can cost money on top of your plan. Choose a Grok model for it in Settings, such as grok-4.7.');
    if(own?.mode&&made.modes?.currentModeId!==own.mode)await line.ask('session/set_mode',{sessionId:me,modeId:own.mode});
    if(id==='gemini'){
      // A conversation starts with the program's own standard, so the asking mode is set each time.
      if(made.modes?.currentModeId&&made.modes.currentModeId!=='default')await line.ask('session/set_mode',{sessionId:me,modeId:'default'});
      for(const [key,cats] of [['model',['model']],['effort',['thought_level','effort','reasoning_effort']]]){
        const want=use?.[key];if(!want)continue;const o=options.find(o=>cats.includes(o.category)||cats.includes(o.id)),flat=(o?.options||[]).flatMap(x=>x.options||[x]),hit=flat.find(x=>[x.value,x.name].some(v=>String(v).toLowerCase()===want.toLowerCase()));
        if(hit)await line.ask('session/set_config_option',{sessionId:me,configId:o.id,value:hit.value});else if(key==='model')throw Error('Gemini does not offer the model '+want+' when it changes files. Choose another in Settings, or leave it empty.');else progress('Gemini does not offer this effort level here, so its own standard is used.\n');
      }
    }
    if(signal.aborted)return;
    const images=can.promptCapabilities?.image?await Promise.all(pictures.map(async p=>({type:'image',mimeType:({'.png':'image/png','.gif':'image/gif','.webp':'image/webp'})[path.extname(p).toLowerCase()]||'image/jpeg',data:(await readFile(p)).toString('base64')}))):[];
    live=true;let words=[...images,{type:'text',text:prompt}];
    // A no can end Copilot's turn at once. It is then told why and goes on, a limited number of times.
    for(let turn=0;;turn++){
      refused=[];const r=await line.ask('session/prompt',{sessionId:me,prompt:words});if(signal.aborted)return;
      // The counts cover everything since the program started, so only what is new is added. Grok counts each turn by itself.
      const spent=r._meta?.usage;if(grok&&spent)usage({input:Number(spent.inputTokens)||0,cached:Number(spent.cachedReadTokens)||0,output:Number(spent.outputTokens)||0});
      else if(r.usage){const now=[r.usage.inputTokens,r.usage.cachedReadTokens,r.usage.outputTokens].map(n=>Number(n)||0),[input,cached,output]=now.map((n,i)=>n-(n>=counted[i]?counted[i]:0));counted=now;usage({input,cached,output});}
      if(broken)throw broken;
      if(r.stopReason!=='end_turn'&&!(r.stopReason==='cancelled'&&refused.length))throw Error(({refusal:name+' refused to go on with this.',max_tokens:name+' reached the longest answer it can give.',max_turn_requests:name+' reached the most steps it may take in one go.'})[r.stopReason]||name+' stopped before it was done.');
      // A small model sometimes ends with only its thoughts. Asked once more, it mostly answers.
      if(own&&!said.trim()&&!refused.length&&!nudged){nudged=true;words=[{type:'text',text:'You ended without an answer. Finish the task if something is left, then say in plain words what you did or found.'}];continue;}
      if(said.trim()||!refused.length)break;
      if(turn>=12)throw Error(name+' kept trying steps that were refused, so it was stopped.');
      words=[{type:'text',text:'This step was not allowed:\n'+refused.map(t=>'- '+t).join('\n')+'\nDo not try it again in another form. Go on with the rest of the task another way, or end with what you did and what is missing.'}];
    }
    show();if(!said.trim()&&!last)throw Error(name+' finished without an answer.');
  }catch(e){
    if(signal.aborted)return;if(broken)throw broken;
    if(e.code===-32000)throw Error(signIn);if(e.code===undefined&&!/stopped before it was done|could not start/.test(e.message))throw e;
    throw Error(reason(name,e.code===undefined?'':e.message)||reason(name,noise)||(e.code===undefined?e.message+' If this happens every time, update '+name+'.':name+' reported a problem. Check that it is up to date, then try again.'));
  }finally{
    signal.removeEventListener('abort',abort);for(const h of helpers)crew(h,{state:'reporting'});
    if(signal.aborted||broken)stop(child);else await leave(child,stop);
  }
}
