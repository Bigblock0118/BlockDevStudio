// Grok Build, which now includes Cursor's command line agent. By itself it reads files and runs simple commands without
// asking. So this app gives it one small hook that answers "ask" to every step, and each step then reaches this app.
import {execFile} from 'node:child_process';
import {mkdir,readFile,rename,writeFile} from 'node:fs/promises';
import path from 'node:path';

const on=(able,w)=>!!able?.[w]&&able[w]!=='never',NAME='blockdevstudio-ask';
const TOOLS={read:['read_file','grep','list_dir','todo_write'],edit:['search_replace','write'],commands:['run_terminal_cmd','get_task_output','wait_tasks','kill_task'],helpers:['task','get_task_output','wait_tasks','kill_task'],web:['web_fetch','web_search']};
export const grokTools=(able,edit,files=true)=>[...new Set([...(files?TOOLS.read:['todo_write']),...(edit?TOOLS.edit:[]),...['commands','helpers','web'].filter(w=>on(able,w)).flatMap(w=>TOOLS[w])])];
// Starts one program with fixed arguments and no shell. On Windows "type" is part of cmd, so cmd is that program.
export const hookFor=(file,{win=process.platform==='win32',env=process.env}={})=>({type:'command',command:win?path.win32.join(env.SystemRoot||env.SYSTEMROOT||'C:\\Windows','System32','cmd.exe'):'/bin/cat',args:win?['/d','/c','type',file]:[file],timeout:20,failClosed:true});
// Grok Build 2 finds some tools, web search among them, only by looking them up first, and that look-up fails when a hook asks.
// It only lists names, so the hook takes every tool but this one. A picture or video tool fails the same way, so a run that
// makes one names it here too, and Grok's own question about it reaches the app instead.
const LOOKUP='GetDynamicTools';
// A pattern for every name but these. Written without "not", which Grok's patterns do not have.
export function everyToolBut(...names){
  const any='[\\s\\S]',go=left=>{const heads=[...new Set(left.filter(Boolean).map(n=>n[0]))];if(!heads.length)return any+'+';
    return '(?:'+(left.includes('')?'':'|')+'[^'+heads.join('')+']'+any+'*|'+heads.map(h=>h+go(left.filter(n=>n[0]===h).map(n=>n.slice(1)))).join('|')+')';};
  return '^'+go(names)+'$';
}
async function put(file,text){
  if(await readFile(file,'utf8').catch(()=>null)===text)return; // Two agents can start at once, so a file that is right is left alone.
  await mkdir(path.dirname(file),{recursive:true});const tmp=file+'.'+process.pid+'.'+Math.random().toString(36).slice(2)+'.tmp';await writeFile(tmp,text);await rename(tmp,file).catch(async e=>{if(await readFile(file,'utf8').catch(()=>null)!==text)throw e;});
}
// The folder stays in the app's data, because a carried-on conversation looks for it again.
export async function grokKit(dir,able,edit,files=true,{tools=grokTools(able,edit,files),unasked=[]}={}){
  const plugin=path.join(dir,'ask'),answer=path.join(plugin,'ask.json'),about=JSON.stringify({name:NAME,version:'1.0.0',description:'Asks BlockDevStudio before each step'});
  await put(answer,JSON.stringify({decision:'ask',reason:'BlockDevStudio'}));
  for(const at of ['','.grok-plugin','.claude-plugin'])await put(path.join(plugin,at,'plugin.json'),about);
  await put(path.join(plugin,'hooks','hooks.json'),JSON.stringify({hooks:{PreToolUse:[{matcher:everyToolBut(LOOKUP,...unasked),hooks:[hookFor(answer)]}]}}));
  const profile=path.join(dir,'profile-'+(['commands','helpers','web'].filter(w=>on(able,w)).map(w=>w[0]).join('')||'x')+(edit?'-edit':files?'-read':'-talk')+'.md');
  await put(profile,'---\nname: blockdevstudio\ndescription: Works in BlockDevStudio\npermissionMode: default\ntools: ['+tools.join(', ')+']\ndisallowedTools: [search_tool, use_tool]\n---\n');
  return {plugin,profile};
}
export function grokArgs(able,edit,use,profile){
  // A subagent is not held to the profile's tools, but each of its steps asks too. With "Edit" denied none could start.
  // Connectors of the Grok account, GitHub among them, come along whatever the settings say. Only this rule keeps them shut.
  return ['--no-memory','--deny','MCPTool',...(on(able,'web')?[]:['--disable-web-search']),...(edit||on(able,'helpers')?[]:['--deny','Edit']),...(on(able,'commands')?[]:['--deny','Bash']),
    'agent','--no-leader','--agent-profile',profile,...(use?.model?['-m',use.model]:[]),...(use?.effort?['--reasoning-effort',use.effort]:[]),'stdio'];
}
// Settings from elsewhere that could skip the question, or load someone else's hooks and connectors, are left out.
const DROP=/^GROK_(?:CONFIG|CONFIG_PATH|AGENT|DEFAULT_SELECTED_PERMISSION|SANDBOX_AUTO_ALLOW_BASH)$/i;
export function grokEnv(env,able){
  const web=on(able,'web')?'1':'0',set={GROK_MEMORY:'0',GROK_WORKFLOWS:'0',GROK_DISABLE_AUTOUPDATER:'1',GROK_CLAUDE_HOOKS_ENABLED:'0',GROK_CURSOR_HOOKS_ENABLED:'0',GROK_CLAUDE_MCPS_ENABLED:'0',GROK_CURSOR_MCPS_ENABLED:'0',GROK_MANAGED_MCPS_ENABLED:'0',GROK_FOLDER_TRUST:'1',GROK_ASK_LOCAL_READS:'0',GROK_WEB_FETCH:web,GROK_BACKEND_SEARCH:web};
  return {...Object.fromEntries(Object.entries(env).filter(([k])=>!DROP.test(k)&&!Object.hasOwn(set,k.toUpperCase()))),...set};
}
// ---- What is left of the plan. The command reads the account's limit and starts no conversation.
const run=(file,args)=>new Promise(resolve=>execFile(file,args,{timeout:15000,maxBuffer:64*1024,windowsHide:true,shell:false},(e,out='')=>resolve({ok:!e,out})));
export function grokUsage(text){
  let u;try{u=JSON.parse(text);}catch{return null;}if(!u||typeof u!=='object')return null;
  if(['apiKey','modelEndpoint'].includes(u.status))return {windows:[],paid:true,message:'Grok Build is signed in with a key or uses another provider, which can cost money per use.'};
  if(u.status==='managedByTeam')return {windows:[],message:'Your team manages this limit.'};
  if(u.status!=='ok'||!Number.isFinite(u.usedPercent))return {windows:[],message:'Grok Build did not say how much is used.'};
  const at=Date.parse(u.resetsAt),extra=['limited','unlimited','noPersonalLimit'].includes(u.payAsYouGo?.mode),label={weekly:'7 days',monthly:'Month'}[u.period]||'Limit';
  // Rounded down, so 99.6% does not count as used up.
  return {windows:[{id:'plan',label,used:Math.max(0,Math.min(100,Math.floor(u.usedPercent))),resetsAt:Number.isFinite(at)?at:null}],extra,message:extra?'Paid use past the limit is switched on in this account. No task starts once the limit is used up, but one that is already running can pass it and cost money. You can switch it off in your account.':''};
}
export async function readGrokLimits(file,exec=run){const r=await exec(file,['usage','--json']);return r.ok&&grokUsage(r.out)||{windows:[],message:'Grok Build could not say how much is used. It may need an update, or a new sign-in.'};}
