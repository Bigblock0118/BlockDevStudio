// Who does what, the supervisor and its plans, and the rules for work that starts by itself.
{
const $=id=>document.getElementById(id),el=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
const button=(text,fn,cls)=>{const b=el('button',cls,text);b.type='button';b.onclick=fn;return b;};
const names={claude:'Claude',codex:'Codex',gemini:'Gemini',copilot:'Copilot',grok:'Grok',cursor:'Cursor',goose:'Goose',opencode:'OpenCode',qwen:'Qwen Code',aider:'Aider',ollama:'Local model'},paid=['claude','codex','gemini','copilot','grok','cursor'];
const levels={none:'None',minimal:'Minimal',low:'Low',medium:'Medium',high:'High',xhigh:'Extra high',persistent:'Persistent',max:'Maximum',ultra:'Ultra'};
let token='',data=null,agents=[],now={chats:[],projects:[],vaults:[],running:{}},box=null,shown={},editing=null,bossWas='';
const say=t=>{$('notice').textContent=t||'';$('notice').hidden=!t;if(t)$('notice').scrollIntoView({block:'nearest'});};
async function api(url,b){if(!token)token=(await (await fetch('/api/bootstrap')).json()).token;const res=await fetch(url,{method:b?'POST':'GET',headers:{'X-Forge-Token':token,...(b?{'Content-Type':'application/json'}:{})},body:b?JSON.stringify(b):undefined});if(res.status===403)token='';const d=await res.json();if(!res.ok)throw Error(d.error||'That did not work.');return d;}
const change=async(url,b)=>{say('');try{data=await api(url,b);render();return true;}catch(e){say(e.message);shown={};render();return false;}};
const rules=r=>change('/api/team',{do:'rules',rules:r}),plan=b=>change('/api/team/plan',b);
const at=id=>data.team.positions.find(p=>p.id===id),filled=p=>p.agent==='ollama'?p.model:(names[p.agent]||p.agent)+(p.model?' '+(agents.find(a=>a.provider===p.agent)?.offered?.models.find(m=>m.id===p.model)?.name||p.model):'');
const count=(n,w)=>n+' '+w+(n===1?'':'s'),job=id=>data.jobs.find(j=>j[0]===id)?.[1]||id;
// Draws a part again only when something in it changed, so focus and scrolling stay where they are.
const part=(id,key,draw)=>{const k=JSON.stringify(key);if(shown[id]===k)return;const box=$(id),had=box.contains(document.activeElement)&&document.activeElement.dataset.key;if(box.querySelector('select')&&document.activeElement?.tagName==='SELECT'&&box.contains(document.activeElement))return;shown[id]=k;draw();if(had)box.querySelector('[data-key="'+CSS.escape(had)+'"]')?.focus({preventScroll:true});};
const pick=(select,options,value)=>{if(document.activeElement===select)return;select.replaceChildren(...options.map(([v,t])=>new Option(t,v)));select.value=value;if(select.selectedIndex<0)select.selectedIndex=0;};

function post(p){
  const top=p.id===data.team.supervisor,b=button('',()=>edit(p),'post'+(top?' top-post':'')),c=el('canvas'),by=el('span','by',filled(p)),wait=data.now[p.id],free=!paid.includes(p.agent);b.dataset.key=p.id;Office.portrait(c,p.agent,{off:false});c.setAttribute('aria-hidden','true');
  by.append(el('span','cost'+(free?' free':''),free?'Free':'Paid plan'));b.append(c,el('b','',p.title),by,el('span','jobs',[top?'Plans and hands out the work':'',p.jobs.map(job).join(', ')].filter(Boolean).join('. ')||'Choose what it is for'));
  if(p.projects.length)b.append(el('span','jobs','Only '+p.projects.map(id=>now.projects.find(x=>x.id===id)?.name||'a removed project').join(', ')));if(wait)b.append(el('span','now',wait));return b;
}
// You, the supervisor, and everyone it hands work to. Three levels, whatever the size of the team.
function tree(){
  if(!data.team.positions.length){$('tree').replaceChildren(el('p','note','Nobody is on the team yet. Start with a suggestion made from the agents you have connected, then change it as you like.'),button('Suggest a team',suggest,'go'));return;}
  const boss=at(data.team.supervisor),rest=data.team.positions.filter(p=>p!==boss),you=el('div','post you'),c=el('canvas'),team=el('div','crew');Office.personPortrait(c,'manager');c.setAttribute('aria-hidden','true');you.append(c,el('b','',data.me||'You'),el('span','by','You decide'));
  team.append(...rest.map(post));$('tree').replaceChildren(you,boss?post(boss):el('p','note no-boss','No supervisor yet. Choose an agent below and tick “This is the supervisor”.'),...(rest.length?[team]:[]));
  const gone=data.team.positions.filter(p=>/ is not (installed|in Ollama)/.test(data.now[p.id]||''));
  if(gone.length){const n=el('p','note','Not on this PC: '+gone.map(p=>p.title).join(', ')+'. Click it to choose another agent, or '),a=el('a','','add the agent in Settings');a.href='/settings#agents';n.append(a,'.');$('tree').append(n);}
}
async function suggest(){if(data.team.positions.length&&!confirm('Replace the whole team with a new suggestion?'))return;await change('/api/team',{do:'suggest',confirm:true});}

// ---- One position.
function edit(p){
  editing=p||{};const others=data.team.positions.filter(x=>x!==p);
  $('e-head').textContent=p?p.title:'Add an agent';$('e-title').value=p?.title||'';$('e-note').value=p?.note||'';$('e-gone').hidden=!p;$('e-error').hidden=true;$('e-boss').checked=!!p&&p.id===data.team.supervisor||!data.team.supervisor;$('e-more').open=false;
  const list=agents.map(a=>[a.provider+'|'+(a.model||''),a.provider==='ollama'?a.model+(a.model.includes('@')?' (free, on your other computer)':' (free, on this PC)'):(names[a.provider]||a.name)+(paid.includes(a.provider)?'':' (free, on this PC)')]),mine=p?p.agent+'|'+(p.agent==='ollama'?p.model:''):'';if(p&&!list.some(o=>o[0]===mine))list.unshift([mine,filled(p)+' (not found now)']);
  pick($('e-agent'),list,mine||list[0]?.[0]);pick($('e-backup'),[['','Nobody, the work waits'],...others.map(x=>[x.id,x.title])],p?.backup||'');
  const tick=(value,text,on)=>{const l=el('label','tick'),i=el('input');i.type='checkbox';i.value=value;i.checked=on;l.append(i,el('span','',text));return l;};
  $('e-jobs').replaceChildren(...data.jobs.map(([id,t])=>tick(id,t,!!p?.jobs.includes(id))));$('e-projects').replaceChildren(...now.projects.map(x=>tick(x.id,x.name,!!p?.projects.includes(x.id))));models(p?.model||'',p?.effort||'');named();$('edit').showModal();
}
// A name nobody has to think up: from the kind of work, and different from the others.
const called={build:'Programmer',small:'Helper',check:'Reviewer',read:'Reader',web:'Researcher',ideas:'Artist'};
function named(){
  const first=$('e-jobs').querySelector('input:checked')?.value,base=$('e-boss').checked?'Supervisor':called[first]||names[$('e-agent').value.split('|')[0]]||'Agent',used=data.team.positions.filter(p=>p.id!==editing.id).map(p=>p.title.toLowerCase());
  let name=base;for(let i=2;used.includes(name.toLowerCase());i++)name=base+' '+i;$('e-title').placeholder=name;return name;
}
function models(model='',effort=''){
  const [who]=$('e-agent').value.split('|'),k=agents.find(a=>a.provider===who)?.offered;$('e-model-row').hidden=!k||!k.models.length&&!k.typed;$('e-model').hidden=!!k?.typed;$('e-model-name').hidden=!k?.typed;$('e-model-name').value=k?.typed?model:'';
  pick($('e-model'),[['',agents.find(a=>a.provider===who)?.free&&!agents.find(a=>a.provider===who).now?.model?'Choose a model':'As in Settings'],...(k?.models||[]).map(m=>[m.id,m.name])],model);const list=k?k.effortNeedsModel&&!model?[]:k.models.find(m=>m.id===model)?.efforts||k.efforts:[];$('e-effort-row').hidden=!list.length;pick($('e-effort'),[['','As in Settings'],...list.map(e=>[e,levels[e]||e])],effort);
}
const model=()=>$('e-model-name').hidden?$('e-model').value:$('e-model-name').value.trim();
$('e-agent').onchange=()=>{models();named();};$('e-jobs').onchange=$('e-boss').onchange=named;$('e-model').onchange=$('e-model-name').onchange=()=>models(model(),$('e-effort').value);$('e-close').onclick=()=>$('edit').close();$('edit').onclick=e=>{if(e.target===$('edit'))$('edit').close();};
const send=async b=>{try{data=await api('/api/team',b);$('edit').close();render();}catch(e){$('e-error').textContent=e.message;$('e-error').hidden=false;}};
$('e-form').onsubmit=e=>{e.preventDefault();const [agent,local]=$('e-agent').value.split(/\|(.*)/s),ticked=id=>[...$(id).querySelectorAll('input:checked')].map(i=>i.value);void send({do:'position',position:{...(editing.id?{id:editing.id}:{}),title:$('e-title').value.trim()||named(),supervisor:$('e-boss').checked,agent,model:agent==='ollama'?local:$('e-model-row').hidden?'':model(),effort:$('e-effort-row').hidden?'':$('e-effort').value,backup:$('e-backup').value,jobs:ticked('e-jobs'),projects:ticked('e-projects'),note:$('e-note').value}});};
$('e-gone').onclick=()=>{if(confirm('Remove '+editing.title+' from the team? The agent itself stays connected.'))void send({do:'remove',id:editing.id});};

// ---- Plans.
const states={waiting:'Not started',working:'Working',asks:'Has a question for you',review:'Has a change for you',done:'Finished',stuck:'Stopped',dropped:'Left out'};
function planBox(p){
  const b=el('div','work-plan'),top=el('div','top'),row=el('div','acts'),list=el('ol'),key=(x,k)=>{x.dataset.key=k;return x;};top.append(el('b','',p.name),row);
  if(p.closed)row.append(key(button('Remove',()=>plan({do:'remove',plan:p.id}),'plain'),'x'+p.id));else row.append(key(p.paused?button('Carry on',()=>plan({do:'resume',plan:p.id}),'go'):button('Pause',()=>plan({do:'pause',plan:p.id})),'p'+p.id),key(button('Stop',()=>{if(confirm('Stop “'+p.name+'”? Jobs that have not started are left out. Agents at work now finish.'))void plan({do:'stop',plan:p.id,confirm:true});},'plain'),'s'+p.id));
  const left=p.jobs.filter(j=>j.state==='done').length;b.append(top,el('small','',(p.closed?'Finished':p.restarted?'On hold, because the app was closed':p.paused?'Paused':left+' of '+count(p.jobs.length,'job')+' finished')+(p.reporting?' · '+(p.waits?'The supervisor looks at it later. '+p.waits:'The supervisor is going to look at it'):'')+(p.by==='auto'?' · Started by the supervisor':'')),list);
  // One line per job. What needs you stays in view, and the rest is one click away.
  for(const j of p.jobs){
    const li=el('li',j.state),r=el('div','acts'),d=el('details'),in_=el('div','acts'),who=at(j.position)?.title||'Removed agent',name=el('summary');name.append(el('b','',j.title),el('small','',who+' · '+(j.why||states[j.state])));d.dataset.k=j.id;d.append(name);
    if(j.taskId){const a=el('a','',({asks:'Answer',review:'Look at the change'})[j.state]||'Open the task');a.href=(j.state==='asks'?'/live#':'/#')+j.taskId;(['asks','review'].includes(j.state)?r:in_).append(a);}
    if(j.asks)r.append(key(button('Allow it',()=>{if(confirm('Let '+who+' change your real files for “'+j.title+'”? There is no separate copy.'))void plan({do:'allow',plan:p.id,job:j.id,confirm:true});},'go'),'a'+j.id));
    if(j.state==='stuck')r.append(key(button('Try again',()=>plan({do:'retry',plan:p.id,job:j.id})),'r'+j.id));
    if(j.state==='waiting'){if(j.when!=='now')in_.append(key(button('Start as soon as possible',()=>plan({do:'now',plan:p.id,job:j.id})),'n'+j.id));const s=el('select');s.setAttribute('aria-label','Who does “'+j.title+'”');for(const x of data.team.positions)s.append(new Option(x.title,x.id));s.value=j.position;s.onchange=()=>{const to=s.value;s.blur();void plan({do:'give',plan:p.id,job:j.id,position:to});};in_.append(key(s,'g'+j.id));}
    if(['waiting','stuck'].includes(j.state))in_.append(key(button('Leave out',()=>plan({do:'drop',plan:p.id,job:j.id}),'plain'),'d'+j.id));
    d.append(el('small','',(now.projects.find(x=>x.id===j.projectId)?.name||'Removed project')+' · '+(j.edit?'may change files':'only reads')));if(in_.children.length)d.append(in_);d.append(el('pre','',j.prompt));li.append(d);if(r.children.length)li.append(r);list.append(li);
  }
  return b;
}
function render(){
  if(!data)return;const t=data.team,boss=at(t.supervisor),l=t.local;$('status').hidden=true;$('team').hidden=false;
  $('auto').checked=t.auto;$('auto-says').textContent=t.auto?'Agents pick up posted tasks and plans when they are free, within your limits.'+(data.posted?' '+count(data.posted,'task')+(data.posted===1?' is':' are')+' waiting.':''):'Off. Tasks and plans wait until you press start.'+(data.posted?' '+count(data.posted,'saved task')+'.':'');
  part('tree',[t.positions,t.supervisor,data.now,data.me,agents.map(a=>[a.provider,a.model]),now.projects.map(p=>[p.id,p.name])],tree);$('again').hidden=!t.positions.length;
  $('boss').hidden=!boss;$('planned').hidden=!data.plans.length;$('desk').className=boss&&data.plans.length?'':'one';
  const key=boss?boss.agent+'/'+(boss.agent==='ollama'?boss.model:''):'';now.agents=boss?[{provider:boss.agent,model:boss.agent==='ollama'?boss.model:null,name:filled(boss),roles:['supervisor']}]:[];
  if(box&&key!==bossWas){bossWas=key;box.open('supervisor',boss?now.chats.find(c=>c.role==='supervisor'&&c.provider===boss.agent&&(c.model||'')===(boss.agent==='ollama'?boss.model:''))?.id||'':'');}else if(box&&boss){const c=now.chats.find(c=>c.role==='supervisor');if(!box.id&&c&&['running','queued'].includes(c.status))box.open('supervisor',c.id);else box.show();}
  part('plan-list',[data.plans,t.positions,now.projects.map(p=>[p.id,p.name])],()=>{const open=new Set([...$('plan-list').querySelectorAll('details[open]')].map(d=>d.dataset.k));const live=data.plans.filter(p=>!p.closed),old=data.plans.filter(p=>p.closed),box=$('plan-list');box.replaceChildren(...live.map(planBox));if(old.length){const d=el('details');d.dataset.k='old';d.append(el('summary','','Finished plans ('+old.length+')'),...old.map(planBox));box.append(d);}for(const d of $('plan-list').querySelectorAll('details'))d.open=open.has(d.dataset.k);});
  if(document.activeElement!==$('when'))$('when').value=l.when;$('hours').hidden=!['hours','either'].includes(l.when);for(const k of ['from','to'])if(document.activeElement!==$(k))$(k).value=l[k];$('games').checked=l.games;$('follow').checked=t.follow;$('cards').checked=t.cards;$('talks').hidden=!data.talk.length;
  $('more-says').textContent='Local models work '+({away:'when you are away',hours:'from '+l.from+' to '+l.to,either:'from '+l.from+' to '+l.to+', and when you are away',always:'at any time',never:'only when you start them'})[l.when]+(l.games&&l.when!=='never'?', but not during games.':'.');
  const g=data.local.gpu;$('local-now').textContent=[l.games?g?'Other programs use '+(g.other/1024).toFixed(1)+' of '+(g.total/1024).toFixed(0)+' GB on the graphics card now. Above a third, local models wait.':'The graphics card could not be read, so this rule has no effect. It works with NVIDIA cards.':'',['away','either'].includes(l.when)&&data.local.away===null?'Whether you are away is not known yet.':''].filter(Boolean).join(' ');
  part('talk-list',data.talk,()=>$('talk-list').replaceChildren(...data.talk.map(q=>{const d=el('div','talk'),s={completed:'Answered',failed:'Could not answer',running:'Looking into it',queued:'Waits for a free place'}[q.status]||'Stopped';d.append(el('small','','For '+q.to+', from “'+q.from+'” · '+s),el('p','',q.question));if(q.answer){const m=el('details');m.append(el('summary','','The answer'),el('p','',q.answer));d.append(m);}return d;})));
}
$('auto').onchange=()=>{const on=$('auto').checked;if(on&&!confirm('Let work start by itself?\n\n'+(data.posted?count(data.posted,'saved task')+' will start as agents become free. ':'')+'Agents then use your plans without asking you first, up to the limits and stop points in Settings. Changes to projects still wait for you.')){$('auto').checked=false;return;}void rules({auto:on});};
for(const k of ['follow','cards'])$(k).onchange=()=>rules({[k]:$(k).checked});$('when').onchange=()=>{const v=$('when').value;$('when').blur();void rules({local:{when:v}});};$('games').onchange=()=>rules({local:{games:$('games').checked}});for(const k of ['from','to'])$(k).onchange=()=>$(k).value&&rules({local:{[k]:$(k).value}});
$('add').onclick=()=>agents.length?edit(null):say('No agent is ready here. Connect one under Settings, Agents.');$('again').onclick=suggest;
async function load(){const [d,s]=await Promise.all([api('/api/team'),api('/api/state')]);data=d;now={...now,chats:s.state.chats||[],projects:s.state.projects,running:s.running||{}};Office.setCast(s.state.look?.people);render();}
(async()=>{
  box=Chat.create($('chat'),{call:async(u,b)=>{const r=await api(u,b);await load();return r;},data:()=>now});
  const who=async()=>{agents=await api('/api/task-agents').catch(()=>agents);};await who();setInterval(who,60e3);
  let lost=false;const poll=async()=>{try{await load();if(lost){lost=false;say('');}}catch{lost=true;say('BlockDevStudio is not responding. Check that it is still running.');}setTimeout(poll,2000);};void poll();
})();
}
