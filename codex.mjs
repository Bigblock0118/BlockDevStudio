// Codex changing files with your live yes or no, through the app-server its own editor extensions use.
// Its sandbox stays on: only its own copy can be written, and commands have no internet. To leave it, Codex asks this app.
import {spawn as start} from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import {risky,weigh,withoutGitHub} from './abilities.mjs';
import {limit,ruled} from './guardrails.mjs';
import {isSession} from './asks.mjs';
import {reason} from './failures.mjs';
import {killTree} from './processes.mjs';
import {codexWindows,outOfUsage} from './limits.mjs';
import {decide,leave,talk} from './talk.mjs';

const on=(able,w)=>!!able?.[w]&&able[w]!=='never';
// For work that only reads, Codex runs its one-shot program, which takes the same two settings.
// Its add-ons load by themselves. Switched off, they are kept out one by one. With "ask me" each connector step is asked about, also ones that only look.
export const codexAbilityArgs=(able,connectors=[])=>able?['-c','web_search="'+(on(able,'web')?'live':'disabled')+'"',...(on(able,'helpers')?[]:['-c','features.multi_agent=false']),
  ...(able.addons==='never'?['features.plugins=false','features.apps=false','skills.include_instructions=false',...connectors.map(n=>'mcp_servers.'+n+'.enabled=false')]:able.addons==='ask'?connectors.map(n=>'mcp_servers.'+n+'.default_tools_approval_mode="prompt"'):[]).flatMap(c=>['-c',c])]:[];
// Codex hands its command to a shell. The person should see the command, not the shell around it.
export function unwrap(command){
  // Only a shell from where shells are installed, so a program with a shell's name in the copy is shown in full.
  const home=String.raw`(?:(?:/usr(?:/local)?|/opt/homebrew)?/bin/|[a-z]:[\\/]+(?:windows|program files)[\\/][^"']*?|[a-z]:[\\/][^"']*?[\\/]windowsapps[\\/]+)?`;
  const m=String(command||'').match(new RegExp(`^["']?${home}(bash|zsh|sh|powershell|pwsh|cmd)(?:\\.exe)?["']?\\s+(?:-(?:NoProfile|NoLogo|NonInteractive)\\s+)*(?:-l?c|-Command|/c)\\s+([\\s\\S]+)$`,'i'));if(!m)return String(command||'');
  const t=m[2].trim(),q=t[0];if(!`"'`.includes(q)||t.at(-1)!==q||t.length<2)return t;
  const inner=t.slice(1,-1);return q==="'"?inner.replaceAll(`'\\''`,"'").replaceAll(`'"'"'`,"'"):inner.replace(/\\(["\\$`])/g,'$1');
}
const looks=a=>Array.isArray(a)&&a.length>0&&a.every(x=>['read','listFiles','search'].includes(x?.type));
// With rules of the person's own that stop commands, Codex asks about each one, so the app can keep to them.
const strict=own=>!!own?.steps?.some(r=>r.kind==='command'&&r.act!=='allow');
// Weighs one request from Codex. Anything the app does not know is a no.
export function weighCodex(method,p,{able,cwd,changes,edit=true,own=null}){
  if(method==='item/commandExecution/requestApproval'){
    if(p.kind&&p.kind!=='command')return [{no:'Typing into a running command is not available here.'}];
    const command=unwrap(p.command),net=p.networkApprovalContext,far=p.cwd&&path.relative(cwd,p.cwd).startsWith('..');
    if(!command&&!net)return [];
    // Without a reason it is the plain question before a command that stays in the sandbox.
    const leaves=able.commands==='auto'&&!strict(own)||!!p.reason||!!net||far,says=ruled(own,'command',command);
    if(!leaves&&!says&&able.commands==='auto')return [{yes:true}];
    if(!leaves&&!says&&looks(p.commandActions)&&!risky(command,cwd))return [{yes:true}];
    const v=weigh('Bash',{command:command||'connect to '+net.host,description:leaves?'Outside its sandbox: it can reach your other files and the internet.'+(p.reason?' '+p.reason:''):'',dangerouslyDisableSandbox:leaves},{able,cwd,edit,own,at:p.cwd||cwd,shell:net||/\bcmd(?:\.exe)?["']?\s+\/c\b/i.test(p.command||'')?'cmd':''});
    return [v.what?{...v,what:net?'connect to '+net.host:leaves?'run a command outside its sandbox':v.what,again:(leaves?'outside ':'')+v.again}:v];
  }
  if(method==='item/fileChange/requestApproval')return p.grantRoot||!changes?[]:changes.flatMap(c=>[c.path,c.kind?.move_path]).filter(Boolean).map(f=>weigh('Edit',{file_path:f},{able,cwd,edit,own}));
  if(method==='mcpServer/elicitation/request'&&p.mode!=='url'&&p._meta?.codex_approval_kind==='mcp_tool_call'){
    if(!on(able,'addons'))return [{no:'This is switched off for this agent.'}];
    if(/github/i.test(p.serverName+' '+(p._meta.connector_name||'')))return [{no:'GitHub is not reachable from here.'}];
    if(able.addons==='auto'&&limit(own,'connectors')==='auto')return [{yes:true}];
    return [{what:'use the connector '+String(p._meta.connector_name||p.serverName).slice(0,80),text:[p.message,p._meta.tool_params?JSON.stringify(p._meta.tool_params,null,1):''].filter(Boolean).join('\n').slice(0,6000),again:p.message?'Codex '+p.serverName+' '+String(p.message).slice(0,400):null,always:true}];
  }
  return [];
}
const TYPES={commandExecution:'command_execution',fileChange:'file_change',agentMessage:'agent_message',collabAgentToolCall:'collab_tool_call',webSearch:'web_search'},TOOLS={spawnAgent:'spawn_agent'};
const plain=i=>({...i,type:TYPES[i?.type]||i?.type,tool:TOOLS[i?.tool]||i?.tool,receiver_thread_ids:i?.receiverThreadIds,agents_states:i?.agentsStates&&Object.fromEntries(Object.entries(i.agentsStates).map(([k,v])=>[k,{...v,status:v?.status==='notFound'?'not_found':v?.status}]))});
export async function runCodex(exe,cwd,prompt,signal,{able,edit=true,own=null,connectors=[],approve,pictures=[],use=null,resume=null,textOnly=false,progress=()=>{},answer=()=>{},item=()=>{},usage=()=>{},session=()=>{}},{env=process.env,spawn=start,stop=killTree}={}){
  if(resume&&!isSession(resume))throw Error('This Codex conversation cannot be continued.');if(signal.aborted)return;
  const quiet=textOnly?['-c','features.shell_tool=false','-c','features.image_generation=false','-c','features.memory_tool=false']:[];
  const child=spawn(exe.command,[...exe.prefix,'app-server',...codexAbilityArgs(able,connectors),...quiet],{cwd,env:withoutGitHub(env,path.join(os.tmpdir(),'blockdevstudio-no-github')),windowsHide:true,stdio:['pipe','pipe','pipe'],shell:false});
  let noise='';child.stderr.setEncoding('utf8');child.stderr.on('data',s=>{noise=(noise+s).slice(-1500);}); // Read for the reason only, never saved.
  let me='',said='',why='',finish,failed;const files=new Map(),ended=new Promise((r,j)=>{finish=r;failed=j;});void ended.catch(()=>{});
  const tell=(method,p)=>{
    if(signal.aborted)return; // Stopped means stopped, also while the program is still closing.
    if(method==='item/started'||method==='item/completed'){
      const i=p.item||{};if(i.type==='fileChange')files.set(i.id,i.changes);
      if(p.threadId!==me)return; // A subagent's words are for its own agent.
      if(textOnly&&!['userMessage','reasoning','agentMessage','plan'].includes(i.type)){failed(Error('This brainstorm allows text only. Codex attempted a tool and was stopped.'));stop(child);return;}
      if(i.type==='userMessage'||i.type==='reasoning'&&method==='item/started')return;
      item(method==='item/started',plain(i));
      if(method==='item/completed'&&i.type==='agentMessage'&&i.text){said=(said+'\n'+i.text).trim();answer(said);}
    }
    if(method==='error'&&p.threadId===me&&typeof p.error?.message==='string'){why=p.error.message;progress('Codex reported a problem: '+why.slice(0,600)+(p.willRetry?' It tries again.':'')+'\n');}
    if(p.threadId!==me)return;
    if(method==='thread/tokenUsage/updated'&&p.tokenUsage?.total){const t=p.tokenUsage.total;usage({input:t.inputTokens,cached:t.cachedInputTokens,output:t.outputTokens});}
    if(method==='turn/completed'){const t=p.turn||{};if(t.status==='completed')finish();else failed(Error(t.error?.message||why||'stopped'));}
  };
  const asked=async(method,p)=>{
    const verdict=textOnly?{ok:false}:await decide(weighCodex(method,p,{able,cwd,edit,own,changes:files.get(p.itemId)}),approve).catch(()=>({ok:false,why:''})),ok=verdict.ok&&!signal.aborted;
    if(verdict.why)progress('Refused: '+(unwrap(p.command).replace(/\s+/g,' ').slice(0,200)||p.message||'a step')+'. '+verdict.why+'\n');
    switch(method){
      // Only ever for this one step. "For this session" and saved rules are not used.
      case 'item/commandExecution/requestApproval':case 'item/fileChange/requestApproval':return {decision:ok?'accept':'decline'};
      case 'item/permissions/requestApproval':return {permissions:{},scope:'turn'};
      case 'item/tool/requestUserInput':return {answers:{}};
      case 'mcpServer/elicitation/request':return {action:ok?'accept':'decline',content:ok?{}:null,_meta:null};
      default:throw Error('Not supported');
    }
  };
  const line=talk(child,{name:'Codex',tell,asked});child.once('close',()=>failed(Error('')));child.once('error',()=>failed(Error('could not start')));
  const abort=()=>stop(child);signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();
  try{
    await line.ask('initialize',{clientInfo:{name:'blockdevstudio',title:'BlockDevStudio',version:'1'}});line.say('initialized');
    if(textOnly){
      const {account}=await line.ask('account/read',{refreshToken:false});
      if(account?.type!=='chatgpt'||/usage_based|consumption/.test(account.planType||''))throw Error('This brainstorm needs Codex signed in to a ChatGPT subscription.');
      const snapshot=(await line.ask('account/rateLimits/read')).rateLimits,windows=codexWindows(snapshot);
      if(!windows.length||outOfUsage(windows).out)throw Error('Codex has no verified plan usage left for this brainstorm.');
      if(snapshot?.credits?.hasCredits||snapshot?.credits?.unlimited)throw Error('Codex has paid credits enabled. This brainstorm uses the plan only.');
    }
    // Asked as untrusted, the copy's own Codex settings and rules do not count. An agent could have written them.
    const policy={cwd,approvalPolicy:textOnly?'never':able.commands==='auto'&&!strict(own)||!edit?'on-request':'untrusted',approvalsReviewer:'user',...(use?.model?{model:use.model}:{})};
    const about={...policy,sandbox:edit?'workspace-write':'read-only',...(textOnly?{ephemeral:true}:{}),config:{projects:{[cwd]:{trust_level:'untrusted'}}}};
    const made=resume?await line.ask('thread/resume',{threadId:resume,...about}):await line.ask('thread/start',about);me=made.thread?.id;if(!isSession(me))throw Error('Codex gave its conversation no name.');session(me);
    await line.ask('turn/start',{threadId:me,...policy,...(use?.effort?{effort:use.effort}:{}),sandboxPolicy:edit?{type:'workspaceWrite',writableRoots:[],networkAccess:false,excludeTmpdirEnvVar:true,excludeSlashTmp:true}:{type:'readOnly',networkAccess:false},
      input:[...pictures.map(p=>({type:'localImage',path:p})),{type:'text',text:prompt,text_elements:[]}]});
    await ended;if(!said)throw Error('Codex finished without a response. Check its sign-in and the events above.');
  }catch(e){
    if(signal.aborted)return;if(textOnly||/^Codex (?:finished|gave|sent)/.test(e.message))throw e;
    throw Error(reason('Codex',why||e.message)||reason('Codex',noise)||'Codex stopped before it was done. The technical log may say why. If this happens every time, update Codex.');
  }finally{signal.removeEventListener('abort',abort);if(signal.aborted)stop(child);else await leave(child,stop);}
}
