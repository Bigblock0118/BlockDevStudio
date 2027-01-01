// Looks after the open pull requests of a project: decides what is next for each, starts the agent, and hands over its result.
// It starts nothing by itself until you switch that on for a project, and it stays within what you chose for the agent.
import {randomUUID} from 'node:crypto';
import {verdict} from './flow.mjs';
import {holdOf,lookPrompt,marksLeft,mergePull,nextStep,noteTry,pullCopy,readFailures,readPulls,repairPrompt,sendRepair} from './pulls.mjs';

const fail=(message,status=409)=>Object.assign(Error(message),{status});
export const KEEPERS=Object.freeze(['claude','codex','copilot','grok']);
// Work that failed is put on hold and never started again by itself. After a failure on one pull request the agent waits before it takes another,
// and after three failures in a row it takes none until a task of its works again.
export const FAILS=3,restAfter=fails=>fails>=FAILS?Infinity:fails>0?15*60e3*2**(fails-1):0;
const BUSY=['queued','running','cancelling','answered','waiting'];
export function createKeeper({getState,save,buildSetup,levelFor,barred,startOrLine,sendAllowed,nameFor,work,append,paused=()=>'',now=()=>Date.now()}){
  const reads=new Map(),files=new Map(),problems=new Map();
  const set=p=>({watch:false,agent:'claude',release:false,special:getState().settings?.guard?.acts!=='auto',...p.pulls,seen:p.pulls?.seen||{}});
  const note=(p,n,change)=>{const {special,...was}=set(p);p.pulls={...was,seen:{...set(p).seen,[n]:{...set(p).seen[n],...change}}};};
  const levels=(p,agent=set(p).agent)=>({repair:levelFor(agent,'repair'),merge:levelFor(agent,'merge')});
  // Counted per agent, because a missing sign-in stops every project alike. Your own press never waits for it.
  const resting=agent=>{const r=getState().pullRest?.[agent];if(!r)return 0;return Math.max(0,r.at+restAfter(r.fails)-now());};
  const restText=(agent,left)=>{const r=getState().pullRest[agent];return nameFor(agent)+' stopped with an error '+(r.fails===1?'last time':r.fails+' times in a row')+'. '+(Number.isFinite(left)?'It takes the next pull request by itself around '+new Date(now()+left).toLocaleString('en-US',{weekday:'short',hour:'numeric',minute:'2-digit'})+'.':'Nothing new starts by itself, so that it does not fail again and again. Start one yourself. When that works, the rest goes on.');};
  function countTry(task,ended){
    const st=getState(),rest=st.pullRest||={};
    if(ended==='failed')rest[task.provider]={fails:(rest[task.provider]?.fails||0)+1,at:now()};
    else if(['completed','review','waiting'].includes(ended))delete rest[task.provider];
  }
  // Looks that failed and were tried again say nothing more, so only the newest of them stays.
  function dropOldLooks(p){
    const st=getState(),seen=new Set();
    st.tasks=st.tasks.filter(t=>{
      if(t.projectId!==p.id||t.pull?.do!=='look')return true;
      const again=seen.has(t.pull.number);seen.add(t.pull.number);
      return !(again&&t.status==='failed'&&!t.answer&&!t.spare&&!t.posts?.length);
    });
  }
  // A paused task for a version that is gone would only waste usage later.
  function dropOutdated(p,d){
    if(d.more)return;const st=getState();
    st.tasks=st.tasks.filter(t=>!(t.rest&&t.status==='queued'&&t.projectId===p.id&&t.pull&&!t.work&&!t.posts?.length&&d.list.find(x=>x.number===t.pull.number)?.head!==t.pull.head));
  }
  const project=id=>getState().projects.find(p=>p.id===id);
  const openPost=t=>(t.posts||[]).find(x=>x.state==='open');
  // The newest work on one pull request that is still going on or waits for you.
  const at=(p,n)=>getState().tasks.find(t=>t.projectId===p.id&&t.pull?.number===n&&(BUSY.includes(t.status)||['open','review'].includes(t.work?.state)||openPost(t)));
  // Work that failed stays on hold until the person starts it again. The task itself also counts, for failures from before this was noted.
  const held=(p,n)=>{const s=set(p).seen[n]||{};return s.failed||getState().tasks.find(t=>t.projectId===p.id&&t.pull?.number===n)?.status==='failed'?{...s,failed:true}:s;};
  const last=(p,n,what)=>getState().tasks.find(t=>t.projectId===p.id&&t.pull?.number===n&&t.pull.do===what);
  async function read(p,fresh=false){
    const old=reads.get(p.id);if(old&&(old.busy||!fresh&&Date.now()-old.at<60e3))return old.result;
    const one={at:Date.now(),busy:true};if(files.size>400)files.clear();
    one.result=buildSetup(p).then(s=>readPulls(s.api,s.repo,{main:p.builds?.main,test:s.where.branch,seen:files})).then(d=>{
      // What was noted for pull requests that are gone is dropped. A list that is too long to be whole drops nothing.
      if(!d.more&&p.pulls?.seen)p.pulls.seen=Object.fromEntries(Object.entries(p.pulls.seen).filter(([n])=>d.list.some(x=>x.number===Number(n))));return d;
    }).finally(()=>{one.busy=false;one.at=Date.now();});
    one.result.catch(()=>{if(reads.get(p.id)===one)reads.delete(p.id);});reads.set(p.id,one);return one.result;
  }
  const settings=p=>{const s=set(p);return {watch:s.watch,agent:s.agent,release:s.release,problem:problems.get(p.id)||'',agents:KEEPERS.map(id=>({id,name:nameFor(id),...levels(p,id),bar:barred(id,'task',p.id)||barred(id,'check',p.id)||barred(id,'edit',p.id)}))};};
  async function view(p,fresh){
    const d=await read(p,fresh),s=set(p);
    return {...settings(p),repo:d.repo,main:d.main,more:d.more,at:d.at,list:d.list.map(({body,...x})=>{const seen=held(p,x.number),t=at(p,x.number),look=last(p,x.number,'look'),bad=seen.looked===x.head&&seen.verdict==='fix',step=nextStep(x,seen,levels(p));
      return {...x,skip:!!seen.skip,failed:!t&&!!seen.failed,hold:['ready','unchecked'].includes(x.state)?holdOf(x,s):'',next:t?'busy':step.do,because:step.why,task:t?{id:t.id,do:t.pull.do,status:t.status,agent:t.provider,ask:!!openPost(t)}:null,looked:seen.looked===x.head?{verdict:seen.verdict,task:look?.id||''}:null,can:{repair:!t&&!x.fork&&!x.frozen&&!x.unstarted&&(bad||['conflicts','failed'].includes(x.state)),look:!t&&!x.fork&&['ready','unchecked'].includes(x.state)&&seen.looked!==x.head,merge:['ready','unchecked'].includes(x.state)}};})};
  }
  function choose(p,b){
    const {special,...next}=set(p);if(b.agent!==undefined){if(!KEEPERS.includes(b.agent))throw fail('That agent cannot look after pull requests.',400);next.agent=b.agent;}
    for(const k of ['watch','release'])if(b[k]!==undefined){if(typeof b[k]!=='boolean')throw fail('Choose on or off.',400);if(b[k]&&b.confirm!==true)throw fail('Confirm first.',400);next[k]=b[k];}
    p.pulls=next;if(b.leave!==undefined){if(!Number.isInteger(b.leave)||b.leave<1||typeof b.on!=='boolean')throw fail('Unknown pull request',400);note(p,b.leave,{skip:b.on});}
    problems.delete(p.id);
  }
  // Starts the agent on one pull request. Its own free place, limits and permissions count as for any task.
  async function start(p,x,what,why){
    const s=await buildSetup(p),agent=set(p).agent,bar=barred(agent,'task',p.id)||barred(agent,what==='repair'?'edit':'check',p.id);if(bar)throw fail(bar);if(levelFor(agent,what==='repair'?'repair':'merge')==='never')throw fail('You switched this off for '+nameFor(agent)+'. Change it under Settings, Roles and permissions.',403);
    const failures=why==='failed'?await readFailures(s.api,s.repo,x):[],report=why==='review'?last(p,x.number,'look')?.answer||'':'';
    if(at(p,x.number)||!getState().projects.includes(p))throw fail('An agent already works on this pull request, or its work waits for you.');
    const task={id:randomUUID(),title:((what==='repair'?'Repair':'Look over')+' pull request '+x.number+': '+x.title).slice(0,120),prompt:what==='repair'?repairPrompt(x,why,{failures,report}):lookPrompt(x),projectId:p.id,provider:agent,model:null,status:'queued',createdAt:new Date().toISOString(),log:'',answer:'',...(what==='repair'?{edit:true}:{}),pull:{number:x.number,url:x.url,branch:x.branch,base:x.base,head:x.head,do:what,why}};
    const state=getState(),was=set(p).seen[x.number];state.tasks.unshift(task);if(what==='repair')note(p,x.number,noteTry(x,was,why==='review'));
    // A task that could not start is taken away again, so the next look tries it anew.
    try{await startOrLine(task);}catch(e){state.tasks=state.tasks.filter(t=>t!==task);if(p.pulls)p.pulls.seen={...p.pulls.seen,[x.number]:was||{}};await save();throw e;}
    return task;
  }
  // A request made for an older version of a pull request, or for one that is gone, no longer counts.
  function clear(p,d){
    if(d.more)return;for(const t of getState().tasks)if(t.projectId===p.id&&t.pull?.do==='look')for(const x of t.posts||[])if(x.state==='open'&&d.list.find(y=>y.number===x.number)?.head!==x.head)x.state='old';
  }
  async function round(p){
    const d=await read(p,true);clear(p,d);dropOldLooks(p);dropOutdated(p,d);let first='';const agent=set(p).agent;
    for(const x of d.list){
      if(!set(p).watch||!getState().projects.includes(p))break;const t=at(p,x.number);
      if(t){if(t.pull.do==='look'&&openPost(t)&&t.status==='completed'&&['ready','unchecked'].includes(x.state)&&!holdOf(x,set(p))){await sendAllowed(t);if(!openPost(t))break;}continue;} // One merge at a time: the others are read again against the new version.
      const step=nextStep(x,held(p,x.number),levels(p));if(step.do==='none')continue;
      const off=paused(agent,p.id);if(off){first||=off+' Nothing new is started until then.';continue;}
      const left=resting(agent);if(left){first||=restText(agent,left);continue;}
      try{await start(p,x,step.do,step.why);if(getState().pullRest?.[agent])break;}catch(e){first||=e.status?e.message:'An agent could not be started: '+e.message;if(e.status!==409)break;}
    }
    if(first)problems.set(p.id,first);else problems.delete(p.id);await save();
  }
  let going=null;
  function tick(only){
    if(going)return going.then(()=>only?tick(only):undefined);
    going=(async()=>{for(const p of getState().projects.filter(p=>set(p).watch&&(!only||p===only)))try{await round(p);}catch(e){problems.set(p.id,e.status?e.message:'Pull requests could not be read: '+e.message);}})().finally(()=>{going=null;});return going;
  }
  let soon=null;const again=()=>{clearTimeout(soon);soon=setTimeout(()=>void tick(),20e3);soon.unref();}; // GitHub needs a moment to work out what a change means for the others.
  // The agent is done. A repair or a merge becomes one request, which goes out by itself only where you chose that.
  async function done(task,ended,git){
    countTry(task,ended);const p=project(task.projectId),u=task.pull;if(!p)return;if(ended!=='cancelled'&&(ended==='failed')!==!!set(p).seen[u.number]?.failed)note(p,u.number,{failed:ended==='failed'});const kept=(task.posts||[]).filter(x=>x.state==='done'),post=(kind,more)=>{task.posts=[...kept,{id:randomUUID().slice(0,8),kind,number:u.number,state:levelFor(task.provider,kind)==='never'?'refused':'open',...more}];};
    if(u.do==='repair'){
      if(ended!=='review')return;const left=await marksLeft(git,task.work);if(left.length){task.posts=kept;append(task,'Not sent: conflicts are left in '+left.join(', ')+'.\n');task.answer+='\n\nConflicts are left in: '+left.join(', ')+'. Send it back to be finished.';return;}
      post('repair',{});await sendAllowed(task);return;
    }
    if(ended!=='completed')return;const v=verdict(task.answer);note(p,u.number,{looked:u.head,verdict:v||'unclear'});if(v==='good'){post('merge',{head:u.head});await sendAllowed(task);}
  }
  // Called for a request that goes out, after your yes or by itself.
  async function send(x,task,{s,git,push,person}){
    const p=project(task.projectId),opts={api:s.api,repo:s.repo};let r;
    if(x.kind==='repair'){if((await marksLeft(git,task.work)).length)throw fail('Conflicts are left in this repair, so it was not sent.');r=await sendRepair(task,{...opts,push,test:s.where.branch});note(p,x.number,{sent:task.work.head});}
    else r=await mergePull(x.number,x.head,{...opts,main:p.builds?.main||(await s.api('repos/'+s.repo)).default_branch,who:nameFor(task.provider),allow:set(p),person});
    reads.delete(p.id);again();return r;
  }
  // Your own press on Merge, without an agent.
  async function merge(p,number,head){const s=await buildSetup(p),r=await mergePull(number,head,{api:s.api,repo:s.repo,main:p.builds?.main||(await s.api('repos/'+s.repo)).default_branch,person:true});reads.delete(p.id);for(const t of getState().tasks)if(t.projectId===p.id&&t.pull?.number===number)for(const x of t.posts||[])if(x.kind==='merge'&&x.state==='open')x.state='old';again();return r;}
  async function begin(p,number,what){
    const d=await read(p,true),x=d.list.find(x=>x.number===number);if(!x)throw fail('That pull request is not open any more.',404);clear(p,d);const seen=set(p).seen[number]||{},bad=seen.looked===x.head&&seen.verdict==='fix';
    if(x.fork)throw fail('It comes from someone else’s copy of the repository, so agents leave it alone.');
    if(what==='look'){if(!['ready','unchecked'].includes(x.state))throw fail(x.why);return start(p,x,'look',x.state);}
    if(x.frozen||x.unstarted)throw fail(x.unstarted?x.why:'It holds a shared test build, so it is not changed from here.');if(!bad&&!['conflicts','failed'].includes(x.state))throw fail('There is nothing to repair.');
    return start(p,x,'repair',['conflicts','failed'].includes(x.state)?x.state:'review');
  }
  return {view,settings,choose,begin,merge,tick,done,send,again,clear,set,copy:(git,p,task)=>pullCopy(git,p,work,task)};
}
