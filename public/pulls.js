{
const $=id=>document.getElementById(id),el=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
const button=(text,fn,cls)=>{const b=el('button',cls,text);b.type='button';b.onclick=fn;return b;},say=t=>{$('notice').textContent=t||'';$('notice').hidden=!t;if(t)$('notice').scrollIntoView({block:'nearest'});};
const gh=(text,url,cls)=>{const a=el('a',cls,text);if(/^https:\/\/github\.com\//.test(url||''))a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a;};
let token='',projects=[],project=null,data=null,turn=0,shown='',busy=false;const opened=new Set();
const api=async(url,b)=>{if(!token)token=(await (await fetch('/api/bootstrap')).json()).token;const res=await fetch(url,{method:b?'POST':'GET',headers:{'X-Forge-Token':token,...(b?{'Content-Type':'application/json'}:{})},body:b?JSON.stringify(b):undefined});if(res.status===403)token='';const d=await res.json();if(!res.ok)throw Error(d.error||'That did not work.');return d;};
const base=()=>'/api/projects/'+project.id+'/pulls',keeper=()=>data.agents.find(a=>a.id===data.agent),saved=k=>{try{return localStorage.getItem(k)||'';}catch{return '';}};
const words={ready:['Ready to merge','good'],unchecked:['Ready, without checks','good'],conflicts:['Conflicts','bad'],failed:['Checks failed','bad'],running:['Checks are running','busy'],unknown:['GitHub is checking','busy'],draft:['Draft',''],held:['On hold',''],blocked:['Not allowed yet','']};
function tabs(){$('projects').replaceChildren(...projects.map(p=>{const b=button(p.name,()=>pick(p));b.setAttribute('aria-pressed',String(p===project));return b;}));}
// ---- What the agent does by itself, in one or two sentences.
function says(){
  const a=keeper(),n=a.name;if(a.bar)return a.bar;
  const fix={never:'It does not repair them.',ask:'It repairs conflicts and failed checks in a copy, and asks you before a repair goes to GitHub.',auto:'It repairs conflicts and failed checks, and sends the repair to the pull request.'}[a.repair];
  const merge={never:'It does not merge.',ask:'It looks over each one that is ready, and asks you before it is merged.',auto:'It looks over each one that is ready, and merges it when it is good.'}[a.merge];
  return (data.watch?'Every five minutes, while this app is open, '+n+' looks for work here. ':'Switched on, '+n+' would look for work here every five minutes while this app is open. ')+fix+' '+merge+' This uses your '+n+' plan.';
}
function top(){
  $('keeper').hidden=false;$('k-agent').replaceChildren(...data.agents.map(a=>new Option(a.name,a.id)));$('k-agent').value=data.agent;$('k-watch').checked=data.watch;$('k-release').checked=data.release;$('k-release').closest('label').hidden=keeper().merge!=='auto';
  $('k-says').textContent=says();$('k-problem').textContent=data.problem;$('k-problem').hidden=!data.problem;
}
function card(x){
  const [state,look]=x.task&&!x.task.ask&&x.task.status!=='review'?[x.task.status==='waiting'?'Has a question for you':x.task.status==='queued'?'Waits for its turn':x.task.do==='repair'?'Being repaired':'Being looked over','busy']:x.failed?['On hold','bad']:words[x.state]||[x.state,''],c=el('article','pull '+look),head=el('div','b-head'),h=el('h2'),who=keeper().name;
  h.append(gh('#'+x.number+' '+x.title,x.url));head.append(h,el('span','st',state));c.append(head,el('p','where',x.by+' · '+x.branch+' into '+x.base+' · '+x.files+(x.files===1?' file':' files')),el('p','',x.why));
  if(x.release)c.append(el('p','mark warn','Merging this raises the version'+(x.release.from?' from '+x.release.from:'')+' to '+x.release.to+', which can publish a release.'));
  if(x.hold&&!x.release&&keeper().merge==='auto')c.append(el('p','note','This one waits for you. '+x.hold));
  if(x.looked){const p=el('p','mark'+(x.looked.verdict==='fix'?' problem':''),x.looked.verdict==='good'?'Looked over, and it is good. ':x.looked.verdict==='fix'?'Looked over, and it needs work. ':'Looked over, without a clear answer. ');if(x.looked.task){const a=el('a','','Read what it found');a.href='/#'+x.looked.task;p.append(a);}c.append(p);}
  else if(x.next==='none'&&x.because&&x.because!==x.why&&!x.task)c.append(el('p','note',x.because));
  if(x.checks.length){const d=el('details'),u=el('ul');d.append(el('summary','',x.checks.length+(x.checks.length===1?' check':' checks')));for(const k of x.checks){const li=el('li',k.state);li.append(k.name,el('span','',{passed:'Passed',failed:'Failed',running:'Running',skipped:'Skipped',stopped:'Stopped'}[k.state]));u.append(li);}d.append(u);d.open=opened.has(x.number);d.ontoggle=()=>opened[d.open?'add':'delete'](x.number);c.append(d);}
  const row=el('div','do'),go=(what,ask,body={})=>act(row,'/'+x.number+'/'+what,ask,body);
  if(x.task){const a=el('a','go',x.task.ask?x.task.do==='repair'?'Look at the repair':'Decide on the merge':x.task.status==='review'?'Look at the repair':x.task.status==='waiting'?'Answer it':'See its work');a.href=x.task.status==='waiting'?'/live#'+x.task.id:'/#'+x.task.id;row.append(a);}
  if(!keeper().bar){
    if(x.can.repair&&keeper().repair!=='never')row.append(button('Let '+who+' repair it',()=>go('repair','Let '+who+' repair this in a copy? It uses your '+who+' plan.'+(keeper().repair==='auto'?' The repair then goes to GitHub by itself.':' You see the repair before it goes to GitHub.')),'go'));
    if(x.can.look&&keeper().merge!=='never')row.append(button('Let '+who+' look it over',()=>go('look','Let '+who+' look this over? It uses your '+who+' plan.'+(keeper().merge==='auto'&&!x.hold?' If it is good, it is merged by itself.':' If it is good, you are asked before it is merged.'))));
  }
  if(x.can.merge&&!x.task?.ask)row.append(button('Merge it',()=>go('merge','Merge pull request '+x.number+' into '+x.base+' with your GitHub sign-in? It then counts for everyone.'+(x.release?' This raises the version to '+x.release.to+', which can publish a release.':'')+(x.state==='unchecked'?' No checks ran on it.':''),{head:x.head})));
  row.append(button(x.skip?'Let agents work on it again':'Keep agents away from it',()=>act(row,'/set','',{leave:x.number,on:!x.skip}),'plain'));c.append(row);return c;
}
async function act(row,to,ask,body){if(ask&&!confirm(ask))return;say('');busy=true;for(const b of row.querySelectorAll('button'))b.disabled=true;try{await api(base()+to,{confirm:true,...body});}catch(e){say(e.message);}busy=false;shown='';await load(to.endsWith('/merge'));}
function draw(){
  const now=JSON.stringify(data,(k,v)=>k==='at'?undefined:v);if(now===shown||busy)return;shown=now;const at=document.activeElement?.closest?.('#list')&&document.activeElement.textContent,was=scrollY;top();
  $('status').textContent=data.failed||(data.list.length?data.list.length+(data.list.length===1?' open pull request':' open pull requests')+(data.more?', and '+data.more+' more that are not shown':'')+' in '+data.repo+'.':'No open pull requests in '+data.repo+'.');
  $('list').replaceChildren(...data.list.map(card));scrollTo(0,was);if(at)[...$('list').querySelectorAll('button,a,summary')].find(b=>b.textContent===at)?.focus({preventScroll:true});
}
async function load(again=false){const mine=++turn,p=project;try{const d=await api(base()+(again?'?again':''));if(mine===turn&&p===project){data=d;draw();}}catch(e){if(mine===turn){say(e.message);$('status').textContent='';}}}
async function pick(p){project=p;data=null;shown='';say('');history.replaceState(null,'','#'+p.id);tabs();$('keeper').hidden=true;$('list').replaceChildren();$('status').textContent='Checking GitHub.';await load();}
async function set(b,ask){if(ask&&!confirm(ask)){top();return;}say('');try{data={...data,...await api(base()+'/set',{confirm:true,...b})};shown='';}catch(e){say(e.message);shown='';}await load();}
$('k-agent').onchange=e=>set({agent:e.target.value});
$('k-watch').onchange=e=>{const a=keeper(),on=e.target.checked;set({watch:on},on?'Let '+a.name+' start work on the pull requests of '+project.name+' by itself? It uses your '+a.name+' plan.'+(a.merge==='auto'?' It merges into the main version without asking you.':'')+(a.repair==='auto'?' It changes the branches of pull requests without asking you.':''):'');};
$('k-release').onchange=e=>set({release:e.target.checked},e.target.checked?'Let '+keeper().name+' also merge pull requests that raise the version number? For a project such as BlockDevStudio, that publishes a new version to everyone who uses it.':'');
$('again').onclick=async()=>{$('again').disabled=true;if(project)await load(true);$('again').disabled=false;};
async function start(){
  try{projects=(await api('/api/state')).state.projects;}catch(e){say(e.message);return;}
  if(!projects.length){$('status').textContent='Add a project first, in Settings.';$('again').hidden=true;return;}
  const want=location.hash.slice(1)||saved('project');await pick(projects.find(p=>p.id===want)||projects[0]);
}
addEventListener('hashchange',()=>{const p=projects.find(p=>p.id===location.hash.slice(1));if(p&&p!==project)void pick(p);});addEventListener('panelshow',()=>{if(project)void load();});
setInterval(()=>{if(project&&data&&!document.hidden&&!busy)void load();},8000);void start();
}
