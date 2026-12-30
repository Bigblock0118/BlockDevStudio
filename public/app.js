const $=id=>document.getElementById(id);
let token='', state={projects:[],tasks:[]}, active=null, connections=[], projectId='', selectedTask='', timer, pollBusy=false;
const el=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
function notify(message){$('notice').textContent=message;$('notice').hidden=false;clearTimeout(timer);timer=setTimeout(()=>$('notice').hidden=true,9000);}
async function api(url,method='GET',payload){
  const res=await fetch(url,{method,headers:{'X-Forge-Token':token,...(payload?{'Content-Type':'application/json'}:{})},body:payload?JSON.stringify(payload):undefined});
  const data=await res.json();if(!res.ok)throw Error(data.error||'Request failed');return data;
}
function label(id){return connections.find(p=>p.id===id)?.name||id;}
function badge(status){return el('span','status '+status.toLowerCase().replaceAll(' ','-'),status);}
function renderProviders(){
  const grid=$('provider-grid');
  const expanded=new Set([...grid.querySelectorAll('details[open]')].map(d=>d.dataset.provider));grid.replaceChildren();
  for(const p of connections){
    const card=el('article'),head=el('div','provider-top');
    head.append(el('span','provider-icon',p.name.slice(0,1)),el('strong','',p.name),badge(p.status));
    card.append(head,el('p','',p.description),el('div','provider-mode',p.wrapper?'Wrapper detected; native executable needed':p.mode+(p.launcher==='npm'?' · npm launcher':'')+(p.models?.length?' · '+p.models.length+' local models':'')));
    if(p.setup){
      const details=el('details','provider-setup');details.dataset.provider=p.id;details.open=expanded.has(p.id);
      details.append(el('summary','','Connection setup'),el('p','',p.detected?'CLI found. Account and billing route are not verified.':'Install the CLI, then restart BlockDevStudio to refresh PATH.'),el('code','setup-command',p.setup.install),el('code','setup-command',p.setup.verify),el('p','',p.setup.signIn));
      const docs=el('a','','Official setup instructions');docs.href=p.setup.docs;docs.target='_blank';docs.rel='noopener noreferrer';details.append(docs);card.append(details);
    }
    grid.append(card);
  }
  $('ready-count').textContent=connections.filter(p=>p.ready).length;
  const saved=$('model').value;$('model').replaceChildren();for(const m of connections.find(p=>p.id==='ollama')?.models||[]){const opt=el('option','',m.name);opt.value=m.name;$('model').append(opt);}if([...$('model').options].some(o=>o.value===saved))$('model').value=saved;
}
async function refreshConnections(){
  try{connections=await api('/api/providers');renderProviders();}catch(e){notify(e.message);return;}
  try{const limits=await api('/api/limits');for(const p of connections)if(limits[p.id]?.out)p.status='Out of usage';renderProviders();}catch{}
}
function renderProjects(){
  if(!state.projects.some(p=>p.id===projectId))projectId=state.projects[0]?.id||'';
  const sel=$('project-select');sel.replaceChildren(new Option('No project selected',''));for(const p of state.projects)sel.add(new Option(p.name,p.id));sel.value=projectId;
}
async function gitStatus(){
  if(!projectId){$('git-status').textContent='Register a local repository to begin.';return;}
  const id=projectId;
  try{const s=await api('/api/project-status?id='+encodeURIComponent(id));if(id===projectId)$('git-status').textContent=s.available?s.branch+' · '+(s.dirty?s.changed+' changed entries':'clean working tree'):'Git repository not detected';}catch(e){if(id===projectId)$('git-status').textContent=e.message;}
}
function setAgent(){const local=$('provider').value==='ollama';$('model-field').hidden=!local;$('agent-note').textContent=local?'Local chat only. Paste any code or context you want the model to inspect. No files are read automatically.':$('provider').value==='claude'?'Claude uses plan mode and read tools only. Subscription status is checked before launch; no API fallback is configured. This is not an OS filesystem sandbox.':'Codex requires a local Git repository and uses its read-only sandbox. Cloud execution may send repository context to its configured provider.';}
function render(){
  $('queued-count').textContent=state.tasks.filter(t=>t.status==='queued').length;
  $('running-count').textContent=active?1:0;
  $('completed-count').textContent=state.tasks.filter(t=>t.status==='completed').length;
  $('queue-label').textContent=state.tasks.length+' assignments';
  const list=$('tasks');list.replaceChildren();
  if(!state.tasks.length)list.append(el('div','empty','No tasks yet. Add your first assignment.'));
  for(const task of state.tasks){
    const item=el('article','task'+(selectedTask===task.id?' selected':''));const title=el('div','task-title');const open=el('button','',task.title);open.onclick=()=>{selectedTask=task.id;render();};title.append(open,badge(task.status));
    const meta=el('div','task-meta',label(task.provider)+(task.model?' · '+task.model:'')+' · '+(state.projects.find(p=>p.id===task.projectId)?.name||'No project'));
    const actions=el('div','task-actions');
    if(task.status==='queued'){const run=el('button','primary','Run');run.disabled=!!active;run.onclick=async()=>{const msg=task.provider==='codex'?'Run Codex in read-only mode? Your configured provider may receive project context. This may consume your existing allowance.':task.provider==='claude'?'Run Claude in plan mode with read tools? Claude may receive repository context. Check subscription limits and extra-usage settings; this is not an OS sandbox.':'Run this local Ollama prompt?';const shared=state.hub&&state.projects.find(p=>p.id===task.projectId)?.notes;if(!confirm(msg+(shared?' It is also given this project’s notes from the studio vault.':'')))return;await action(task,'run',{confirm:true});};actions.append(run);}
    if(task.status==='waiting'){const go=el('a','primary','Answer');go.href='/live#'+task.id;actions.append(go);}
    if(active===task.id){const cancel=el('button','secondary','Cancel');cancel.disabled=task.status==='cancelling';cancel.onclick=()=>action(task,'cancel');actions.append(cancel);}
    else{const del=el('button','secondary','Delete');del.onclick=()=>{if(confirm('Delete this task and its saved response?'))action(task,'delete');};actions.append(del);}
    item.append(title,meta,actions);list.append(item);
  }
  const t=state.tasks.find(t=>t.id===selectedTask);$('activity-status').textContent=t?t.status:'Select a task';
  const activity=$('activity-body');activity.replaceChildren();
  if(!t){activity.append(el('p','muted','Agent responses and execution events appear here.'));return;}
  activity.append(el('h3','',t.title),el('div','muted',label(t.provider)+' · '+(t.startedAt?new Date(t.startedAt).toLocaleString():'Not started')),...(t.talk||[]).flatMap(q=>[el('h4','','Question'),el('pre','output',q.question),el('h4','','Your answer'),el('pre','output',q.answer)]),...(t.ask?[el('h4','','Waiting for your answer'),el('pre','output',t.ask.question)]:[]),...(t.notes?[el('h4','','Notes it was given'),el('pre','output',(t.notes.given.join('\n')||'None')+(t.notes.left?'\n'+t.notes.left+' more did not fit':''))]:[]),el('h4','','Response'),el('pre','output',(t.ask?t.ask.context:t.answer)||'No response yet.'),el('h4','','Execution events'),el('pre','output log',t.log||'No events yet.'));
  if(state.hub&&t.status==='completed'&&t.answer){const box=el('div','task-actions'),p=state.projects.find(p=>p.id===t.projectId);if(t.kept)box.append(el('span','muted','Kept in the studio vault: '+t.kept));else{const keep=(text,body)=>{const b=el('button','secondary',text);b.onclick=()=>action(t,'keep',body);box.append(b);};if(p?.notes)keep('Keep in '+p.name+' notes',{});keep('Keep for every project',{everyone:true});}activity.append(box);}
}
async function action(t,a,body={}){try{await api('/api/tasks/'+t.id+'/'+a,'POST',body);selectedTask=a==='delete'?'':t.id;await poll();render();}catch(e){notify(e.message);}}
async function poll(){if(pollBusy)return;pollBusy=true;try{const result=await api('/api/state');const changed=JSON.stringify(state)!==JSON.stringify(result.state)||active!==result.active;state=result.state;active=result.active;if(changed)render();}catch(e){notify(e.message);}finally{pollBusy=false;}}
$('task-form').onsubmit=async e=>{e.preventDefault();try{const t=await api('/api/tasks','POST',{title:$('task-title').value,prompt:$('prompt').value,projectId,provider:$('provider').value,model:$('model').value});selectedTask=t.id;$('task-title').value='';$('prompt').value='';await poll();notify('Task added. Use Run when you are ready.');}catch(err){notify(err.message);}};
$('project-select').onchange=()=>{projectId=$('project-select').value;gitStatus();};
$('provider').onchange=setAgent;
$('refresh').onclick=()=>{refreshConnections();gitStatus();};
document.querySelectorAll('.nav').forEach(a=>a.onclick=()=>{document.querySelectorAll('.nav').forEach(n=>n.classList.remove('active'));a.classList.add('active');});
(async()=>{try{const data=await api('/api/bootstrap');token=data.token;state=data.state;active=data.active;renderProjects();setAgent();render();await Promise.all([refreshConnections(),gitStatus()]);setInterval(poll,1500);}catch(e){notify(e.message);}})();
