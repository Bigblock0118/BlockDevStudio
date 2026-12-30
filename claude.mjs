import {execFile, spawn} from 'node:child_process';
import {promisify} from 'node:util';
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
  '--strict-mcp-config','--no-chrome','--no-session-persistence'
]);
export const editArgs=Object.freeze([
  '--print','--input-format','text','--output-format','stream-json','--verbose',
  '--permission-mode','acceptEdits','--tools','Read,Glob,Grep,Edit,Write','--disallowedTools','mcp__*',
  '--strict-mcp-config','--no-chrome','--no-session-persistence'
]);
const validModelPattern=/^[a-zA-Z0-9._:/-]{1,160}$/;
export function buildClaudeArgs({mode='review',model=null}={}){
  const base=mode==='edit'?[...editArgs]:[...reviewArgs];
  if(model){
    if(typeof model!=='string'||!validModelPattern.test(model))throw Error('Invalid Claude model identifier.');
    base.push('--model',model);
  }
  return base;
}
export function buildClaudeOllamaEnv(baseEnv,ollamaUrl='http://127.0.0.1:11434'){
  const clean={...baseEnv};
  for(const k of Object.keys(clean))if(alternateRoutes.has(k.toUpperCase()))delete clean[k];
  return {...clean,ANTHROPIC_BASE_URL:ollamaUrl,ANTHROPIC_AUTH_TOKEN:'ollama',ANTHROPIC_API_KEY:''};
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

export async function runClaudeReview(executable,cwd,prompt,signal,{progress,answer},env=process.env,{mode='review',profile='subscription',model=null,ollamaUrl='http://127.0.0.1:11434',spawn:spawnImpl=spawn}={}){
  let runEnv=env;
  if(profile==='ollama'){
    if(!model)throw Error('Select a local Ollama model for the Claude + Ollama profile.');
    runEnv=buildClaudeOllamaEnv(env,ollamaUrl);
    progress(`Starting Claude Code using local Ollama profile (${model}) in ${mode==='edit'?'worktree edit':'plan-mode review'} mode.\n`);
  }else{
    await checkClaudeSubscription(executable,cwd,env,signal);
    if(signal.aborted)return;
    progress(`Claude reported a first-party subscription login. Starting ${mode==='edit'?'worktree edit':'plan-mode review'}.\n`);
  }
  const args=buildClaudeArgs({mode,model:profile==='ollama'?model:null});
  const child=spawnImpl(executable,args,{cwd,env:runEnv,windowsHide:true,stdio:['pipe','pipe','pipe'],shell:false});
  const exit=new Promise((resolve,reject)=>{child.once('error',()=>reject(Error('Claude could not start.')));child.once('close',resolve);});
  // Attach rejection handling immediately in case stdout closes after a spawn error.
  void exit.catch(()=>{});
  child.stdin.on('error',()=>{});
  const prefix=mode==='edit'
    ?'Work only inside this isolated Git worktree. Follow repository instructions. Make only the requested edits and report changed files, checks run, and uncertainties.\n\n'
    :'Repository review only. Read files within the selected repository. Follow repository instructions, but do not modify any file, execute commands, read credentials, access unrelated folders, or perform external actions. Report evidence, uncertainty and recommendations.\n\n';
  child.stdin.end(prefix+prompt);
  child.stderr.resume(); // Raw diagnostics may contain account or environment information.
  const abort=()=>child.kill();
  signal.addEventListener('abort',abort,{once:true});
  if(signal.aborted)abort();
  let buffer='',result=false,errorResult=false;
  function handle(line){
    if(!line.trim())return;
    let event;try{event=JSON.parse(line);}catch{return;}
    if(event.type==='assistant')progress('Claude response or read-tool event received.\n');
    if(event.type==='result'){
      if(event.is_error!==false||event.subtype!=='success'||typeof event.result!=='string'){
        errorResult=true;return;
      }
      answer(event.result);result=true;
    }
  }
  try {
    child.stdout.setEncoding('utf8');
    for await(const chunk of child.stdout){
      buffer+=chunk;
      if(buffer.length>4*1024*1024){child.kill();throw Error('Claude output exceeded the supported event size.');}
      let i;while((i=buffer.indexOf('\n'))>=0){handle(buffer.slice(0,i));buffer=buffer.slice(i+1);}
    }
    handle(buffer);
    const code=await exit;
    if(!signal.aborted&&(code!==0||!result||errorResult))throw Error('Claude review did not produce a successful result. Check the CLI account, permissions and supported flags.');
  }finally{
    signal.removeEventListener('abort',abort);
    if(child.exitCode===null&&child.signalCode===null)child.kill();
    await exit.catch(()=>{});
  }
}
