{
const $=id=>document.getElementById(id),el=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
const button=(text,fn,cls)=>{const b=el('button',cls,text);b.type='button';b.onclick=fn;return b;};
let state={projects:[],look:{}},found=null,setup=null,api,was='',waitingFor='';
const say=text=>{$('notice').textContent=text||'';$('notice').hidden=!text;if(text)$('notice').scrollIntoView({block:'nearest'});};
const go=async(...a)=>{say('');try{const r=await api(...a);await load();return r;}catch(e){say(e.message);}};
async function load(){const data=await api('/api/state');state={projects:data.state.projects,look:data.state.look||{},tasks:data.state.tasks};const now=JSON.stringify([state.projects,state.look]);if(now!==was){was=now;projects();look();}}
const baseName=p=>p.split(/[\\/]/).filter(Boolean).pop()||p;
// Draws part of a real building: a project's wing, or the office.
function shot(floors,lookNow,crop){
  const full=document.createElement('canvas'),b=new Office.Building(full);b.update(floors,[],true,lookNow);b.draw(1,0,'');const [x,y,w,h]=crop(b),out=el('canvas'),k=4;out.width=w*k;out.height=h*k;out.getContext('2d').drawImage(full,x*k,y*k,w*k,h*k,0,0,w*k,h*k);out.setAttribute('aria-hidden','true');return out;
}
const wingShot=p=>shot([{id:p.id,name:p.name,queued:2,style:p.style,layout:p.layout}],{},b=>[0,b.heads[0].y+10,132,116]);
const layouts=[['work-top','Work upstairs'],['files-top','Files upstairs'],['work-top-flip','Work upstairs, mirrored'],['files-top-flip','Files upstairs, mirrored']];
function picker(label,options,value,fn){const l=el('label','',label),s=el('select');for(const [v,t] of options)s.append(new Option(t,v));s.value=value;s.onchange=()=>fn(s.value);l.append(s);return l;}
function projects(){
  const at=document.activeElement?.dataset?.key;
  $('mine').replaceChildren(...state.projects.map((p,i)=>{
    const card=el('article','project'),box=el('div','in'),name=el('input'),pair=el('div','pair'),tools=el('div','tools'),change=b=>go('/api/projects/'+p.id+'/update',b);
    name.value=p.name;name.maxLength=120;name.dataset.key='n'+p.id;name.setAttribute('aria-label','Project name');name.onchange=()=>name.value.trim()?change({name:name.value}):name.value=p.name;
    pair.append(picker('Room style',Office.styles.map(s=>[s.id,s.name]),p.style||'classic',style=>change({style})),picker('Layout',layouts,p.layout||'work-top',layout=>change({layout})));
    pair.querySelectorAll('select').forEach((s,k)=>s.dataset.key=k+p.id);
    const up=button('Move earlier',()=>go('/api/projects/'+p.id+'/move',{by:-1})),down=button('Move later',()=>go('/api/projects/'+p.id+'/move',{by:1}));up.disabled=!i;down.disabled=i===state.projects.length-1;
    tools.append(up,down,button('Remove',()=>{if(confirm('Remove '+p.name+' from BlockDevStudio? Its folder and files stay where they are.'))go('/api/projects/'+p.id+'/remove',{}).then(find);}));
    box.append(name,el('small','',p.path),pair,tools);card.append(wingShot(p),box);return card;}));
  if(!state.projects.length)$('mine').append(el('p','note','No projects yet. Add your first one below and it gets its own wing.'));
  if(at)document.querySelector('[data-key="'+CSS.escape(at)+'"]')?.focus();
}
async function addProject(path,name){if(await go('/api/projects',{name:name||baseName(path),path}))await find();}
function hits(){
  if(!found)return;const q=$('filter').value.trim().toLowerCase(),match=p=>!q||(p.name+' '+p.path+' '+(p.remote||'')).toLowerCase().includes(q),ago=t=>t?'last used '+new Date(t).toLocaleDateString([],{month:'short',day:'numeric',year:'numeric'}):'';
  const row=p=>{const r=el('div','hit'),words=el('div');words.append(el('b','',p.name),el('small','',[p.remote,ago(p.used)].filter(Boolean).join(' · ')),el('small','',p.path));r.append(words,button('Add',()=>addProject(p.path,p.name)));return r;};
  const list=found.filter(p=>match(p)||p.copies.some(match));
  $('found').replaceChildren(...list.slice(0,40).map(p=>{const r=row(p);if(p.copies.length){const d=el('details');d.append(el('summary','',p.copies.length+(p.copies.length===1?' older copy':' older copies')));d.ontoggle=()=>{if(d.open&&d.children.length===1)d.append(...p.copies.map(row));};r.append(d);}return r;}));
  if(!list.length)$('found').append(el('p','note',q?'Nothing matches.':'No other Git projects found. Choose a folder or paste its path.'));
}
async function find(){try{found=await api('/api/projects/find');hits();}catch{$('found').replaceChildren(el('p','note','Could not look for projects. Paste the folder path instead.'));}}
const says={ready:'Connected',signin:'Needs sign-in',missing:'Not installed',other:'Not using your subscription',found:'Installed',empty:'Running, no models yet'};
const why={
  signin:()=>'A terminal opens with the official sign-in. Finish it there and this card updates by itself.',
  missing:a=>a.id==='ollama'?'Install Ollama and start it to use free models on your own PC.':'A terminal opens and runs the official installer. This card updates when it is done.',
  other:a=>a.id==='codex'?'Codex is signed in with an API key, which is billed per use. Sign in with ChatGPT to use your plan.':'Claude is set up with a key or another provider. BlockDevStudio only runs it on your subscription.',
  found:()=>'BlockDevStudio cannot give it tasks yet.',empty:()=>'Download a model in Ollama, for example with: ollama pull qwen3',ready:a=>a.id==='ollama'?a.models.length+(a.models.length===1?' model':' models')+' on this PC. It answers from what you paste.':'Uses your own subscription, read-only.'};
function agents(){
  const list=setup.agents,rank=a=>a.runs?0:1;
  $('agent-list').replaceChildren(...[...list].sort((a,b)=>rank(a)-rank(b)).map(a=>{
    const card=el('article','agent '+(a.state==='ready'?'ready':['found','missing'].includes(a.state)&&!a.runs?'':'todo')),face=el('canvas'),row=el('div','do');Office.portrait(face,a.id,{off:a.state==='missing'});face.setAttribute('aria-hidden','true');
    const text=a.state==='missing'&&(!a.canInstall||!setup.terminal)&&a.id!=='ollama'?a.runs?'Follow the official instructions to install it.':'BlockDevStudio cannot give it tasks yet.':why[a.state](a);
    const step=(label,what)=>button(label,async()=>{say('');try{await api('/api/agents/'+a.id+'/'+what,{confirm:true});waitingFor=a.id;agents();}catch(e){say(e.message);}},'go');
    if(setup.terminal&&a.state==='missing'&&a.canInstall)row.append(step('Install','install'));
    if(setup.terminal&&['signin','other'].includes(a.state)&&a.runs)row.append(step('Sign in','signin'));
    if(a.state!=='ready'&&a.docs){const l=el('a','','Official instructions');l.href=a.docs;l.target='_blank';l.rel='noopener noreferrer';row.append(l);}
    card.append(face,el('b','',a.name),el('span','st',waitingFor===a.id&&a.state!=='ready'?'Waiting for the terminal':says[a.state]),el('p','',text));if(row.children.length)card.append(row);return card;}));
}
let seen='';
async function check(){try{const next=await api('/api/setup');setup=next;const now=JSON.stringify(next);if(now!==seen){seen=now;agents();}$('pick').hidden=!next.desktop;}catch{}}
function look(){
  const now=state.look,floors=(state.projects.length?state.projects:[{id:'x',name:'Your project'}]).map(p=>({id:p.id,name:p.name,queued:2,style:p.style,layout:p.layout}));
  const canvas=$('preview'),b=new Office.Building(canvas);b.update(floors,[],true,now);b.draw(1,0,'');
  const choice=(title,key,list,value,draw)=>{const box=el('div','choices');box.setAttribute('role','group');box.setAttribute('aria-label',title);for(const o of list){const x=button('',()=>go('/api/look',{[key]:o.id}));x.append(draw(o.id),el('span','',o.name));x.setAttribute('aria-pressed',String(value===o.id));x.dataset.key=key+o.id;box.append(x);}return [el('h3','',title),box];};
  const at=document.activeElement?.dataset?.key,office=id=>shot([{id:'x',name:''}],{...now,office:id},m=>{const o=m.find('office');return [o.x+68,o.y+11,62,47];}),sky=id=>shot([{id:'x',name:''}],{sky:id},()=>[302,0,62,47]);
  $('options').replaceChildren(...choice('Outside','sky',Office.skies,now.sky||'night',sky),...choice('Your office','office',Office.styles,now.office||'classic',office));if(at)document.querySelector('[data-key="'+CSS.escape(at)+'"]')?.focus();
}
$('filter').oninput=hits;
$('by-path').onsubmit=async e=>{e.preventDefault();const p=$('path').value.trim().replace(/^"|"$/g,'');if(p){await addProject(p);if($('notice').hidden)$('path').value='';}};
$('pick').onclick=async()=>{$('pick').disabled=true;const r=await go('/api/projects/pick',{});$('pick').disabled=false;if(r?.path)await addProject(r.path);};
(async()=>{
  if(window.SetupSample){$('sample').hidden=false;$('back').hidden=true;$('sample').textContent=SetupSample.label;api=SetupSample.api;}
  else{let token='';api=async(url,body)=>{
    if(!token)token=(await (await fetch('/api/bootstrap')).json()).token;
    const res=await fetch(url,{method:body?'POST':'GET',headers:{'X-Forge-Token':token,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}),data=await res.json();if(!res.ok)throw Error(data.error||'That did not work.');return data;};}
  try{await load();}catch{say('BlockDevStudio is not responding. Check that it is still running.');}
  find();const again=async()=>{await check();setTimeout(again,document.hidden?20000:5000);};again();if(location.hash)document.querySelector(location.hash)?.scrollIntoView();
})();
}
