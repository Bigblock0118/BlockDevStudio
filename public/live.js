{
const $=id=>document.getElementById(id),el=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
const names={claude:'Claude',codex:'Codex',gemini:'Gemini',copilot:'Copilot',ollama:'Ollama',cursor:'Cursor',grok:'Grok'};
const verbs={read:'Reading',run:'Running',write:'Writing',think:'Thinking'},RECENT=10*60e3,NO_PROJECT='none';
const rooms=new Map();let model={projects:[],tasks:[]},selected='',group='provider',days=1,failure='';
const total=t=>(t.usage?.input||0)+(t.usage?.output||0);
const short=n=>n>=1e6?(n/1e6).toFixed(1)+'M':n>=1e3?Math.round(n/1e3)+'k':String(n);
const clock=ms=>{const s=Math.max(0,Math.floor(ms/1000));return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');};
// Tasks as people: running and waiting ones, plus those that ended a moment ago.
function people(tasks){
  return tasks.filter(t=>['running','cancelling','waiting'].includes(t.status)||t.finishedAt&&Date.now()-Date.parse(t.finishedAt)<RECENT).map(t=>({
    id:t.id,task:t,provider:t.provider,name:names[t.provider]||t.provider,kind:t.activity?.kind||'think',
    status:t.status==='waiting'?'waiting':t.status==='failed'?'failed':['running','cancelling'].includes(t.status)?'running':'done'}));
}
function doing(p){
  if(p.status==='waiting')return p.task.activity?.detail||'Needs your answer';
  if(p.status==='failed')return 'Stopped with an error';
  if(p.status==='done')return p.task.status==='completed'?'Finished':'Stopped';
  const d=p.task.activity?.detail;return verbs[p.kind]+(d?' '+d:'');
}
function select(id){selected=selected===id?'':id;for(const b of document.querySelectorAll('[data-agent]'))b.classList.toggle('on',b.dataset.agent===selected);}
function room(id,index){
  let r=rooms.get(id);if(r)return r;
  const card=el('article'),bar=el('div','bar'),title=el('h2'),count=el('span'),stage=el('div','stage'),canvas=el('canvas'),list=el('ul');
  canvas.setAttribute('role','img');bar.append(title,count);stage.append(canvas);card.append(bar,stage,list);$('rooms').append(card);
  r={card,title,count,stage,canvas,list,tags:new Map(),view:new Office.Room(canvas,index)};rooms.set(id,r);return r;
}
function render(){
  const projects=[...model.projects];if(model.tasks.some(t=>!t.projectId))projects.push({id:NO_PROJECT,name:'Local chat'});
  for(const [id,r] of rooms)if(!projects.some(p=>p.id===id)){r.card.remove();rooms.delete(id);}
  const everyone=people(model.tasks);
  projects.forEach((project,i)=>{
    const r=room(project.id,i),mine=t=>(t.projectId||NO_PROJECT)===project.id,here=everyone.filter(p=>mine(p.task)),queue=model.tasks.filter(t=>mine(t)&&t.status==='queued');
    r.title.textContent=project.name;r.count.textContent=here.filter(p=>p.status==='running').length+' working · '+queue.length+' queued';
    r.canvas.setAttribute('aria-label',project.name+' room: '+(here.map(p=>p.name+', '+doing(p)).join('; ')||'empty'));
    r.view.update(here,queue.length);
    for(const [id,tag] of r.tags)if(!here.some(p=>p.id===id)){tag.remove();r.tags.delete(id);}
    for(const p of here)if(!r.tags.has(p.id)){const tag=el('button','tag'+(p.id===selected?' on':''),p.name);tag.dataset.agent=p.id;tag.onclick=()=>select(p.id);r.tags.set(p.id,tag);r.stage.append(tag);}
    const focus=r.list.contains(document.activeElement)?document.activeElement.dataset.agent:null;
    r.list.replaceChildren(...here.map(p=>{
      const li=el('li'),b=el('button',p.id===selected?'on':''),face=el('canvas'),time=el('span','time');b.dataset.agent=p.id;b.onclick=()=>select(p.id);Office.portrait(face,p.provider);face.setAttribute('aria-hidden','true');
      time.dataset.start=p.task.startedAt||'';time.dataset.end=p.task.finishedAt||'';
      b.append(face,el('b','',p.name+': '+p.task.title),time,el('small','',doing(p)+(total(p.task)?' · '+short(total(p.task))+' tokens':'')),el('span','state '+p.status,{running:'Working',waiting:'Needs you',failed:'Failed',done:'Done'}[p.status]));li.append(b);return li;}),
      ...queue.slice(0,3).map(t=>{const li=el('li'),b=el('button'),face=el('canvas');b.disabled=true;Office.portrait(face,t.provider);b.append(face,el('b','',(names[t.provider]||t.provider)+': '+t.title),el('span','state queued','Queued'),el('small','','On the task board'));li.append(b);return li;}));
    if(!r.list.children.length)r.list.append(el('li','empty','Nobody is working here.'));
    if(focus)r.list.querySelector('[data-agent="'+CSS.escape(focus)+'"]')?.focus();
  });
  if(!projects.length)$('rooms').replaceChildren(el('p','empty','Add a project on the dashboard and it gets a room here.'));else $('rooms').querySelector(':scope>.empty')?.remove();
  const n=s=>everyone.filter(p=>p.status===s).length,parts=[n('running')+' working',model.tasks.filter(t=>t.status==='queued').length+' queued'];if(n('waiting'))parts.unshift(n('waiting')+' need'+(n('waiting')===1?'s':'')+' you');if(n('failed'))parts.push(n('failed')+' failed');
  $('summary').textContent=failure||parts.join(' · ');usage();times();
}
function usage(){
  const from=new Date();from.setHours(0,0,0,0);from.setDate(from.getDate()-(days-1));const sums=new Map();
  for(const t of model.tasks){if(!t.startedAt||Date.parse(t.startedAt)<from)continue;const key=group==='provider'?t.provider:t.projectId||NO_PROJECT,s=sums.get(key)||{tokens:0,runs:0,unknown:0,split:new Map()};s.runs++;if(t.usage){s.tokens+=total(t);s.split.set(t.provider,(s.split.get(t.provider)||0)+total(t));}else s.unknown++;sums.set(key,s);}
  const rows=[...sums].sort((a,b)=>b[1].tokens-a[1].tokens),max=Math.max(1,...rows.map(r=>r[1].tokens));
  $('bars').replaceChildren(...rows.map(([key,s])=>{
    const row=el('div','row'),track=el('div','track'),label=group==='provider'?names[key]||key:model.projects.find(p=>p.id===key)?.name||'Local chat';track.style.display='flex';
    for(const [p,n] of s.split){const i=el('i');i.style.width=n/max*100+'%';i.style.background=Office.color(p);i.title=(names[p]||p)+' '+short(n);track.append(i);}
    const value=el('div','',short(s.tokens)+' tokens');value.append(el('small','',s.runs+(s.runs===1?' task':' tasks')+(s.unknown?', '+s.unknown+' not reported':'')));row.append(el('strong','',label),track,value);return row;}));
  if(!rows.length)$('bars').append(el('p','empty','No tasks in this period.'));
}
function times(){for(const x of document.querySelectorAll('.time'))x.textContent=x.dataset.start?clock((x.dataset.end?Date.parse(x.dataset.end):Date.now())-Date.parse(x.dataset.start)):'';}
const press=(on,off,fn)=>{$(on).onclick=()=>{$(on).setAttribute('aria-pressed','true');$(off).setAttribute('aria-pressed','false');fn();usage();};};
press('by-provider','by-project',()=>group='provider');press('by-project','by-provider',()=>group='project');press('day','week',()=>days=1);press('week','day',()=>days=7);
let last=performance.now();
function frame(now){
  const dt=Math.min(.1,(now-last)/1000);if(dt>=.03){last=now;for(const r of rooms.values()){r.view.draw(now/1000,dt,selected);for(const [id,tag] of r.tags){const at=r.view.place(id);if(at){tag.style.left=at.left+'%';tag.style.top=at.top+'%';}}}}
  requestAnimationFrame(frame);
}
async function boot(){
  if(window.LiveSample){$('sample').hidden=false;$('back').hidden=true;LiveSample(m=>{model=m;render();});}
  else{
    let token='',was='';const poll=async()=>{try{
      if(!token)token=(await (await fetch('/api/bootstrap')).json()).token;
      const res=await fetch('/api/state',{headers:{'X-Forge-Token':token}});if(res.status===403){token='';throw Error();}if(!res.ok)throw Error();
      const data=await res.json(),now=JSON.stringify(data)+Math.floor(Date.now()/60e3);if(now!==was||failure){was=now;failure='';model={projects:data.state.projects,tasks:data.state.tasks.map(t=>t.id===data.active?{...t,activity:data.activity}:t)};render();}
    }catch{failure='BlockDevStudio is not responding. Check that it is still running.';render();}setTimeout(poll,1000);};await poll();
  }
  setInterval(times,1000);requestAnimationFrame(frame);
}
boot();
}
