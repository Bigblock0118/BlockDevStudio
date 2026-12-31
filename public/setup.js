{
const $=id=>document.getElementById(id),el=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
const button=(text,fn,cls)=>{const b=el('button',cls,text);b.type='button';b.onclick=fn;return b;};
// The desktop intercepts and cancels these requests before they reach the local server.
const phoneAction=action=>fetch('/phone-settings?action='+action,{method:'POST'}).catch(()=>{});
let lastPhoneState='';
setInterval(()=>{if(!$('phone-row').hidden&&!document.hidden)phoneAction('status');},2500);
addEventListener('phone-state',({detail})=>{
  const signature=JSON.stringify(detail);
  if(signature===lastPhoneState)return;
  lastPhoneState=signature;
  const {on,address,resume,phones,error,pair,recover,retry,starting,stopping}=detail;
  $('phone-status').textContent=stopping?'Stopping...':(on?'On · https://'+address:starting?'Checking home network…':'Off')+(resume?' · Resume at next startup on saved home network':'')+(error?' · '+error:'');
  const actions=$('phone-actions'),code=$('phone-code');
  actions.replaceChildren();code.replaceChildren();
  const add=(name,action)=>actions.append(button(name,()=>phoneAction(action)));
  if(stopping)return;
  if(retry){add('Try again','retry');if(recover)add('Forget all phones and start again','reset');return;}
  if(!on&&!starting)add('Turn on','on');
  if(on||resume||starting)add(on?'Turn off':resume?'Disable resume':'Cancel start','off');
  if(on)add('Pair phone','pair');
  const roleName=role=>role==='act'?'Can act':'Look only';
  for(const {id,role} of phones){
    actions.append(el('span','','Phone '+id+' · '+roleName(role)));
    if(!starting)add(role==='act'?'Switch to Look only':'Switch to Can act',(role==='act'?'look-':'act-')+id);
    add('Remove phone '+id,'remove-'+id);
  }
  if(!pair)return;
  const canvas=el('canvas'),ctx=canvas.getContext('2d');
  canvas.width=canvas.height=57*6;
  ctx.fillStyle='white';ctx.fillRect(0,0,342,342);ctx.fillStyle='black';
  pair.grid.forEach((row,y)=>row.forEach((dark,x)=>{if(dark)ctx.fillRect((x+4)*6,(y+4)*6,6,6);}));
  code.append('Scan to pair phone '+pair.id+' ('+roleName(pair.role)+') within two minutes.',canvas,
    'Or enter https://'+address+'\nSHA-256 '+pair.pin+'\nSingle-use code '+pair.code);
});
let state={projects:[],look:{},vaults:[],hub:''},found=null,setup=null,api,was='',waitingFor='';
const say=text=>{$('notice').textContent=text||'';$('notice').hidden=!text;if(text)$('notice').scrollIntoView({block:'nearest'});};
const go=async(...a)=>{say('');try{const r=await api(...a);await load();return r;}catch(e){say(e.message);}};
let designs=null,full={chats:[],running:{}},chatAgents=[];
async function load(){const data=await api('/api/state');full={chats:data.state.chats||[],running:data.running||{}};designs?.show();state={projects:data.state.projects,look:data.state.look||{},vaults:data.state.vaults||[],hub:data.state.hub||'',tasks:data.state.tasks};const now=JSON.stringify([state.projects,state.look,state.hub]);if(now!==was){was=now;Office.setDesigns(state.look.own);projects();look();labels();characters();sharing();roles();gitCheck();}}
const baseName=p=>p.split(/[\\/]/).filter(Boolean).pop()||p;
// Draws part of a real building: a project's wing, or the office.
function shot(floors,lookNow,crop){
  const full=document.createElement('canvas'),b=new Office.Building(full);b.update(floors,[],true,lookNow);b.draw(1,0,'');const [x,y,w,h]=crop(b),out=el('canvas'),k=4;out.width=w*k;out.height=h*k;out.getContext('2d').drawImage(full,x*k,y*k,w*k,h*k,0,0,w*k,h*k);out.setAttribute('aria-hidden','true');return out;
}
const colsNow=()=>Office.colsOf(state.projects,state.look);
const wingShot=(p,rows)=>shot([{id:p.id,name:p.name,queued:2,style:p.style,rooms:{rows,off:p.rooms?.off}}],{own:state.look.own},b=>[b.heads[0].x,b.heads[0].y+10,132,b.heads[0].h-10]);
const layouts=[['work-top','Work upstairs'],['files-top','Files upstairs'],['work-top-flip','Work upstairs, mirrored'],['files-top-flip','Files upstairs, mirrored']];
function picker(label,options,value,fn){const l=el('label','',label),s=el('select');for(const [v,t] of options)s.append(new Option(t,v));s.value=value;s.onchange=()=>fn(s.value);l.append(s);return l;}
function projects(){
  const at=document.activeElement?.dataset?.key;
  $('mine').replaceChildren(...state.projects.map((p,i)=>{
    const card=el('article','project'),box=el('div','in'),name=el('input'),pair=el('div','pair'),tools=el('div','tools'),rows=Office.wingNow(colsNow(),p.id),shape=Office.layoutOf(rows),change=async b=>{const r=await go('/api/projects/'+p.id+'/update',b);if(r&&b.path){gitless.delete(p.id);await gitCheck();}return r;};
    name.value=p.name;name.maxLength=120;name.dataset.key='n'+p.id;name.setAttribute('aria-label','Project name');name.onchange=()=>name.value.trim()?change({name:name.value}):name.value=p.name;
    pair.append(picker('Room style',Office.styles.map(s=>[s.id,s.name]),p.style||'classic',style=>change({style})),picker('Layout',shape==='own'?[['own','Your own arrangement'],...layouts]:layouts,shape,async layout=>{if(layout==='own')return;if(state.look.rooms?.cols&&!await go('/api/rooms',{cols:Office.reshape(colsNow(),p.id,Office.wingBase(layout))}))return;await change({layout});}));
    pair.querySelectorAll('select').forEach((s,k)=>s.dataset.key=k+p.id);
    const up=button('Move earlier',()=>go('/api/projects/'+p.id+'/move',{by:-1})),down=button('Move later',()=>go('/api/projects/'+p.id+'/move',{by:1}));up.disabled=!i;down.disabled=i===state.projects.length-1;
    const other=button('Change folder',async()=>{if(!setup?.desktop){const v=prompt('Paste the full path of the folder this project should use.',p.path);if(v?.trim())await change({path:v.trim().replace(/^"|"$/g,'')});return;}const r=await go('/api/projects/pick',{});if(r?.path)await change({path:r.path});});
    tools.append(up,down,other,button('Remove',()=>{if(confirm('Remove '+p.name+' from BlockDevStudio? Its folder and files stay where they are.'))go('/api/projects/'+p.id+'/remove',{}).then(find);}));
    box.append(name,el('small','',p.path));if(gitless.get(p.id)){const g=el('div','nogit'),b=button('Start using Git',async()=>{if(await go('/api/projects/'+p.id+'/git',{confirm:true})){gitless.delete(p.id);gitCheck();}},'go');g.append(el('p','','Agents only work in folders that use Git. This starts it here and changes none of your files.'),b);box.append(g);}
    const setting=el('label','set'),words=el('div'),automatic=el('select'),current=p.autoAdd===true?p.testOnly?'test':'project':'wait';
    for(const [value,label] of [['wait','Wait for me'],['test','Add to test version'],['project','Add to project']])automatic.append(new Option(label,value));
    automatic.value=current;
    automatic.onchange=async e=>{
      const enabled=automatic.value!=='wait',testOnly=automatic.value==='test';
      if(!e.isTrusted||(enabled&&!confirm('Allow automatic local additions to '+(testOnly?'the test version of ':'')+p.name+' after another agent approves? Tests in team plans then run by themselves too. You can review the changes afterward.'))){automatic.value=current;return;}
      automatic.disabled=true;if(!await go('/api/projects/'+p.id+'/auto-add',{enabled,testOnly,path:p.path,confirm:true}))automatic.value=current;automatic.disabled=false;
    };
    words.append(el('b','','Add approved changes automatically'),el('small','','Choose a destination. Manage the local test version on Home under Projects. Ordinary tasks in test mode cannot post to GitHub, including comments and issues. Pull request tasks keep their own permissions. Ask a different agent to check the change. After approval and any required tests pass, it is added on this computer only. For team plans, those tests also run by themselves, which runs the agent’s code. Godot’s start check sees only scripts that the game loads. Files that can run things or steer agents still wait for you.'));
    setting.append(words,automatic);box.append(pair,tools,setting);card.append(wingShot(p,rows),box);return card;}));
  if(!state.projects.length)$('mine').append(el('p','note','No projects yet. Add your first one below and it gets its own wing.'));
  if(at)document.querySelector('[data-key="'+CSS.escape(at)+'"]')?.focus();
}
async function addProject(path,name){
  const want=$('test-branch').checked,p=await go('/api/projects',{name:name||baseName(path),path,testBranch:want});if(!p)return;await find();const b=p.branch;
  $('branch-said').textContent=!b?'':p.name+': '+(b.problem?'no test branch was made. '+b.problem:b.made?'made the test branch “'+b.branch+'” in '+b.repo+'.':'already has the test branch “'+b.branch+'”.');
}
$('test-branch').checked=localStorage.getItem('test-branch')!=='no';$('test-branch').onchange=()=>localStorage.setItem('test-branch',$('test-branch').checked?'yes':'no');
function hits(){
  if(!found)return;const q=$('filter').value.trim().toLowerCase(),match=p=>!q||(p.name+' '+p.path+' '+(p.remote||'')).toLowerCase().includes(q),ago=t=>t?'last used '+new Date(t).toLocaleDateString([],{month:'short',day:'numeric',year:'numeric'}):'';
  const row=p=>{const r=el('div','hit'),words=el('div');words.append(el('b','',p.name),el('small','',[p.remote,p.git===false?'Not in Git yet':'',ago(p.used)].filter(Boolean).join(' · ')),el('small','',p.path));r.append(words,button('Add',()=>addProject(p.path,p.name)));return r;};
  const list=found.filter(p=>match(p)||p.copies.some(match));
  $('found').replaceChildren(...list.slice(0,40).map(p=>{const r=row(p);if(p.copies.length){const d=el('details');d.append(el('summary','',p.copies.length+(p.copies.length===1?' older copy':' older copies')));d.ontoggle=()=>{if(d.open&&d.children.length===1)d.append(...p.copies.map(row));};r.append(d);}return r;}));
  if(!list.length)$('found').append(el('p','note',q?'Nothing matches.':'No other projects found. Choose a folder or paste its path.'));
}
let past=null;
async function history_(){try{past=await api('/api/history');pastList();}catch{$('h-list').replaceChildren(el('p','note','Could not read saved chats.'));}}
let pastShown=12;
function pastList(){
  if(!past)return;const q=$('h-filter').value.trim().toLowerCase(),list=past.filter(h=>!q||(h.title+' '+h.cwd+' '+h.project).toLowerCase().includes(q));
  $('h-list').replaceChildren(...list.slice(0,pastShown).map(h=>{const r=el('div','hit past'),face=el('canvas'),w=el('div');Office.portrait(face,h.provider);face.setAttribute('aria-hidden','true');w.append(el('b','',h.title),el('small','',[h.project||baseName(h.cwd||''),new Date(h.updated).toLocaleDateString([],{month:'short',day:'numeric',year:'numeric'})].filter(Boolean).join(' · ')));
    let end;if(h.here)end=el('span','note','In Chat');else end=button('Bring in',async()=>{end.disabled=true;const x=await go('/api/history/bring',{id:h.id});if(x?.id){if(!window.SetupSample)goTo('/chats#'+x.id);else{h.here=true;pastList();}}else end.disabled=false;});r.append(face,w,end);return r;}));
  if(!list.length)$('h-list').append(el('p','note',q?'Nothing matches.':'No saved chats found.'));if(list.length>pastShown)$('h-list').append(button('Show more',()=>{pastShown+=30;pastList();},'more'));
}
$('h-filter').oninput=pastList;
$('fresh').onsubmit=async e=>{e.preventDefault();const r=await go('/api/projects/new',{name:$('new-name').value,parent:$('new-parent').value.trim().replace(/^"|"$/g,'')});if(r){$('new-name').value='';if(r.note)say('The project was created. '+r.note);}};
$('new-pick').onclick=async()=>{const r=await go('/api/projects/pick',{});if(r?.path)$('new-parent').value=r.path;};
const gitless=new Map();
// Agents only work in Git folders, so say when a project is not one yet.
async function gitCheck(){let changed=false;for(const p of state.projects)if(!gitless.has(p.id))try{gitless.set(p.id,!(await api('/api/project-status?id='+encodeURIComponent(p.id))).available);changed=true;}catch{}if(changed)projects();}
async function find(){try{found=await api('/api/projects/find');hits();}catch{$('found').replaceChildren(el('p','note','Could not look for projects. Paste the folder path instead.'));}}
const says={away:'On your other computers',ready:'Connected',unchecked:'Installed',signin:'Needs sign-in',missing:'Not installed',other:'Not using your subscription',found:'Installed',empty:'Running, no models yet'};
const why={
  away:()=>'No models on this PC. The ones on your other computers are below. To run some here too, install and start Ollama and download one.',
  signin:a=>(a.runs?'':'BlockDevStudio cannot give it tasks yet, but you can sign in now. ')+'A terminal opens with the official sign-in. Finish it there and this card updates by itself.',
  missing:a=>a.local?'Free. It uses models in Ollama on this PC. A terminal opens and runs the official installer. This card updates when it is done.':a.id==='ollama'?'Install Ollama and start it to use free models on your own PC.':(a.runs?'':'BlockDevStudio cannot give it tasks yet, but you can set it up now. ')+'A terminal opens and runs the official installer. This card updates when it is done.',
  unchecked:()=>'It cannot be asked whether you are signed in. If a task fails, sign in here first. It only reads your project.',
  other:a=>['gemini','copilot','grok'].includes(a.id)?a.name+' is set up with a key or another provider, which can cost money per use. BlockDevStudio only runs it on your own plan.':a.id==='codex'?'Codex is signed in with an API key, which is billed per use. Sign in with ChatGPT to use your plan.':'Claude is set up with a key or another provider. BlockDevStudio only runs it on your subscription.',
  found:()=>'Installed and signed in. BlockDevStudio cannot give it tasks yet.',empty:a=>a.local?'It needs a model in Ollama that can use tools. Start Ollama, or download one from Get more, Models.':'Download a model in Ollama, for example with: ollama pull qwen3',ready:a=>a.local?'Free. It uses the models in Ollama on this PC, never a paid service. It reads your project, or changes files in its own copy when a task allows it.':a.id==='ollama'?a.models.length+(a.models.length===1?' model':' models')+' on this PC. '+(a.models.length===1?'It works':'They work')+' without a plan, and nothing leaves this PC.':'Uses your own subscription. It only reads your project, unless you let a task change files in its own copy.'};
function agents(){
  if(!setup)return;const at=document.activeElement?.dataset?.key,list=setup.agents,rank=a=>a.runs?0:1;
  const draw=list=>[...list].sort((a,b)=>rank(a)-rank(b)).map(a=>{
    const card=el('article','agent '+(['ready','unchecked','away'].includes(a.state)?'ready':['found','missing'].includes(a.state)&&!a.runs?'':'todo')),face=el('canvas'),row=el('div','do');Office.portrait(face,a.id,{off:a.state==='missing'});face.setAttribute('aria-hidden','true');
    const text=a.state==='missing'&&(!a.canInstall||!setup.terminal)&&a.id!=='ollama'?a.runs?'Follow the official instructions to install it.':'BlockDevStudio cannot give it tasks yet.':why[a.state](a);
    const step=(label,what)=>button(label,async()=>{say('');try{await api('/api/agents/'+a.id+'/'+what,{confirm:true});waitingFor=a.id;agents();}catch(e){say(e.message);}},'go');
    if(setup.terminal&&a.state==='missing'&&a.canInstall)row.append(step('Install','install'));
    if(setup.terminal&&['signin','other','unchecked'].includes(a.state))row.append(step('Sign in','signin'));
    if(a.state!=='ready'&&a.docs){const l=el('a','','Official instructions');l.href=a.docs;l.target='_blank';l.rel='noopener noreferrer';row.append(l);}
    const own=controlsFor(a);if(controls?.now[a.id]?.off)card.className='agent';
    [...row.children].forEach((x,i)=>x.dataset.key='s'+a.id+i);
    card.append(face,el('b','',a.name),el('span','st',waitingFor===a.id&&!['ready','unchecked','found'].includes(a.state)?'Waiting for the terminal':a.local&&a.state==='empty'?'Needs a model':says[a.state]),el('p','',text));if(row.children.length)card.append(row);if(own)card.append(own);return card;});
  // Free agents are an offer until the person installs one.
  const extra=list.filter(a=>a.local&&a.state==='missing');$('agent-list').replaceChildren(...draw(list.filter(a=>!extra.includes(a))));$('agent-more').hidden=!extra.length;$('agent-extra').replaceChildren(...draw(extra));
  if(at)document.querySelector('[data-key="'+CSS.escape(at)+'"]')?.focus({preventScroll:true});
}
// ---- Ollama on the person's other computers.
let others=null,othersWas='';
async function seeOthers(){try{others=await api('/api/machines');showOthers();}catch{}}
function showOthers(){
  const now=JSON.stringify([others,controls?.now.ollama]);if(now===othersWas)return;othersWas=now;const at=document.activeElement?.dataset?.key,open=controls?.now.ollama?.reach==='pc';
  $('m-list').replaceChildren(...others.list.map(m=>{
    const r=el('article','machine'),w=el('div'),n=m.models?.length,row=el('div','do');w.append(el('b','',m.name),el('span','st'+(n?' good':''),!m.models?'Not reachable':n?n+(n===1?' model':' models'):'Connected, no models yet'),el('small','',m.address),el('p','',!m.models?m.problem:n?m.models.map(x=>x.name).join(', '):'Download one for it under Get more, Models.'));
    const change=async b=>{say('');try{await api('/api/machines/'+m.id,b);}catch(e){say(e.message);}othersWas='';await seeOthers();};
    if(open){const s=picker('Files its models may use',[['project','The project you give them'],['pc','Every file on this PC']],m.reach,v=>{if(v==='pc'&&!confirm('Let models on '+m.name+' use every file your Windows account can on this PC? What they read is sent to '+m.name+' over your network without encryption, and they change real files at once. Key, password and sign-in files stay closed.')){othersWas='';showOthers();return;}change({reach:v});});s.querySelector('select').dataset.key='mr'+m.id;row.append(s);}
    const gone=button('Remove',()=>{if(confirm('Remove '+m.name+' from BlockDevStudio? Nothing changes on that computer.'))change({remove:true});});gone.dataset.key='mx'+m.id;gone.setAttribute('aria-label','Remove '+m.name);row.append(gone);r.append(w,row);return r;}));
  const mine=others.here;$('m-here').textContent=mine.length?'This PC’s address is '+mine.join(' or ')+'.':'';$('m-ufw').textContent='sudo ufw allow from '+(mine[0]||'THIS-PC')+' to any port 11434 proto tcp';
  if(at)document.querySelector('[data-key="'+CSS.escape(at)+'"]')?.focus({preventScroll:true});
}
$('m-form').onsubmit=async e=>{
  e.preventDefault();const name=$('m-name').value.trim(),address=$('m-address').value.trim(),b=e.submitter||$('m-form').querySelector('button');
  if(!confirm('Connect to '+name+' at '+address+'? When you pick one of its models, your words and what it reads in the project go to that computer over your network, without encryption. Use only a computer you trust.'))return;
  b.disabled=true;$('m-said').textContent='Looking for Ollama there.';
  try{const m=await api('/api/machines',{name,address,confirm:true});$('m-form').reset();$('m-said').textContent=m.name+' is connected. '+(m.models.length?'Pick its models under Agent on the home page or in Chat.':'It has no models yet. Download one for it under Toolbox, Get more, Models.');}catch(x){$('m-said').textContent=x.message;}
  b.disabled=false;othersWas='';await seeOthers();await check();
};
// ---- The person's own settings for each agent.
let controls=null;const levels={none:'None',minimal:'Minimal',low:'Low',medium:'Medium',high:'High',xhigh:'Extra high',persistent:'Persistent',max:'Maximum',ultra:'Ultra'};
async function setAgent(id,change){say('');try{controls.now=await api('/api/controls',{id,change});}catch(e){say(e.message);}agents();roles();}
function controlsFor(a){
  const k=controls?.offered[a.id];if(!k||a.state==='missing')return null;
  const now=controls.now[a.id]||{},box=el('div','controls'),on=el('label','switch'),i=el('input'),set=(key,v)=>setAgent(a.id,{[key]:v}),keyed=(l,key)=>{l.querySelector('select,input').dataset.key='c'+a.id+key;return l;};
  i.type='checkbox';i.checked=!now.off;i.onchange=()=>set('off',!i.checked);on.append(el('span','',now.off?'Switched off':'Switched on'),i);box.append(keyed(on,'on'));if(now.off)return box;
  if(k.reach){
    const s=picker('Files local models may use',[['project','The project you give them'],['pc','Every file on this PC, like your own terminal']],now.reach||'project',v=>{if(v==='pc'&&!confirm('Let local models use every file your Windows account can? They read any file. In a task that may change files, they change the real ones at once, without a separate copy. You can put those back from the task, but not what a command changed. Files in a synced folder change for everyone who shares it. Key, password and sign-in files stay closed.')){agents();return;}set('reach',v);});
    s.className='wide';box.append(keyed(s,'reach'));if(a.models?.length)box.append(el('small','',now.reach==='pc'?'Changes are made to your real files. Smaller models make more mistakes, so look at what changed.':'They read the project, and change files only in a separate copy that you look through first.'));return box;
  }
  const about=k.models.find(m=>m.id===now.model)?.about,efforts=k.effortNeedsModel&&!now.model?[]:k.models.find(m=>m.id===now.model)?.efforts||k.efforts;
  if(k.typed){const l=el('label','','Model'),t=el('input');t.maxLength=80;t.value=now.model||'';t.placeholder='Standard';t.onchange=()=>set('model',t.value.trim());l.append(t);box.append(keyed(l,'model'));}
  else box.append(keyed(picker('Model',[['',a.local?k.models.length>1?'Not chosen yet':k.models[0]?.name||'No model yet':'Standard'],...(a.local&&k.models.length===1&&!now.model?[]:k.models).map(m=>[m.id,m.name])],now.model||'',v=>set('model',v)),'model'));
  if(efforts.length)box.append(keyed(picker('Effort',[['','Standard'],...efforts.map(e=>[e,levels[e]||e])],now.effort||'',v=>set('effort',v)),'effort'));
  if(k.stop)box.append(keyed(picker('Stop starting new work at',[['','No stop point'],...[50,60,70,80,90,95].map(n=>[String(n),n+'% used'])],String(now.stopAt||''),v=>set('stopAt',Number(v)||null)),'stop'));
  if(about)box.append(el('small','',about));return box;
}
// ---- Who may do what: one row for each permission or project, one column for each agent.
const jobs=[['What it may do',[['task','Take tasks and read the project'],['edit','Change files, in its own copy'],['check','Check another agent’s changes'],['notes','Get your shared notes']]],['Who it may be',[['chat','Talk in plain chats'],['supervisor','The supervisor'],['secretary','The secretary'],['designer','The building designer'],['janitor','The janitor, cleanup only']]]];
function roles(){
  if(!setup||!controls)return;const at=document.activeElement?.dataset?.key,list=setup.agents.filter(a=>a.runs&&!['missing','empty'].includes(a.state)),box=$('role-table'),scroll=box.scrollLeft;
  if(!list.length){box.replaceChildren(el('p','note','Connect an agent first. Then you can choose what it may do.'));return;}
  const table=el('table','roles'),head=el('tr'),body=el('tbody');head.append(el('td'));for(const a of list){const h=el('th'),c=el('canvas');h.scope='col';Office.portrait(c,a.id,{off:!!controls.now[a.id]?.off});c.setAttribute('aria-hidden','true');h.append(c,el('span','',a.name.split(' · ')[0].replace(/^GitHub | Code$/,'')));if(controls.now[a.id]?.off)h.append(el('small','','Off'));head.append(h);}
  const row=(name,key,can,on,change,pick)=>{const r=el('tr'),h=el('th','',name);h.scope='row';r.append(h);for(const a of list){const d=el('td');if(!can(a))d.append(el('span','no','–'),el('span','sr',a.name+' cannot'));else{const i=pick?pick(a):el('input');if(!pick){i.type='checkbox';i.checked=on(a);}i.disabled=!!controls.now[a.id]?.off;i.dataset.key='r'+a.id+key;i.setAttribute('aria-label',a.name+': '+name);if(!pick)i.onchange=()=>setAgent(a.id,change(i.checked));d.append(i);}r.append(d);}body.append(r);};
  const group=name=>{const r=el('tr','group'),h=el('th','',name);h.colSpan=list.length+1;r.append(h);body.append(r);};
  for(const [name,rows] of jobs){group(name);for(const [what,label] of rows)row(label,what,a=>controls.offered[a.id]?.can.includes(what),a=>!controls.now[a.id]?.deny?.includes(what),on=>({allow:{what,on}}));}
  group('What it may do while it works');
  for(const [what,label,warn] of [['commands','Run commands and tests','Commands run on this PC as you, without a sandbox. Ones that reach outside its copy, install things or are hard to undo still ask you. Looking around and deleting files inside the copy do not.'],['web','Look things up on the web','What it looks up leaves this PC.'],['helpers','Use subagents','They use more of your plan.'],['addons','Use your skills, plugins and connectors',a=>({codex:'Connector steps that change something still ask you once in each task.',copilot:'Each connector step still asks you once in each task. Skills only add instructions, so Copilot opens them without asking.',gemini:'Steps from add-ons still ask you each time.',ollama:'It can read any skill you have. It has no plugins or connectors.'}[a.id]||'Its own hooks and rules load too. Connectors still ask you once in each task.')]])row(label,'w'+what,a=>controls.offered[a.id]?.able?.includes(what),null,null,a=>{const s=el('select');const own=controls.offered[a.id];for(const [v,n] of [['never','Never'],['ask',own.start.includes(what)?'Ask at the start':'Ask me'],['auto','By itself']])if(own.levels[what].includes(v))s.append(new Option(n,v));s.value=controls.now[a.id]?.able?.[what]||controls.offered[a.id].first[what];s.onchange=()=>{if(s.value==='auto'&&!confirm('Let '+a.name+' do this without asking you each time? '+(a.id==='codex'&&what==='commands'?'Commands run in its sandbox: they can write only in its own copy and have no internet. It still asks before one leaves the sandbox.':a.id==='gemini'&&what==='commands'?'Commands run on this PC in Gemini’s own sandbox. Ones that reach outside its copy, install things or are hard to undo still ask you.':typeof warn==='function'?warn(a):warn))){roles();return;}setAgent(a.id,{able:{what,level:s.value}});};return s;});
  group('What it may post on GitHub');
  for(const [what,label] of [['branch','Its change, on its own branch'],['pr','Pull requests'],['test','Its change, into the test branch'],['comment','Comments'],['issue','New issues'],['repair','Repairs, on a pull request’s branch'],['merge','Merge pull requests']])row(label,'p'+what,a=>controls.offered[a.id]?.posts?.includes(what),null,null,a=>{const s=el('select');for(const [v,n] of [['never','Never'],['ask','Ask me'],['auto','By itself']])s.append(new Option(n,v));s.value=controls.now[a.id]?.posts?.[what]||'ask';s.onchange=()=>{if(s.value==='auto'&&!confirm('Let '+a.name+' post this without asking you each time? '+(what==='merge'?'A merge changes the main version for everyone. It merges only what passed its checks and what it looked over. Raising the version number can publish a release, as it does for BlockDevStudio itself, so those pull requests still wait for you unless you allow them on the Pull requests page.':what==='repair'?'Its repairs then change other people’s branches on GitHub before you have looked at them.':what==='comment'||what==='issue'?'Everyone who can see the repository can read it.':'Its files go to GitHub before you have looked at them, where everyone who can see the repository can read them.'))){roles();return;}setAgent(a.id,{post:{what,level:s.value}});};return s;});
  if(state.projects.length){group('Projects it may work on');for(const p of state.projects)row(p.name,p.id,()=>true,a=>!controls.now[a.id]?.keepOut?.includes(p.id),on=>({project:{id:p.id,on}}));}
  const top=el('thead');top.append(head);table.append(top,body);box.replaceChildren(table);box.scrollLeft=scroll;if(at)box.querySelector('[data-key="'+CSS.escape(at)+'"]')?.focus({preventScroll:true});
}
let seen='';
async function check(){try{const next=await api('/api/setup');controls=await api('/api/controls').catch(()=>controls);setup=next;const now=JSON.stringify([next,controls]);if(now!==seen&&!(document.activeElement?.closest?.('.controls')&&document.activeElement.type==='text')){seen=now;agents();roles();if(state.look)characters();}if(others||!$('agents').hidden)void seeOthers();$('pick').hidden=$('new-pick').hidden=!next.desktop;}catch{}}
function look(){
  const now=state.look,floors=(state.projects.length?state.projects:[{id:'x',name:'Your project'}]).map(p=>({id:p.id,name:p.name,queued:2,style:p.style,layout:p.layout,rooms:p.rooms}));
  const canvas=$('preview'),b=new Office.Building(canvas);b.update(floors,[],true,now);b.draw(1,0,'');
  const choice=(title,key,list,value,draw)=>{const box=el('div','choices');box.setAttribute('role','group');box.setAttribute('aria-label',title);for(const o of list){const x=button('',()=>go('/api/look',{[key]:o.id}));x.append(draw(o.id),el('span','',o.name));x.setAttribute('aria-pressed',String(value===o.id));x.dataset.key=key+o.id;if(o.id.startsWith('my-')){const wrap=el('div','mine'),gone=button('×',()=>{if(confirm('Remove the design '+o.name+'? Rooms that use it go back to the standard look.'))go('/api/look/forget',{id:o.id});},'gone');gone.setAttribute('aria-label','Remove '+o.name);wrap.append(x,gone);box.append(wrap);}else box.append(x);}return [el('h3','',title),box];};
  const at=document.activeElement?.dataset?.key,office=id=>shot([{id:'x',name:''}],{...now,office:id},m=>{const o=m.find('office');return [o.x+68,o.y+11,62,47];}),aside=[{id:'x',name:''}],sky=id=>shot(aside,{sky:id,own:now.own,rooms:{cols:Office.towerCols(aside).reverse()}},b=>[b.W-70,0,62,47]);
  $('options').replaceChildren(...choice('Outside','sky',Office.skies,now.sky||'night',sky),...choice('Your office','office',Office.styles,now.office||'classic',office));if(at)document.querySelector('[data-key="'+CSS.escape(at)+'"]')?.focus();
}
// ---- Room labels: the shared rooms, the rooms every project has, then each project's own.
function labels(){
  const typing=document.activeElement,at=typing?.dataset?.key,typed=typing?.value,now=state.look,stage=$('label-stage'),b=new Office.Building(stage.querySelector('canvas'));
  b.update(state.projects.length?state.projects.map(p=>({id:p.id,name:p.name,queued:2,style:p.style,layout:p.layout,rooms:p.rooms,labels:p.labels})):[{id:'x',name:'Your project'}],[],true,now);b.draw(1,0,'');
  const plan=b.signs();stage.style.aspectRatio=plan.ratio;stage.querySelectorAll('.sign').forEach(x=>x.remove());for(const s of plan.signs){const x=el('span','sign'+(s.head?' head':''),s.text);for(const k of ['left','top','width','height'])x.style[k]=s[k]+'%';stage.append(x);}
  const field=(name,key,value,standard,save)=>{const l=el('label','naming',name),i=el('input');i.maxLength=24;i.value=value||'';i.placeholder=standard;i.dataset.key='l'+key;i.onchange=()=>save(i.value.trim()===standard?'':i.value);l.append(i);return l;};
  const room=(r,p)=>field(Office.labelOf(r),(p?.id||'')+r,(p||now).labels?.[r],p?Office.labelOf(r,now):Office.labelOf(r),name=>go('/api/labels',{room:r,name,...(p?{projectId:p.id}:{})}));
  const group=(title,note,fields)=>{const g=el('div','names');g.append(...fields);return [el('h3','',title),...(note?[el('p','note',note)]:[]),g];},wing=['work','meeting','files','lounge'];
  $('label-list').replaceChildren(...group('Shared rooms','',[field('Your office','office',now.people?.manager?.name,'Your office',name=>go('/api/characters',{who:'manager',change:{name}})),...['wait','chat','vault','studio','model','art','sound','film','research','board','test','tools','pr'].map(r=>room(r))]),
    ...group('Rooms in every project','New projects get these too.',wing.map(r=>room(r))),
    ...state.projects.flatMap(p=>{const n=field('Project name',p.id+'name',p.name,p.name,()=>{});const i=n.querySelector('input');i.maxLength=120;i.onchange=()=>i.value.trim()?go('/api/projects/'+p.id+'/update',{name:i.value}):i.value=p.name;return group(p.name,'Only for this project.',[n,...wing.map(r=>room(r,p))]);}));
  // Keep what is being typed when the page redraws after the last field was saved.
  const same=at&&$('label-list').querySelector('[data-key="'+CSS.escape(at)+'"]');if(same){if(typed!==same.value)same.value=typed;same.focus({preventScroll:true});}
}
// ---- Characters
let who='manager';
const skins=['#f6d5b8','#f0c39c','#e8b48c','#c98a62','#9a6240','#6b4029'],hairs=['#15120f','#3b2618','#6b4423','#a8713a','#d9a441','#b5472a','#8a8f96','#e9e4da','#4f7fd1','#c653a0'],clothes=['#c0392b','#d97a1c','#e0b92e','#4f9a5a','#2f8f8a','#3f6f9a','#3657b8','#5b4b9a','#a3488f','#4a5160','#20242c','#e9e4da'];
const partNames={hair:'Hair',beard:'Beard',glasses:'Glasses',hat:'Hat',outfit:'Outfit',item:'On your desk'},colorNames={skin:['Skin',skins],hairColor:['Hair color',hairs],beardColor:['Beard color',hairs],color:['Clothes color',clothes],accent:['Second color',clothes],chair:['Chair',clothes]};
const forWho={manager:['skin','hair','hairColor','beard','beardColor','glasses','hat','outfit','color','accent','item','chair'],secretary:['skin','hair','hairColor','beard','glasses','hat','color'],janitor:['skin','hair','hairColor','beard','glasses','hat','color']};
function characters(){
  const at=document.activeElement?.dataset?.key;Office.setCast(state.look.people);const change=c=>go('/api/characters',{who,change:c}),person=!!forWho[who];
  const cast=[['manager','You'],['secretary','Secretary'],['janitor','Janitor'],['claude','Claude'],['codex','Codex'],['ollama','Ollama'],['gemini','Gemini'],['copilot','Copilot'],['grok','Grok'],['goose','Goose'],['opencode','OpenCode'],['qwen','Qwen Code'],['aider','Aider']].filter(([id])=>!setup?.agents.some(a=>a.id===id&&(a.local||id==='ollama')&&a.state==='missing'));
  $('who').replaceChildren(...cast.map(([id,name])=>{const b=button('',()=>{who=id;characters();}),c=el('canvas');if(forWho[id])Office.personPortrait(c,id);else Office.portrait(c,id);b.append(c,el('span','',forWho[id]&&state.look.people?.[id]?.name||name));b.setAttribute('aria-pressed',String(id===who));b.dataset.key='w'+id;return b;}));
  const box=$('person'),out=[],now=person?Office.personOf(who):{color:Office.robotOf(who)[0],hat:Office.robotOf(who)[2]};
  const swatches=(key,label,list)=>{const g=el('div','swatches');g.setAttribute('role','group');g.setAttribute('aria-label',label);for(const c of list){const b=button('',()=>change({[key]:c}));b.style.background=c;b.setAttribute('aria-label',label+' '+c);b.setAttribute('aria-pressed',String(now[key]===c));b.dataset.key=key+c;g.append(b);}
    const own=el('label','own','Any color'),i=el('input');i.type='color';i.value=now[key];i.dataset.key=key+'own';i.onchange=()=>change({[key]:i.value});own.append(i);g.append(own);return [el('h3','',label),g];};
  const drawings=(key,label,list,draw)=>{const g=el('div','looks');g.setAttribute('role','group');g.setAttribute('aria-label',label);for(const [id,name] of list){const b=button('',()=>change({[key]:id})),c=el('canvas');draw(c,id);b.append(c,el('span','',name));b.setAttribute('aria-pressed',String(now[key]===id));b.dataset.key=key+id;g.append(b);}return [el('h3','',label),g];};
  if(person){
    const l=el('label','naming',who==='manager'?'Name on your office':'Name'),i=el('input');i.maxLength=24;i.value=state.look.people?.[who]?.name||'';i.placeholder=who==='manager'?'Your office':cast.find(c=>c[0]===who)[1];i.dataset.key='name'+who;i.onchange=()=>change({name:i.value});l.append(i);out.push(l);
    for(const k of forWho[who])if(colorNames[k])out.push(...swatches(k,...colorNames[k]));else if(k==='item'){const g=el('div','looks words');for(const [id,name] of Office.parts.item){const b=button(name,()=>change({item:id}));b.setAttribute('aria-pressed',String(now.item===id));b.dataset.key='item'+id;g.append(b);}out.push(el('h3','',partNames.item),g);}else out.push(...drawings(k,partNames[k],Office.parts[k],(c,id)=>Office.sample(c,who,{[k]:id})));
  }else out.push(...swatches('color','Color',['#e08a5b','#d9e2e8','#6ea2ff','#b48cf2','#f2ead8','#8d97a3','#e2607e','#69c7a0','#ffd76b','#5fd0d8']),...drawings('hat','Head',Office.agentHats,(c,id)=>Office.robotSample(c,who,{color:state.look.people?.agents?.[who]?.color,hat:id})));
  out.push(button('Back to the original look',()=>change({reset:true}),'plain'));box.replaceChildren(...out);if(at)document.querySelector('[data-key="'+CSS.escape(at)+'"]')?.focus({preventScroll:true});
}
// ---- One part of Settings at a time, kept in the address so other pages can link to it.
const parts=[['general','General'],['projects','Projects'],['agents','Agents'],['roles','Roles and permissions'],['notes','Shared notes'],['tests','Tests and builds'],['tools','Game tools'],['look','Building style'],['labels','Room labels'],['characters','Characters'],['history','Bring in chats'],['about','About and your data']];
const helps={projects:'add-project',agents:'add-agent',roles:'permissions',notes:'studio-vault',tests:'builds',tools:'open-tools',look:'style',labels:'labels',characters:'characters',history:'bring-chats',general:'settings',about:'update'};
for(const [id,to] of Object.entries(helps)){const h=$(id).querySelector('h2'),a=el('a','how','How this works');a.href='/guide#'+to;h.after(a);}
function part(){const said=location.hash.slice(1),want=said==='machines'?'agents':said,now=parts.some(p=>p[0]===want)?want:'general';if(now==='tools')tools();if(now==='about')updates();if(now==='agents'&&api)void seeOthers();for(const [id] of parts)$(id).hidden=id!==now;$('parts').replaceChildren(...parts.map(([id,name])=>{const a=el('a','',name);a.href='#'+id;if(id===now)a.setAttribute('aria-current','true');return a;}));const on=$('parts').querySelector('[aria-current]');$('parts').scrollLeft=on.offsetLeft-$('parts').clientWidth/2+on.offsetWidth/2;document.title=parts.find(p=>p[0]===now)[1]+' · Settings';if(now==='look')look();if(now==='labels')labels();}
addEventListener('hashchange',()=>{part();if(location.hash==='#machines')$('machines').scrollIntoView();else scrollTo(0,0);});
// ---- Newer versions of this app.
let updateTimer=0;
async function updates(look=''){
  clearTimeout(updateTimer);const now=$('u-now'),row=$('u-do');let d;const again=button('Check for updates',()=>{now.textContent='Looking for a newer version.';updates('now');});
  try{d=await api('/api/update'+(look?'?look='+look:''));}catch(e){if(look==='no'){now.textContent='Installing. BlockDevStudio closes and opens again by itself.';row.replaceChildren();return;}now.textContent=e.message;$('u-notes').replaceChildren();row.replaceChildren(again);return;}
  const f=d.found,go=d.fetching&&!d.fetching.error;
  now.textContent=go?d.fetching.percent>=100?'Downloaded. BlockDevStudio closes and opens again by itself.':'Downloading version '+f.version+', '+d.fetching.percent+'%.':d.fetching?.error?d.fetching.error:f.newer?'Version '+f.version+' is ready'+(f.at?', from '+f.at:'')+'. You have '+d.version+'.':f.problem||'You have the newest version, '+d.version+'.';
  $('u-notes').replaceChildren(...(f?.newer&&f.notes?[el('pre','note',f.notes.replace(/^#+\s*/gm,'').replace(/^[*-] /gm,'• '))]:[]));
  row.replaceChildren(...(go?[]:[...(f?.newer?[d.installed?button('Update and restart',async()=>{say('');try{await api('/api/update',{confirm:true});updates('no');}catch(e){say(e.message);}},'go'):el('p','note','This copy was not installed, so it cannot replace itself. Get the newest code with Git, or use the installer.')]:[]),again]));
  if(go)updateTimer=setTimeout(()=>updates('no'),1000);
}
// ---- Programs for making the game.
async function tools(){
  let d;try{d=await api('/api/tools');}catch(e){$('tool-list').replaceChildren(el('p','note',e.message));return;}
  const row=t=>{const r=el('div','set tool'),w=el('div'),more=el('details'),f=el('form'),i=el('input'),b=el('button','',t.path?'Change':'Save');w.append(el('b','',t.name),el('small','',t.path||t.about+' Not found on this computer.'));
    i.required=true;i.placeholder='Paste where the program is';i.setAttribute('aria-label','Where '+t.name+' is');more.append(el('summary','',t.path?'Use a different one':'I have it, tell the app where'),f);f.append(i,b);if(t.chosen)f.append(button('Find it by itself',()=>set(t,'')));f.onsubmit=e=>{e.preventDefault();set(t,i.value.trim());};w.append(more);
    r.append(w);if(t.path)r.append(button('Open',async()=>{say('');try{await api('/api/tools/'+t.id+'/open',{});}catch(e){say(e.message);}}));return r;};
  const set=async(t,path)=>{say('');try{await api('/api/tools/'+t.id+'/choose',{path});await tools();if(t.id==='godot')await general();}catch(e){say(e.message);}};
  $('tool-list').replaceChildren(...d.tools.filter(t=>t.path).map(row),...d.tools.filter(t=>!t.path).map(row));
}
let prefs=null;
async function general(){
  prefs=await api('/api/settings');
  $('s-together').replaceChildren(...Array.from({length:prefs.maxTogether},(_,i)=>new Option(String(i+1),String(i+1))));
  $('s-together').value=String(prefs.together);$('s-next').checked=prefs.next;$('s-start').value=prefs.start;$('s-outside').checked=prefs.outside;$('s-name').value=prefs.me?.name||'';$('s-around').checked=prefs.around;$('s-notify').checked=prefs.notify;$('s-approved').checked=prefs.approved;notices();$('s-notify').disabled=!prefs.desktop;if(!prefs.desktop)$('s-notify-note').textContent='Only the desktop app can send notifications. You are using BlockDevStudio in a browser.';themes();
  $('godot-now').textContent=prefs.godot?'Using '+prefs.godot:prefs.godotFound?'Found on this computer. You only need to fill this in to use a different one.':'Not found yet. Paste where the program is.';
  $('phone-row').hidden=!prefs.desktop;
  if(prefs.desktop)phoneAction('status');
  $('facts').replaceChildren(...[['Version',prefs.version],['Your data is in',prefs.dataDir],['Running as',prefs.desktop?'Desktop app':'Browser version']].flatMap(([a,b])=>[el('dt','',a),el('dd','',b)]));
}
// Which notifications to get.
const NOTICES=[['needs','An agent needs you: a question, a change, a step or a post'],['failed','A task failed'],['finished','A task finished'],['chats','A chat has an answer']];
function notices(){$('s-notices').hidden=!prefs.desktop||!prefs.notify;$('s-notices').querySelector('.kinds').replaceChildren(...NOTICES.map(([id,name])=>{const l=el('label'),i=el('input');i.type='checkbox';i.checked=prefs.notices?.[id]!==false;i.onchange=()=>choose({notices:{[id]:i.checked}});l.append(i,name);return l;}));}
function themes(){$('themes').replaceChildren(...[['system','Match this computer'],['light','Light'],['dark','Dark']].map(([id,name])=>{const b=button(name,async()=>{prefs.theme=id;themes();try{if(window.SetupSample){if(id==='system')delete document.documentElement.dataset.theme;else document.documentElement.dataset.theme=id;}else await setTheme(id);}catch(e){say(e.message);}});b.setAttribute('aria-pressed',String(prefs.theme===id));return b;}));}
addEventListener('themechange',()=>{if(prefs){prefs.theme=document.documentElement.dataset.theme||'system';themes();}});
const choose=async b=>{say('');try{Object.assign(prefs,await api('/api/settings',b));}catch(e){say(e.message);await general();}};
$('s-together').onchange=()=>choose({together:Number($('s-together').value)});$('s-next').onchange=()=>choose({next:$('s-next').checked});$('s-start').onchange=()=>choose({start:$('s-start').value});$('s-outside').onchange=()=>choose({outside:$('s-outside').checked});$('s-around').onchange=()=>choose({around:$('s-around').checked});$('s-name').onchange=()=>{if($('s-name').value.trim())choose({myName:$('s-name').value.trim()});};$('s-approved').onchange=()=>choose({approved:$('s-approved').checked});$('s-notify').onchange=async()=>{await choose({notify:$('s-notify').checked});notices();};$('s-try').onclick=async()=>{say('');try{await api('/api/settings/try-notice',{});}catch(e){say(e.message);}};
$('godot-form').onsubmit=async e=>{e.preventDefault();say('');try{await api('/api/godot',{path:$('godot').value.trim()});$('godot').value='';await general();}catch(x){say(x.message);}};
function sharing(){
  const v=state.vaults.find(v=>v.id===state.hub),a=el('a','btn',v?'Open the studio vault':'Make or choose the studio vault');a.href='/vault'+(v?'#'+v.id:'');$('hub-now').replaceChildren(el('p','',v?v.name+', in '+v.path:'You have no studio vault yet, so agents get no shared notes.'),a);
  $('note-list').replaceChildren(...(v?state.projects:[]).map(p=>{const l=el('label','set'),w=el('div'),i=el('input');i.type='checkbox';i.checked=!!p.notes;i.onchange=async()=>{await go('/api/projects/'+p.id+'/share',{on:i.checked});sharing();};w.append(el('b','',p.name),el('small','',p.notes?'Its notes are in Projects/'+p.notes:'Agents on this project get no shared notes'));l.append(w,i);return l;}));
  $('build-list').replaceChildren(...state.projects.map(p=>{const r=el('div','set'),w=el('div'),a=el('a','btn','Change');w.append(el('b','',p.name),el('small','','Updates collect in '+(p.builds?.branch||'playtest')+' and go to '+(p.builds?.main||'main')+'. '+(p.builds?.need?p.builds.need.length+(p.builds.need.length===1?' check is':' checks are')+' required.':'Every check that runs on '+(p.builds?.main||'main')+' is required.')));a.href='/builds?edit#'+p.id;r.append(w,a);return r;}));
  if(!state.projects.length)$('build-list').replaceChildren(el('p','note','Add a project first.'));
}
$('filter').oninput=hits;
$('by-path').onsubmit=async e=>{e.preventDefault();const p=$('path').value.trim().replace(/^"|"$/g,'');if(p){await addProject(p);if($('notice').hidden)$('path').value='';}};
$('pick').onclick=async()=>{$('pick').disabled=true;const r=await go('/api/projects/pick',{});$('pick').disabled=false;if(r?.path)await addProject(r.path);};
(async()=>{
  if(window.SetupSample){$('sample').hidden=false;$('back').hidden=true;$('sample').textContent=SetupSample.label;api=SetupSample.api;}
  else{let token='';api=async(url,body)=>{
    if(!token)token=(await (await fetch('/api/bootstrap')).json()).token;
    const res=await fetch(url,{method:body?'POST':'GET',headers:{'X-Forge-Token':token,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}),data=await res.json();if(!res.ok)throw Error(data.error||'That did not work.');return data;};}
  part();general().catch(()=>{});
  try{await load();}catch{say('BlockDevStudio is not responding. Check that it is still running.');}
  api('/api/chat-agents').then(a=>{chatAgents=a;designs?.show();}).catch(()=>{});
  designs=Chat.create($('design-chat'),{call:async(url,b)=>{const r=await api(url,b);await load();return r;},preview:k=>Office.designPreview(k),data:()=>({...full,projects:state.projects,vaults:[],agents:chatAgents})});designs.open('designer',Chat.latest(full.chats,'designer'));
  const follow=async()=>{if(full.chats.some(c=>c.role==='designer'&&['running','queued'].includes(c.status)))try{await load();}catch{}setTimeout(follow,1000);};follow();
  find();history_();const again=async()=>{await check();setTimeout(again,document.hidden?20000:5000);};again();
})();
}
