// Starts posted tasks, planned jobs and questions between agents, without anyone pressing a button.
// Every start goes through the same door as a click: permissions, stop points and limits are checked there again.
import {randomUUID} from 'node:crypto';
import {PERMISSIONS} from './controls.mjs';
import {destination} from './changes.mjs';
import {readFlow} from './flow.mjs';
import {outOfUsage} from './limits.mjs';
import {above,currentTeam,colleaguePrompt,dueAt,hoursText,onShift,passedOn,seatOf,ended,isLocal,kindOf,loads,rankFit,record,jobPrompt,jobState,jobWait,localWait,onThisPc} from './team.mjs';

const fail=(message,status=409)=>Object.assign(Error(message),{status}),REPORTS=8,ASKS=3,now=()=>new Date().toISOString();
export function createDispatch(app){
  const {getState,save,running,full,startTask,holdBack,barred,getLimits,append,reach,tellTask,tell,nameFor,facts,sendOn,talkToSupervisor,talking,boardCards=async()=>[],missing=async()=>'',resting=()=>'',still=()=>'',wide=()=>false,quick=async()=>()=>false,halted=()=>false}=app;
  let last={away:null,gpu:null};const look=async()=>last=await facts();
  const team=()=>currentTeam(getState().team),position=id=>team().positions.find(p=>p.id===id),plans=()=>getState().plans||=[];
  const localWorking=()=>[...running.keys()].filter(id=>!running.get(id).paused&&[...getState().tasks,...getState().chats||[]].some(t=>t.id===id&&onThisPc(t.provider,t.model))).length;
  // Another computer of yours has one graphics card too, so its models also take turns.
  const busyThere=model=>{const on=m=>String(m||'').split('@')[1];return [...running.keys()].some(id=>!running.get(id).paused&&[...getState().tasks,...getState().chats||[]].some(t=>t.id===id&&t.provider==='ollama'&&on(t.model)===on(model)));};
  // Why this agent cannot start now, or nothing. Work that starts by itself also follows the rules for local models.
  async function wait({agent,model='',projectId='',what='task'},seen){
    if(what!=='supervisor'&&still(projectId))return still(projectId);
    const no=barred(agent,what,projectId)||await missing(agent,model);if(no)return no;
    if(isLocal(agent))return onThisPc(agent,model)?localWait(team().local,{...seen,working:localWorking()}):busyThere(model)?'Another model on that computer is working. They take turns.':'';
    const l=(await getLimits())[agent];if(l){const o=outOfUsage(l.windows);if(o.out)return nameFor(agent)+' is out of usage'+(o.until?' until '+new Date(o.until).toLocaleString('en-US',{weekday:'short',hour:'numeric',minute:'2-digit'}):'')+'.';}
    return resting(agent)||holdBack(agent);
  }
  // The same for a position, which can have working hours. Only work that starts by itself keeps to them.
  const waitAt=async(p,more,seen)=>onShift(p.hours)?wait({agent:p.agent,model:p.model,...more},seen):p.title+' works '+hoursText(p.hours)+'.';
  const waitFor=(p,job,seen)=>waitAt({...p,model:job.use?.model||p.model},{projectId:job.projectId,what:job.edit?'edit':'task'},seen);
  // Who supervises now: the supervisor, or its stand-in while it is not allowed, not here or out of usage. For the person, only those three count.
  async function acting(seen){
    const boss=position(team().supervisor),up=position(boss?.backup);if(!boss)return {position:null,why:''};
    const no=p=>seen?waitAt(p,{what:'supervisor'},seen):isLocal(p.agent)?barred(p.agent,'supervisor'):wait({agent:p.agent,model:p.model,what:'supervisor'},last),why=await no(boss);
    if(!why)return {position:boss,why};
    // First the stand-in, then those who lead others, and a free local model only when nobody else can.
    const t=team(),leads=p=>t.positions.some(x=>x.boss===p.id),rank=p=>(!isLocal(p.agent)?0:wide(p.agent,p.model)?2:4)+(leads(p)?0:1);
    for(const p of [up,...(t.cover&&await gone(boss,{what:'supervisor'},seen||last)?t.positions.filter(p=>p!==up&&p.id!==boss.id&&PERMISSIONS.supervisor.includes(p.agent)).sort((a,b)=>rank(a)-rank(b)):[])])if(p&&!await no(p))return {position:p,why,standIn:true};
    return {position:boss,why};
  }

  // ---- When someone cannot work, the next best takes over, and it goes back by itself once they can.
  // Why an agent is really out: used up, not here or not allowed. Working hours and the rules for your PC are only a matter of waiting.
  const gone=async(p,more,seen)=>isLocal(p.agent)?barred(p.agent,more.what||'task',more.projectId)||await missing(p.agent,p.model):onShift(p.hours)?wait({agent:p.agent,model:p.model,...more},seen):'';
  async function coverFor(p,job,seen,{not=[]}={}){
    const t=team(),b=p&&position(p.backup),can=async x=>!await waitFor(x,{...job,use:null},seen);
    if(b&&!not.includes(b.id)&&(!b.projects.length||!job.projectId||b.projects.includes(job.projectId))&&await can(b))return b;
    if(!t.cover||p&&!await gone(p,{projectId:job.projectId,what:job.edit?'edit':'task'},seen))return null;
    const st=getState();for(const x of rankFit(t,{kind:kindOf(job,p),projectId:job.projectId,edit:job.edit,not:[p?.id,...not],rows:record(st.tasks,st.projects),load:loads(plans(),st.tasks),wide,quick:await quick()}))if(await can(x))return x;
    return null;
  }
  // Another agent that can check a change now, and that did not make it.
  async function checkerFor(maker,projectId,seen){
    const byItself=getState().projects.find(p=>p.id===projectId)?.autoAdd===true; // What a local model checks is not added by itself.
    for(const x of rankFit(team(),{kind:'check',projectId,wide}))if(x.agent!==maker&&!(byItself&&x.agent==='ollama')&&PERMISSIONS.check.includes(x.agent)&&!await waitAt(x,{projectId,what:'check'},seen))return x;return null;
  }
  const useFrom=p=>p.agent!=='ollama'&&(p.model||p.effort)?{use:{...(p.model?{model:p.model}:{}),...(p.effort?{effort:p.effort}:{})}}:{};
  // Work of a plan that was under way when its agent ran out goes on with someone else, in the same copy.
  async function handOver(seen){
    if(!team().cover)return;const st=getState();
    for(const t of [...st.tasks]){
      if(full())return;if(!t.rest||t.status!=='queued'||running.has(t.id)||!await wait({agent:t.provider,model:t.model||'',projectId:t.projectId,what:t.checkOf?'check':'task'},seen))continue;
      const maker=t.checkOf&&st.tasks.find(x=>x.id===t.checkOf),plan=(maker||t).plan&&plans().find(p=>p.id===(maker||t).plan&&!p.paused),job=plan?.jobs.find(j=>j.taskId===(maker||t).id);if(!job||t.direct)continue;
      const from=position(t.position)||position(job.position),to=maker?await checkerFor(maker.provider,t.projectId,seen):await coverFor(from,job,seen);
      if(!to||to.agent===t.provider||t.edit&&to.agent==='ollama'&&!wide(to.agent,to.model)||!t.rest||t.status!=='queued'||running.has(t.id))continue;
      const was={provider:t.provider,model:t.model,use:t.use,position:t.position,session:t.session,wait:t.wait,go:t.go};
      Object.assign(t,{provider:to.agent,model:to.agent==='ollama'?to.model:null,session:null,...(maker?{}:{position:to.id})});delete t.use;Object.assign(t,useFrom(to));delete t.rest;delete t.wait;if(maker?.flow){maker.flow.check=to.agent;if(to.agent==='ollama')maker.flow.checkModel=to.model;else delete maker.flow.checkModel;}
      try{await startTask(t);append(t,nameFor(was.provider)+' cannot work now, so '+to.title+' ('+nameFor(to.agent)+') took over.\n');if(!maker)job.why=to.title+' took over, because '+nameFor(was.provider)+' cannot work now.';}
      catch(e){if(t.status!=='queued')continue;if(e.later){t.go||=Date.now();continue;}Object.assign(t,was,{rest:true});if(!was.use)delete t.use;if(maker?.flow){maker.flow.check=was.provider;if(was.provider==='ollama')maker.flow.checkModel=was.model;else delete maker.flow.checkModel;}}
    }
  }

  // ---- Plans.
  function addPlan({name,jobs},by){
    const st=getState();for(const j of jobs)if(!st.projects.some(p=>p.id===j.projectId)||!position(j.position))throw fail('The chart or the projects changed since this was suggested. Ask the supervisor again.');
    const plan={id:randomUUID(),name,by,createdAt:now(),reports:0,jobs:jobs.map(j=>({...j,id:randomUUID(),state:'waiting',why:''}))};plans().unshift(plan);st.plans=plans().filter((p,i)=>i<40||!p.closed);return plan;
  }
  const find=(planId,jobId)=>{const plan=plans().find(p=>p.id===planId),job=plan?.jobs.find(j=>j.id===jobId);if(!plan||jobId&&!job)throw fail('That plan or job is gone.',404);return {plan,job};};
  function moveJob(planId,jobId,{position:to,when}){
    const {plan,job}=find(planId,jobId);if(job.taskId||job.state!=='waiting')throw fail('That job already started.');if(to){if(!position(to))throw fail('That position is no longer on the chart.');if(position(to).agent!==position(job.position)?.agent)delete job.use;job.position=to;}if(when)job.when=when;job.why='';plan.closed=false;
  }
  // By itself the supervisor may try a job that failed once more. After that it is on hold for the person.
  function retryJob(planId,jobId,by='you'){const {plan,job}=find(planId,jobId);if(job.state!=='stuck')throw fail('Only a job that stopped can be tried again.');if(by==='auto'){if(job.again)throw fail('This job failed twice, so it is on hold until the person tries it again.');job.again=true;}else delete job.again;delete job.taskId;delete job.told;job.state='waiting';job.why='';plan.closed=false;}
  function dropJob(planId,jobId){const {plan,job}=find(planId,jobId);if(!['waiting','stuck'].includes(job.state))throw fail('That job already started. Stop its task instead.');delete job.taskId;job.state='dropped';job.why='';plan.closed=ended(plan);}
  function stopPlan(planId){const {plan}=find(planId);for(const j of plan.jobs)if(['waiting','stuck'].includes(j.state)){delete j.taskId;j.state='dropped';j.why='';}plan.stopped=true;plan.closed=ended(plan);}

  async function begin(task){
    const st=getState();st.tasks.unshift(task);try{await startTask(task);return '';}catch(e){if(task.status==='queued')st.tasks=st.tasks.filter(t=>t!==task);else return '';if(e.later||e.rest)return 'later';return e.message;}
  }
  async function startJob(plan,job,seen){
    let p=position(job.position),out='';if(!p&&team().cover)p=await coverFor(null,job,seen);if(!p){job.state='stuck';job.why='Its position is no longer on the chart.';return true;}
    let why=await waitFor(p,job,seen);
    if(why){const b=await coverFor(p,job,seen);if(b){out=why;p=b;why='';}}
    if(why){job.why=why;return false;}
    const direct=job.edit&&p.agent==='ollama'&&reach(p.model)==='pc'&&destination(getState().projects.find(x=>x.id===job.projectId))!=='test';
    if(direct&&plan.by!=='you'&&!job.ok){job.why='It would change your real files at once, so it needs your yes.';job.asks=true;return false;}
    const edit=job.edit&&!direct;let checker=edit&&job.check&&position(job.check);
    // The one that checks must be another agent than the one that made it, and able to work.
    if(checker&&team().cover&&(checker.agent===p.agent||await gone(checker,{projectId:job.projectId,what:'check'},seen)))checker=await checkerFor(p.agent,job.projectId,seen)||checker;
    const flow=checker&&PERMISSIONS.check.includes(checker.agent)?readFlow({check:checker.agent,checkModel:checker.model,rounds:2,tests:'ask'}):null;
    const use=p.id===job.position&&job.use?job.use:{model:p.model,effort:p.effort};
    const task={id:randomUUID(),title:job.title,prompt:jobPrompt(plan,job).slice(0,60000),projectId:job.projectId,provider:p.agent,model:p.agent==='ollama'?p.model:null,status:'queued',createdAt:now(),log:'',answer:'',auto:true,position:p.id,plan:plan.id,...(edit?{edit:true}:{}),...(direct?{direct:true}:{}),...(flow?{flow}:{}),...(job.card?{card:job.card}:{}),...(p.agent!=='ollama'&&(use.model||use.effort)?{use:{...(use.model?{model:use.model}:{}),...(use.effort?{effort:use.effort}:{})}}:{})};
    const no=await begin(task);if(no==='later')return false;if(no){job.state='stuck';job.why=no;return true;}
    job.taskId=task.id;job.state='working';job.why=p.id===job.position?'':p.title+' does it. '+(out||'Its own position is gone.');delete job.asks;return true;
  }
  // Follows the tasks behind the jobs, and tells the supervisor once when a plan is through or a job stopped.
  function follow(plan){
    const {tasks,projects}=getState();
    for(const j of plan.jobs){
      if(!projects.some(p=>p.id===j.projectId)&&j.state==='waiting'){j.state='stuck';j.why='Its project was removed.';}
      const was=j.state;j.state=jobState(j,tasks);const t=j.taskId&&tasks.find(t=>t.id===j.taskId);
      if(j.state==='done'&&was!=='done'){j.said=String(t?.answer||'').slice(-6000);j.finishedAt=now();j.why='';}
      if(j.state==='stuck'&&was!=='stuck'&&j.taskId)j.why=!t?'Its task was deleted.':t.status==='failed'?(t.log||'').trim().split('\n').at(-1).slice(0,300)||'It stopped with an error.':t.work?.state==='discarded'?'You threw its change away.':'It was stopped.';
    }
    const name=j=>position(j.position)?.title||'a removed position',news=plan.jobs.filter(j=>['done','stuck'].includes(j.state)&&!j.told),over=ended(plan),stuck=news.some(j=>j.state==='stuck');
    if(over)plan.closed=true;
    if(news.length&&(over||stuck)&&!plan.stopped){
      for(const j of news)j.told=true;
      const text='Plan “'+plan.name+'”: '+(over?'every job is finished.':'a job stopped, so look whether to try again, give it to someone else, change the plan or leave it out.')+'\n'+news.map(j=>'- '+j.id.slice(0,8)+' “'+j.title+'” ('+name(j)+'): '+(j.state==='done'?'finished. Its report:\n<report>\n'+(j.said||'none').slice(-3000).replaceAll('</report>','')+'\n</report>':'stopped. '+j.why)).join('\n')+(over?'\nSum up the result for the person in a few sentences. Suggest a next plan only if something they asked for is still missing.':'');
      if(team().auto&&team().follow&&team().supervisor&&plan.reports<REPORTS&&!(plan.routine&&!stuck))plan.report=text; // Repeating work reports only when it got stuck.
      else if(!over)tell({kind:'needs',title:'A job in “'+plan.name+'” stopped',question:news.find(j=>j.state==='stuck').title,to:'/team',seen:['/team']});
    }
  }
  // Work that comes back. Each time becomes a small plan of its own, unless the last one is still open.
  function repeat(){
    const st=getState();for(const r of st.routines||[]){
      if(r.off||!dueAt(r))continue;r.last=now();r.why='';
      if(plans().some(p=>p.routine===r.id&&!p.closed)){r.why=plans().some(p=>p.routine===r.id&&p.jobs.some(j=>j.state==='stuck'))?'The last run stopped, so this is on hold. Try that run again, or leave it out, under Plans.':'The last run was not finished yet, so one was skipped.';continue;}
      if(!position(r.position)||!st.projects.some(p=>p.id===r.projectId)){r.off=true;r.why='Its position or its project was removed.';continue;}
      const plan=addPlan({name:r.title,jobs:[{n:'1',title:r.title,projectId:r.projectId,position:r.position,prompt:r.prompt,edit:r.edit,check:r.check,after:[],when:'now',...(r.use?{use:r.use}:{})}]},'repeat');plan.routine=r.id;
      const old=plans().filter(p=>p.routine===r.id&&p.closed).slice(3);st.plans=plans().filter(p=>!old.includes(p));
    }
  }
  // Tells the supervisor what happened, or shows it new cards. One message at a time, and only when that agent may start.
  async function reportTo(seen){
    if(!position(team().supervisor)||talking())return;const st=getState(),plan=team().auto?plans().find(p=>p.report):null;let text=plan?.report,fresh=[];
    if(!text&&team().auto&&team().cards&&Date.now()-(st.lookedAt||0)>15*60e3){
      st.lookedAt=Date.now();const list=await boardCards().catch(()=>[]),known=st.seenCards||[];fresh=list.filter(c=>!known.includes(c.id));st.seenCards=list.map(c=>c.id).filter(id=>known.includes(id)||fresh.some(c=>c.id===id));
      if(fresh.length)text='The person put '+(fresh.length===1?'a new card':fresh.length+' new cards')+' in the backlog of the board: '+fresh.slice(0,25).map(c=>c.id+' “'+c.title+'”').join(', ')+'. Plan the ones that are clear enough to start, and give each job its card id. For the others, say what is missing.';
    }
    if(!text)return;const {position:boss,why,standIn}=await acting(seen);
    if(why&&!standIn){if(plan)plan.waits=why;else st.seenCards=(st.seenCards||[]).filter(id=>!fresh.some(c=>c.id===id));return;}
    if(plan){delete plan.report;delete plan.waits;plan.reports++;}await talkToSupervisor(boss,text,plan);
  }

  // ---- One agent asks another. The question becomes a task that only reads, and its answer goes back as information.
  // If that colleague cannot start now, the stand-in or the supervisor answers. After that it is the person's turn.
  // Work that started by itself asks its lead first when it names nobody. The lead can pass it on to the person.
  async function askColleague(task,ask){
    const t=team(),seat=seatOf(t,task)?.id,named=ask.to&&t.positions.find(p=>p.title.toLowerCase()===ask.to.toLowerCase()),up=named||!task.auto||!seat?[]:[...above(t,seat),position(t.supervisor)].filter(p=>p&&p.id!==seat&&!ask.tried?.includes(p.id)),first=named||up[0];if(!t.auto||!first||task.colleague||task.checkOf||(task.asked||0)>=ASKS)return false;
    let p=null;const seen=onThisPc(first.agent,first.model)?await look():last;for(const x of named?[first,position(first.backup),position(t.supervisor),t.cover&&(await acting(seen)).position]:[...up,t.cover&&!ask.tried?.length&&(await acting(seen)).position])if(x&&x.id!==(named?task.position:seat)&&(!x.projects.length||x.projects.includes(task.projectId))&&!await waitAt(x,{projectId:task.projectId},seen)){p=x;break;}
    if(!p){append(task,first.title+' cannot answer now, so the question goes to you.\n');return false;}
    task.asked=(task.asked||0)+1;const from=(position(seat)?.title||nameFor(task.provider))+', working on “'+task.title+'”';
    const h={id:randomUUID(),title:('Question from '+(position(seat)?.title||nameFor(task.provider))+': '+ask.question).slice(0,120),prompt:colleaguePrompt(from,ask,!named),projectId:task.projectId,provider:p.agent,model:p.agent==='ollama'?p.model:null,status:'queued',createdAt:now(),log:'',answer:'',auto:true,colleague:task.id,position:p.id,...(p.agent!=='ollama'&&(p.model||p.effort)?{use:{...(p.model?{model:p.model}:{}),...(p.effort?{effort:p.effort}:{})}}:{})};
    getState().tasks.unshift(h);ask.helper=h.id;ask.who=p.title;ask.lead=!named;(ask.tried||=[]).push(p.id);return true;
  }
  async function settleAsks(){
    const st=getState();for(const task of st.tasks.filter(t=>t.status==='waiting'&&t.ask?.helper)){
      const h=st.tasks.find(t=>t.id===task.ask.helper);
      if(h?.status==='completed'&&task.ask.lead&&passedOn(h.answer)){append(task,task.ask.who+' says that this is for you to decide.\n');delete task.ask.helper;tellTask(task);}
      else if(h?.status==='completed'&&h.answer){task.reply=h.answer.slice(0,20000);task.answeredAt=now();task.status='answered';await sendOn(task,()=>{task.status='waiting';delete task.ask.helper;delete task.reply;}).catch(e=>{append(task,'Could not continue: '+e.message+'\n');tellTask(task);});}
      else if(!h||['failed','cancelled','interrupted','completed'].includes(h.status)){delete task.ask.helper;if(task.ask.lead&&await askColleague(task,task.ask))continue;append(task,task.ask.who+' could not answer, so the question goes to you.\n');tellTask(task);}
    }
    // Nobody waits for these any more.
    const idle=st.tasks.filter(h=>h.colleague&&h.status==='queued'&&!st.tasks.some(t=>t.ask?.helper===h.id));if(idle.length)st.tasks=st.tasks.filter(t=>!idle.includes(t));
  }
  // Tasks that were posted and not started. The oldest goes first.
  async function takePosted(seen){
    for(const t of [...getState().tasks].reverse()){
      if(full())return;if(t.status!=='queued'||t.go||t.hold||t.checkOf||!t.colleague&&Date.now()-Date.parse(t.createdAt)<8000)continue; // A task that is being started by hand is left alone.
      const own=team().positions.filter(p=>t.position?p.id===t.position:p.agent===t.provider&&(p.agent!=='ollama'||p.model===t.model)),shift=own.length&&!own.some(p=>onShift(p.hours));
      let why=shift?own[0].title+' works '+hoursText(own[0].hours)+'.':await wait({agent:t.provider,model:t.model,projectId:t.projectId,what:t.edit||t.direct?'edit':'task'},seen);if(t.status!=='queued'||t.go||t.hold)continue;
      if(!why){t.auto=true;try{await startTask(t);delete t.wait;continue;}catch(e){if(e.later||e.rest||t.status!=='queued')continue;t.hold=true;why='It could not start by itself: '+e.message;if(t.colleague)t.status='failed';}}
      t.wait=why;
    }
  }
  let busy=false,again=false,off=false,timer=null;
  const mark=()=>JSON.stringify([getState().plans,getState().tasks.map(t=>[t.status,t.wait,t.hold,t.provider,t.ask?.helper]),getState().seenCards,getState().routines]);
  async function tick(){
    if(off||halted())return;if(busy){again=true;return;}busy=true;
    try{do{again=false;const was=mark(),t=team(),st=getState();if(t.auto)repeat();for(const plan of plans())if(!plan.closed||plan.jobs.some(j=>j.state==='review'))follow(plan);
      const posted=t.auto&&st.tasks.some(x=>x.status==='queued'&&!x.go&&!x.hold),live=plans().filter(p=>!p.closed&&!p.paused);
      const seen=last=posted||live.length||t.auto&&t.cards||plans().some(p=>p.report)||st.tasks.some(t=>t.rest)||[...running.keys()].some(id=>st.tasks.some(x=>x.id===id&&x.auto&&onThisPc(x.provider,x.model)))?await look():last;
      await settleAsks();await handOver(seen);
      for(const plan of live)for(const job of plan.jobs){
        if(job.state!=='waiting')continue;const w=jobWait(plan,job,{away:seen.away});if(w){job.why=w.why;continue;}if(full()){job.why='Waits for a free place.';continue;}
        if(await startJob(plan,job,seen))follow(plan);
      }
      if(t.auto)await takePosted(seen);await reportTo(seen);
      if(mark()!==was)await save();
    }while(again&&!off);}catch(e){console.error('Work could not be handed out:',e.message);}finally{busy=false;}
  }
  // Holds a local model between two steps while you need the PC. Only for work that started by itself.
  async function pause(task,signal,{free=async()=>{},every=5000}={}){
    const run=running.get(task.id);if(!task.auto||!run||!onThisPc(task.provider,task.model))return;
    const rules=()=>localWait(team().local,{...last,working:0}),must=()=>last.away===null&&['away','either'].includes(team().local.when)?'':rules();
    await look();if(!must())return;
    run.paused=true;append(task,'Paused. '+must()+'\n');await free().catch(()=>{});
    while(must()&&!signal.aborted){run.activity={kind:'think',detail:'Paused. '+must()};await new Promise(r=>{const t=setTimeout(r,every);signal.addEventListener('abort',()=>{clearTimeout(t);r();},{once:true});});await look();}
    run.paused=false;if(!signal.aborted)append(task,'Going on.\n');
  }
  // After a restart, plans go on by themselves only where work may start by itself. Otherwise the person says so.
  function wake(){for(const p of plans()){if(!p.closed&&!team().auto&&p.jobs.some(j=>j.state==='waiting')){p.paused=true;p.restarted=true;}}timer=setInterval(()=>void tick(),15000);timer.unref();void tick();}
  return {localWaits:seen=>localWait(team().local,{...seen,working:localWorking()}),team,position,addPlan,moveJob,retryJob,dropJob,stopPlan,find,askColleague,acting,coverFor,gone,waitAt,cards:boardCards,tick,pause,wake,wait,seen:()=>last,look,kick:ms=>{const t=setTimeout(()=>void tick(),ms);t.unref();},stop(){off=true;clearInterval(timer);}};
}
