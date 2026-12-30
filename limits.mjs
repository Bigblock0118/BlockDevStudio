import {spawn} from 'node:child_process';
import {resolveCodexLaunch} from './providers.mjs';
import {killTree} from './processes.mjs';

const ms=v=>!Number.isFinite(v)||v<=0?null:v<1e12?v*1000:v;
const percent=v=>Math.max(0,Math.min(100,Math.round(v)));
const label=mins=>mins===300?'5 hours':mins===10080?'7 days':mins>=1440?Math.round(mins/1440)+' days':mins>=60?Math.round(mins/60)+' hours':mins+' minutes';

// Keeps percentages and reset times only: no account id, plan or credit balance.
export function codexWindows(snapshot) {
  return [snapshot?.primary,snapshot?.secondary].filter(w=>w&&Number.isFinite(w.usedPercent)).map(w=>({
    id:String(w.windowDurationMins||'limit'),label:w.windowDurationMins?label(w.windowDurationMins):'Limit',used:percent(w.usedPercent),resetsAt:ms(w.resetsAt)}));
}
// Asks the installed Codex CLI for the signed-in account's limits. This starts no
// conversation and sends no prompt, so it uses none of the allowance.
export function readCodexLimits(launch=resolveCodexLaunch(),{timeout=15000}={}) {
  if(!launch)return Promise.reject(Error('Codex CLI not found.'));
  return new Promise((resolve,reject)=>{
    const child=spawn(launch.command,[...launch.prefix,'app-server'],{windowsHide:true,stdio:['pipe','pipe','ignore'],shell:false});
    const finish=(fn,value)=>{clearTimeout(timer);killTree(child);fn(value);};
    const timer=setTimeout(()=>finish(reject,Error('Codex did not answer in time.')),timeout);
    const send=m=>child.stdin.write(JSON.stringify(m)+'\n');
    child.stdin.on('error',()=>{});
    child.once('error',()=>finish(reject,Error('Codex could not start.')));
    child.once('close',()=>finish(reject,Error('Codex closed before reporting limits.')));
    let buffer='';child.stdout.setEncoding('utf8');
    child.stdout.on('data',s=>{
      buffer+=s;if(buffer.length>1024*1024)return finish(reject,Error('Codex sent too much data.'));
      let i;while((i=buffer.indexOf('\n'))>=0){
        const line=buffer.slice(0,i);buffer=buffer.slice(i+1);let m;try{m=JSON.parse(line);}catch{continue;}
        if(m.id===1&&m.result){send({method:'initialized'});send({id:2,method:'account/rateLimits/read'});}
        else if(m.id===2&&m.result)finish(resolve,codexWindows(m.result.rateLimits));
        else if(m.error&&(m.id===1||m.id===2))finish(reject,Error('Codex did not report limits. Check that it is signed in with a ChatGPT plan.'));
      }
    });
    send({id:1,method:'initialize',params:{clientInfo:{name:'blockdevstudio',version:'0.1.0'}}});
  });
}
// Claude Code reports limits while a task runs, and not always with a percentage.
export function claudeWindow(info) {
  if(!info||typeof info!=='object')return null;
  const id=typeof info.rateLimitType==='string'?info.rateLimitType.slice(0,40):'limit',u=info.utilization;
  return {id,label:{five_hour:'5 hours',seven_day:'7 days'}[id]||id.replaceAll('_',' '),
    used:Number.isFinite(u)?percent(u<=1?u*100:u):info.status==='rejected'?100:null,resetsAt:ms(info.resetsAt),
    state:['allowed','allowed_warning','rejected'].includes(info.status)?info.status:null};
}
// Out of usage when any limit is used up and has not reset yet.
export function outOfUsage(windows,now=Date.now()) {
  const spent=windows.filter(w=>(w.state==='rejected'||w.used>=100)&&(!w.resetsAt||w.resetsAt>now));
  return {out:spent.length>0,until:spent.length&&spent.every(w=>w.resetsAt)?Math.max(...spent.map(w=>w.resetsAt)):null};
}
