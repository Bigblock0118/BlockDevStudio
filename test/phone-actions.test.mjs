import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {phoneAction} from '../desktop/phone-actions.mjs';
import {phoneView,studioView,question,step,change} from '../desktop/phone-view.mjs';
import {phoneAccess} from '../desktop/phone.mjs';

function fixture(){
  const t={id:'t',projectId:'p',title:'Fix lights',provider:'claude',status:'waiting',session:'private',
    prompt:'private',log:'private',ask:{question:'Which?',context:'private',options:[{label:'Blue',detail:'Sky',unrelated:'private'}]},
    work:{state:'review',head:'abc',root:'private',check:{ok:true,text:'private'}}};
  const check={id:'c',projectId:'p',provider:'codex',status:'completed',checkOf:'t',checked:'abc',lastMessage:'Looks good',answer:'private'};
  const state={projects:[{id:'p',name:'Game',path:'private'}],tasks:[t,check]};
  const a={id:'s',task:'t',what:'run a command outside its sandbox',text:'node --test',note:'Check lights',always:true,again:'outside node --test'};
  const diff={files:[{path:'src/light.js',diff:'@@\n+light()',added:1,other:'private'}],more:0};
  const calls=[];
  const ops={running:new Map([['t',{asks:[a]}]]),save:async()=>{},diff:async()=>diff,
    create:(b,phone)=>{calls.push(['create',b,phone]);return t;},
    start:t=>calls.push(['start',t.id]),stop:t=>calls.push(['stop',t.id]),
    answer:(t,b,guard)=>{guard();calls.push(['answer',b]);},
    feedback:(t,b,guard)=>{guard();calls.push(['feedback',b]);},
    add:(t,b,guard)=>{guard();calls.push(['add',b]);},
    allow:(id,b)=>calls.push(['allow',id,b])};
  function body(action){
    const sequence=(state.phoneSequences?.[1]||0)+1;
    if(action==='start')return {action,sequence,agent:'claude',projectId:'p',text:'Fix lights\nDetails',edit:true,reviewer:'codex'};
    const common={action,sequence,taskId:t.id};
    if(action==='stop')return common;
    if(action==='answer')return {...common,text:'Blue',fingerprint:question(t).fingerprint};
    if(['add','feedback'].includes(action))return {...common,fingerprint:change(state,t,diff).fingerprint,...(action==='feedback'?{text:'Use blue'}:{})};
    return {...common,stepId:a.id,fingerprint:step(t,a).fingerprint,...(action==='deny'?{reason:'Too slow'}:{})};
  }
  const send=(b,authorize=()=>true)=>phoneAction(state,ops,1,b,authorize);
  return {t,a,check,state,diff,ops,body,send,calls};
}

const actions={start:'queued',stop:'running',answer:'waiting',once:'running',task:'running',deny:'running',feedback:'review',add:'review'};
for(const [action,status] of Object.entries(actions)){
  test(action+' uses the desktop operation once across concurrent repeats and restart',async()=>{
    const {t,state,ops,body,send,calls}=fixture();t.status=status;
    const b=body(action);
    assert.deepEqual(await Promise.all([send(b),send(b)]),[[200,{taskId:'t'}],[409]]);
    assert.deepEqual(await phoneAction(structuredClone(state),ops,1,b,()=>true),[409]);
    assert.deepEqual(await send({...b,action:'stop',taskId:'t',sequence:3}).then(r=>r[0]!==200),true);
    assert.equal(state.phoneAudit.length,1);
    assert.equal(state.phoneAudit[0].phoneId,1);
    assert.equal(state.phoneAudit[0].action,action);
    assert.equal(state.phoneAudit[0].status,200);
    assert.doesNotMatch(JSON.stringify(state.phoneAudit),/Details|Blue|Too slow|Use blue|private/);
    if(action==='start')assert.deepEqual(calls,[['create',{provider:'claude',projectId:'p',title:'Fix lights',prompt:b.text,edit:true,model:undefined,flow:{check:"codex",rounds:0,tests:"never"}},true],['start','t']]);
    else if(['once','task','deny'].includes(action))assert.deepEqual(calls,[['allow','t',{ask:'s',do:action==='deny'?'no':action,note:b.reason}]]);
    else assert.deepEqual(calls,[[action,action==='stop'?'t':action==='add'?{head:'abc',testOnly:false}:{text:b.text}]]);
  });
  test(action+' rejects a lost grant, including during dispatch',async()=>{
    for(const remove of [true,false]){
      const {t,state,ops,body,calls}=fixture();t.status=status;
      const access=phoneAccess((b,id,authorized)=>phoneAction(state,ops,id,b,authorized));
      const {id,code}=access.issue('act');
      const headers=key=>({host:'host',authorization:'Bearer '+key});
      const [,grant]=await access.request({headers:headers(code),method:'POST',url:'/v1/pair'},'host');
      const bytes=Buffer.from(JSON.stringify(body(action)));
      const request=()=>access.request(Object.assign(Readable.from([bytes]),{url:'/v1/action',method:'POST',
        headers:{...headers(grant.key),'content-type':'application/json','content-length':bytes.length}}),'host');
      ops.save=async()=>remove?access.revoke(id):access.role(id,'look');
      assert.deepEqual(await request(),[403]);
      assert.deepEqual(await request(),[403]);
      assert.deepEqual(calls,[]);
    }
  });
}

test('a start can name a board card, and only by a valid ID',async()=>{
  const {t,body,send,calls}=fixture();t.status='queued';
  assert.deepEqual(await send({...body('start'),card:'../x'}),[400]);
  assert.deepEqual(await send({...body('start'),card:'card-1'}),[200,{taskId:'t'}]);
  assert.equal(calls[0][1].card,'card-1');
});

test('board and agents cross field by field, and an old or missing usage reading stays unknown',()=>{
  const now=Date.parse('2026-12-30T12:00:00.000Z'),hour=3600000,at=new Date(now+hour).toISOString();
  const card={id:'c1',title:'Rain',about:'token=private12345',goal:'Wet',column:'doing',who:'k',agent:'codex',kind:'Art',level:'high',due:'',places:['sky.gd'],
    after:[],stuck:'',branch:'private',pr:7,made:'2026-12-01',log:[{by:'k',name:'Kyle',text:'private',at:'2026-12-02'}],other:'private'};
  const done=Array.from({length:25},(_,i)=>({...card,id:'d'+i,column:'done',log:[{by:'k',name:'Kyle',at:'2026-12-'+String(i+1).padStart(2,'0')}]}));
  const state={me:{id:'b',name:'Block'},projects:[{id:'p',name:'Game',path:'private'},{id:'q',name:'Other'}],
    tasks:[{id:'t',projectId:'p',provider:'codex',card:'c1',prompt:'private'},{id:'u',projectId:'p',provider:'codex'}]};
  const view=studioView(state,{running:new Map([['t',{}]]),nameFor:id=>id.toUpperCase(),
    agents:[{provider:'codex',edit:true,keepOut:['q'],offered:'private'},{provider:'claude'},{provider:'grok'},
      {provider:'ollama',model:'qwen:9b',name:'qwen:9b (on this PC)',reach:'private'},{provider:'ollama',model:'gemma:12b',edit:true}],
    limits:{codex:{windows:[{label:'5 hours',used:28,resetsAt:now+hour,id:'private'}],message:'private'},
      claude:{held:true,windows:[{label:'5 hours',used:90,resetsAt:now-hour},{label:'7 days',used:null,resetsAt:now+hour}]}},
    boards:[{projectId:'p',bad:1,cards:[...done,card]},{projectId:'q',cards:[],failed:true}]},now);
  assert.doesNotMatch(JSON.stringify(view),/private/);
  const row={local:false,edit:false,keepOut:[],state:'available',limits:[],work:[]};
  assert.deepEqual(view.agents,[
    {...row,agent:'codex',name:'CODEX',edit:true,keepOut:['q'],limits:[{label:'5 hours',left:72,resetsAt:at}],work:['t']},
    {...row,agent:'claude',name:'CLAUDE',state:'paused',limits:[{label:'5 hours',left:null,resetsAt:null},{label:'7 days',left:null,resetsAt:at}]},
    {...row,agent:'grok',name:'GROK',state:'unknown'},
    {...row,agent:'ollama',name:'Local models',local:true,edit:true}]);
  assert.deepEqual(view.starters,[{agent:'codex',model:null,name:'CODEX'},{agent:'claude',model:null,name:'CLAUDE'},{agent:'grok',model:null,name:'GROK'},
    {agent:'ollama',model:'qwen:9b',name:'qwen:9b (on this PC)'},{agent:'ollama',model:'gemma:12b',name:'OLLAMA'}]);
  const [p,q]=view.boards;
  assert.deepEqual([p.problem,p.more,p.cards.length,p.cards[1].id],['partial',5,21,'d24']);
  assert.deepEqual(p.cards[0],{id:'c1',title:'Rain',column:'doing',level:'high',kind:'Art',due:null,about:'token=...',goal:'Wet',places:['sky.gd'],
    stuck:null,who:'Kyle',agent:'CODEX',tasks:['t']});
  assert.deepEqual(q,{projectId:'q',problem:'unread',more:0,cards:[]});
});

test('only displayed work and safe labels cross the boundary',()=>{
  const {state,t,a,ops,diff}=fixture();
  const view=()=>phoneView(state,ops.running);
  assert.deepEqual(view().tasks[0].question.options,[{label:'Blue',detail:'Sky'}]);
  assert.doesNotMatch(JSON.stringify(view()),/private/);
  t.status='review';t.answer='Done C:\\Users\\Alice\\secret.txt\nBearer abcdefghijklmnop\n/home/alice/notes';
  const shown=view().tasks[0];
  assert.match(shown.answer,/Users.*Alice/);
  assert.doesNotMatch(shown.answer,/abcdef/);
  assert.equal(shown.steps[0].command,a.text);
  assert.equal(shown.steps[0].reason,a.note);
  assert.match(shown.steps[0].risk,/outside/);
  diff.files.push({path:'.env',diff:'+password=private123'});
  const c=change(state,t,diff);
  assert.equal(c.test,'passed');assert.equal(c.verdict,'good');assert.equal(c.checked,false);
  assert.doesNotMatch(JSON.stringify(c),/private/);
  a.what='use a connector';a.text='private';assert.equal(step(t,a).command,null);
});

test('non-command targets are visible with credentials masked and stay on the PC',async()=>{
  const {t,a,body,send,calls}=fixture();
  t.status='running';
  a.what='read a file outside the project';
  a.text='/home/game/config.json token=private12345';
  const shown=step(t,a);
  assert.equal(shown.target,'/home/game/config.json token=...');
  assert.equal(shown.command,null);
  assert.equal(shown.canAllow,false);
  for(const action of ['once','task','deny'])assert.deepEqual(await send(body(action)),[409]);
  assert.deepEqual(calls,[]);
});

test('feed carries desktop check state and file warnings bind the approval',async()=>{
  const {state,t,diff,body,send}=fixture();
  t.status='review';
  assert.deepEqual(phoneView(state,new Map(),job=>job===t).tasks.map(row=>row.checkInProgress),[true,false]);
  const before=body('add');
  diff.files[0].acts=true;
  assert.equal(change(state,t,diff).files[0].acts,true);
  assert.deepEqual(await send(before),[409]);
});

test('paths and commands stay verbatim while masked or clipped content blocks approval',()=>{
  const {state,t,a,diff}=fixture();
  t.status='review';
  a.text='node "C:\\Game\\test.js" /home/game/src';
  assert.equal(step(t,a).command,a.text);
  assert.ok(step(t,a).canAllow);
  const file=diff.files[0];
  file.diff='@@ -1 +1 @@\n-/old/path\n+const asset = "res://textures/brick.png";';
  const shown=change(state,t,diff);
  assert.equal(shown.files[0].diff,file.diff);
  assert.ok(shown.checked);
  file.diff+='\n+token=example123456';
  const masked=change(state,t,diff);
  assert.equal(masked.checked,false);
  assert.doesNotMatch(masked.files[0].diff,/example123456/);
});

test('changed items, masked commands and unsafe scopes never allow a step',async()=>{
  for(const patch of [{text:'different'},{note:'different'},{always:false},{again:'different'},{id:'next'}]){
    const {t,a,body,send,calls}=fixture();t.status='running';
    const b=body('task');Object.assign(a,patch);
    assert.deepEqual(await send(b),[409]);assert.deepEqual(calls,[]);
  }
  for(const patch of [{text:'npm publish'},{text:'gh pr merge'},{text:'x'.repeat(6000)},{text:'token=abcdef12345'},{again:null}]){
    const {t,a,body,send}=fixture();t.status='running';Object.assign(a,patch);
    assert.deepEqual(await send(body('task')),[409]);
  }
  const {t,body,send,ops}=fixture();
  const b=body('answer');t.ask.options[0].detail='Other';assert.deepEqual(await send(b),[409]);
  ops.answer=(t,b,guard)=>{t.ask.question='Another?';guard();};
  assert.deepEqual(await send(body('answer')),[409]);
});

test('add requires current independent approval and an unchanged complete review',async()=>{
  for(const mutate of [
    f=>f.check.checked='old',f=>f.check.provider=f.t.provider,f=>f.check.lastMessage='Needs work',
    f=>f.check.status='failed',f=>f.t.work.check.ok=false,f=>f.diff.more=1,f=>f.diff.files[0].cut=true,
    f=>f.t.work.head='new',f=>f.diff.files[0].diff='changed',f=>f.t.answer='different',f=>f.t.pull={},
  ]){
    const f=fixture();f.t.status='review';const b=f.body('add');mutate(f);
    assert.deepEqual(await f.send(b),[409]);assert.deepEqual(f.calls,[]);
    if(!f.t.pull&&!change(f.state,f.t,f.diff).checked)assert.deepEqual(await f.send(f.body('add')),[409]);
  }
  const f=fixture();f.t.status='review';
  f.ops.add=(t,b,guard)=>{t.work.head='changed';guard();};
  assert.deepEqual(await f.send(f.body('add')),[409]);
});

test('closed schema, desktop refusals and audit persistence failure',async()=>{
  const {t,ops,body,send,calls}=fixture();
  for(const k of ['paid','direct','flow','use','role','files','confirm','path','settings','posts','__proto__'])
    assert.deepEqual(await send({...body('start'),[k]:true}),[400]);
  for(const action of ['merge','post','publish','pair','settings','permissions','constructor','__proto__'])
    assert.deepEqual(await send({...body('start'),action}),[400]);
  for(const patch of [{reviewer:undefined},{reviewer:'claude'},{reviewer:'unknown'},{edit:1},{text:''},{text:'a'.repeat(24001)},{projectId:'../dir'},{model:'paid'},{agent:'ollama'},{sequence:0},{sequence:1.1}])
    assert.deepEqual(await send({...body('start'),...patch}),[400]);
  assert.deepEqual(await send({...body('answer'),text:'x'.repeat(8001)}),[400]);
  assert.deepEqual(await send({...body('deny'),reason:'x'.repeat(1001)}),[400]);
  assert.deepEqual(await send({...body('deny'),reason:' '}),[400]);
  t.direct=true;assert.deepEqual(await send(body('answer')),[409]);
  ops.create=()=>{throw Object.assign(Error('private'),{status:403});};
  assert.deepEqual(await send(body('start')),[403]);
  ops.save=async()=>{throw Error('disk unavailable');};
  await assert.rejects(send(body('stop')),/disk unavailable/);
  assert.deepEqual(calls,[]);
});
