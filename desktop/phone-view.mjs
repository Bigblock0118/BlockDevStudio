import {createHmac,randomBytes} from 'node:crypto';
import {maskCredentials} from '../failures.mjs';
import {verdict} from '../flow.mjs';

const statuses=new Set(['queued','running','cancelling','cancelled','completed','failed','waiting','answered','review','interrupted']);
const time=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v?v:null;
const id=v=>typeof v==='string'&&/^[\w-]{1,80}$/.test(v)?v:null;
// Opaque, process-scoped bindings. Never expose a digest of a secret that can be guessed offline.
const key=randomBytes(32);
const bind=(...parts)=>createHmac('sha256',key).update(JSON.stringify(parts)).digest('hex');
const pending=new WeakMap();
function binding(t,a,...parts){
  if(!pending.has(a))pending.set(a,randomBytes(16).toString('hex'));
  return bind(pending.get(a),t.id,t.projectId,t.provider,t.title,t.startedAt,...parts);
}
function clean(v){
  if(typeof v!=='string')return null;
  return maskCredentials(v);
}
const label=v=>typeof v==='string'&&v.length<=120?clean(v):null;
export function question(t){
  const a=t.ask;
  if(t.status!=='waiting'||!a||a.helper)return null;
  const item={at:time(a.at),question:clean(a.question),options:(a.options||[]).map(o=>({label:clean(o.label),detail:clean(o.detail)}))};
  return {...item,fingerprint:binding(t,a,t.session,item,a.at,a.question,a.options)};
}
export function step(t,a){
  const command=/^run a command( outside its sandbox)?$/.test(a.what);
  const item={id:id(a.id),at:time(a.at),what:clean(a.what),command:command?clean(a.text):null,
    target:command?null:clean(a.text),
    reason:clean(a.note),risk:a.always&&command?'Look closely: this can reach outside its copy or is hard to undo.':null,
    wholeTask:!!a.again};
  // Never approve a clipped command, hidden arguments, a connector payload or a saved permission list.
  item.canAllow=!!(t.work||t.spare)&&!t.pull&&!t.direct&&!t.checkOf&&!t.colleague&&
    command&&!!item.command&&item.command===a.text&&a.text.length<6000&&item.reason===(a.note??null)&&
    !/\b(?:publish|push|merge|gh|hub|deploy|release)\b/i.test(a.text);
  return {...item,fingerprint:binding(t,a,item,a.text,a.note,a.again)};
}
function finalAnswer(t){
  if(!['completed','review'].includes(t.status))return null;
  const answer=t.lastMessage??t.answer;
  return typeof answer==='string'?clean(answer.split(/^```(?:github|ask)\s*$/m,1)[0].trim()):null;
}
export function change(state,t,diff){
  const w=t.work;
  if(t.status!=='review'||w?.state!=='review'||!w.head||!diff)return null;
  const check=state.tasks.find(c=>c.checkOf===t.id&&c.projectId===t.projectId&&c.checked===w.head);
  const report=check?.status==='completed'?(check.provider==='codex'?check.lastMessage:check.answer):null;
  const files=diff.files.map(f=>{
    const path=clean(f.path),hidden=path!==f.path;
    const patch=clean(f.diff);
    return {path,diff:patch,acts:!!f.acts,incomplete:hidden||!!f.cut||f.added===null||patch!==f.diff};
  });
  const item={verdict:report?verdict(report):null,test:w.check?w.check.ok===true?'passed':'failed':null,files,more:diff.more};
  item.checked=!!check&&check.provider!==t.provider&&item.verdict==='good'&&item.test!=='failed'&&
    !!files.length&&!item.more&&!files.some(f=>f.incomplete);
  return {...item,fingerprint:binding(t,w,w.head,w.base,check?.id,report,w.check?.at,finalAnswer(t),item)};
}
export function phoneView({projects,tasks},running=new Map(),midway=()=>false){
  const names=new Map(projects.map(p=>[p.id,label(p.name)]));
  return {projects:projects.map(p=>({id:id(p.id),name:names.get(p.id)})),tasks:tasks.map(t=>({
    id:id(t.id),projectId:id(t.projectId),project:names.get(t.projectId)??null,title:label(t.title),status:statuses.has(t.status)?t.status:null,
    createdAt:time(t.createdAt),startedAt:time(t.startedAt),finishedAt:time(t.finishedAt),
    question:question(t),steps:(running.get(t.id)?.asks||[]).map(a=>step(t,a)),answer:finalAnswer(t),change:null,
    checkInProgress:!!midway(t)
  }))};
}
