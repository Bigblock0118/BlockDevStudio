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
// The board and the agents, for the phone's other pages. Every field is named here, so nothing else crosses.
const CARDS=300,DONE=20,LEVELS=['urgent','high','normal','low'];
export function studioView({projects,tasks,me},{agents=[],limits={},boards=[],team=[],running=new Map(),nameFor=id=>id},now=Date.now()){
  const rows=new Map();
  for(const a of agents){
    const row=rows.get(a.provider);
    if(row){row.edit||=!!a.edit;continue;} // Several local models are one agent here.
    const l=limits[a.provider],windows=l?.windows||[];
    // Grok starts nothing until it says what is left of the plan. See holdBack in server.mjs.
    const state=l?.out?'out':a.provider==='grok'&&(l?.paid||!windows.length)?'unknown':l?.held?'paused':'available';
    rows.set(a.provider,{agent:a.provider,name:label(a.provider==='ollama'?'Local models':nameFor(a.provider)),
      local:a.provider==='ollama'||!!a.free,edit:!!a.edit,keepOut:(a.keepOut||[]).map(id).filter(Boolean),state,
      limits:windows.map(w=>{
        const past=w.resetsAt&&w.resetsAt<=now; // A reading from before the reset says nothing about now.
        return {label:label(w.label),left:past||!Number.isFinite(w.used)?null:Math.max(0,Math.round(100-w.used)),
          resetsAt:past||!Number.isFinite(w.resetsAt)?null:new Date(w.resetsAt).toISOString()};
      }),
      work:tasks.filter(t=>t.provider===a.provider&&running.has(t.id)).map(t=>id(t.id)).filter(Boolean)});
  }
  const names=new Map(team.map(x=>[x.id,x.name]));
  for(const b of boards)for(const c of b.cards)for(const g of c.log||[])if(!names.has(g.by))names.set(g.by,g.name);
  if(me)names.set(me.id,me.name);
  const rank=c=>LEVELS.indexOf(c.level),last=c=>c.log?.at(-1)?.at||'';
  // What can be picked for a new task. A local model needs its own name to start.
  const starters=agents.map(a=>({agent:id(a.provider),model:a.provider==='ollama'?label(a.model):null,name:label(a.name||nameFor(a.provider))})).filter(a=>a.agent&&(a.agent!=='ollama'||a.model));
  return {starters,agents:[...rows.values()],boards:projects.map(p=>{
    const b=boards.find(b=>b.projectId===p.id),all=b?.cards||[];
    const open=all.filter(c=>c.column!=='done').sort((a,b)=>rank(a)-rank(b)||(a.due||'9').localeCompare(b.due||'9')||a.made.localeCompare(b.made)).slice(0,CARDS);
    const done=all.filter(c=>c.column==='done').sort((a,b)=>last(b).localeCompare(last(a))).slice(0,DONE);
    return {projectId:id(p.id),problem:!b||b.failed?'unread':b.bad?'partial':null,more:all.length-open.length-done.length,
      cards:[...open,...done].map(c=>({id:id(c.id),title:label(c.title),column:c.column,level:c.level,kind:c.kind||null,due:c.due||null,
        about:clean(c.about),goal:clean(c.goal),places:c.places.map(clean),stuck:clean(c.stuck)||null,
        who:c.who?label(names.get(c.who))||'Someone':null,agent:c.agent?label(c.agent==='ollama'?'Local models':nameFor(c.agent)):null,
        tasks:tasks.filter(t=>t.card===c.id&&t.projectId===p.id).slice(0,5).map(t=>id(t.id)).filter(Boolean)}))};
  })};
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
