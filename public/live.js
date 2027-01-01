{
const $=id=>document.getElementById(id),el=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
const names={claude:'Claude',codex:'Codex',gemini:'Gemini',copilot:'Copilot',ollama:'Ollama',cursor:'Cursor',grok:'Grok',goose:'Goose',opencode:'OpenCode',qwen:'Qwen Code',aider:'Aider'};
const verbs={read:'Reading',run:'Running',write:'Writing',think:'Thinking',talk:'Talking',pr:'Opening a pull request:',vault:'Searching the shared vault:',model:'Making a model:',studio:'Sharing with other projects:'},RECENT=10*60e3,NO_PROJECT='none';
const building=new Office.Building($('building')),tags=new Map(),signs=new Map(),screens=new Map();
let model={projects:[],tasks:[],chats:[],vaults:[]},chatAgents=[],others=[],you=null,limits=null,selected='',open='',shown='',group='provider',days=1,failure='';
const total=t=>(t.usage?.input||0)+(t.usage?.output||0),floorOf=t=>t.projectId||NO_PROJECT;
const short=n=>n>=1e6?(n/1e6).toFixed(1)+'M':n>=1e3?Math.round(n/1e3)+'k':String(n);
const clock=ms=>{const s=Math.max(0,Math.floor(ms/1000)),m=Math.floor(s/60);return (m>59?Math.floor(m/60)+':'+String(m%60).padStart(2,'0'):m)+':'+String(s%60).padStart(2,'0');};
// Work on a picture, model, sound or video happens in the room made for it.
const roomFor=a=>{const m=['read','write'].includes(a?.kind)&&/\.(\w+)$/.exec(a.detail||'');return m&&(({glb:'model',gltf:'model',fbx:'model',obj:'model',blend:'model',bbmodel:'model',mp4:'film',webm:'film',mov:'film',ogv:'film',mp3:'sound',wav:'sound',ogg:'sound',flac:'sound',m4a:'sound'})[m[1].toLowerCase()]||(/^(png|jpe?g|gif|webp|svg|bmp|aseprite|kra|psd)$/i.test(m[1])?'art':''))||undefined;};
// Rooms that open a page.
const doors={vault:'/vault',research:'/research',board:'/board',test:'/godot',tools:'/tools',chat:'/chats',pr:'/pulls',model:'/studio#kind=model',art:'/studio#kind=picture',sound:'/studio#kind=sound',film:'/studio#kind=video'},ownDoor=s=>s.room==='files'&&s.project?'/studio#from='+encodeURIComponent('project/'+s.project):doors[s.room];
// Every other room opens its workspace here. Open floors have nothing in them.
const deskOf=s=>s.key==='wait'||s.key==='you'?'office':s.room==='studio'||s.project&&s.room!=='files'?s.room:'';
// Tasks as people: running and waiting ones, plus those that ended a moment ago.
const outOf=id=>{const i=limits?.[id];return i?.out&&(!i.until||i.until>Date.now())?i:null;};
const backAt=i=>i.until?(i.until-Date.now()<20*3600e3?'back at ':'back ')+new Date(i.until).toLocaleString([],i.until-Date.now()<20*3600e3?{hour:'numeric',minute:'2-digit'}:{weekday:'short',hour:'numeric',minute:'2-digit'}):'no reset time given';
const passing=t=>['build','check','fix','test'].includes(t?.flow?.state); // Its change is with another agent or the tests, not with you.
function people(tasks){
  const stuck=new Set(); // The last task each agent failed while out of usage stays in view until it resets.
  const isStuck=t=>{if(t.status!=='failed'||t.dismissed||!outOf(t.provider)||stuck.has(t.provider)||Date.now()-Date.parse(t.finishedAt)>864e5)return false;stuck.add(t.provider);return true;};
  return tasks.map(t=>[t,isStuck(t)]).filter(([t,out])=>out||['running','cancelling','waiting','answered','review'].includes(t.status)||t.finishedAt&&!t.dismissed&&Date.now()-Date.parse(t.finishedAt)<(t.status==='failed'?864e5:RECENT)).map(([t,out])=>({
    id:t.id,task:t,provider:t.provider,floor:floorOf(t),name:names[t.provider]||t.provider,kind:t.ask?.helper?'talk':t.activity?.kind||'think',room:roomFor(t.activity),
    status:out?'out':t.asks?.length?'waiting':t.ask?.helper?'running':t.status==='review'&&passing(t)?'done':['waiting','review'].includes(t.status)?'waiting':t.status==='failed'?'failed':['running','cancelling'].includes(t.status)?'running':'done',
    crew:(t.crew||[]).map(s=>({id:t.id+'/'+s.id,parent:t.id,provider:t.provider,floor:floorOf(t),name:s.name,status:'running',kind:s.kind,room:roomFor(s),detail:s.detail,reporting:s.state==='reporting'}))}));
}
// Chats show up as people while they answer. The secretary and janitor have their own places.
const STAFF={secretary:'Secretary',janitor:'Janitor'},staffName=r=>model.look?.people?.[r]?.name||STAFF[r];
const chatters=()=>(model.chats||[]).filter(c=>['chat','supervisor'].includes(c.role)&&(['running','queued','failed'].includes(c.status)||c.status==='idle'&&Date.now()-Date.parse(c.updatedAt)<RECENT)).map(c=>({id:c.id,chat:c,task:{...c,activity:model.running?.[c.id]?.activity||null,startedAt:null,usage:c.usage},provider:c.provider,floor:c.place?.project&&model.projects.some(p=>p.id===c.place.project)?c.place.project:NO_PROJECT,name:c.role==='supervisor'?'Supervisor':names[c.provider]||c.provider,kind:model.running?.[c.id]?.activity?.kind||'think',status:c.status==='failed'?'failed':['running','queued'].includes(c.status)?'running':'done',crew:[]}));
// Agents in their own windows, outside this app. They are shown, not controlled from here.
const ELSE='else',steps={read:'Reading',run:'Running a command',write:'Changing files',think:'Thinking',talk:'Working with its subagents',pr:'Pushing or opening a pull request'};
const outsiders=()=>others.map(o=>{const floor=model.projects.some(p=>p.id===o.projectId)?o.projectId:NO_PROJECT;return {id:'out-'+o.id,outside:o,provider:o.provider,floor,list:floor===NO_PROJECT?ELSE:floor,name:names[o.provider]||o.provider,kind:o.kind,room:roomFor(o),
  status:{waiting:'waiting',running:'running'}[o.status]||'done',task:{title:'in its own window'},crew:o.crew.map(s=>({id:'out-'+o.id+'/'+s.id,parent:'out-'+o.id,outside:o,provider:o.provider,floor,name:s.name,status:'running',kind:s.kind,room:roomFor(s),detail:s.detail,reporting:s.state==='reporting'}))};});
const ago=at=>{const m=Math.max(1,Math.round((Date.now()-Date.parse(at))/60e3));return m+(m===1?' minute':' minutes');};
function outsideDoing(p){
  const o=p.outside,step=p.parent?p:o;if(p.parent)return (p.reporting?'Reporting back':steps[p.kind]||'Working')+(p.kind==='talk'||!step.detail?'':' '+step.detail);
  const now=o.status==='waiting'?'Has a question for you in its own window':o.status==='idle'?'Finished its turn '+ago(o.at)+' ago':o.status==='quiet'?'Quiet for '+ago(o.at):(steps[o.kind]||'Working')+(o.kind==='talk'||!o.detail?'':' '+o.detail);
  return now+' · '+o.folder+(o.branch?' · branch '+o.branch:'');
}
const chatOf=id=>STAFF[id]?{role:id,id:Chat.latest(model.chats||[],id)}:(model.chats||[]).some(c=>c.id===id)?{role:model.chats.find(c=>c.id===id).role,id}:null;
function doing(p){
  if(p.outside)return outsideDoing(p);
  if(p.chat?.role==='supervisor')return ({running:'Planning the work',queued:'Waits for its turn',failed:'Could not answer',idle:'Planned the work'})[p.chat.status];
  if(p.chat)return ({running:'Answering you in the chat room',queued:'Waits for its turn',failed:'Could not answer',idle:'Answered you'})[p.chat.status];
  if(p.reporting)return 'Reporting back';
  if(p.status==='out')return 'Out of usage, '+backAt(outOf(p.provider)||{});
  const detail=p.parent?p.detail:p.task.activity?.detail;
  if(!p.parent&&!p.outside&&passing(p.task)&&p.task.status==='review')return p.task.flow.state==='test'?'Its tests are running':'Its change is being checked';
  if(p.task?.status==='review'&&!p.parent)return 'Has a change for you to look at';
  if(!p.parent&&p.task.asks?.length)return 'Wants to '+p.task.asks[0].what;
  if(p.task?.ask?.helper)return 'Asks '+p.task.ask.who+': '+p.task.ask.question;
  if(p.status==='waiting')return 'Asks: '+(p.task.ask?.question||'needs your answer');
  if(p.status==='failed')return 'Stopped with an error';
  if(p.task?.status==='answered')return 'Has your answer, starts next';
  if(p.status==='done')return p.task.status==='completed'?'Finished':'Stopped';
  return (verbs[p.kind]||'Working')+(detail?' '+detail:'');
}
const canTalk=p=>p&&!p.parent&&(p.task.status==='review'&&!passing(p.task)||p.task.asks?.length||p.task.status==='waiting'&&p.task.ask||p.task.status==='failed');
function select(id){
  const task=model.tasks.find(t=>t.id===id),talks=chatOf(id)||canTalk({task:task||{}});selected=selected===id&&!(talks&&open!==id)?'':id;open=talks&&selected?id:'';if(selected&&!tags.has(id)&&!id.includes('/'))render();talk();
  for(const b of document.querySelectorAll('[data-agent]'))b.classList.toggle('on',b.dataset.agent===selected);
  if(open){placeTalk();$('talk').scrollIntoView({block:'nearest'});($('talk').querySelector(chatOf(open)?'textarea':$('talk').querySelector('.step')?'.x':'.cards button,textarea,.go')||$('talk')).focus({preventScroll:true});}
}
// The chat bubble over an agent that is waiting for you.
let everybody=[],reload=async()=>render();
const roomDesk=Rooms.workspace({dialog:$('room'),pick:id=>{if(selected!==id||!open)select(id);},give:id=>Give.open(id),team:b=>b?chatCall('/api/team',b):teamNow(),arrange:()=>arrange.open(true),data:()=>({projects:model.projects,look:model.look,tasks:model.tasks,chats:model.chats,main:everybody,doing,names})});
const arrange=Rooms.arranger({building,stage:$('stage'),bar:$('rooms-bar'),list:$('rooms-list'),toggle:$('arrange'),call:(...a)=>chatCall(...a),changed:()=>reload(),data:()=>model});
let act=async()=>{},teamNow=async()=>null,chatCall=async()=>{},chatBox=null;
function talk(){
  const box=$('talk'),t=model.tasks.find(x=>x.id===open),c=chatOf(open);building.held=open==='janitor';
  if(c){
    if(shown!=='chat'+open||box.hidden){
      shown='chat'+open;box.hidden=false;box.classList.add('chatting');const who=el('div','who'),face=el('canvas'),words=el('div'),name=el('b','',STAFF[open]?staffName(open):names[model.chats.find(x=>x.id===c.id)?.provider]||'Chat'),x=el('button','x','×'),inner=el('div');
      if(STAFF[open])Office.personPortrait(face,open);else Office.portrait(face,model.chats.find(x=>x.id===c.id).provider);face.setAttribute('aria-hidden','true');name.id='talk-name';x.type='button';x.setAttribute('aria-label','Close');x.onclick=()=>select(open);
      words.append(name,el('small','',open==='secretary'?'Helps you manage everything here':open==='janitor'?'Cleans and organizes, nothing else':model.chats.find(x=>x.id===c.id).title));who.append(face,words,x);box.replaceChildren(who,inner);
      chatBox=Chat.create(inner,{call:chatCall,resized:placeTalk,data:()=>({chats:model.chats||[],projects:model.projects,vaults:model.vaults||[],agents:chatAgents,running:model.running,passOn:model.passOn})});chatBox.open(c.role,c.id);
    }else chatBox.show();
    return;
  }
  box.classList.remove('chatting');if(!t||!canTalk({task:t})){open=shown='';box.hidden=true;return;}
  const step=t.asks?.[0],key=t.id+t.status+(step?.id||t.ask?.at||t.finishedAt);if(key===shown&&!box.hidden)return;shown=key;box.hidden=false; // Leave a half-written answer alone.
  const who=el('div','who'),face=el('canvas'),words=el('div'),name=el('b','',names[t.provider]||t.provider),x=el('button','x','×'),err=el('p','err');
  Office.portrait(face,t.provider,{off:!!outOf(t.provider)&&t.status==='failed'});face.setAttribute('aria-hidden','true');name.id='talk-name';x.type='button';x.setAttribute('aria-label','Close');x.onclick=()=>select(t.id);words.append(name,el('small','',t.title));who.append(face,words,x);err.setAttribute('role','alert');err.hidden=true;
  const send=async(what,body)=>{
    for(const b of box.querySelectorAll('button,textarea'))b.disabled=true;err.hidden=true;
    try{await act(t.id,what,body);open=selected='';talk();render();}catch(e){for(const b of box.querySelectorAll('button,textarea'))b.disabled=false;err.textContent=e.message||'That did not go through. Try again.';err.hidden=false;}
  };
  const button=(cls,text,fn)=>{const b=el('button',cls,text);b.type='button';b.onclick=fn;return b;},foot=el('div');
  const more=(title,text)=>{if(!text)return [];const d=el('details');d.append(el('summary','',title),el('pre','',text));d.ontoggle=()=>placeTalk();return [d];};
  if(step){box.replaceChildren(who,Steps.show(step,names[t.provider]||'The agent',body=>act(t.id,'allow',body)),err);return;}
  if(t.status==='review'){const a=el('a','go','Look at the changes');a.href='/#'+t.id;foot.append(a);box.replaceChildren(who,el('p','ask','I changed '+t.work.files+(t.work.files===1?' file':' files')+' in my own copy. Will you take a look?'),...more('What I did',(t.answer||'').slice(-3000)),foot);return;}
  if(t.status==='failed'){
    const out=outOf(t.provider);const can=['claude','codex','gemini','copilot','grok','ollama','goose','opencode','qwen','aider'].includes(t.provider);if(can)foot.append(button('go','Try again',()=>send('retry',{confirm:true})),' ');foot.append(button('quiet','Dismiss',()=>send('dismiss',{})));
    box.replaceChildren(who,el('p','ask',out?'I ran out of usage. I will be '+backAt(out)+'.':can?'I stopped with an error. Should I try again?':'BlockDevStudio cannot run '+(names[t.provider]||'this agent')+' yet, so you can dismiss this.'),...more('What happened',(t.log||'').trim().slice(-3000)),foot,err);if(can)foot.firstChild.style.marginRight='18px';return;
  }
  const cards=el('div','cards'),form=el('form'),input=el('textarea'),go=el('button','go','Send');
  const answer=text=>add?.busy?fail('A file is still being added. Try again in a moment.'):send('answer',{text,files:add?.ids});
  for(const o of t.ask.options||[]){const b=button('',o.label,()=>answer(o.label));if(o.detail)b.append(el('small','',o.detail));cards.append(b);}
  input.placeholder=cards.children.length?'Or write your own answer':'Write your answer';input.setAttribute('aria-label','Your answer');input.maxLength=8000;input.value=t.reply||'';
  input.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();form.requestSubmit();}};
  form.onsubmit=e=>{e.preventDefault();const text=input.value.trim();if(text)answer(text);};form.append(input,go);
  const tray=el('div'),fail=m=>{err.textContent=m||'';err.hidden=!m;placeTalk();},add=window.LiveSample?null:Attach.create(tray,{area:input,fail,changed:placeTalk});form.append(tray);
  foot.append(button('quiet','Stop this task',()=>send('cancel',{})));
  box.replaceChildren(who,el('p','ask',t.ask.question),...more('What it found so far',t.ask.context),...(cards.children.length?[cards]:[]),form,foot,err);
}
// Keeps the bubble next to its agent while the agent walks or the page changes size.
function placeTalk(){
  const box=$('talk'),at=open&&building.at(open);if(box.hidden||!at)return;
  const stage=$('stage').getBoundingClientRect(),scene=$('scene').getBoundingClientRect(),x=stage.left-scene.left+stage.width*at.left/100,y=stage.top-scene.top+stage.height*at.top/100-26;
  const w=box.offsetWidth,h=box.offsetHeight,left=Math.max(8,Math.min(scene.width-w-8,x-w/2)),above=y-h-14>-scene.top-scrollY+8;
  box.classList.toggle('above',above);box.classList.toggle('below',!above);box.style.left=left+'px';box.style.top=(above?y-h-10:y+96)+'px';box.style.setProperty('--tip',Math.max(24,Math.min(w-24,x-left))+'px');
}
addEventListener('keydown',e=>{if(e.key==='Escape'&&open)select(open);});
function row(p){
  const li=el('li',p.parent?'sub':''),b=el('button',p.id===selected?'on':''),face=el('canvas'),time=el('span','time');
  b.dataset.agent=p.id;b.onclick=()=>select(p.id);Office.portrait(face,p.provider,{small:!!p.parent,off:p.status==='out'});face.setAttribute('aria-hidden','true');
  if(!p.parent){time.dataset.start=p.task.startedAt||'';time.dataset.end=p.task.finishedAt||'';}
  const state=p.reporting?'Reporting':{running:'Working',waiting:'Needs you',failed:'Failed',done:'Done',out:'Out of usage'}[p.status];
  b.append(face,el('b','',p.parent?p.name:p.name+': '+p.task.title),time,el('small','',doing(p)+(!p.parent&&total(p.task)?' · '+short(total(p.task))+' tokens':'')),el('span','state '+(p.reporting?'waiting':p.status),state));li.append(b);return li;
}
// Beside the lists a wide building would be small, so then it takes the whole width and the lists go under it.
let shape=1;function fit(){document.body.style.setProperty('--shape',shape);document.body.classList.toggle('wide',(innerHeight-280)*shape>document.querySelector('main').clientWidth*.8);}
addEventListener('resize',fit);
function render(){
  const floors=model.projects.map(p=>({id:p.id,name:p.name,style:p.style,layout:p.layout,rooms:p.rooms,labels:p.labels}));const wings=[...floors];
  for(const f of floors)f.queued=model.tasks.filter(t=>floorOf(t)===f.id&&t.status==='queued').length;
  const main=[...people(model.tasks),...chatters(),...outsiders()];
  // The waiting area has three chairs. Questions come first, and the one you picked always gets a seat.
  const line=main.filter(p=>p.status==='waiting'||p.status==='failed').sort((a,b)=>(b.id===selected)-(a.id===selected)||!!a.outside-!!b.outside||(b.status==='waiting')-(a.status==='waiting')),outside=new Set(line.slice(3));
  const everyone=main.filter(p=>!outside.has(p)).flatMap(p=>[p,...p.crew]);
  if(main.some(p=>(p.list||p.floor)===NO_PROJECT)||model.tasks.some(t=>!t.projectId&&t.status==='queued'))floors.push({id:NO_PROJECT,name:Office.labelOf('chat',model.look),queued:model.tasks.filter(t=>!t.projectId&&t.status==='queued').length});
  if(main.some(p=>p.list===ELSE))floors.push({id:ELSE,name:'Other folders',queued:0,note:'These agents work in folders that are not in your projects. Add the folder in Settings and they move to its wing.'});
  building.desk=(model.chats||[]).some(c=>c.role==='secretary'&&c.status==='running');
  building.update(wings,everyone,!!you,model.look||{});const plan=building.signs();$('stage').style.aspectRatio=plan.ratio;$('stage').style.minWidth=Math.round(plan.width>432?Math.max(900,plan.width*1.6):plan.width*2.08)+'px';shape=plan.ratio;fit();$('stage').hidden=$('empty-note').hidden=false;$('empty-note').hidden=!!wings.length;
  for(const [k,s] of signs)if(!plan.signs.some(x=>x.key===k)){s.door?.remove();s.remove();signs.delete(k);}
  for(const s of plan.signs){
    let x=signs.get(s.key);if(!x){
      const to=!window.LiveSample&&ownDoor(s),desk=deskOf(s),make=cls=>{const b=el(to?'a':'button',cls);if(to)b.href=to;else{b.type='button';b.onclick=()=>roomDesk.open(desk,s.project);}return b;};
      x=to||desk?make('sign'):el('span','sign');if((to||desk)&&s.deep){x.door=make('door');x.door.tabIndex=-1;x.door.setAttribute('aria-hidden','true');x.door.title='Open '+s.text;$('stage').append(x.door);}
      signs.set(s.key,x);$('stage').append(x);}
    x.textContent=s.key==='wait'&&outside.size?s.text+' · +'+outside.size+' more':s.text;x.classList.toggle('head',s.head);for(const k of ['left','top','width','height'])x.style[k]=s[k]+'%';if(x.door){for(const k of ['left','top','width'])x.door.style[k]=s[k]+'%';x.door.style.height=s.deep+'%';}}
  // The three screens in the Research room each open their own part of the page.
  for(const [k,x] of screens)if(!plan.spots.some(s=>s.key===k)){x.remove();screens.delete(k);}
  if(!window.LiveSample)for(const s of plan.spots){let x=screens.get(s.key);if(!x){x=el('a','door screen');x.href='/research#'+s.part;x.title='Open '+({steam:'Steam',youtube:'YouTube',tiktok:'TikTok'})[s.part];x.setAttribute('aria-label',x.title);screens.set(s.key,x);}for(const k of ['left','top','width','height'])x.style[k]=s[k]+'%';if(!x.isConnected)$('stage').append(x);}
  if(!window.LiveSample)Give.show(model.projects,model.auto);
  if(arrange.on)arrange.show();everybody=main;roomDesk.show();
  $('building').setAttribute('aria-label','Building with shared rooms and the rooms of each project. '+(you?'You are at your desk. ':'Your desk is empty. ')+(everyone.map(p=>p.name+': '+doing(p)).join('; ')||'Nobody is working.'));
  for(const [id,tag] of tags)if(!STAFF[id]&&!everyone.some(p=>p.id===id)){tag.remove();tags.delete(id);}
  for(const p of everyone){let tag=tags.get(p.id);if(!tag){tag=el('button','tag'+(p.parent?' sub':'')+(p.id===selected?' on':''));tag.dataset.agent=p.id;tag.onclick=()=>select(p.id);tag.append(el('span','',p.name));tags.set(p.id,tag);$('stage').append(tag);}tag.title=p.name+': '+doing(p);tag.classList.toggle('out',p.status==='out');tag.classList.toggle('else',!!p.outside);tag.firstChild.textContent=p.name+(p.status==='out'?' · '+backAt(outOf(p.provider)||{}):'');}
  for(const id of Object.keys(STAFF)){let tag=tags.get(id);if(!tag){tag=el('button','tag staff');tag.dataset.agent=id;tag.onclick=()=>select(id);tag.append(el('span'));tags.set(id,tag);$('stage').append(tag);}
    const c=(model.chats||[]).find(c=>c.role===id),n=c?.messages.at(-1)?.cards?.filter(k=>k.status==='open').length||0,state=c?.status==='running'?'thinking':c?.status==='failed'?'could not answer':n?n+(n===1?' suggestion':' suggestions'):'';tag.firstChild.textContent=staffName(id)+(state?' · '+state:'');tag.title='Talk to the '+id;}
  const gone=['claude','codex'].filter(outOf);$('out').hidden=!gone.length;
  $('out').replaceChildren(...gone.map(id=>{const box=el('div'),face=el('canvas'),text=el('p'),i=outOf(id),wait=model.tasks.filter(t=>t.provider===id&&t.status==='queued').length;Office.portrait(face,id,{off:true});face.setAttribute('aria-hidden','true');
    text.append(el('strong','',names[id]+' is out of usage'),el('span','',(i.until?'It will be '+backAt(i):'It gave no reset time')+(wait?'. '+wait+(wait===1?' task is':' tasks are')+' queued for it.':'.')));box.append(face,text);return box;}));
  const focus=$('people').contains(document.activeElement)?document.activeElement.dataset.agent:null;
  $('people').replaceChildren(...floors.map(f=>{
    const card=el('article'),bar=el('div','bar'),list=el('ul'),here=main.filter(p=>(p.list||p.floor)===f.id);
    bar.append(el('h2','',f.name),el('span','',here.filter(p=>p.status==='running').length+' working · '+f.queued+' queued'));
    for(const p of here)list.append(row(p),...p.crew.map(row));
    if(!here.length)list.append(el('li','empty',f.queued?'Tasks are waiting on the board.':'Nobody is working here.'));
    card.append(bar,list);if(f.note)card.append(el('p','note',f.note));return card;}));
  if(focus)$('people').querySelector('[data-agent="'+CSS.escape(focus)+'"]')?.focus();
  const n=s=>main.filter(p=>p.status===s).length,subs=main.reduce((k,p)=>k+p.crew.length,0),parts=[n('running')+' working'];
  if(subs)parts.push(subs+(subs===1?' subagent':' subagents'));parts.push(model.tasks.filter(t=>t.status==='queued').length+' queued');
  const need=n('waiting')+n('failed');if(need)parts.unshift(need+(need===1?' agent is':' agents are')+' waiting for you');
  document.title=(need?'('+need+') ':'')+'Building';talk();
  $('summary').textContent=failure||parts.join(' · ');usage();times();
}
function plans(){
  if(!limits)return;
  $('plans').replaceChildren(...['claude','codex',...(limits.grok?['grok']:[])].map(id=>{
    const card=el('div','plan'),info=limits[id]||{windows:[],message:'Not available.'};const out=outOf(id);card.classList.toggle('out',!!out);card.append(el('h3','',names[id]+(out?' is out of usage':'')));
    for(const w of info.windows){
      const line=el('div','limit'),track=el('div','track'),bar=el('i'),known=w.used!==null&&w.used!==undefined,past=w.resetsAt&&w.resetsAt<Date.now();
      bar.style.width=(known&&!past?w.used:0)+'%';bar.style.background=w.used>=90?'var(--red)':w.used>=70?'var(--accent)':'var(--green)';track.append(bar);
      line.append(el('span','',w.label),el('strong','',past?'Reset since last check':w.used>=100||w.state==='rejected'?'Used up':known?w.used+'% used':w.state==='allowed_warning'?'Close to the limit':'Within the limit'),track);
      if(w.resetsAt&&!past)line.append(el('small','','Resets '+new Date(w.resetsAt).toLocaleString([],{weekday:'short',hour:'numeric',minute:'2-digit'})));card.append(line);
    }
    if(info.message)card.append(el('p','note',info.message));
    if(info.windows.length&&info.checkedAt)card.append(el('small','','Reported at '+new Date(info.checkedAt).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})));
    return card;}));
}
function usage(){
  const from=new Date();from.setHours(0,0,0,0);from.setDate(from.getDate()-(days-1));const sums=new Map();
  for(const t of [...model.tasks,...(model.chats||[]).map(c=>({...c,projectId:c.place?.project||null,startedAt:c.updatedAt}))]){if(!t.startedAt||Date.parse(t.startedAt)<from)continue;const key=group==='provider'?t.provider:floorOf(t),s=sums.get(key)||{tokens:0,runs:0,unknown:0,split:new Map()};s.runs++;if(t.usage){s.tokens+=total(t);s.split.set(t.provider,(s.split.get(t.provider)||0)+total(t));}else s.unknown++;sums.set(key,s);}
  const rows=[...sums].sort((a,b)=>b[1].tokens-a[1].tokens),max=Math.max(1,...rows.map(r=>r[1].tokens));
  $('bars').replaceChildren(...rows.map(([key,s])=>{
    const row=el('div','row'),track=el('div','track'),label=group==='provider'?names[key]||key:model.projects.find(p=>p.id===key)?.name||(key===NO_PROJECT?Office.labelOf('chat',model.look):'Removed project');
    for(const [p,n] of s.split){const i=el('i');i.style.width=n/max*100+'%';i.style.background=Office.color(p);i.title=(names[p]||p)+' '+short(n);track.append(i);}
    const value=el('div','',short(s.tokens)+' tokens');value.append(el('small','',s.runs+(s.runs===1?' task':' tasks')+(s.unknown?', '+s.unknown+' not reported':'')));row.append(el('strong','',label),track,value);return row;}));
  if(!rows.length)$('bars').append(el('p','empty','No tasks in this period.'));
}
function times(){for(const x of document.querySelectorAll('.time'))x.textContent=x.dataset.start?clock((x.dataset.end?Date.parse(x.dataset.end):Date.now())-Date.parse(x.dataset.start)):'';}
const press=(on,off,fn)=>{$(on).onclick=()=>{$(on).setAttribute('aria-pressed','true');$(off).setAttribute('aria-pressed','false');fn();usage();};};
press('by-provider','by-project',()=>group='provider');press('by-project','by-provider',()=>group='project');press('day','week',()=>days=1);press('week','day',()=>days=7);
// Name tags move with their people. In a full room some names show only when you point at the person, so that none covers another one or the name of the room.
let boards={at:0,list:[]};
function spread(){
  const box=$('stage'),w=box.clientWidth,h=box.clientHeight,now=performance.now();
  if(now-boards.at>700){const o=box.getBoundingClientRect();boards={at:now,list:[...box.querySelectorAll('.sign')].map(s=>s.getBoundingClientRect()).filter(r=>r.width).map(r=>({x:r.left-o.left+r.width/2,y:r.bottom-o.top,w:r.width}))};}
  const put=[...boards.list],first=(id,tag)=>tag.classList.contains('on')||tag.classList.contains('out')?0:STAFF[id]?2:1;
  for(const [id,tag] of [...tags].sort((a,b)=>first(...a)-first(...b))){const at=building.at(id);if(!at)continue;const text=tag.textContent;if(tag.sizeOf!==text){tag.sizeOf=text;tag.classList.remove('tight');tag.wide=tag.offsetWidth;}
    let x=at.left*w/100,y=at.top*h/100;
    // A tag that would cover another one first moves a little to the side, then up.
    if(!tag.classList.contains('sub')){
      const free=(a,b,wide)=>!put.some(o=>Math.abs(o.x-a)<(o.w+wide)/2+1&&Math.abs(o.y-b)<21),spots=[0,1,2].flatMap(n=>[0,8,-8,15,-15].map(d=>[x+d,y-n*22])),spot=spots.find(([a,b])=>free(a,b,tag.wide));
      if(!spot)tag.full=now;const tight=!!first(id,tag)&&now-(tag.full??-1e9)<1200;tag.classList.toggle('tight',tight); // It waits a moment before it comes back, so that it does not flicker.
      if(!tight){if(spot)[x,y]=spot;put.push({x,y,w:tag.wide});}}
    tag.style.left=x+'px';tag.style.top=y+'px';}
}
let last=performance.now();
function frame(now){
  const dt=Math.min(.1,(now-last)/1000);if(dt>=.03){last=now;building.draw(now/1000,dt,selected);spread();placeTalk();}
  requestAnimationFrame(frame);
}
async function boot(){
  if(window.LiveSample){$('sample').hidden=false;$('back').hidden=true;act=(...a)=>LiveSample.act(...a);chatCall=(...a)=>LiveSample.chat(...a);chatAgents=LiveSample.agents||[];LiveSample((m,l,y)=>{model=m;limits=l;you=y;render();plans();});}
  else{
    let token='',was='';const get=async url=>{const res=await fetch(url,{headers:{'X-Forge-Token':token}});if(res.status===403)token='';if(!res.ok)throw Error();return res.json();};
    act=async(id,what,body)=>{const res=await fetch('/api/tasks/'+id+'/'+what,{method:'POST',headers:{'X-Forge-Token':token,'Content-Type':'application/json'},body:JSON.stringify(body)});if(!res.ok)throw Error((await res.json()).error);await load();};
    teamNow=()=>get('/api/team');
    chatCall=async(url,body)=>{const res=await fetch(url,{method:'POST',headers:{'X-Forge-Token':token,'Content-Type':'application/json'},body:JSON.stringify(body)}),data=await res.json();if(!res.ok)throw Error(data.error);await load();return data;};
    const load=async()=>{
      if(!token)token=(await (await fetch('/api/bootstrap')).json()).token;
      const data=await get('/api/state'),now=JSON.stringify(data)+Math.floor(Date.now()/60e3);
      if(now!==was||failure){was=now;failure='';model={projects:data.state.projects,chats:data.state.chats||[],vaults:data.state.vaults||[],running:data.running||{},look:data.state.look,auto:!!data.state.team?.auto,passOn:data.state.settings?.passOn===true,tasks:data.state.tasks.map(t=>data.running?.[t.id]?{...t,...data.running[t.id],asks:(data.asks||[]).filter(a=>a.task===t.id)}:t)};render();}
    };
    reload=load;const poll=async()=>{try{await load();}catch{failure='BlockDevStudio is not responding. Check that it is still running.';render();}setTimeout(poll,1000);};await poll();
    // On Windows the app reports whether the keyboard or mouse was used lately. Elsewhere, use of this page counts.
    let touched=Date.now();for(const e of ['pointermove','keydown','pointerdown'])addEventListener(e,()=>touched=Date.now(),{passive:true});
    const look=async()=>{let now=Date.now()-touched<300e3;try{const p=await get('/api/presence');if(p.known)now=p.active;}catch{}if(now!==you){you=now;render();}setTimeout(look,5000);};look();
    const who=async()=>{try{chatAgents=await get('/api/chat-agents');if(chatBox&&open)chatBox.show();}catch{}setTimeout(who,60000);};who();
    const seen=async()=>{try{const found=await get('/api/outside');if(JSON.stringify(found)!==JSON.stringify(others)){others=found;render();}}catch{}setTimeout(seen,5000);};seen();
    const check=async()=>{try{limits=await get('/api/limits');render();plans();}catch{}setTimeout(check,30000);};check();
  }
  const view=$('stage').parentElement;view.scrollLeft=(view.scrollWidth-view.clientWidth)/2; // On a phone, start at the office.
  // The page grows while the building and the limits load, so stay at the asked section until you move.
  if(location.hash==='#arrange')arrange.open(true);
  if(location.hash==='#usage'){const at=$('usage'),stay=new ResizeObserver(()=>at.scrollIntoView()),stop=()=>stay.disconnect();stay.observe(document.body);at.scrollIntoView();for(const e of ['wheel','pointerdown','keydown'])addEventListener(e,stop,{once:true,passive:true});setTimeout(stop,20000);}
  if(location.hash.length>1&&(chatOf(location.hash.slice(1))||model.tasks.some(t=>t.id===location.hash.slice(1))))select(location.hash.slice(1));
  addEventListener('hashchange',()=>{const id=location.hash.slice(1);if(id==='arrange'){arrange.open(true);return;}if(id==='usage'){$('usage').scrollIntoView();return;}if(id&&id!==open&&id!==selected&&(chatOf(id)||model.tasks.some(t=>t.id===id)))select(id);});
  setInterval(times,1000);requestAnimationFrame(frame);
}
boot();
}
