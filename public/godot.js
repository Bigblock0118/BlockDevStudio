{
const $=id=>document.getElementById(id),el=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
const button=(text,fn,cls)=>{const b=el('button',cls,text);b.type='button';b.onclick=fn;return b;},count=(n,w)=>n+' '+w+(n===1?'':'s'),say=t=>{$('notice').textContent=t||'';$('notice').hidden=!t;};
const saved=k=>{try{return localStorage.getItem(k)||'';}catch{return '';}},store=(k,v)=>{try{localStorage.setItem(k,v);}catch{}};
let token='',projects=[],project=null,setup=null,run=null,agents=[],turn=0,last=0,shown='',timer=0;const picked=new Set(),sent=new Map();
const api=async(url,b)=>{if(!token)token=(await (await fetch('/api/bootstrap')).json()).token;const res=await fetch(url,{method:b?'POST':'GET',headers:{'X-Forge-Token':token,...(b?{'Content-Type':'application/json'}:{})},body:b?JSON.stringify(b):undefined}),d=await res.json();if(!res.ok)throw Error(d.error||'That did not work.');return d;};
const base=()=>'/api/projects/'+project.id+'/godot',live=()=>run?.state==='running',time=s=>s<60?s+' s':Math.floor(s/60)+' min '+s%60+' s';
const words={running:'Running',passed:'All passed',failed:'Failed',done:'Done',stopped:'Stopped'};
function tabs(){$('projects').replaceChildren(...projects.map(p=>{const b=button(p.name,()=>pick(p));b.setAttribute('aria-pressed',String(p===project));return b;}));}
// ---- Starting something.
async function begin(what,more={}){
  say('');try{
    let r=await api(base()+'/run',{what,...more,confirm:true});
    if(r.gap){if(!confirm(project.name+' was last saved with Godot '+r.gap.project+', and yours is '+r.gap.program+'. Running it can change its files. Go on?'))return;r=await api(base()+'/run',{what,...more,confirm:true,agreed:true});}
    fresh();take(r.run);poll();if(matchMedia('(max-width:900px)').matches)$('run').scrollIntoView({behavior:'smooth'});
  }catch(e){say(e.message);}
}
function options(){
  const g=setup.game,f=setup.facts;$('version').textContent=[f.branch&&'On '+f.branch,f.commit&&'version '+f.commit,f.unsaved&&count(f.unsaved,'unsaved change')].filter(Boolean).join(', ')+(f.branch?'.':'');
  $('no-tests').hidden=g.tests.length>0;$('run-tests').parentNode.hidden=!g.tests.length;
  $('test-list').replaceChildren(...g.tests.map(t=>{const li=el('li'),l=el('label'),i=el('input');i.type='checkbox';i.value=t.id;i.checked=!setup.skip.includes(t.id);i.onchange=async()=>{setup.skip=g.tests.filter(t=>!$('test-list').querySelector('[value="'+CSS.escape(t.id)+'"]').checked).map(t=>t.id);locks();try{await api(base()+'/skip',{skip:setup.skip});}catch(e){say(e.message);}};l.append(i,el('span','',t.id.split('/').at(-1)));if(t.parts>1)l.append(el('small','',count(t.parts,'part')));li.append(l);return li;}));
  $('groups').hidden=!g.tests[0]?.groups.length;picked.clear();groups();
  $('no-exports').hidden=g.presets.length>0;$('debug-row').hidden=!g.presets.length;$('templates').hidden=setup.templates!==false;
  $('export-list').replaceChildren(...g.presets.map(p=>button('Export '+p.name,()=>begin('export',{preset:p.name,debug:$('debug').checked}))));locks();
}
function groups(){
  const all=setup.game.tests[0]?.groups||[],want=$('g-find').value.trim().toLowerCase().split(/\s+/).filter(Boolean),hits=all.filter(g=>picked.has(g)||want.every(w=>g.toLowerCase().includes(w))).sort((a,b)=>picked.has(b)-picked.has(a)),few=hits.slice(0,Math.max(60,picked.size));
  $('g-list').replaceChildren(...few.map(g=>{const l=el('label'),i=el('input');i.type='checkbox';i.checked=picked.has(g);i.onchange=()=>{if(i.checked)picked.add(g);else picked.delete(g);locks();};l.append(i,g);return l;}));$('g-more').textContent=hits.length>few.length?'And '+(hits.length-few.length)+' more. Type to narrow it down.':'';
}
function locks(){
  const no=live()||!setup?.ready;for(const b of [$('play'),...$('export-list').children])b.disabled=no;$('run-tests').disabled=no||!setup?.game?.tests.some(t=>!setup.skip.includes(t.id));$('run-groups').disabled=no||!picked.size;$('run-groups').textContent=picked.size?'Run '+count(picked.size,'group'):'Run these groups';
}
$('play').onclick=()=>begin('play');$('run-tests').onclick=()=>begin('test',{tests:setup.game.tests.map(t=>t.id).filter(t=>!setup.skip.includes(t))});$('run-groups').onclick=()=>begin('test',{tests:[setup.game.tests[0].id],groups:[...picked]});$('g-find').oninput=groups;
$('stop').onclick=async()=>{$('stop').disabled=true;try{await api(base()+'/stop',{});}catch(e){say(e.message);}};
// ---- What is running, and what it said.
function fresh(){last=0;shown='';sent.clear();$('console').replaceChildren();}
function show(row){const q=$('filter').value.trim().toLowerCase();row.hidden=!!q&&!row.textContent.toLowerCase().includes(q);}
function take(r){
  if(r&&run&&r.id!==run.id)fresh();run=r;$('nothing').hidden=!!r;for(const id of ['run','console-box'])$(id).hidden=!r;if(!r){$('problems').hidden=true;return locks();}
  const box=$('console'),low=box.scrollHeight-box.scrollTop-box.clientHeight<40,add=document.createDocumentFragment();for(const l of r.lines)if(l.n>last){const d=el('div',l.kind||'',l.text);show(d);add.append(d);}last=Math.max(last,r.last);box.append(add);while(box.children.length>4000)box.firstChild.remove();if(low)box.scrollTop=box.scrollHeight;
  const sec=Math.max(0,Math.round(((r.finishedAt?Date.parse(r.finishedAt):Date.now())-Date.parse(r.startedAt))/1000));
  $('r-about').textContent=[r.now&&r.now+(r.what==='test'&&r.total>1&&r.steps.length<r.total?', '+(r.steps.length+1)+' of '+r.total:''),time(sec),r.facts.branch&&'on '+r.facts.branch+', version '+r.facts.commit+(r.facts.unsaved?' with '+count(r.facts.unsaved,'unsaved change'):'')].filter(Boolean).join(' · ');
  const key=JSON.stringify([r.id,r.state,r.steps,r.errors,r.made,[...sent],agents.length]);if(key===shown)return;shown=key;
  $('r-name').textContent=r.label;const st=$('r-state');st.className='st '+r.state;st.textContent=words[r.state];$('stop').hidden=!live();$('stop').disabled=false;
  $('steps').replaceChildren(...r.steps.filter(s=>s.why||s.fails?.length||r.what==='test').map(step));
  const failed=r.steps.filter(s=>s.state==='failed'&&s.test),big=setup.game.tests.filter(t=>t.groups.length).map(t=>t.id),split=failed.filter(s=>big.includes(s.test)),names=[...new Set(split.flatMap(s=>s.fails.length?s.fails.map(f=>f.group):['']))],again=failed.length?{tests:[...new Set(failed.map(s=>s.test))],...(names.length&&names.every(Boolean)&&new Set(split.map(s=>s.test)).size===1?{groups:names}:{})}:null,tools=[];
  if(!live()){
    if(again)tools.push(button('Run what failed again',()=>begin('test',again)));
    if(r.made){$('steps').append(el('li','',r.made.file+', '+Math.max(1,Math.round(r.made.size/1e6))+' MB, saved in '+r.made.folder));if(setup.canShow)tools.push(button('Show in folder',()=>api(base()+'/show',{}).catch(e=>say(e.message)),'go'));}
  }
  $('r-do').replaceChildren(...tools);$('r-do').hidden=!tools.length;problems();locks();
}
function step(s){
  const li=el('li'),h=el('div','top');h.append(el('b','',s.name),el('span',s.state,(words[s.state]||'')+(s.seconds?', '+time(s.seconds):'')));li.append(h);if(s.why)li.append(el('p','',s.why));
  if(s.fails?.length){const u=el('ul');for(const f of s.fails.slice(0,30)){const x=el('li','',f.text);if(f.group)x.append(' ',el('small','',f.group));u.append(x);}if(s.fails.length>30)u.append(el('li','','And '+(s.fails.length-30)+' more.'));li.append(u);}return li;
}
// ---- Problems, and handing one to an agent.
const agent=()=>agents.find(a=>a.id===$('who').value),spot=e=>e.file.replace('res://','')+', line '+e.line+(e.in?', in '+e.in:'');
async function hand(id,edit,b){
  const a=agent();if(!a)return;b.disabled=true;say('');let task=null;
  try{const words=await api(base()+'/brief',{run:run.id,error:id,edit});task=await api('/api/tasks',{...words,provider:a.provider,model:a.model,projectId:project.id,edit});await api('/api/tasks/'+task.id+'/run',{confirm:true});sent.set(id,{task:task.id,text:a.name+(edit?' is working on a fix. ':' is looking into it. ')});}
  catch(e){b.disabled=false;say(task?'The task is saved, but it did not start: '+e.message:e.message);if(task)sent.set(id,{task:task.id,text:'Saved as a task. '});}
  take({...run,lines:[]});
}
function actions(id){
  const d=el('div','do'),s=sent.get(id),a=agent();if(s){const p=el('p','sent',s.text),l=el('a','','See the task');l.href='/#'+s.task;p.append(l);return p;}
  if(a?.edit)d.append(button(id?'Fix this error':'Fix all of this',e=>hand(id,true,e.currentTarget),id?'':'go'));if(a)d.append(button('Only find the cause',e=>hand(id,false,e.currentTarget)));
  if(id)d.append(button('Copy',async e=>{const b=e.currentTarget;try{await navigator.clipboard.writeText((await api(base()+'/brief',{run:run.id,error:id,edit:false})).prompt.split('\n\n').slice(1).join('\n\n'));b.textContent='Copied';}catch(x){say(x.message);}}));return d;
}
function card(e,plain){
  const c=el('div','problem-card');c.append(el('b','',e.message));const p=el('p');if(e.at)p.append(el('code','',spot(e.at)));if(e.count>1)p.append((e.at?' · ':'')+'came up '+e.count+' times');if(p.childNodes.length)c.append(p);
  if(e.stack.length>1){const d=el('details'),x=el('div');x.append(...e.stack.map(s=>el('code','',spot(s))));d.append(el('summary','','How it got there'),x);c.append(d);}if(!plain)c.append(actions(e.id));return c;
}
function problems(){
  const bad=run.errors.filter(e=>e.kind!=='warning').sort((a,b)=>(b.kind==='script')-(a.kind==='script')||a.id-b.id),warn=run.errors.filter(e=>e.kind==='warning'),fails=run.steps.reduce((n,s)=>n+(s.fails?.length||0),0),open=new Set([...$('p-list').querySelectorAll('details[open]')].map(d=>d.parentNode.dataset.id));
  $('problems').hidden=!bad.length&&!warn.length&&!fails;$('p-name').textContent=bad.length?count(bad.length,'error'):fails?count(fails,'failed check'):'No errors';$('who-row').hidden=!agents.length||!(bad.length||fails);
  $('p-note').textContent=!(bad.length||fails)?'':!agents.length?'Connect an agent in Settings to have these fixed.':(run.facts.commit?'The agent works in a separate copy of your last saved version, and you look at the change before it is added.'+(run.facts.unsaved?' Your unsaved changes are not in that copy, so save them in Git first if the problem is in them.':''):'This project is not in Git yet, so agents cannot work on it.');
  const list=bad.map(e=>{const c=card(e);c.dataset.id=e.id;const d=c.querySelector('details');if(d&&open.has(String(e.id)))d.open=true;return c;});if(!live()&&(fails||bad.length>1)&&agents.length){const c=el('div','problem-card');c.append(actions(0));list.unshift(c);}$('p-list').replaceChildren(...list);
  $('warnings').hidden=!warn.length;$('warnings').querySelector('summary').textContent=count(warn.length,'warning');$('warnings').querySelector('div').replaceChildren(...warn.map(e=>card(e,true)));
}
$('who').onchange=()=>{store('fixer',$('who').value);shown='';take({...run,lines:[]});};$('filter').oninput=()=>{for(const d of $('console').children)show(d);};
async function poll(){
  clearTimeout(timer);const mine=turn;let wait=4000;try{const r=(await api(base()+'/run?after='+last)).run;if(mine!==turn)return;const was=live();take(r);if(was&&!live()){const s=await api(base());if(mine!==turn)return;setup={...setup,facts:s.facts};}if(live())wait=700;}catch(e){if(mine!==turn)return;say(e.message==='Failed to fetch'?'BlockDevStudio is not responding. Check that it is still running.':e.message);}
  timer=setTimeout(poll,wait);
}
async function pick(p){
  project=p;run=setup=null;const mine=++turn;clearTimeout(timer);fresh();say('');history.replaceState(null,'','#'+p.id);tabs();$('work').hidden=true;$('status').hidden=false;$('status').textContent='Looking through the project.';
  try{const s=await api(base());if(mine!==turn)return;setup=s;}catch(e){if(mine===turn)$('status').textContent=e.message;return;}
  if(!setup.game){$('status').textContent=p.name+' is not a Godot project: there is no project.godot in its folder.';return;}
  $('status').replaceChildren();$('status').hidden=setup.ready;if(!setup.ready){const a=el('a','','Open Game tools');a.href='/settings#tools';$('status').append('Godot was not found on this computer. Say where it is first. ',a);}
  $('g-find').value='';$('work').hidden=false;const mayFix=agents.filter(a=>!a.keepOut.includes(p.id)),want=saved('fixer');$('who').replaceChildren(...mayFix.map(a=>new Option(a.name,a.id)));if(mayFix.some(a=>a.id===want))$('who').value=want;options();take(null);await poll();
}
(async()=>{
  try{projects=(await api('/api/state')).state.projects;}catch{say('BlockDevStudio is not responding. Check that it is still running.');return;}
  if(!projects.length){$('status').textContent='Add a project in Settings first.';return;}
  agents=(await api('/api/task-agents').catch(()=>[])).filter(a=>a.provider!=='ollama').map(a=>({...a,id:a.provider})).sort((a,b)=>b.edit-a.edit);
  addEventListener('hashchange',()=>{const p=projects.find(p=>p.id===location.hash.slice(1));if(p&&p!==project)void pick(p);});
  await pick(projects.find(p=>p.id===location.hash.slice(1))||projects[0]);
})();
}
