import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {mkdir,mkdtemp,readFile,realpath,rm,symlink,writeFile} from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {parseAsk} from '../asks.mjs';
import {createGpu,fitsCard,heldBy,readMemory} from '../gpu.mjs';
import {createDispatch} from '../dispatch.mjs';
import {parseSteps,facts} from '../staff.mjs';
import {above,applyChart,blankTeam,colleagueRules,currentTeam,dueAt,onShift,passedOn,readHours,seatOf,setRoutine,traitsOf,undoChart,dropPosition,inHours,jobPrompt,jobState,jobWait,localWait,onThisPc,rankFit,readWhen,record,setPosition,setRules,suggestTeam,swapLead,teamFacts} from '../team.mjs';

let n=0;const newId=()=>'pos-'+(++n),known={projects:['p','q'],agents:['claude','codex','ollama']};
const chart=()=>suggestTeam([{provider:'claude'},{provider:'codex'},{provider:'ollama',model:'qwen3.5:9b',tools:true}],newId,[{agent:'ollama',model:'qwen3.5:9b'}]),of=(t,title)=>t.positions.find(p=>p.title===title);
const steps=(...l)=>'Here.\n```steps\n'+JSON.stringify(l)+'\n```',state={projects:[{id:'p',name:'Game'},{id:'q',name:'Other'}],tasks:[],plans:[]};

test('the chart holds thirty positions and refuses a thirty-first',()=>{
  let t=blankTeam();
  const add=i=>setPosition(t,{newId:newId(),title:'Agent '+i,agent:'codex',boss:t.positions[0]?.id},known);
  for(let i=1;i<=30;i++)t=add(i);
  assert.equal(t.positions.length,30);assert.throws(()=>add(31),/30 positions/);
});

test('the chart keeps to known agents, one name each, and nobody reports in a circle',()=>{
  let t=chart();assert.deepEqual(t.positions.map(p=>p.title),['Supervisor','Lead programmer','Test and review lead','Notes helper','Research lead']);assert.deepEqual(above(t,of(t,'Notes helper').id).map(p=>p.title),['Lead programmer','Supervisor']);assert.equal(of(t,'Lead programmer').model,'opus');assert.equal(t.supervisor,t.positions[0].id);assert.equal(t.auto,false,'nothing starts by itself at first');
  const lead=of(t,'Lead programmer'),sup=t.positions[0];t=setPosition(t,{newId:'x1',title:'Tester',agent:'codex',boss:lead.id,jobs:['check'],projects:['q']},known);
  for(const b of [{newId:'y',title:'tester',agent:'codex'},{newId:'y',title:'New',agent:'cursor'},{newId:'y',title:'New',agent:'ollama'},{newId:'y',title:'',agent:'codex'},{newId:'y',title:'N',agent:'codex',jobs:['rule the world']},{newId:'y',title:'N',agent:'codex',projects:['zz']},{id:lead.id,boss:'x1'},{id:lead.id,boss:lead.id},{id:'gone'},{newId:'y',title:'N',agent:'codex',boss:'nobody'}])assert.throws(()=>setPosition(t,b,known),e=>e.status>=400);
  assert.equal(setPosition(t,{id:lead.id,agent:'codex'},known).positions.find(p=>p.id===lead.id).model,'');
  t=dropPosition(t,lead.id);assert.equal(of(t,'Tester').boss,sup.id);assert.equal(of(t,'Test and review lead').backup,'');assert.equal(dropPosition(t,sup.id).supervisor,'');
  assert.throws(()=>setRules(t,{auto:'yes'}));assert.throws(()=>setRules(t,{local:{from:'25:00'}}));assert.equal(setRules(t,{local:{when:'hours'}}).local.to,'08:00');
});
test('local models wait for the person, the clock and the graphics card',()=>{
  const at=h=>new Date(2026,0,5,h,30);assert.equal(inHours({from:'23:00',to:'08:00'},at(2)),true);assert.equal(inHours({from:'23:00',to:'08:00'},at(12)),false);assert.equal(inHours({from:'09:00',to:'17:00'},at(12)),true);
  assert.match(localWait({when:'away'},{away:false}),/away/);assert.match(localWait({when:'away'},{away:null}),/not known/);assert.equal(localWait({when:'away'},{away:true}),'');
  assert.match(localWait({when:'never'},{away:true}),/yourself/);assert.equal(localWait({when:'either'},{away:false,at:at(2)}),'');assert.match(localWait({when:'either'},{away:false,at:at(12)}),/23:00/);
  assert.match(localWait({when:'always'},{gpu:{total:12000,other:6000}}),/graphics card/);assert.equal(localWait({when:'always'},{gpu:{total:12000,other:1500}}),'');assert.equal(localWait({when:'always',games:false},{gpu:{total:12000,other:6000}}),'');assert.match(localWait({when:'always'},{working:1}),/turns/);
  assert.equal(onThisPc('ollama','qwen3.5:9b'),true);assert.equal(onThisPc('ollama','qwen3.5:9b@old-server'),false);assert.equal(onThisPc('claude',null),false);
});
test('the graphics card reading leaves out what Ollama holds',async()=>{
  assert.deepEqual(readMemory('9000, 12282\n'),{used:9000,total:12282});assert.equal(readMemory('[N/A], 12282'),null);
  const gpu=createGpu({windows:false,find:()=>'/bin/nvidia-smi',exec:async()=>({stdout:'9000, 12282\n'}),get:async()=>({ok:true,json:async()=>({models:[{size_vram:8000*1048576}]})})});assert.deepEqual(await gpu.read(),{total:12282,other:1000});
  assert.equal(await createGpu({find:()=>null}).read(),null);
  // Ollama says 1157 MB for this model, while its program holds 9150.
  const counters='\r\n"(PDH-CSV 4.0)","\\\\PC\\GPU Process Memory(pid_11_luid_0x0_0x1_phys_0)\\Dedicated Usage","\\\\PC\\GPU Process Memory(pid_22_luid_0x0_0x1_phys_0)\\Dedicated Usage"\r\n"12/30/2026 05:00:00.000","'+9150*1048576+'.000000","'+2000*1048576+'.000000"\r\nExiting, please wait...\r\n',programs='"llama-server.exe","11","Console","1","9 K"\r\n"game.exe","22","Console","1","9 K"\r\n';
  assert.equal(heldBy(counters,programs),9150);assert.equal(heldBy('Error: no counters',programs),0);
  const real=createGpu({windows:true,find:()=>'C:\\nvidia-smi.exe',exec:async f=>({stdout:/typeperf/.test(f)?counters:/tasklist/.test(f)?programs:'11300, 12282\n'}),get:async()=>({ok:true,json:async()=>({models:[{size_vram:1157*1048576}]})})});if(process.platform==='win32')assert.deepEqual(await real.read(),{total:12282,other:2150});
});
test('a plan counts only as a whole, and only what the chart and the permissions allow',()=>{
  const team=setPosition(chart(),{newId:'only-q',title:'Artist',agent:'claude',projects:['q']},known),read=(j,can=()=>true)=>parseSteps('supervisor',steps({do:'plan',name:'Doors',jobs:j}),state,null,{team,can,offered:{}}),job=more=>({title:'Look',project:'game',position:'Notes helper',prompt:'Look at doors',...more});
  let r=read([job({key:'a'}),job({key:'b',title:'Build',position:'lead programmer',edit:true,check:'Test and review lead',after:['a'],when:'away'})]);const c=r.cards[0];
  assert.deepEqual(c.jobs.map(j=>[j.n,j.projectId,j.after,j.when,j.edit]),[['1','p',[],'now',false],['2','p',['1'],'away',true]]);assert.equal(c.jobs[1].check,of(team,'Test and review lead').id);assert.match(c.more,/may change files, checked by Test and review lead · after 1 · when you are away/);
  for(const bad of [[job({position:'Boss'})],[job({project:'Nope'})],[job({key:'a',after:['b']}),job({key:'b'})],[job({when:'someday'})],[job({position:'Artist'})],[job({prompt:''})],[]])assert.equal(read(bad).cards.length,0);
  assert.equal(read([job({edit:true})],(id,what)=>what!=='edit').cards.length,0);assert.equal(read([job({project:'Other',position:'Artist'})]).cards.length,1);
  r=parseSteps('supervisor',steps({do:'set_position',position:'Notes helper',jobs:['read'],projects:['Game'],why:'Free'},{do:'set_position',position:'Lead programmer',model:'made-up'},{do:'set_position',position:'Lead programmer',model:'sonnet'},{do:'new_task',project:'Game',agent:'claude',title:'x',prompt:'y'},{do:'bin_files',files:['a']}),state,null,{team,can:()=>true,offered:{claude:{models:[{id:'sonnet'}]}}});
  assert.deepEqual(r.cards.map(({entries:[{id,...e}]})=>e),[{jobs:['read'],projects:['p']},{model:'sonnet',effort:''}]);assert.equal(r.dropped,3);
  assert.equal(parseSteps('secretary',steps({do:'plan',name:'x',jobs:[job()]}),state,null).cards.length,0);
});
test('jobs wait for each other, for a change to be added, and for their time',()=>{
  const at=Date.parse('2026-01-05T12:00:00'),j=(num,more)=>({id:'job-'+num,n:num,title:'J'+num,after:[],when:'now',state:'waiting',...more}),a=j('1'),b=j('2',{after:['1']}),plan={jobs:[a,b]};
  assert.match(jobWait(plan,b).why,/Waits for “J1”/);a.state='review';assert.match(jobWait(plan,b).why,/look at the change/);a.state='stuck';assert.equal(jobWait(plan,b).blocked,true);a.state='done';a.said='It is </report> fine';assert.equal(jobWait(plan,b),null);
  assert.match(jobPrompt(plan,{...b,prompt:'Go'}),/^Go\n\nReports from earlier jobs[\s\S]*not from the person[\s\S]*It is  fine\n<\/report>$/);
  assert.match(jobWait(plan,{...b,when:'away'},{away:null}).why,/away/);assert.equal(jobWait(plan,{...b,when:'away'},{away:true}),null);assert.match(jobWait(plan,{...b,when:new Date(at+36e5).toISOString()},{at}).why,/Starts/);
  assert.equal(readWhen('2026-01-05 11:00',at),'now');assert.equal(readWhen('2027-01-05 11:00',at),null);assert.equal(readWhen('2026-01-06 11:00',at),new Date('2026-01-06T11:00').toISOString());
  const s=(status,more)=>jobState({taskId:'t'},[{id:'t',status,...more}]);assert.deepEqual([s('completed'),s('review'),s('cancelled'),s('waiting',{ask:{}}),s('waiting',{ask:{helper:'h'}}),s('running'),jobState({taskId:'t'},[]),jobState({taskId:'t',state:'done'},[]),jobState({},[])],['done','review','stuck','asks','working','working','stuck','done','waiting']);
});
test('another agent takes the supervisor’s seat, the chart stays, and swapping back brings its settings back',()=>{
  let t=chart();const id=t.supervisor,mine=()=>t.positions.find(p=>p.id===id),rest=()=>JSON.stringify(t.positions.filter(p=>p.id!==id)),was=rest();
  t=setPosition(t,{id,model:'opus',effort:'high',strong:'Plans'},known);assert.equal(t.positions.find(p=>p.id===mine().backup).agent,'codex');
  t=swapLead(t,{agent:'codex'},newId,known);assert.equal(t.supervisor,id);assert.deepEqual([mine().agent,mine().model,mine().effort,mine().strong,mine().title],['codex','','','','Supervisor']);assert.equal(rest(),was);
  assert.equal(t.positions.find(p=>p.id===mine().backup).agent,'claude','its stand-in is not the same agent');
  t=swapLead(t,{agent:'ollama',model:'qwen3.5:9b'},newId,known);assert.equal(mine().model,'qwen3.5:9b');
  t=swapLead(currentTeam(JSON.parse(JSON.stringify(t))),{agent:'claude'},newId,known);assert.deepEqual([mine().model,mine().effort,mine().strong,t.positions.find(p=>p.id===mine().backup).agent],['opus','high','Plans','codex']);
  assert.equal(swapLead(t,{agent:'claude'},newId,known),t);assert.throws(()=>swapLead(t,{agent:'goose'},newId,known),/cannot take tasks/);
  const fresh=swapLead(blankTeam(),{agent:'codex'},newId,known);assert.equal(fresh.positions[0].id,fresh.supervisor);
});

test('the supervisor gets cost, limits and a track record, and no paths, logs or prompts',()=>{
  const tasks=[{id:'t1',provider:'codex',status:'completed',projectId:'p',title:'A',createdAt:new Date().toISOString(),log:'LOGTEXT',prompt:'PROMPTTEXT',answer:'ANSWERTEXT',work:{state:'added'},flow:{steps:[{ok:false},{ok:true}]},usage:{input:10,output:5}}],s={...state,projects:[{id:'p',name:'Game',path:'/secret'}],tasks},team=chart();
  assert.deepEqual(record(tasks,s.projects),[{key:'codex | Game',agent:'codex',model:'',projectId:'p',done:1,failed:0,back:1,added:1,out:0,tokens:15}]);
  const text=facts('supervisor',s,{codex:{windows:[{label:'5 hours',used:40}]}})+teamFacts({team,projects:s.projects,plans:[],tasks,why:{[of(team,'Notes helper').id]:'Waits until you are away.'}});
  assert.match(text,/40% used/);assert.match(text,/Notes helper \| ollama qwen3.5:9b \| free/);assert.match(text,/Lead programmer \| claude opus \| paid plan \| Supervisor/);assert.match(text,/Waits until you are away/);assert.doesNotMatch(text,/secret|LOGTEXT|PROMPTTEXT|ANSWERTEXT/);
});
test('an agent can name a colleague, and only positions on the chart are offered',()=>{
  const t=chart();assert.equal(parseAsk('Hm\n```ask\n{"to":"Notes helper","question":"Where are doors?"}\n```').to,'Notes helper');assert.equal(parseAsk('```ask\n{"question":"Why?"}\n```').to,undefined);
  const r=colleagueRules(t,of(t,'Notes helper').id);assert.match(r,/- Lead programmer: /);assert.doesNotMatch(r,/- Notes helper/);assert.equal(colleagueRules(blankTeam()),'');
});
test('the supervisor can give every agent a role in one step, within what is here, and each change can be undone',()=>{
  const team=chart(),here=[{provider:'claude'},{provider:'codex'},{provider:'grok'},{provider:'goose'}],offered={claude:{models:[{id:'opus'},{id:'sonnet'}],efforts:['low','high']},codex:{models:[],typed:true,efforts:[]},grok:{typed:true,models:[],efforts:['low','high']},goose:{models:[{id:'m'}],efforts:[]}},read=positions=>parseSteps('supervisor',steps({do:'set_team',why:'Better fit',positions}),state,null,{team,here,can:()=>true,offered}).cards[0];
  const all={projects:['p','q'],agents:['claude','codex','grok','goose','ollama']},c=read([{position:'Level lead',agent:'grok',effort:'high',reports_to:'Head of code',jobs:['build'],hours:{from:'22:00',to:'06:00',days:['fri']}},{position:'Lead programmer',title:'Head of code',model:'sonnet',effort:'low',strong:'Shaders'},{position:'Ghost',agent:'cursor'},{position:'Under a ghost',agent:'goose',reports_to:'Ghost'}]);
  assert.equal(c.entries.length,3);assert.match(c.detail,/Left out[^.]*Ghost/);const done=applyChart(team,c.entries,newId,all),t=done.team;assert.equal(above(t,of(t,'Level lead').id)[0].title,'Head of code');assert.equal(of(t,'Under a ghost').boss,t.supervisor);
  assert.deepEqual([of(t,'Head of code').model,of(t,'Head of code').effort,of(t,'Head of code').strong],['sonnet','low','Shaders']);assert.deepEqual(of(t,'Level lead').hours,{from:'22:00',to:'06:00',days:[5]});
  assert.deepEqual(undoChart(t,done.touched).positions,team.positions);assert.throws(()=>undoChart(setPosition(t,{id:of(t,'Head of code').id,effort:'high'},all),done.touched),e=>e.status===409);
  // It cannot replace the supervisor's agent, pick what is not here, make a circle, or change what an agent may do.
  for(const bad of [{position:'Supervisor',agent:'grok'},{position:'Lead programmer',model:'made-up'},{position:'Lead programmer',effort:'huge'},{position:'Lead programmer',reports_to:'Notes helper'},{position:'New',agent:'gemini'},{position:'Lead programmer',jobs:['everything']},{position:'Lead programmer',hours:{from:'9',to:'5'}},{position:'Lead programmer',able:{commands:'auto'},allow:'edit'}])assert.equal(read([bad]),undefined,JSON.stringify(bad));
  assert.match(teamFacts({team,projects:state.projects,plans:[],tasks:[],here,offered}),/no position yet[\s\S]*- grok \| standard \| paid plan/);assert.match(traitsOf(of(team,'Notes helper')).weak,/checked/);
});
test('a job can have its own model and effort, and only ones that are offered',()=>{
  const read=j=>parseSteps('supervisor',steps({do:'plan',name:'x',jobs:[{title:'a',project:'Game',position:'Lead programmer',prompt:'b',...j}]}),state,null,{team:chart(),can:()=>true,offered:{claude:{models:[{id:'opus'},{id:'haiku'}],efforts:['low']}}}).cards[0];
  assert.deepEqual(read({model:'haiku',effort:'low'}).jobs[0].use,{model:'haiku',effort:'low'});assert.equal(read({}).jobs[0].use,undefined);assert.equal(read({model:'gpt'}),undefined);assert.equal(read({position:'Notes helper',model:'haiku'}),undefined);
});
test('working hours count on the day they start, and repeating work is caught up once',()=>{
  const at=(d,h,m=0)=>new Date(2026,0,d,h,m),night={from:'22:00',to:'06:00',days:[5]};assert.equal(onShift(null),true);assert.equal(onShift(night,at(2,23)),true);assert.equal(onShift(night,at(3,5)),true);assert.equal(onShift(night,at(3,23)),false);assert.equal(onShift(night,at(2,5)),false);assert.throws(()=>readHours({from:'x',to:'06:00'}));
  const r={at:'02:00',days:[],createdAt:at(1,12).toISOString()};assert.equal(+dueAt(r,at(2,3)),+at(2,2));assert.equal(dueAt({...r,last:at(2,2,1).toISOString()},at(2,3)),null);assert.equal(dueAt(r,at(2,15)),null,'too long ago');assert.equal(dueAt(r,at(1,13)),null,'not for a time before it was made');
  const t=chart(),b={title:'Check',prompt:'Do',projectId:'p',position:of(t,'Test and review lead').id,at:'02:00',days:[1]},more={team:t,projects:state.projects,can:()=>true};assert.equal(setRoutine(b,more).days[0],1);for(const bad of [{at:'99:00'},{position:'x'},{projectId:'x'},{prompt:''}])assert.throws(()=>setRoutine({...b,...bad},more));assert.throws(()=>setRoutine(b,{...more,can:()=>false}),/may not/);
});
test('teams from older versions keep their levels and get today’s kinds of work',()=>{
  const t=currentTeam({supervisor:'a',positions:[{id:'a',title:'S',agent:'claude',jobs:['plan'],boss:''},{id:'b',title:'B',agent:'codex',jobs:['fix','build','test'],boss:'a'}]});assert.deepEqual(t.positions.map(p=>p.jobs),[[],['build','check']]);assert.equal(above(t,'b')[0].id,'a');assert.equal(seatOf(t,{provider:'codex'}).id,'b');
});
// The dispatcher on its own, with a pretend app around it.
function pretend(over={}){
  const state={projects:[{id:'p',name:'Game'}],tasks:[],chats:[],plans:[],team:{...chart(),auto:true,local:{when:'always',games:true}}},running=new Map(),started=[],told=[],reports=[],seen={away:true,gpu:null},limits={};
  const app={getState:()=>state,save:async()=>{},running,full:()=>running.size>=2,startTask:async t=>{started.push(t);t.status='running';running.set(t.id,{});},holdBack:async()=>'',barred:()=>'',getLimits:async()=>limits,append:(t,x)=>{t.log=(t.log||'')+x;},reach:()=>'project',tellTask:t=>told.push(t.id),tell:x=>told.push(x.title),nameFor:id=>id,facts:async()=>seen,sendOn:async t=>{t.status='running';},talkToSupervisor:async(b,text)=>{reports.push(text);},talking:()=>false,...over};
  const d=createDispatch(app),end=(t,status,more)=>{Object.assign(t,{status,...more});running.delete(t.id);};return {d,state,running,started,told,reports,seen,limits,end,pos:x=>of(state.team,x).id};
}
const old=new Date(Date.now()-60e3).toISOString(),posted=(id,more)=>({id,title:id,prompt:'x',provider:'codex',projectId:'p',status:'queued',createdAt:old,...more});
test('posted tasks start by themselves only when that is on, and never past a limit or a hold',async()=>{
  const w=pretend();w.state.tasks=[posted('new'),posted('held',{hold:true}),posted('old')];w.state.team.auto=false;await w.d.tick();assert.equal(w.started.length,0);
  w.state.team.auto=true;await w.d.tick();assert.deepEqual(w.started.map(t=>t.id),['old','new']);
  const x=pretend();x.limits.codex={windows:[{label:'5 hours',used:100,resetsAt:Date.now()+36e5}]};x.state.tasks=[posted('a'),posted('fresh',{provider:'claude',createdAt:new Date().toISOString()})];await x.d.tick();assert.equal(x.started.length,0);assert.match(x.state.tasks[0].wait,/out of usage until/);
  for(const [over,why] of [[{barred:()=>'Not allowed.'},/Not allowed/],[{holdBack:async()=>'Stop point.'},/Stop point/]]){const y=pretend(over);y.state.tasks=[posted('a')];await y.d.tick();assert.equal(y.started.length,0);assert.match(y.state.tasks[0].wait,why);}
  const z=pretend({startTask:async()=>{throw Error('No program');}});z.state.tasks=[posted('a')];await z.d.tick();assert.equal(z.state.tasks[0].hold,true,'a broken start is not repeated');
  const l=pretend();l.state.team.local.when='away';l.seen.away=false;l.state.tasks=[posted('b',{provider:'ollama',model:'m'}),posted('a',{provider:'ollama',model:'m'})];await l.d.tick();assert.equal(l.started.length,0);l.seen.away=true;await l.d.tick();assert.equal(l.started.length,1,'one local model at a time');
});
test('a suggested chart leaves local models out until the person has one on the chart',()=>{
  const here=[{provider:'claude'},{provider:'ollama',model:'a:1b',tools:true},{provider:'ollama',model:'b:2b',tools:true}];
  assert.deepEqual(suggestTeam(here,newId).positions.map(p=>p.title),['Supervisor','Lead programmer','Research lead']);assert.ok(suggestTeam(here,newId,[{agent:'ollama',model:'b:2b'}]).positions.some(p=>p.model==='b:2b'));assert.ok(!suggestTeam(here,newId,[{agent:'ollama',model:'gone:1b'}]).positions.some(p=>p.agent==='ollama'));
  assert.deepEqual(suggestTeam(here.slice(1),newId).positions,[]);
});
test('a position whose agent is not on this PC says so and starts nothing',async()=>{
  const w=pretend({missing:async a=>a==='goose'?'Goose is not installed on this PC.':''}),p=of(w.state.team,'Notes helper');Object.assign(p,{agent:'goose',model:''});w.state.team.cover=false;
  const plan=w.d.addPlan({name:'x',jobs:[{n:'1',title:'J',projectId:'p',position:p.id,prompt:'do',edit:false,check:'',after:[],when:'now'}]},'you');w.state.tasks=[posted('t',{provider:'goose'})];await w.d.tick();
  assert.equal(w.started.length,0);assert.match(plan.jobs[0].why,/not installed/);assert.match(w.state.tasks.find(t=>t.id==='t').wait,/not installed/);
});
test('with twelve places, automatic local agents still share one and wait for a busy graphics card',async()=>{
  const w=pretend({full:()=>w.running.size>=12});
  w.state.tasks=[posted('a',{provider:'ollama',model:'m'}),posted('b',{provider:'goose',model:'m'})];
  w.seen.gpu={total:10000,other:4000};await w.d.tick();assert.equal(w.started.length,0);
  w.seen.gpu.other=0;await w.d.tick();assert.equal(w.started.length,1);
  w.end(w.started[0],'completed');await w.d.tick();assert.equal(w.started.length,2);
});

test('free agents wait for the graphics card with their own model, and another computer does not',async()=>{
  const w=pretend();w.state.team.local.when='away';w.seen.away=false;w.state.tasks=[posted('here',{provider:'goose'}),posted('there',{provider:'ollama',model:'m@server'})];
  await w.d.tick();assert.deepEqual(w.started.map(t=>t.id),['there']);assert.match(w.state.tasks[0].wait,/away/);
  const x=pretend(),p=of(x.state.team,'Notes helper');Object.assign(p,{agent:'goose',model:'gemma4:12b'});x.d.addPlan({name:'x',jobs:[{n:'1',title:'J',projectId:'p',position:p.id,prompt:'do',edit:true,check:'',after:[],when:'now'}]},'you');
  await x.d.tick();assert.equal(x.started[0].model,null);assert.deepEqual(x.started[0].use,{model:'gemma4:12b'});assert.equal(x.started[0].edit,true);assert.ok(!x.started[0].direct);
});
test('a plan runs in order, uses the stand-in, reports once and asks before real files change',async()=>{
  const w=pretend(),j=(n,more)=>({n,title:'J'+n,projectId:'p',position:w.pos('Notes helper'),prompt:'do',edit:false,check:'',after:[],when:'now',...more});
  const plan=w.d.addPlan({name:'Doors',jobs:[j('1'),j('2',{after:['1'],edit:true,position:w.pos('Lead programmer'),check:w.pos('Test and review lead')})]},'you');await w.d.tick();
  assert.equal(w.started.length,1);assert.equal(w.started[0].model,'qwen3.5:9b');w.end(w.started[0],'completed',{answer:'Found it'});w.limits.claude={windows:[{used:100,label:'5 hours'}]};await w.d.tick();
  const t=w.started[1];assert.equal(t.provider,'codex','the stand-in took it');assert.match(t.prompt,/Found it/);assert.equal(t.edit,true);assert.equal(t.flow.check,'codex');assert.equal(t.flow.tests,'ask');assert.equal(w.reports.length,0);
  w.end(t,'review');await w.d.tick();assert.equal(plan.closed,undefined);delete w.limits.claude;w.end(t,'completed',{answer:'Built'});await w.d.tick();await w.d.tick();assert.equal(w.reports.length,1);assert.match(w.reports[0],/every job is finished[\s\S]*Found it[\s\S]*Built/);assert.equal(plan.closed,true);
  const y=pretend({reach:()=>'pc'}),k={n:'1',title:'E',projectId:'p',position:y.pos('Notes helper'),prompt:'do',edit:true,check:'',after:[],when:'now'},own=y.d.addPlan({name:'x',jobs:[k]},'auto');await y.d.tick();assert.equal(y.started.length,0);assert.equal(own.jobs[0].asks,true);own.jobs[0].ok=true;await y.d.tick();assert.equal(y.started[0].direct,true);
  y.end(y.started[0],'failed',{log:'Broke\n'});await y.d.tick();assert.equal(own.jobs[0].state,'stuck');assert.match(y.reports[0],/a job stopped[\s\S]*Broke/);y.d.retryJob(own.id,own.jobs[0].id);assert.equal(own.jobs[0].state,'waiting');y.d.stopPlan(own.id);assert.equal(own.closed,true);
  assert.throws(()=>y.d.addPlan({name:'x',jobs:[{...k,position:'gone'}]},'you'),/changed since/);
});
const full={windows:[{used:100,label:'5 hours'}]},job=(w,title,more)=>({n:'1',title:'J',projectId:'p',position:w.pos(title),prompt:'do',edit:false,check:'',after:[],when:'now',...more});
test('the best fit comes first: its work, its record and what it has in hand, and local models keep to their own work',()=>{
  const t=chart(),names=o=>rankFit(t,{projectId:'p',...o}).map(p=>p.title);assert.equal(names({kind:'build',edit:true})[0],'Lead programmer');assert.equal(names({kind:'check'})[0],'Test and review lead');assert.ok(!names({kind:'build',edit:true}).includes('Notes helper'));assert.equal(names({kind:'read'})[0],'Notes helper');
  const lead=of(t,'Lead programmer'),load=n=>rankFit(t,{kind:'build',projectId:'p',load:{[lead.id]:n}})[0].title;assert.equal(load(0),'Lead programmer');assert.equal(load(4),'Test and review lead','work is spread');
  assert.equal(rankFit(t,{kind:'build',projectId:'p',rows:[{agent:'claude',model:'opus',projectId:'p',done:0,added:0,failed:6,back:0,out:0}]})[0].title,'Test and review lead','the record counts');
  assert.equal(names({kind:'web'})[0],'Research lead');of(t,'Research lead').projects=['q'];assert.ok(!names({kind:'web'}).includes('Research lead'));
  const r=parseSteps('supervisor',steps({do:'plan',name:'D',jobs:[{title:'a',project:'Game',prompt:'b',kind:'build',edit:true},{title:'b',project:'Game',prompt:'b',kind:'check'}]}),state,null,{team:chart(),can:()=>true});assert.deepEqual(r.cards[0].jobs.map(j=>j.kind),['build','check']);assert.match(r.cards[0].more,/Lead programmer[\s\S]*Test and review lead/);
});
test('a model on another computer does full work, takes turns there, and covers changes too',async()=>{
  const wide=(agent,model)=>agent==='ollama'&&String(model).endsWith('@k10'),far={agent:'ollama',model:'coder@k10'},made=suggestTeam([{provider:'claude'},{provider:'ollama',model:far.model}],newId,[far],wide);assert.deepEqual(of(made,'Free programmer').jobs,['build','small','read']);
  const w=pretend({wide});w.state.team=setPosition(w.state.team,{newId:'far',title:'Far coder',...far},known);const names=(kind,o={})=>rankFit(w.state.team,{kind,projectId:'p',...o}).map(p=>p.title);
  assert.ok(names('build',{wide}).includes('Far coder'));assert.ok(!names('build').includes('Far coder'));assert.ok(!names('web',{wide}).includes('Far coder'));assert.match(teamFacts({team:w.state.team,projects:state.projects,plans:[],tasks:[],wide}),/Far coder \| ollama coder@k10 \| free, full work/);
  w.limits.claude=full;w.limits.codex=full;w.d.addPlan({name:'x',jobs:[job(w,'Lead programmer',{kind:'build',edit:true})]},'auto');w.d.addPlan({name:'y',jobs:[job(w,'Far coder',{kind:'build',edit:true})]},'auto');await w.d.tick();
  assert.deepEqual(w.started.map(t=>[t.model,t.edit]),[['coder@k10',true]],'one at a time on that computer');w.end(w.started[0],'completed');await w.d.tick();assert.equal(w.started.length,2);
});
test('a small job goes to this PC’s graphics card before a slower computer, when the model fits there',()=>{
  const GB=1024**3;assert.deepEqual([[6.6,12282],[8,12282],[13,12282],[6.6,8192],[0,12282]].map(([s,t])=>fitsCard(s*GB,t)),[true,true,false,false,false]);
  const wide=(a,m)=>String(m).endsWith('@k10'),quick=(a,m)=>m==='small:9b';let t=setPosition(chart(),{newId:'far',title:'Far coder',agent:'ollama',model:'coder@k10',jobs:['build','small','read']},known);t=setPosition(t,{newId:'near',title:'Near helper',agent:'ollama',model:'small:9b',jobs:['small','read']},known);
  const first=(kind,o)=>rankFit(t,{kind,projectId:'p',wide,...o}).map(p=>p.title).find(x=>['Far coder','Near helper'].includes(x));assert.equal(first('small'),'Far coder');assert.equal(first('small',{quick}),'Near helper');assert.equal(first('build',{quick}),'Far coder');
  assert.match(teamFacts({team:t,projects:state.projects,plans:[],tasks:[],wide,quick}),/Near helper \| ollama small:9b \| free, fast \|/);
});
test('the supervisor tries a failed job once more, and then it waits for the person',async()=>{
  const w=pretend(),plan=w.d.addPlan({name:'x',jobs:[job(w,'Lead programmer')]},'auto'),j=plan.jobs[0],fail=async()=>{await w.d.tick();w.end(w.started.at(-1),'failed',{log:'Broke\n'});await w.d.tick();assert.equal(j.state,'stuck');};
  await fail();w.d.retryJob(plan.id,j.id,'auto');await fail();assert.throws(()=>w.d.retryJob(plan.id,j.id,'auto'),/on hold/);w.d.retryJob(plan.id,j.id);assert.equal(j.state,'waiting');
});
test('when an agent is out, the next best takes its job and its lead, and only real absence counts',async()=>{
  const w=pretend();for(const p of w.state.team.positions)p.backup='';w.limits.claude=full;
  const plan=w.d.addPlan({name:'x',jobs:[job(w,'Lead programmer',{kind:'build',edit:true,check:w.pos('Test and review lead')})]},'auto');await w.d.tick();
  assert.equal(w.started[0].provider,'codex');assert.equal(w.started[0].position,w.pos('Test and review lead'));assert.match(plan.jobs[0].why,/Test and review lead does it\. claude is out of usage/);
  const a=await w.d.acting();assert.equal(a.position.agent,'codex');assert.equal(a.standIn,true);w.limits.codex=full;assert.equal((await w.d.acting()).position.agent,'ollama','a free local model when nobody else can');
  // Its own agent is back, so the next job is its own again. Switched off, the work waits.
  w.end(w.started[0],'completed');delete w.limits.claude;delete w.limits.codex;w.d.addPlan({name:'y',jobs:[job(w,'Lead programmer')]},'auto');await w.d.tick();assert.equal(w.started[1].provider,'claude');w.end(w.started[1],'completed');
  w.limits.claude=full;w.state.team.cover=false;w.d.addPlan({name:'z',jobs:[job(w,'Lead programmer')]},'auto');await w.d.tick();assert.equal(w.started.length,2);assert.equal((await w.d.acting()).standIn,undefined);
  // A local model that waits for the PC is not gone, so no paid agent takes its work.
  const l=pretend();l.state.team.local.when='away';l.seen.away=false;of(l.state.team,'Notes helper').backup='';l.d.addPlan({name:'x',jobs:[job(l,'Notes helper')]},'auto');await l.d.tick();assert.equal(l.started.length,0);
  // A change is checked by another agent than the one that made it, when there is one.
  const c=pretend();c.state.team=setPosition(c.state.team,{newId:'grok-1',title:'Second pair of eyes',agent:'grok',jobs:['check']},{...known,agents:['grok']});c.limits.claude=full;c.d.addPlan({name:'x',jobs:[job(c,'Lead programmer',{edit:true,check:c.pos('Test and review lead')})]},'auto');await c.d.tick();assert.equal(c.started[0].provider,'codex');assert.equal(c.started[0].flow.check,'grok');
});
test('a job whose agent ran out halfway goes on with another in the same copy, and your own tasks wait',async()=>{
  const w=pretend({full:()=>false}),plan=w.d.addPlan({name:'x',jobs:[job(w,'Lead programmer',{edit:true})]},'auto');await w.d.tick();const t=w.started[0];assert.equal(t.provider,'claude');assert.deepEqual(t.use,{model:'opus'});
  w.limits.claude=full;w.end(t,'queued',{rest:true,go:1,cutOff:true,session:'s',wait:'Paused.',work:{state:'open',dir:'/x'}});const own=posted('own',{provider:'claude',rest:true,go:1,status:'queued'});w.state.tasks.push(own);await w.d.tick();
  assert.equal(t.provider,'codex');assert.equal(t.session,null);assert.equal(t.use,undefined);assert.equal(t.work.dir,'/x');assert.equal(t.cutOff,true);assert.equal(t.rest,undefined);assert.equal(plan.jobs[0].state,'working');assert.match(plan.jobs[0].why,/took over/);assert.match(t.log,/took over/);
  assert.equal(own.provider,'claude');assert.equal(own.rest,true);
  // Its check goes to another agent as well, never to the one that made the change.
  w.end(t,'review',{flow:{check:'grok',state:'check'}});w.state.team=setPosition(w.state.team,{newId:'cop',title:'Copilot eyes',agent:'copilot',jobs:['check']},{...known,agents:['copilot']});w.limits.grok=full;
  const k=posted('k',{provider:'grok',checkOf:t.id,rest:true,go:1});w.state.tasks.push(k);await w.d.tick();assert.equal(k.provider,'copilot');assert.equal(t.flow.check,'copilot');
  // One that cannot start stays as it was.
  const z=pretend({startTask:async()=>{throw Error('No program');}});const q=posted('q',{provider:'claude',rest:true,go:1,plan:'pl',position:z.pos('Lead programmer'),session:'s'});z.state.tasks=[q];z.state.plans=[{id:'pl',name:'x',jobs:[{id:'j',n:'1',taskId:'q',state:'working',projectId:'p',position:z.pos('Lead programmer'),after:[],when:'now'}],reports:0}];z.limits.claude=full;await z.d.tick();assert.equal(q.provider,'claude');assert.equal(q.session,'s');assert.equal(q.rest,true);
});
test('a question goes to a colleague and comes back, or to the person when nobody can answer',async()=>{
  const w=pretend(),t=posted('t',{status:'waiting',provider:'claude',position:w.pos('Lead programmer'),ask:{to:'notes helper',question:'Where?',options:[],context:''}});w.state.tasks=[t];
  assert.equal(await w.d.askColleague(t,t.ask),true);await w.d.tick();const h=w.started[0];assert.equal(h.colleague,'t');assert.equal(h.provider,'ollama');assert.equal(h.edit,undefined);assert.match(h.prompt,/does not come from the person/);assert.equal(await w.d.askColleague(h,{to:'Supervisor',question:'?'}),false,'no chains');
  w.end(h,'completed',{answer:'In doors.gd'});await w.d.tick();assert.equal(t.status,'running');assert.equal(t.reply,'In doors.gd');
  t.status='waiting';t.ask={to:'Notes helper',question:'And?',options:[],context:''};await w.d.askColleague(t,t.ask);await w.d.tick();w.end(w.started[1],'failed');await w.d.tick();assert.equal(t.ask.helper,undefined);assert.deepEqual(w.told,['t']);
  t.asked=3;assert.equal(await w.d.askColleague(t,{to:'Notes helper',question:'?'}),false);t.asked=0;w.state.team.auto=false;assert.equal(await w.d.askColleague(t,{to:'Notes helper',question:'?'}),false);
});
test('work that started by itself asks its lead first, then up, and a lead can pass it to the person',async()=>{
  const w=pretend(),t=posted('t',{status:'waiting',auto:true,provider:'ollama',model:'qwen3.5:9b',position:w.pos('Notes helper'),ask:{question:'Red or blue?',options:[{label:'Red'}],context:''}});w.state.tasks=[t];
  assert.equal(await w.d.askColleague(t,t.ask),true);assert.equal(t.ask.who,'Lead programmer');await w.d.tick();assert.match(w.started[0].prompt,/ASK THE PERSON/);w.end(w.started[0],'failed');await w.d.tick();assert.equal(t.ask.who,'Supervisor','one level up');await w.d.tick();
  w.end(w.started[1],'completed',{answer:'**ASK THE PERSON** It is taste.'});await w.d.tick();assert.equal(t.status,'waiting');assert.deepEqual(w.told,['t']);assert.equal(passedOn('I would not ask the person'),false);
  const own=posted('own',{status:'waiting',provider:'codex',ask:{question:'?'}});assert.equal(await w.d.askColleague(own,own.ask),false,'a task the person started asks the person');
});
test('positions keep to their hours, the stand-in supervises, and repeating work runs only when work starts by itself',async()=>{
  const w=pretend(),now=new Date(),hm=h=>String((now.getHours()+h+24)%24).padStart(2,'0')+':00',lead=of(w.state.team,'Test and review lead');lead.hours={from:hm(3),to:hm(5),days:[]};
  w.state.tasks=[posted('a')];await w.d.tick();assert.equal(w.started.length,0);assert.match(w.state.tasks[0].wait,/works/);lead.hours=null;w.state.tasks=[];
  w.state.routines=[{id:'r',title:'Nightly',prompt:'Look',projectId:'p',position:lead.id,edit:false,check:'',days:[],at:hm(0).slice(0,3)+String(now.getMinutes()).padStart(2,'0'),createdAt:new Date(Date.now()-864e5).toISOString()}];
  w.state.team.auto=false;await w.d.tick();assert.equal(w.state.plans.length,0);w.state.team.auto=true;await w.d.tick();await w.d.tick();assert.equal(w.state.plans.length,1);w.end(w.started[0],'completed',{answer:'fine'});await w.d.tick();assert.equal(w.state.plans[0].closed,true);assert.equal(w.reports.length,0,'quiet when it went well');
  w.limits.claude={windows:[{used:100,label:'5 hours'}]};assert.equal((await w.d.acting()).position.title,'Test and review lead');delete w.limits.claude;assert.equal((await w.d.acting()).position.title,'Supervisor');
});
test('a local model pauses between steps when the person comes back, and lets go of the card',async()=>{
  const w=pretend(),t=posted('t',{provider:'ollama',model:'m',status:'running',auto:true});w.state.tasks=[t];w.running.set('t',{});w.state.team.local.when='away';w.seen.away=false;let freed=0,through=false;
  const p=w.d.pause(t,new AbortController().signal,{free:async()=>{freed++;},every:10}).then(()=>{through=true;});await new Promise(r=>setTimeout(r,60));assert.equal(through,false);assert.equal(freed,1);assert.equal(w.running.get('t').paused,true);w.seen.away=true;await p;assert.equal(w.running.get('t').paused,false);
  w.seen.away=false;delete t.auto;await w.d.pause(t,new AbortController().signal);const stop=new AbortController();t.auto=true;setTimeout(()=>stop.abort(),30);await w.d.pause(t,stop.signal,{every:10000});
});
test('after a restart a plan waits for the person, unless work may start by itself',()=>{
  for(const auto of [false,true]){const w=pretend();w.state.team.auto=auto;const plan=w.d.addPlan({name:'x',jobs:[{n:'1',title:'J',projectId:'p',position:w.pos('Notes helper'),prompt:'x',edit:false,check:'',after:[],when:'away'}]},'you');w.d.wake();w.d.stop();assert.equal(!!plan.paused,!auto);}
});

test('in the app: a plan from the supervisor starts after a click, or by itself once that is on',{skip:process.platform==='win32'&&'needs a stand-in script that Windows cannot start directly',timeout:60000},async()=>{
  const tmp=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-team-'))),bin=path.join(tmp,'bin'),dir=path.join(tmp,'game'),seen=path.join(tmp,'seen');let child;
  try{
    for(const d of [bin,dir])await mkdir(d);execFileSync('git',['init','-q',dir]);await symlink(execFileSync('which',['git']).toString().trim(),path.join(bin,'git')); // Only the stand-in is found, never a real agent.
    const plan='```steps\\n[{"do":"plan","name":"Doors","jobs":[{"title":"Look at doors","project":"Game","position":"Lead programmer","prompt":"FINDDOORS"}]},{"do":"set_position","position":"Lead programmer","jobs":["read"]}]\\n```';
    await writeFile(path.join(bin,'codex'),`#!${process.execPath}
const a=process.argv.slice(2);if(a.includes('app-server')){process.stdin.resume();setTimeout(()=>process.exit(1),50);}else{let p='';process.stdin.on('data',d=>p+=d).on('end',()=>{require('fs').appendFileSync(${JSON.stringify(seen)},JSON.stringify(p)+'\\n');
const said=p.includes('You are the supervisor')?(p.includes('The app reports')?'All good.':'A plan.\\n${plan}'):p.includes('A colleague, another agent')?'In doors.gd':p.includes('Your colleague')?'Done with help':p.includes('ASKFIRST')?'Hm\\n\`\`\`ask\\n{"to":"Supervisor","question":"Where are doors?"}\\n\`\`\`':'Report';
console.log(JSON.stringify({type:'thread.started',thread_id:'0a1b2c3d-1111-4222-8333-444455556666'}));console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:said}}));});}`,{mode:0o755});
    const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));const url='http://127.0.0.1:'+port;
    child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,HOME:tmp,FORGE_PORT:String(port),FORGE_DATA_DIR:path.join(tmp,'data'),PATH:bin},stdio:['ignore','pipe','inherit']});await new Promise((r,j)=>{child.stdout.once('data',r);child.once('exit',()=>j(Error('Server stopped')));});
    const {token}=await (await fetch(url+'/api/bootstrap')).json(),call=async(route,b)=>{const r=await fetch(url+route,{method:b?'POST':'GET',headers:{'X-Forge-Token':token,'Content-Type':'application/json'},body:b&&JSON.stringify(b)});return {code:r.status,...await r.json()};},until=async(what,ok)=>{for(let i=0;i<400;i++){const s=(await call('/api/state')).state,v=ok(s);if(v)return v;await new Promise(r=>setTimeout(r,50));}assert.fail(what);};
    const p=await call('/api/projects',{name:'Game',path:dir});assert.equal((await call('/api/chats',{role:'supervisor',provider:'codex',text:'hi'})).code,409);
    let t=await call('/api/team',{do:'suggest'});assert.equal(t.code,200,t.error);
    for(const [agent,model] of [['goose',''],['ollama','not-here:1b']]){const no=await call('/api/team',{do:'position',position:{title:'Not here',agent,model}});assert.equal(no.code,409,agent);assert.match(no.error,/is not in|Settings, Agents/);}
   assert.deepEqual(t.team.positions.map(x=>x.title).slice(0,2),['Supervisor','Lead programmer']);assert.equal(t.team.auto,false);
    const {id}=await call('/api/chats',{role:'supervisor',provider:'claude',text:'Plan the doors'}),idle=s=>{const c=s.chats.find(c=>c.id===id);return c.status==='idle'&&c.messages.at(-1).from==='agent'&&c;};let c=await until('no plan',idle);assert.equal(c.provider,'codex','the chart decides who it is');
    const m=c.messages.at(-1);assert.deepEqual(m.cards.map(k=>[k.do,k.status]),[['plan','open'],['set_team','open']]);assert.equal((await call('/api/state')).state.tasks.length,0,'nothing starts before the click');
    assert.equal((await call('/api/chats/'+id+'/card',{at:m.at,card:'1',choice:'do'})).code,200);await until('the plan did not finish',s=>s.plans?.[0]?.closed);await new Promise(r=>setTimeout(r,600));c=(await call('/api/state')).state.chats.find(c=>c.id===id);assert.ok(!c.messages.some(m=>m.from==='app'),'off means that the supervisor is not started either');
    // Switched on: neither the plan nor the change of the team needs a click, and the change can be undone.
    assert.equal((await call('/api/team',{do:'rules',rules:{auto:true}})).team.auto,true);await call('/api/chats/'+id+'/say',{text:'Again'});c=await until('no follow-up',s=>{const c=s.plans.length===2&&s.plans[0].closed&&idle(s);return c&&c.messages.at(-1).text==='All good.'&&c;});assert.ok(c.messages.some(m=>m.from==='app'));assert.deepEqual(c.messages.findLast(m=>m.cards?.length).cards.map(k=>k.status),['done','done']);t=await call('/api/team');assert.deepEqual(t.team.positions[1].jobs,['read']);assert.equal(t.log.length,1);t=await call('/api/team',{do:'undo',id:t.log[0].id});assert.deepEqual(t.team.positions[1].jobs,['build','small']);assert.equal((await call('/api/team',{do:'undo',id:t.log[0].id})).code,404);
    t=await call('/api/team',{do:'routine',routine:{title:'Nightly',prompt:'Look around',projectId:p.id,position:t.team.positions[1].id,at:'03:00',days:[1]}});assert.equal(t.routines[0].title,'Nightly');t=await call('/api/team',{do:'routine_off',id:t.routines[0].id,off:true});assert.equal(t.routines[0].off,true);t=await call('/api/team',{do:'routine_gone',id:t.routines[0].id});assert.equal(t.routines.length,0);
    const ask=await call('/api/tasks',{title:'Ask',prompt:'ASKFIRST',provider:'codex',projectId:p.id});let done=await until('the question was not answered',s=>{const t=s.tasks.find(t=>t.id===ask.id);return t.status==='completed'&&t;});assert.equal(done.answer,'Done with help');assert.equal(done.talk[0].by,'Supervisor');
    assert.match((await call('/api/team')).talk[0].answer,/doors\.gd/);const words=(await readFile(seen,'utf8')).trim().split('\n').map(JSON.parse);assert.ok(words.some(w=>w.includes('Your colleague Supervisor answered')&&w.includes('not from the person')));
  }finally{if(child&&child.exitCode===null){const gone=new Promise(r=>child.once('exit',r));child.kill();await gone;}await rm(tmp,{recursive:true,force:true});}
});

test('in the app: a swap hands the conversation to the new supervisor, which answers what the old one could not',{skip:process.platform==='win32'&&'needs a stand-in script that Windows cannot start directly',timeout:60000},async()=>{
  const tmp=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-lead-'))),bin=path.join(tmp,'bin'),seen=path.join(tmp,'seen');let child;
  try{
    await mkdir(bin);await symlink(execFileSync('which',['git']).toString().trim(),path.join(bin,'git'));
    await writeFile(path.join(bin,'codex'),`#!${process.execPath}
const a=process.argv.slice(2);if(a.includes('app-server')){process.stdin.resume();setTimeout(()=>process.exit(1),50);}else{let p='';process.stdin.on('data',d=>p+=d).on('end',()=>{require('fs').appendFileSync(${JSON.stringify(seen)},JSON.stringify(p)+'\\n');
console.log(JSON.stringify({type:'thread.started',thread_id:'0a1b2c3d-1111-4222-8333-444455556666'}));console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'Codex plans it'}}));});}`,{mode:0o755});
    await writeFile(path.join(bin,'claude'),`#!${process.execPath}
process.stdin.resume();process.stderr.write('Something broke');setTimeout(()=>process.exit(1),50);`,{mode:0o755});
    const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));const url='http://127.0.0.1:'+port;
    child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,HOME:tmp,FORGE_PORT:String(port),FORGE_DATA_DIR:path.join(tmp,'data'),PATH:bin},stdio:['ignore','pipe','inherit']});await new Promise((r,j)=>{child.stdout.once('data',r);child.once('exit',()=>j(Error('Server stopped')));});
    const {token}=await (await fetch(url+'/api/bootstrap')).json(),call=async(route,b)=>{const r=await fetch(url+route,{method:b?'POST':'GET',headers:{'X-Forge-Token':token,'Content-Type':'application/json'},body:b&&JSON.stringify(b)});return {code:r.status,...await r.json()};},until=async ok=>{for(let i=0;i<400;i++){const c=(await call('/api/state')).state.chats[0];if(ok(c))return c;await new Promise(r=>setTimeout(r,50));}assert.fail('the chat did not get there');};
    let t=await call('/api/team',{do:'suggest'});assert.equal(t.team.positions[0].agent,'claude');assert.deepEqual(t.leads.map(l=>l.agent).sort(),['claude','codex']);
    const {id}=await call('/api/chats',{role:'supervisor',provider:'claude',text:'Plan the doors'});await until(c=>c.status==='failed');
    assert.equal((await call('/api/team',{do:'lead',agent:'goose'})).code,400);assert.equal((await call('/api/team',{do:'lead',agent:'grok'})).code,409,'an agent that is not here cannot lead');
    t=await call('/api/team',{do:'lead',agent:'codex'});assert.equal(t.code,200,t.error);assert.equal(t.team.positions.find(p=>p.id===t.team.supervisor).agent,'codex');
    let c=await until(c=>c.status==='idle');assert.equal(c.id,id);assert.equal(c.provider,'codex');assert.equal(c.messages.at(-1).text,'Codex plans it');assert.match(await readFile(seen,'utf8'),/Plan the doors/);
    await call('/api/team',{do:'lead',agent:'claude'});c=await until(c=>c.status==='idle');assert.equal(c.provider,'claude');assert.equal(c.session,null);assert.match(c.messages.at(-1).text,/Claude is the supervisor/);
  }finally{if(child&&child.exitCode===null){const gone=new Promise(r=>child.once('exit',r));child.kill();await gone;}await rm(tmp,{recursive:true,force:true});}
});
