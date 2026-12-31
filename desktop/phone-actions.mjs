import {question,step,change} from './phone-view.mjs';

const fields={
  start:['projectId','agent','text','edit','model','reviewer','card'], stop:['taskId'],
  answer:['taskId','fingerprint','text'], feedback:['taskId','fingerprint','text'], add:['taskId','fingerprint'],
  once:['taskId','stepId','fingerprint'], task:['taskId','stepId','fingerprint'], deny:['taskId','stepId','fingerprint','reason']
};
const validId=v=>typeof v==='string'&&/^[\w-]{1,80}$/.test(v);
const words=(v,max)=>typeof v==='string'&&!!v.trim()&&v.length<=max&&!v.includes('\0');
function valid(a){
  if(!Number.isSafeInteger(a?.sequence)||a.sequence<1||typeof a.action!=='string'||!Object.hasOwn(fields,a.action))return false;
  const keys=fields[a.action];
  if(Object.keys(a).some(k=>k!=='action'&&k!=='sequence'&&!keys.includes(k)))return false;
  if(a.action==='start')return validId(a.projectId)&&validId(a.agent)&&words(a.text,24000)&&
    (a.card===undefined||validId(a.card))&&(a.edit===undefined||typeof a.edit==='boolean')&&
    (a.edit?['claude','codex','copilot','grok'].includes(a.reviewer)&&a.reviewer!==a.agent:a.reviewer===undefined)&&(a.agent==='ollama'?words(a.model,200):a.model===undefined);
  return validId(a.taskId)&&(!keys.includes('stepId')||validId(a.stepId))&&
    (!keys.includes('fingerprint')||typeof a.fingerprint==='string'&&/^[a-f0-9]{64}$/.test(a.fingerprint))&&
    (!keys.includes('text')||words(a.text,8000))&&(a.action!=='deny'||words(a.reason,1000));
}
function requireCurrent(ok){if(!ok)throw Object.assign(Error('Refresh the task.'),{status:409});}

async function perform(state,ops,a,authorize,entry){
  const t=state.tasks.find(t=>t.id===a.taskId);
  const diff=['feedback','add'].includes(a.action)&&t?.work?.state==='review'?await ops.diff(t):null;
  if(!await authorize())return [403];
  if(a.action==='start'){
    requireCurrent(state.projects.some(p=>p.id===a.projectId));
    const task=await ops.create({title:a.text.trim().split(/\r?\n/)[0].slice(0,120),prompt:a.text,provider:a.agent,
      projectId:a.projectId,edit:a.edit===true,model:a.model,...(a.card?{card:a.card}:{}),...(a.edit?{flow:{check:a.reviewer,rounds:0,tests:'never'}}:{})},true);
    entry.taskId=task.id;
    await ops.start(task);
    return [200,{taskId:task.id}];
  }
  requireCurrent(t&&state.tasks.includes(t));
  if(a.action==='stop')await ops.stop(t);
  else{
    requireCurrent(!t.pull&&!t.direct&&!t.colleague&&!t.checkOf&&state.projects.some(p=>p.id===t.projectId));
    const current=()=>{
      const c=change(state,t,diff);
      requireCurrent(state.tasks.includes(t)&&c?.fingerprint===a.fingerprint);
      return c;
    };
    if(a.action==='answer'){
      const guard=()=>requireCurrent(state.tasks.includes(t)&&question(t)?.fingerprint===a.fingerprint);
      guard();
      await ops.answer(t,{text:a.text},guard);
    }else if(a.action==='feedback'){
      current();
      await ops.feedback(t,{text:a.text},current);
    }else if(a.action==='add'){
      const guard=()=>requireCurrent(current().checked);
      guard();
      await ops.add(t,{head:t.work.head,testOnly:false},guard);
    }else{
      const pending=ops.running.get(t.id)?.asks.find(x=>x.id===a.stepId);
      requireCurrent(t.status==='running'&&pending);
      const shown=step(t,pending);
      requireCurrent(shown.command!==null&&shown.fingerprint===a.fingerprint);
      if(a.action!=='deny')requireCurrent(shown.canAllow&&(t.work||t.spare)&&
        (a.action!=='task'||shown.wholeTask));
      ops.allow(t.id,{ask:a.stepId,do:a.action==='deny'?'no':a.action,note:a.reason},t);
    }
  }
  return [200,{taskId:t.id}];
}

// Reserve before the first await, persist before any side effect. A crash can lose a
// response but never makes a previously accepted sequence executable again.
export async function phoneAction(state,ops,phoneId,a,authorize){
  if(!Number.isSafeInteger(phoneId)||phoneId<1||!valid(a))return [400];
  const sequences=state.phoneSequences??={};
  if(a.sequence!==(sequences[phoneId]||0)+1)return [409];
  sequences[phoneId]=a.sequence;
  const entry={phoneId,sequence:a.sequence,action:a.action,taskId:a.taskId??null,stepId:a.stepId??null,
    fingerprint:a.fingerprint??null,at:new Date().toISOString(),status:null};
  (state.phoneAudit??=[]).unshift(entry);
  state.phoneAudit.length=Math.min(1000,state.phoneAudit.length);
  await ops.save();
  let result;
  try{result=await perform(state,ops,a,authorize,entry);}
  catch(e){result=[[400,403,404,409].includes(e.status)?e.status:503];}
  entry.status=result[0];
  await ops.save();
  return result;
}
