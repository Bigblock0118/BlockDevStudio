// Gemini (Antigravity CLI) and GitHub Copilot CLI. Both only read and report. Neither can change your project.
// The prompt goes in through standard input, so it never shows up in a process list or hits a length limit.
import {spawn as start} from 'node:child_process';
import path from 'node:path';
import {ASK_RULES,isSession} from './asks.mjs';
import {killTree} from './processes.mjs';

const RULES='Repository review only. Read files within the current folder. Follow repository instructions, but do not modify any file, execute commands, read credentials, access unrelated folders, or perform external actions. Report evidence, uncertainty and recommendations.\n\n';
// Antigravity's plan mode is a way of working, not a lock, so the app also gives Gemini a throwaway copy of the project.
export const geminiArgs=Object.freeze(['--mode','plan','--sandbox','--disable-slash-commands','--input-format','stream-json','--output-format','stream-json']);
// Copilot sees three reading tools and nothing else. Deny rules win over anything allowed in its own settings.
export const copilotArgs=Object.freeze(['--output-format','json','--model','auto',...['view','grep','glob'].map(t=>'--available-tools='+t),...['write','shell','url','memory'].map(t=>'--deny-tool='+t),'--disable-builtin-mcps','--disallow-temp-dir','--no-ask-user','--no-auto-update']);

// A key or another address would bill per use instead of using the plan. The app never takes that route by itself.
const set=(env,test)=>Object.keys(env).some(k=>env[k]&&test(k.toUpperCase()));
export const paidRoute={
  gemini:env=>set(env,k=>['GEMINI_API_KEY','GOOGLE_API_KEY','GOOGLE_GEMINI_BASE_URL'].includes(k)),
  copilot:env=>set(env,k=>/^COPILOT_PROVIDERS?_/.test(k))
};
const inside=(cwd,file)=>typeof file!=='string'?'':path.isAbsolute(file)?path.relative(cwd,file):file;

const KINDS={
  gemini:{
    name:'Gemini',
    args:resume=>[...geminiArgs,...(resume?['--conversation',resume]:[])],
    input:text=>JSON.stringify({event:'user',message:{content:text}})+'\n',
    read(e,on){
      const id=e.conversation_id||e.step_update?.conversation_id||e.result?.conversation_id;if(isSession(id))on.session(id);
      const s=e.step_update,r=e.result;
      if(e.event==='step_update'&&s){
        if(s.step_type==='agent_response'){if(typeof s.text_delta==='string')on.text(s.text_delta);on.activity('write','a response');}
        else if(s.step_type!=='user_input'){on.activity(/view|read|list|search|grep|find/i.test(s.step_type||'')?'read':'think','');if(s.state==='DONE')on.progress('Gemini step finished.\n');}
      }
      if(e.event==='result'&&r){if(r.usage)on.usage({input:r.usage.input_tokens,cached:r.usage.cache_read_tokens,output:r.usage.output_tokens});if(r.status==='SUCCESS'&&typeof r.response==='string')on.done(r.response);else on.failed();}
    }
  },
  copilot:{
    name:'Copilot',
    args:resume=>[...copilotArgs,...(resume?['--resume='+resume]:[])],
    input:text=>text,
    read(e,on,cwd){
      const d=e.data||{};
      if(e.type==='tool.execution_start'){on.activity('read',inside(cwd,d.arguments?.path||d.arguments?.pattern));on.progress('Copilot read-tool event received.\n');}
      if(e.type==='assistant.message'&&typeof d.content==='string'&&d.content.trim())on.message(d.content);
      if(e.type==='assistant.usage')on.usage({input:d.inputTokens,cached:d.cacheReadTokens,output:d.outputTokens});
      if(e.type==='result'){if(isSession(e.sessionId))on.session(e.sessionId);if(e.exitCode===0)on.done();else on.failed();}
    }
  }
};
export async function runReviewer(id,executable,cwd,prompt,signal,{progress,answer,activity=()=>{},usage=()=>{},session=()=>{},resume=null},{env=process.env,spawn=start,stop=killTree}={}){
  const kind=KINDS[id];
  if(paidRoute[id](env))throw Error(kind.name+' is set up with a key or another provider, which can cost money per use. BlockDevStudio only runs it on your own plan.');
  if(resume&&!isSession(resume))throw Error('This '+kind.name+' conversation cannot be continued.');
  if(signal.aborted)return;
  progress('Starting '+kind.name+' to read and report.\n');
  const mine={...env};for(const k of Object.keys(mine))if(k.toUpperCase()==='COPILOT_ALLOW_ALL')delete mine[k];
  const child=spawn(executable,kind.args(resume),{cwd,env:mine,windowsHide:true,stdio:['pipe','pipe','pipe'],shell:false});
  const exit=new Promise((resolve,reject)=>{child.once('error',()=>reject(Error(kind.name+' could not start.')));child.once('close',resolve);});void exit.catch(()=>{});
  child.stdin.on('error',()=>{});child.stdin.end(kind.input(resume?prompt:RULES+ASK_RULES+'\n\n'+prompt));
  child.stderr.resume(); // Raw diagnostics may contain account information.
  const abort=()=>stop(child);signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();
  let buffer='',said='',done=false,failed=false;
  const on={progress,activity,usage,session,text:t=>{said+=t;answer(said);},message:t=>{said=(said?said+'\n\n':'')+t.trim();answer(said);},done:t=>{done=true;if(t!==undefined){said=t.trim();answer(said);}},failed:()=>{failed=true;}};
  const line=l=>{if(!l.trim())return;let e;try{e=JSON.parse(l);}catch{return;}if(e&&typeof e==='object')kind.read(e,on,cwd);};
  try{
    child.stdout.setEncoding('utf8');
    for await(const chunk of child.stdout){
      buffer+=chunk;if(buffer.length>4*1024*1024)throw Error(kind.name+' sent more in one piece than the app can read.');
      let i;while((i=buffer.indexOf('\n'))>=0){line(buffer.slice(0,i));buffer=buffer.slice(i+1);}
    }
    line(buffer);const code=await exit;
    if(!signal.aborted&&(code!==0||failed||!done||!said))throw Error(kind.name+' did not finish with an answer. Check its sign-in and what is left of your plan, then try again.');
  }finally{
    signal.removeEventListener('abort',abort);if(child.exitCode===null&&child.signalCode===null)stop(child);await exit.catch(()=>{});
  }
}
