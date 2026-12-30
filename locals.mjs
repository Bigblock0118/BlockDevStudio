// Four free, open coding agents that work with the models in Ollama on this PC: Goose, OpenCode, Qwen Code and Aider.
// Each can also use paid services. Here they never do: every start gets settings of the app's own, which name only Ollama on
// this PC, and no key or saved setting of yours goes along.
import {spawn as start} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {existsSync,readFileSync,statSync} from 'node:fs';
import {mkdir,readFile,rename,rm,stat,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {risky,withoutGitHub} from './abilities.mjs';
import {isSession} from './asks.mjs';
import {canUseTools} from './local.mjs';
import {killTree} from './processes.mjs';
import {findCommand,getModels,nativeExecutable,OLLAMA,ownModel} from './providers.mjs';

export const LOCALS=Object.freeze({goose:'Goose',opencode:'OpenCode',qwen:'Qwen Code',aider:'Aider'});
export const isLocal=id=>Object.hasOwn(LOCALS,id);
// The versions this was tried with. Newer ones may name their steps differently, and a step that cannot be read is refused.
export const PACKAGES=Object.freeze({goose:'@aaif/goose-acp@1.64.0',opencode:'opencode-ai@1.19.6',qwen:'@qwen-code/qwen-code@0.35.0'});
const ROOM=32768,on=(able,w)=>!!able?.[w]&&able[w]!=='never';

// ---- Finding them. npm's own start files are skipped, because they need a shell. What they would start is started directly.
const isFile=f=>{try{return statSync(f).isFile();}catch{return false;}};
export function findLocal(id,{env=process.env,win=process.platform==='win32',electron=!!process.versions.electron}={}){
  if(!isLocal(id))return null;const native=file=>nativeExecutable(file)?{command:file,prefix:[]}:null,home=env.USERPROFILE||'';
  if(!win)return native(findCommand([id],env,false));
  const modules=env.APPDATA?path.join(env.APPDATA,'npm','node_modules'):null,known=(...f)=>{const hit=f.filter(Boolean).find(isFile);return hit?{command:hit,prefix:[]}:null;},npm=(...p)=>modules&&path.join(modules,...p),bin=home&&path.join(home,'.local','bin');
  // Another well-known program is called goose too, so PATH is not asked for it.
  if(id==='goose')return known(npm('@aaif','goose-acp','node_modules','@aaif','goose-binary-win32-x64','bin','goose.exe'),npm('@aaif','goose-binary-win32-x64','bin','goose.exe'),bin&&path.join(bin,'goose.exe'));
  if(id==='opencode')return known(npm('opencode-ai','bin','opencode.exe'))||native(findCommand(['opencode'],env,true));
  if(id==='aider')return known(bin&&path.join(bin,'aider.exe'))||native(findCommand(['aider'],env,true));
  const pkg=npm('@qwen-code','qwen-code'),entry=pkg&&path.join(pkg,'cli-entry.js');if(!entry||!isFile(entry))return null;
  try{if(JSON.parse(readFileSync(path.join(pkg,'package.json'),'utf8')).name!=='@qwen-code/qwen-code')return null;}catch{return null;}
  const node=electron?findCommand(['node'],env,true):process.execPath;return nativeExecutable(node)?{command:node,prefix:[entry]}:null;
}

// ---- The model. These agents need one that can ask for steps.
export async function localModels({list=getModels,able=canUseTools}={}){
  const all=await list().catch(()=>[]),yes=await Promise.all(all.map(m=>able(m.name)));
  return all.filter((m,i)=>yes[i]).map(m=>({id:m.name,name:m.name,about:'Runs on this PC, free.'}));
}
// The app never picks among someone's models. It takes the one chosen in Settings, else the last one this agent worked with,
// else the only one there is. With more than that, the person chooses.
export function chosenModel(id,models,setting,tasks=[]){
  if(setting)return setting;const has=m=>models.some(x=>x.id===m),last=tasks.filter(t=>t.provider===id&&has(t.ran?.model)).sort((a,b)=>String(b.startedAt||b.createdAt||'').localeCompare(String(a.startedAt||a.createdAt||'')))[0];
  return last?last.ran.model:models.length===1?models[0].id:'';
}
// Ollama gives a program it does not know a short memory, too short for an agent's own instructions. The longer one belongs
// to the model, so the app keeps an entry of its own that uses the same files, takes no room, and is left out of the lists.
export async function roomy(model,{fetch:get=fetch}={}){
  const name=ownModel(model);let r;
  try{r=await get(OLLAMA+'/api/create',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model:name,from:model,parameters:{num_ctx:ROOM},stream:false}),signal:AbortSignal.timeout(60000),redirect:'error'});}catch{throw Error('Ollama did not answer. Check that it is running, then try again.');}
  if(!r.ok)throw Error('Ollama could not get '+model+' ready for this agent. Update Ollama, then try again.');await r.text();return name;
}

// ---- What each one is started with.
async function put(file,text){
  if(await readFile(file,'utf8').catch(()=>null)===text)return; // Two can start at once, so a file that is right is left alone.
  await mkdir(path.dirname(file),{recursive:true});const tmp=file+'.'+randomUUID().slice(0,8)+'.tmp';await writeFile(tmp,text);
  await rename(tmp,file).catch(async e=>{await rm(tmp,{force:true});if(await readFile(file,'utf8').catch(()=>null)!==text)throw e;});
}
// Settings and keys for any service stay out, so there is nothing a paid route could use.
const DROP=/KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|^(?:GOOSE|OPENCODE|QWEN|AIDER|LITELLM|OLLAMA|OPENAI|ANTHROPIC|GEMINI|GOOGLE|AZURE|AWS|DASHSCOPE|BAILIAN|OPENROUTER|XDG)_|_(?:BASE_URL|API_BASE)$|^NODE_OPTIONS$/i;
export function localEnv(env,own){
  const here='127.0.0.1,localhost',rest=Object.fromEntries(Object.entries(env).filter(([k])=>!DROP.test(k)&&!/^no_proxy$/i.test(k)&&!Object.keys(own).some(o=>o.toLowerCase()===k.toLowerCase())));
  return {...withoutGitHub(rest,path.join(os.tmpdir(),'blockdevstudio-no-github')),NO_PROXY:here,no_proxy:here,...own};
}
const V1=OLLAMA+'/v1';
export function openCodeConfig(model,able,edit){
  return {model:'ollama/'+model,small_model:'ollama/'+model,enabled_providers:['ollama'],share:'disabled',autoupdate:false,snapshot:false,
    // Everything not named here is off. A path outside the project is asked about by itself, whatever the step is.
    permission:{'*':'deny',read:{'*':'allow','*.env':'deny','*.env.*':'deny'},glob:'allow',grep:'allow',list:'allow',todowrite:'allow',external_directory:'ask',edit:edit?'ask':'deny',bash:on(able,'commands')?'ask':'deny',webfetch:on(able,'web')?'ask':'deny'},
    provider:{ollama:{npm:'@ai-sdk/openai-compatible',name:'Ollama',options:{baseURL:V1},models:{[model]:{name:model,tool_call:true,limit:{context:ROOM,output:8192}}}}}};
}
const EXTRAS=['apps','extensionmanager','summon','skills','todo','chatrecall','code_execution','tom','orchestrator'];
// Goose, OpenCode and Qwen Code all speak the Agent Client Protocol. mode is the one in which they ask.
export async function localKit(id,dir,model,able,edit){
  const at=path.join(dir,id);
  if(id==='goose'){
    await put(path.join(at,'config','config.yaml'),'extensions:\n'+[...EXTRAS.map(e=>[e,false]),['developer',true]].map(([e,yes])=>'  '+e+':\n    enabled: '+yes+'\n    type: platform\n    name: '+e+'\n    bundled: true\n').join(''));
    return {args:['acp'],mode:'approve',env:{GOOSE_PATH_ROOT:at,GOOSE_PROVIDER:'ollama',GOOSE_MODEL:model,OLLAMA_HOST:OLLAMA,GOOSE_MODE:'approve',GOOSE_CONTEXT_LIMIT:String(ROOM),GOOSE_DISABLE_KEYRING:'1',GOOSE_TELEMETRY_ENABLED:'false'}};
  }
  if(id==='opencode'){
    const own=k=>path.join(at,k);for(const k of ['data','config','state','cache'])await mkdir(own(k),{recursive:true});
    return {args:['acp','--pure'],env:{XDG_DATA_HOME:own('data'),XDG_CONFIG_HOME:own('config'),XDG_STATE_HOME:own('state'),XDG_CACHE_HOME:own('cache'),OPENCODE_DISABLE_MODELS_FETCH:'1',OPENCODE_DISABLE_AUTOUPDATE:'1',OPENCODE_DISABLE_PROJECT_CONFIG:'1',OPENCODE_DISABLE_CLAUDE_CODE:'1',OPENCODE_CONFIG_CONTENT:JSON.stringify(openCodeConfig(model,able,edit))}};
  }
  // With folder trust on, a project's own settings, hooks and connectors are left out. "ask" also covers commands it thinks only read.
  await put(path.join(at,'settings.json'),JSON.stringify({permissions:{ask:['Bash','Bash(*)','run_shell_command','WebFetch','web_fetch']},disableAllHooks:true,security:{folderTrust:{enabled:true}},memory:{enableManagedAutoMemory:false},telemetry:{enabled:false},privacy:{usageStatisticsEnabled:false},general:{enableAutoUpdate:false},model:{generationConfig:{contextWindowSize:ROOM}},ui:{enableFollowupSuggestions:false}}));
  const off=['agent','skill','ask_user_question','enter_plan_mode','exit_plan_mode','task_stop',...(edit?[]:['edit','write_file','notebook_edit']),...(on(able,'commands')?[]:['run_shell_command']),...(on(able,'web')?[]:['web_fetch'])];
  return {args:['--acp','--auth-type','openai','--model',model,'--approval-mode','default','--exclude-tools',...off],mode:'default',env:{QWEN_HOME:at,OPENAI_API_KEY:'ollama',OPENAI_BASE_URL:V1,OPENAI_MODEL:model}};
}

// ---- Reading their steps.
// A plain look at files inside the project. Goose has no other way to open one, so these need no card.
const LOOK=/^(?:cat|type|head|tail|ls|dir|wc|rg|grep|findstr|get-content|gc|get-childitem|gci|select-string|tree)(?:\s|$)|^sed\s+-n\s+(["']?)\d+(?:,\d+)?p\1\s/i;
const KEYS=/(?:^|[\s"'\\/=])(?:\.env(?!\.(?:example|sample|template)\b)|\.npmrc|\.pypirc|\.netrc|\.git-credentials|credentials|id_(?:rsa|dsa|ecdsa|ed25519))|\.(?:pem|key|pfx|p12|jks|keystore)\b/i;
export function onlyLooks(command,cwd){
  const c=String(command||'').trim().replace(/(?:\s*\|\s*(?:head|tail)(?:\s+-n?\s*\d+)?)+$/,'');
  return LOOK.test(c)&&!/[;&|`$<>\n\r(){}%~@]/.test(c)&&!/(?:^|[\s"'=\\/])\.\.(?:[\\/\s"']|$)/.test(c)&&!/\s--?(?:pre|f|file|follow|hostname-bin|search-zip)\b|\s\/[fg]:/i.test(c)&&!KEYS.test(c)&&!risky(c,cwd);
}
const word=(o,...names)=>{for(const n of names)if(typeof o?.[n]==='string'&&o[n].trim())return o[n];return '';};
const GOOSE={shell:'Bash',edit:'Edit',write:'Edit',tree:'Read',analyze:'Read',read_image:'Read'};
// The same words as stepsOf in acp.mjs. An empty list means the step could not be read, which is a no.
export function localSteps(id,call,cwd){
  const raw=call?.rawInput&&typeof call.rawInput==='object'?call.rawInput:{},files=[...new Set([word(raw,'file_path','filePath','filepath','path','source'),...(Array.isArray(call?.locations)?call.locations:[]).map(l=>l?.path),...(Array.isArray(call?.content)?call.content:[]).filter(c=>c?.type==='diff').map(c=>c.path)].filter(p=>typeof p==='string'&&p.trim()).map(p=>/^~(?=$|[\\/])/.test(p)?path.join(os.homedir(),p.slice(1)):p))];
  const command=word(raw,'command'),url=word(raw,'url','source');let what=null;
  if(id==='goose')what=GOOSE[call?._meta?.goose?.toolCall?.toolName]||null;
  else if(id==='opencode'&&Array.isArray(raw.directories)&&command)return [['Own',{}]]; // It asks about the folder first, and then about the command itself.
  else what={execute:'Bash',edit:'Edit',delete:'Edit',move:'Edit',read:'Read',search:'Read',fetch:'WebFetch'}[call?.kind]||null;
  if(what==='Bash')return !command?[]:onlyLooks(command,cwd)?[['Read',{file_path:cwd}]]:[['Bash',{command,description:word(raw,'description')}]];
  if(what==='Edit')return files.map(f=>['Edit',{file_path:f}]);
  if(what==='Read')return /^https?:/i.test(url)?[['WebFetch',{url}]]:files.length?files.map(f=>['Read',{file_path:f}]):[['Read',{file_path:cwd}]];
  return what==='WebFetch'&&url?[['WebFetch',{url}]]:[];
}
// A question can repeat a step with less in it than was said before, so what is known is kept.
export const sameStep=(was,now)=>({...was,...now,...(was?.kind&&(!now.kind||now.kind==='other')?{kind:was.kind}:{}),rawInput:{...was?.rawInput,...now.rawInput},locations:[...(was?.locations||[]),...(now.locations||[])],_meta:{...was?._meta,...now._meta}});

export const localRules=(id,able,edit)=>id==='goose'?'You have no tool that opens a file, so use your shell with one plain command and nothing else, such as '+(process.platform==='win32'?'Get-Content -Path file or type file':'cat file')+'. Use paths inside the current folder.'+(edit?'':' No other commands are allowed in this task, and no changes.')+'\n\n':id==='opencode'?'If there is a file AGENTS.md in the current folder, read it first and follow it.\n\n':'';

// ---- Aider has no protocol. It asks its few questions as lines of text, and each is answered here.
const QUESTION=/(?:^|\n)([^\n]*)\r?\n([^\n]*?) \(Y\)es\/\(N\)o[^\n]*\[(?:Yes|No)\]: $/;
const FILES=['Add file to the chat?','Create new file?','Allow edits to file that has not been added to the chat?'];
// Yes only to a file inside the project. Everything else it could ask, such as to install or open something, is a no.
export function aiderAnswer(text,cwd){
  const m=text.match(QUESTION);if(!m)return null;const file=m[1].trim(),said=m[2].trim(),r=path.relative(cwd,path.resolve(cwd,file)),inside=!!file&&r!==''&&!/^\.\.(?:[\\/]|$)/.test(r)&&!path.isAbsolute(r)&&!/(?:^|[\\/])\.git(?:[\\/]|$)/i.test(r)&&!KEYS.test(' '+r);
  return {file,said,yes:FILES.includes(said)&&inside};
}
// Its record of the talk marks everything that is not the model's answer.
export function aiderSaid(record){
  const plain=record.replace(/\r\n/g,'\n').replace(/(?:^|\n)[^\n]*\n(`{3,}|~{3,})[^\n]*\n<{5,9} SEARCH[\s\S]*?\n>{5,9} REPLACE[^\n]*(?:\n\1)?/g,'\n');
  return plain.split('\n').filter(l=>!/^(?:>|####|# aider chat started)/.test(l)).join('\n').replace(/\n{3,}/g,'\n\n').trim();
}
export async function aiderArgs(dir,model,edit,session,resume){
  const name='ollama_chat/'+model,f=n=>path.join(dir,'aider',n);
  await put(f(ownFile(model)+'.yml'),'- name: '+JSON.stringify(name)+'\n  edit_format: diff\n  use_repo_map: true\n  extra_params:\n    num_ctx: '+ROOM+'\n');
  await put(f(ownFile(model)+'.json'),JSON.stringify({[name]:{max_input_tokens:ROOM,max_output_tokens:8192,input_cost_per_token:0,output_cost_per_token:0,litellm_provider:'ollama_chat',mode:'chat'}}));
  return ['--model',name,'--weak-model',name,'--editor-model',name,'--model-settings-file',f(ownFile(model)+'.yml'),'--model-metadata-file',f(ownFile(model)+'.json'),'--env-file',f('none.env'),'--message-file',f(session+'.txt'),'--chat-history-file',f(session+'.md'),'--input-history-file',f(session+'.log'),
    ...(resume?['--restore-chat-history']:[]),...(edit?[]:['--chat-mode','ask','--dry-run']),'--map-tokens','2048','--encoding','utf-8','--no-auto-commits','--no-dirty-commits','--no-gitignore','--no-auto-lint','--no-auto-test','--no-detect-urls','--no-suggest-shell-commands','--disable-playwright','--no-analytics','--no-check-update','--no-show-release-notes','--no-show-model-warnings','--no-pretty','--no-stream','--no-fancy-input','--no-notifications'];
}
const ownFile=model=>model.replace(/[^\w.-]+/g,'-');
export async function runAider(launch,cwd,prompt,signal,{edit=false,use=null,kit,resume=null,progress=()=>{},answer=()=>{},activity=()=>{},usage=()=>{},session=()=>{}},{env=process.env,spawn=start,stop=killTree,ready=roomy,quiet=250}={}){
  if(resume&&!isSession(resume))throw Error('This Aider conversation cannot be continued.');if(signal.aborted)return;
  const id=resume||randomUUID(),dir=path.join(kit,'aider'),home=path.join(dir,'home'),record=path.join(dir,id+'.md'),said=path.join(dir,id+'.txt'),model=await ready(use.model);
  if(resume&&!existsSync(record))throw Error('This Aider conversation cannot be continued. Start the task again instead.');
  await mkdir(home,{recursive:true});const args=await aiderArgs(kit,model,edit,id,!!resume),from=resume?(await stat(record)).size:0,tags=path.join(cwd,'.aider.tags.cache.v4'),had=existsSync(tags);await writeFile(said,prompt);if(signal.aborted)return;
  progress('Starting Aider'+(edit?' in its own copy.\n':' to read and report.\n'));activity('read','the project');
  // A home folder of the app's own, so settings and keys saved for Aider elsewhere are not used.
  const child=spawn(launch.command,[...launch.prefix,...args],{cwd,env:localEnv(env,{HOME:home,USERPROFILE:home,OLLAMA_API_BASE:OLLAMA,LITELLM_LOCAL_MODEL_COST_MAP:'True',PYTHONUTF8:'1',PYTHONIOENCODING:'utf-8'}),windowsHide:true,stdio:['pipe','pipe','pipe'],shell:false});
  let tail='',timer=null,why='';child.stdin.on('error',()=>{});
  // A question has no line end, so it is one only once nothing follows it.
  const look=()=>{const q=aiderAnswer(tail,cwd);if(!q)return;tail='';progress((q.yes?'Allowed: ':'Refused: ')+q.said+' '+q.file.slice(0,200)+'\n');if(q.yes)activity(edit?'write':'read',q.file.slice(0,200));child.stdin.write(q.yes?'y\n':'n\n');};
  child.stdout.setEncoding('utf8');child.stdout.on('data',s=>{
    tail=(tail+s).slice(-4000);clearTimeout(timer);timer=setTimeout(look,quiet);
    for(const m of s.matchAll(/Tokens: ([\d.,]+)(k?) sent, ([\d.,]+)(k?) received/g)){const n=(v,k)=>Math.round(parseFloat(v.replaceAll(',',''))*(k?1000:1))||0;usage({input:n(m[1],m[2]),output:n(m[3],m[4])});activity('think','');}
    if(/Retrying in (?:[4-9]|\d\d)/.test(tail)){why='Ollama stopped answering Aider. Check that it is running, then try again.';stop(child);}
  });
  child.stderr.resume();const abort=()=>stop(child);signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();
  try{
    const code=await new Promise((resolve,reject)=>{child.once('error',()=>reject(Error('Aider could not start. Check it in Settings.')));child.once('close',resolve);});
    if(signal.aborted)return;if(why)throw Error(why);
    const text=aiderSaid((await readFile(record).catch(()=>Buffer.alloc(0))).subarray(from).toString('utf8'));
    if(code)throw Error('Aider stopped before it was done (code '+code+'). Check that it is up to date, then try again.');if(!text)throw Error('Aider finished without an answer. Try again, or choose another model.');answer(text);session(id);
  }finally{clearTimeout(timer);signal.removeEventListener('abort',abort);await rm(said,{force:true}).catch(()=>{});if(!had)await rm(tags,{recursive:true,force:true}).catch(()=>{});} // Its list of the project's names is not part of the change.
}

// ---- Files in a project that these programs would run or obey before this app is asked.
export async function localHooks(id,root,cwd=root){
  const dirs=[root];let at=root;for(const p of path.relative(root,cwd).split(path.sep).filter(p=>p&&p!=='..'))dirs.push(at=path.join(at,p));
  const found=[];for(const d of dirs){
    if(id==='opencode'&&existsSync(path.join(d,'.opencode')))found.push(path.join(d,'.opencode')); // Its add-ons there run even when project settings are off.
    if(id==='aider'){
      for(const f of ['.aider.conf.yml','.aider.model.settings.yml','.aider.model.metadata.json'])if(existsSync(path.join(d,f)))found.push(path.join(d,f));
      if(/^\s*(?:export\s+)?(?:AIDER|OLLAMA|LITELLM)_/im.test(await readFile(path.join(d,'.env'),'utf8').catch(()=>'')))found.push(path.join(d,'.env'));
    }
  }
  return found.map(f=>path.relative(root,f).replaceAll('\\','/'));
}
