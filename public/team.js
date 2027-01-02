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

// Times as this PC writes them.
const clock=t=>t.replace(/\b([01]\d|2[0-3]):([0-5]\d)\b/g,(x,h,m)=>new Date(2026,0,1,h,m).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}));
const short=t=>t.split('. ')[0].replace(/\.$/,''),all=s=>['done','failed','back'].map(k=>s.reduce((n,r)=>n+r[k],0));
// One line on how an agent did here, from its tasks of the last 30 days.
const went=rows=>{const [done,failed,back]=all(rows);return done+failed?done+' finished'+(failed?', '+failed+' failed':'')+(back?', '+back+' sent back':''):'';};
function post(p){
  const top=p.id===data.team.supervisor,b=button('',()=>edit(p),'post'+(top?' top-post':'')),c=el('canvas'),who=el('span','by',filled(p)),wait=data.now[p.id],free=!paid.includes(p.agent),usual=data.usual[p.id],busy=data.busy[p.id]||[];b.dataset.key=p.id;b.dataset.post=p.id;b.draggable=!top;Office.portrait(c,p.agent,{off:false});c.setAttribute('aria-hidden','true');
  who.append(el('span','cost'+(free?' free':''),free?'Free':'Paid plan'));b.append(c,el('b','',p.title),who,el('span','jobs',[top?'Plans and hands out the work':'',p.jobs.map(job).map((t,i)=>i?t[0].toLowerCase()+t.slice(1):t).join(', ')].filter(Boolean).join('. ')||'Choose what it is for'));
  const trait=(name,text)=>{if(!text)return;const s=el('span','trait');s.append(el('b','',name+': '),short(text));b.append(s);};trait('Good at',p.strong||usual.strong);trait('Weak at',p.weak||usual.weak);
  if(p.projects.length)b.append(el('span','jobs','Only '+p.projects.map(id=>now.projects.find(x=>x.id===id)?.name||'a removed project').join(', ')));if(p.hours&&!/ works /.test(wait))b.append(el('span','jobs','Works '+hours(p.hours)));
  for(const t of busy){b.append(el('span','busy','Works on “'+t.title+'”'));for(const h of t.crew)b.append(el('span','helper','Subagent: '+h.name+(h.state==='reporting'?' (done)':'')));}
  if(wait&&!busy.length)b.append(el('span','now',clock(wait)));const by=at(data.cover[p.id]);if(by)b.append(el('span','covered',by.title+' ('+filled(by)+') '+(top?'directs the work':'takes its work')+' for now'));
  const also=data.team.positions.filter(x=>x!==p&&x.agent===p.agent&&(p.agent!=='ollama'||x.model===p.model));if(also.length)b.append(el('span','jobs','Also '+also.map(x=>x.title).join(', ')));return b;
}
// Who may direct the work, one press each.
let swapping=false;
function leads(){
  const t=data.team,seat=at(t.supervisor),standIn=at(data.acting?.id);
  $('leads').replaceChildren(...data.leads.map(l=>{
    const on=!!seat&&seat.agent===l.agent&&(l.agent!=='ollama'||seat.model===l.model),b=button('',async()=>{
      if(on||swapping)return;swapping=true;b.setAttribute('aria-busy','true');const ok=await change('/api/team',{do:'lead',agent:l.agent,model:l.model});swapping=false;if(ok){bossWas='';await load();}
    },'lead-pick'),c=el('canvas'),w=el('span');
    b.dataset.key='lead'+l.agent+l.model;b.setAttribute('aria-pressed',String(on));Office.portrait(c,l.agent,{off:false});c.setAttribute('aria-hidden','true');
    w.append(el('b','',l.name),el('small',l.why?'out':'',on?standIn?clock(l.why||data.acting.why)+' '+standIn.title+' stands in.':'Directs the work now.'+(l.why?' '+clock(l.why):''):l.why?clock(l.why):'Ready to take over'));b.append(c,w);return b;}));
}
// You at the top, and below each one the agents that report to it.
function tree(){
  const below=boss=>{const list=data.team.positions.filter(p=>(at(p.boss)?p.boss:'')===boss);if(!list.length)return null;list.sort((a,b)=>(b.id===data.team.supervisor)-(a.id===data.team.supervisor));const u=el('ul');u.append(...list.map(p=>{const li=el('li');li.append(post(p));const more=below(p.id);if(more)li.append(more);return li;}));return u;};
  if(!data.team.positions.length){$('tree').replaceChildren(el('p','note','Nobody is on the team yet. Start with a suggestion made from the agents you have connected, then change it as you like.'),button('Suggest a team',suggest,'go'));return;}
  const you=el('div','post you'),c=el('canvas'),top=el('ul'),li=el('li');Office.personPortrait(c,'manager');c.setAttribute('aria-hidden','true');you.dataset.post='';you.append(c,el('b','',data.me||'You'),el('span','by','Owner. You decide'));li.append(you,below(''));top.append(li);$('tree').replaceChildren(top);
  const note=(...x)=>{const n=el('p','note');n.append(...x);$('tree').append(n);};if(!at(data.team.supervisor))note('There is no supervisor yet. Choose an agent and tick “This is the supervisor” under More options.');
  const gone=data.team.positions.filter(p=>/ is not (installed|in Ollama)/.test(data.now[p.id]||'')),idle=agents.filter(a=>a.provider!=='ollama'&&!a.free&&!data.team.positions.some(p=>p.agent===a.provider));
  if(gone.length){const a=el('a','','add the agent in Settings');a.href='/settings#agents';note('Not on this PC: '+gone.map(p=>p.title).join(', ')+'. Click it to choose another agent, or ',a,'.');}
  if(idle.length)note('Ready but without a role: '+idle.map(a=>names[a.provider]||a.name).join(', ')+'.');
}
// Drag someone onto the one they should report to. The form does the same with “Reports to”.
let dragged='';const spot=e=>e.target.closest?.('[data-post]');
$('tree').addEventListener('dragstart',e=>{const s=spot(e);dragged=s?.dataset.post||'';if(dragged){e.dataTransfer.setData('text/plain',dragged);e.dataTransfer.effectAllowed='move';}});
$('tree').addEventListener('dragover',e=>{const s=spot(e);for(const x of $('tree').querySelectorAll('.over'))if(x!==s)x.classList.remove('over');if(dragged&&s&&s.dataset.post!==dragged){e.preventDefault();s.classList.add('over');}});
$('tree').addEventListener('drop',e=>{const s=spot(e),id=dragged;dragged='';if(!s||!id||s.dataset.post===id)return;e.preventDefault();shown.tree='';void change('/api/team',{do:'position',position:{id,boss:s.dataset.post}});});
$('tree').addEventListener('dragend',()=>{dragged='';for(const x of $('tree').querySelectorAll('.over'))x.classList.remove('over');});
const week=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'],order=[1,2,3,4,5,6,0];
const dayText=d=>!d?.length||d.length===7?'every day':d.join()==='1,2,3,4,5'?'on weekdays':d.join()==='0,6'?'at weekends':'on '+order.filter(n=>d.includes(n)).map(n=>week[n].slice(0,3)).join(', '),hours=h=>clock(h.from+' to '+h.to)+', '+dayText(h.days);
// What the supervisor changed. The latest stays in view, with a way back.
function log(){
  const list=data.log.map(l=>{const r=el('div','change'),t=el('div');t.append(el('b','',(l.by==='auto'?'The supervisor: ':'')+l.text),el('small','',new Date(l.at).toLocaleString('en-US',{weekday:'short',hour:'numeric',minute:'2-digit'})+(l.undone?' · Undone':'')));if(l.more){const d=el('details');d.append(el('summary','','What changed'),el('small','',l.more));t.append(d);}r.append(t);if(!l.undone)r.append(button('Undo',()=>change('/api/team',{do:'undo',id:l.id})));return r;});
  const old=el('details');old.append(el('summary','','Earlier changes ('+(list.length-1)+')'),...list.slice(1));$('log').replaceChildren(...list.slice(0,1),...(list.length>1?[old]:[]));$('log').hidden=!list.length;
}
async function suggest(){if(data.team.positions.length&&!confirm('Replace the whole team with a new suggestion made from your connected agents? What you changed in it is lost.'))return;await change('/api/team',{do:'suggest',confirm:true});}

// ---- One position.
function edit(p){
  editing=p||{};const others=data.team.positions.filter(x=>x!==p),top=!!p&&p.id===data.team.supervisor||!data.team.supervisor;
  $('e-head').textContent=p?p.title:'Add an agent';$('e-title').value=p?.title||'';$('e-note').value=p?.note||'';$('e-gone').hidden=$('e-role').hidden=!p;$('e-error').hidden=true;$('e-boss').checked=top;$('e-more').open=false;$('e-titles').replaceChildren(...data.titles.map(([t])=>new Option(t)));
  const idle=agents.find(a=>!data.team.positions.some(x=>x.agent===a.provider&&(a.provider!=='ollama'||x.model===a.model)))||agents[0];
  const list=agents.map(a=>[a.provider+'|'+(a.model||''),a.provider==='ollama'?a.model+(a.model.includes('@')?' (free, on your other computer)':' (free, on this PC)'):(names[a.provider]||a.name)+(paid.includes(a.provider)?'':' (free, on this PC)')]),mine=p?p.agent+'|'+(p.agent==='ollama'?p.model:''):'';if(p&&!list.some(o=>o[0]===mine))list.unshift([mine,filled(p)+' (not found now)']);
  pick($('e-agent'),list,mine||idle.provider+'|'+(idle.model||''));pick($('e-backup'),[['',data.team.cover?'Whoever fits best then':'Nobody, the work waits'],...others.map(x=>[x.id,x.title])],p?.backup||'');
  // Someone below it cannot be the one it reports to.
  const under=id=>data.team.positions.filter(x=>x.boss===id).flatMap(x=>[x.id,...under(x.id)]),low=p?under(p.id):[];pick($('e-up'),[['','You'],...others.filter(x=>!low.includes(x.id)).map(x=>[x.id,x.title])],p?p.boss:data.team.supervisor);
  $('e-jobs').replaceChildren(...data.jobs.map(([id,t])=>tick(id,t,!!p?.jobs.includes(id))));$('e-projects').replaceChildren(...now.projects.map(x=>tick(x.id,x.name,!!p?.projects.includes(x.id))));
  $('e-shift').checked=!!p?.hours;$('e-from').value=p?.hours?.from||'09:00';$('e-to').value=p?.hours?.to||'17:00';days('e-days',p?.hours?.days);
  const usual=p&&data.usual[p.id];$('e-strong').value=p?p.strong||usual.strong:'';$('e-weak').value=p?p.weak||usual.weak:'';$('e-strong').placeholder=$('e-weak').placeholder=p?'':'Filled in for the agent you choose';
  const rows=p?(data.results[p.id]||[]).filter(r=>went([r])):[];$('e-results').hidden=!p;$('e-results').textContent=rows.length?'In the last 30 days: '+rows.map(r=>(now.projects.find(x=>x.id===r.projectId)?.name||'No project')+(r.model&&p.agent!=='ollama'?' with '+r.model:'')+': '+went([r])).join('. ')+'.':'No finished tasks in the last 30 days, so there are no results of your own yet.';
  models(p?.model||'',p?.effort||'');named();layout();$('edit').showModal();
}
const tick=(value,text,on)=>{const l=el('label','tick'),i=el('input');i.type='checkbox';i.value=value;i.checked=on;l.append(i,el('span','',text));return l;},ticked=id=>[...$(id).querySelectorAll('input:checked')].map(i=>i.value);
const days=(id,on=[])=>$(id).replaceChildren(...order.map(n=>tick(String(n),week[n].slice(0,3),on.includes(n))));
const layout=()=>{$('e-up-row').hidden=$('e-boss').checked;$('e-hours').hidden=!$('e-shift').checked;$('e-limits').textContent='See what '+agentName()+' may do';},agentName=()=>{const id=$('e-agent').value.split('|')[0];return id==='ollama'?'local models':names[id]||'it';};
// A title nobody has to think up: one that fits the kind of work, and different from the others.
function named(){
  const first=$('e-jobs').querySelector('input:checked')?.value,base=$('e-boss').checked?'Supervisor':({build:'Programmer',small:'Small fixes',check:'Reviewer',read:'Notes helper',web:'Researcher',ideas:'Art and level designer'})[first]||names[$('e-agent').value.split('|')[0]]||'Agent',used=data.team.positions.filter(p=>p.id!==editing.id).map(p=>p.title.toLowerCase());
  let name=base;for(let i=2;used.includes(name.toLowerCase());i++)name=base+' '+i;$('e-title').placeholder=name;return name;
}
function models(model='',effort=''){
  const [who]=$('e-agent').value.split('|'),k=agents.find(a=>a.provider===who)?.offered;$('e-model-row').hidden=!k||!k.models.length&&!k.typed;$('e-model').hidden=!!k?.typed;$('e-model-name').hidden=!k?.typed;$('e-model-name').value=k?.typed?model:'';
  pick($('e-model'),[['',agents.find(a=>a.provider===who)?.free&&!agents.find(a=>a.provider===who).now?.model?'Choose a model':'As in Settings'],...(k?.models||[]).map(m=>[m.id,m.name])],model);const list=k?k.effortNeedsModel&&!model?[]:k.models.find(m=>m.id===model)?.efforts||k.efforts:[];$('e-effort-row').hidden=!list.length;pick($('e-effort'),[['','As in Settings'],...list.map(e=>[e,levels[e]||e])],effort);
}
const model=()=>$('e-model-name').hidden?$('e-model').value:$('e-model-name').value.trim();
$('e-agent').onchange=()=>{models();$('e-strong').value=$('e-weak').value='';$('e-strong').placeholder=$('e-weak').placeholder='Filled in for the agent you choose';named();layout();};$('e-jobs').onchange=named;$('e-boss').onchange=()=>{named();layout();};$('e-shift').onchange=layout;$('e-model').onchange=$('e-model-name').onchange=()=>models(model(),$('e-effort').value);
// A suggested title brings its usual work along, unless something was ticked already.
$('e-title').onchange=()=>{const t=data.titles.find(x=>x[0].toLowerCase()===$('e-title').value.trim().toLowerCase());if(t&&!ticked('e-jobs').length)for(const i of $('e-jobs').querySelectorAll('input'))i.checked=t[1].includes(i.value);};
for(const id of ['edit','limits','routine'])$(id).onclick=e=>{if(e.target===$(id))$(id).close();};$('e-close').onclick=()=>$('edit').close();$('l-close').onclick=()=>$('limits').close();$('r-close').onclick=()=>$('routine').close();
let limits=null;$('e-limits').onclick=()=>{const id=$('e-agent').value.split('|')[0],name=agentName();limits||=Limits.list($('l-list'),{call:api,agent:id});$('l-head').textContent='What '+name+' may do';$('l-says').textContent='Changes are saved at once. They count for '+name+' everywhere, whatever its position. Only you can change them, not the supervisor.';$('limits').showModal();void limits.show(id);};
const send=async b=>{try{data=await api('/api/team',b);$('edit').close();render();}catch(e){$('e-error').textContent=e.message;$('e-error').hidden=false;}};
$('e-form').onsubmit=e=>{e.preventDefault();const [agent,local]=$('e-agent').value.split(/\|(.*)/s);void send({do:'position',position:{...(editing.id?{id:editing.id}:{}),title:$('e-title').value.trim()||named(),supervisor:$('e-boss').checked,agent,model:agent==='ollama'?local:$('e-model-row').hidden?'':model(),effort:$('e-effort-row').hidden?'':$('e-effort').value,backup:$('e-backup').value,boss:$('e-boss').checked?'':$('e-up').value,hours:$('e-shift').checked?{from:$('e-from').value,to:$('e-to').value,days:ticked('e-days').map(Number)}:null,strong:$('e-strong').value,weak:$('e-weak').value,jobs:ticked('e-jobs'),projects:ticked('e-projects'),note:$('e-note').value}});};
// The same agent in one more role, with its own title, work and model.
$('e-role').onclick=()=>{const p=editing,who=$('e-agent').value;$('edit').close();edit(null);pick($('e-agent'),[...$('e-agent').options].map(o=>[o.value,o.text]),who);$('e-head').textContent='Another role for '+filled(p);$('e-boss').checked=false;$('e-agent').onchange();};
$('e-gone').onclick=()=>{if(confirm('Remove '+editing.title+' from the team? The agent itself stays connected.'))void send({do:'remove',id:editing.id});};

// ---- Tasks that repeat.
let routine=null;
function routineForm(r){
  routine=r||{};$('r-head').textContent=r?'Change this repeating task':'Add a repeating task';$('r-title').value=r?.title||'';$('r-prompt').value=r?.prompt||'';$('r-at').value=r?.at||'02:00';$('r-edit').checked=!!r?.edit;$('r-gone').hidden=!r;$('r-error').hidden=true;days('r-days',r?.days);
  pick($('r-who'),data.team.positions.map(p=>[p.id,p.title]),r?.position||data.team.positions.find(p=>p.id!==data.team.supervisor)?.id||'');pick($('r-project'),now.projects.map(p=>[p.id,p.name]),r?.projectId||'');$('routine').showModal();
}
$('r-add').onclick=()=>!data.team.positions.length?say('Add an agent to the team first.'):!now.projects.length?say('Add a project first.'):routineForm(null);
$('r-form').onsubmit=async e=>{e.preventDefault();const old=routine,who=$('r-who').value;try{data=await api('/api/team',{do:'routine',...(old.id?{id:old.id}:{}),routine:{title:$('r-title').value,prompt:$('r-prompt').value,position:who,projectId:$('r-project').value,at:$('r-at').value,days:ticked('r-days').map(Number),edit:$('r-edit').checked,check:old.check||'',...(old.use&&who===old.position?{use:old.use}:{})}});$('routine').close();render();}catch(x){$('r-error').textContent=x.message;$('r-error').hidden=false;}};
$('r-gone').onclick=()=>{if(confirm('Remove “'+routine.title+'”? Runs that are done stay on the task list.')){$('routine').close();void change('/api/team',{do:'routine_gone',id:routine.id});}};
function routines(){
  $('r-list').replaceChildren(...data.routines.map(r=>{const b=el('div','routine'),t=el('div'),acts=el('div','acts'),run=data.plans.find(p=>p.routine===r.id),task=run?.jobs[0].taskId;t.append(el('b','',r.title),el('small','',(r.off?'Switched off · ':'')+dayText(r.days).replace(/^./,x=>x.toUpperCase())+' at '+clock(r.at)+' · '+(at(r.position)?.title||'Removed agent')+' · '+(now.projects.find(p=>p.id===r.projectId)?.name||'Removed project')+(r.use?' · '+[r.use.model,r.use.effort&&(levels[r.use.effort]||r.use.effort)+' effort'].filter(Boolean).join(', '):'')+(r.edit?' · may change files':'')));if(r.why)t.append(el('small','',r.why));if(task){const a=el('a','','Open the last run');a.href='/#'+task;t.append(a);}
    const off=button(r.off?'Switch on':'Switch off',()=>change('/api/team',{do:'routine_off',id:r.id,off:!r.off})),more=button('Change',()=>routineForm(r));off.dataset.key='o'+r.id;more.dataset.key='c'+r.id;acts.append(off,more);b.append(t,acts);return b;}));
}

// ---- Plans.
const states={waiting:'Not started',working:'Working',asks:'Has a question for you',review:'Has a change for you',done:'Finished',stuck:'Stopped',dropped:'Left out'};
function planBox(p){
  const b=el('div','work-plan'),top=el('div','top'),row=el('div','acts'),list=el('ol'),key=(x,k)=>{x.dataset.key=k;return x;};top.append(el('b','',p.name),row);
  if(p.closed)row.append(key(button('Remove',()=>plan({do:'remove',plan:p.id}),'plain'),'x'+p.id));else row.append(key(p.paused?button('Carry on',()=>plan({do:'resume',plan:p.id}),'go'):button('Pause',()=>plan({do:'pause',plan:p.id})),'p'+p.id),key(button('Stop',()=>{if(confirm('Stop “'+p.name+'”? Jobs that have not started are left out. Agents at work now finish.'))void plan({do:'stop',plan:p.id,confirm:true});},'plain'),'s'+p.id));
  const left=p.jobs.filter(j=>j.state==='done').length;b.append(top,el('small','',(p.closed?'Finished':p.restarted?'On hold, because the app was closed':p.paused?'Paused':left+' of '+count(p.jobs.length,'job')+' finished')+(p.reporting?' · '+(p.waits?'The supervisor looks at it later. '+p.waits:'The supervisor is going to look at it'):'')+(p.by==='auto'?' · Started by the supervisor':p.routine?' · Repeats':'')),list);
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
  if(!data)return;const t=data.team,boss=at(data.acting?.id)||at(t.supervisor),l=t.local;$('status').hidden=true;$('team').hidden=false;
  $('auto').checked=t.auto;$('auto-says').textContent=t.auto?'Agents pick up posted tasks and plans when they are free, within your limits.'+(data.posted?' '+count(data.posted,'task')+(data.posted===1?' is':' are')+' waiting.':''):'Off. Tasks and plans wait until you press start.'+(data.posted?' '+count(data.posted,'saved task')+'.':'');
  if(!dragged)part('tree',[t.positions,data.cover,data.busy,data.usual,t.supervisor,data.now,data.me,agents.map(a=>[a.provider,a.model]),now.projects.map(p=>[p.id,p.name])],tree);$('again').hidden=!t.positions.length;$('setup').hidden=!boss;part('log',data.log,log);$('repeat').hidden=!t.positions.length;part('r-list',[data.routines,data.plans.filter(p=>p.routine).map(p=>[p.id,p.jobs[0].taskId]),t.positions,now.projects.map(p=>p.name)],routines);$('r-says').textContent=!data.routines.length?'Work that comes back, such as a check every night. You or the supervisor can add it.':t.auto?'':'These run once “Work starts by itself” is on.';$('r-says').hidden=!$('r-says').textContent;
  $('lead').hidden=!data.leads.length||!t.positions.length;part('leads',[data.leads,t.supervisor,at(t.supervisor),data.acting],leads);
  $('acting').hidden=!data.acting;$('acting').textContent=data.acting?at(data.acting.id).title+' stands in for the supervisor. '+data.acting.why:'';
  const q=data.paused,on=q?.projects.map(id=>now.projects.find(p=>p.id===id)?.name||'a removed project').join(', ');$('p-now').hidden=!q;$('p-set').hidden=!!q&&!q.projects.length;if(q)$('p-now').querySelector('p').textContent=(q.by==='supervisor'?'The supervisor paused ':'You paused ')+(on?'work on '+on:'all work')+(q.why?': '+q.why.replace(/[.!?]+$/,''):'')+'. Tasks go on where they were when the pause ends.';pick($('p-what'),[['','All work'],...now.projects.map(p=>[p.id,p.name])],$('p-what').value);
  $('boss').hidden=!boss;const plans=data.plans.filter(p=>!p.routine||!p.closed);$('planned').hidden=!plans.length;$('desk').className=boss&&plans.length?'':'one';
  const key=boss?boss.agent+'/'+(boss.agent==='ollama'?boss.model:''):'';now.agents=boss?[{provider:boss.agent,model:boss.agent==='ollama'?boss.model:null,name:filled(boss),roles:['supervisor']}]:[];
  if(box&&key!==bossWas){bossWas=key;box.open('supervisor',boss?now.chats.find(c=>c.role==='supervisor'&&c.provider===boss.agent&&(c.model||'')===(boss.agent==='ollama'?boss.model:''))?.id||'':'');}else if(box&&boss){const c=now.chats.find(c=>c.role==='supervisor');if(!box.id&&c&&['running','queued'].includes(c.status))box.open('supervisor',c.id);else box.show();}
  part('plan-list',[plans,t.positions,now.projects.map(p=>[p.id,p.name])],()=>{const open=new Set([...$('plan-list').querySelectorAll('details[open]')].map(d=>d.dataset.k));const live=plans.filter(p=>!p.closed),old=plans.filter(p=>p.closed),box=$('plan-list');box.replaceChildren(...live.map(planBox));if(old.length){const d=el('details');d.dataset.k='old';d.append(el('summary','','Finished plans ('+old.length+')'),...old.map(planBox));box.append(d);}for(const d of $('plan-list').querySelectorAll('details'))d.open=open.has(d.dataset.k);});
  if(document.activeElement!==$('when'))$('when').value=l.when;$('hours').hidden=!['hours','either'].includes(l.when);for(const k of ['from','to'])if(document.activeElement!==$(k))$(k).value=l[k];$('games').checked=l.games;$('follow').checked=t.follow;$('cards').checked=t.cards;$('cover').checked=t.cover;$('talks').hidden=!data.talk.length;
  $('more-says').textContent=clock('Local models work '+({away:'when you are away',hours:'from '+l.from+' to '+l.to,either:'from '+l.from+' to '+l.to+', and when you are away',always:'at any time',never:'only when you start them'})[l.when]+(l.games&&l.when!=='never'?', but not during games.':'.'));
  const g=data.local.gpu;$('local-now').textContent=[l.games?g?'Other programs use '+(g.other/1024).toFixed(1)+' of '+(g.total/1024).toFixed(0)+' GB on the graphics card now. Above a third, local models wait.':'The graphics card could not be read, so this rule has no effect. It works with NVIDIA cards.':'',['away','either'].includes(l.when)&&data.local.away===null?'Whether you are away is not known yet.':''].filter(Boolean).join(' ');
  part('talk-list',data.talk,()=>$('talk-list').replaceChildren(...data.talk.map(q=>{const d=el('div','talk'),s={completed:'Answered',failed:'Could not answer',running:'Looking into it',queued:'Waits for a free place'}[q.status]||'Stopped';d.append(el('small','','For '+q.to+', from “'+q.from+'” · '+s),el('p','',q.question));if(q.answer){const m=el('details');m.append(el('summary','','The answer'),el('p','',q.answer));d.append(m);}return d;})));
}
const still=async(b,after)=>{const x=$('pause').querySelectorAll('button');say('');for(const b of x)b.disabled=true;try{const r=await api('/api/pause',b);if(r.left)say(r.left===1?'One agent has not stopped yet.':r.left+' agents have not stopped yet.');after?.();data=await api('/api/team');render();}catch(e){say(e.message);}for(const b of x)b.disabled=false;};
$('p-form').onsubmit=e=>{e.preventDefault();const id=$('p-what').value;void still({on:true,confirm:true,why:$('p-why').value.trim(),projects:id?[id]:[]},()=>{$('p-why').value='';$('p-set').open=false;});};$('p-end').onclick=()=>void still({on:false});
$('auto').onchange=()=>{const on=$('auto').checked;if(on&&!confirm('Let work start by itself?\n\n'+(data.posted?count(data.posted,'saved task')+' will start as agents become free. ':'')+'Agents then use your plans without asking you first, up to the limits and stop points in Settings. The supervisor also changes the team by itself, and you can undo that. Changes to projects still wait for you.')){$('auto').checked=false;return;}void rules({auto:on});};
for(const k of ['follow','cards','cover'])$(k).onchange=()=>rules({[k]:$(k).checked});$('when').onchange=()=>{const v=$('when').value;$('when').blur();void rules({local:{when:v}});};$('games').onchange=()=>rules({local:{games:$('games').checked}});for(const k of ['from','to'])$(k).onchange=()=>$(k).value&&rules({local:{[k]:$(k).value}});
$('add').onclick=()=>agents.length?edit(null):say('No agent is ready here. Connect one under Settings, Agents.');$('again').onclick=suggest;
$('setup').onclick=async()=>{const b=$('setup');b.disabled=true;say('');try{const {id}=await api('/api/chats',{role:'supervisor',provider:at(data.team.supervisor).agent,text:'Set up the team. Give every agent that is ready here a position where it is useful: a title, the work it is strong at, someone it reports to, and a model and effort that fit. Add working hours or repeating work only where that clearly helps.'});await load();box.open('supervisor',id);$('boss').scrollIntoView({block:'nearest'});}catch(e){say(e.message);}b.disabled=false;};
async function load(){const [d,s]=await Promise.all([api('/api/team'),api('/api/state')]);data=d;now={...now,chats:s.state.chats||[],projects:s.state.projects,running:s.running||{}};Office.setCast(s.state.look?.people);render();}
(async()=>{
  box=Chat.create($('chat'),{call:async(u,b)=>{const r=await api(u,b);await load();return r;},data:()=>now});
  const who=async()=>{agents=await api('/api/task-agents').catch(()=>agents);};await who();setInterval(who,60e3);
  let lost=false;const poll=async()=>{try{await load();if(lost){lost=false;say('');}}catch{lost=true;say('BlockDevStudio is not responding. Check that it is still running.');}setTimeout(poll,2000);};void poll();
})();
}
