// One window for every agent: who and where on the left, the conversation in the middle, threads and files on the right.
{
const $=id=>document.getElementById(id),el=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
const button=(text,fn,cls)=>{const b=el('button',cls,text);b.type='button';b.onclick=fn;return b;},link=(text,to)=>{const a=el('a','',text);a.href=to;return a;};
const saved=k=>{try{return localStorage.getItem(k)||'';}catch{return '';}},store=(k,v)=>{try{localStorage.setItem(k,v);}catch{}};
const MAKER={claude:'Anthropic',codex:'OpenAI',gemini:'Google',copilot:'GitHub',grok:'SpaceXSI (Grok)'},{NAMES}=Stream,TALK='-';
let token='',now={tasks:[],chats:[],projects:[],vaults:[],agents:[],running:{},asks:[],files:[]},tasksFor=null,was='',sel={},many=60,manyThreads=12,manyFiles=12,box=null;
async function api(url,b){
  for(let again=0;;again++){
    if(!token)token=(await (await fetch('/api/bootstrap')).json()).token;
    const r=await fetch(url,{method:b?'POST':'GET',headers:{'X-Forge-Token':token,...(b?{'Content-Type':'application/json'}:{})},body:b?JSON.stringify(b):undefined});if(r.status===403&&!again){token='';continue;}
    const d=await r.json();if(!r.ok)throw Error(d.error||'That did not work.');return d;
  }
}
const fail=t=>{$('err').textContent=t||'';$('err').hidden=!t;};
const call=async(url,body)=>{const r=await api(url,body);await load().catch(()=>{});return r;};
const tell=async(url,body)=>{fail('');try{return await call(url,body);}catch(e){fail(e.message);return null;}};
const taskOf=id=>now.tasks.find(t=>t.id===id),chatOf=id=>now.chats.find(c=>c.id===id),projectName=id=>now.projects.find(p=>p.id===id)?.name||'';
const ready=()=>{const all=new Map();for(const a of [...(tasksFor||[]),...now.agents])if(!all.has(Stream.keyOf(a)))all.set(Stream.keyOf(a),a);return [...all.values()];};
const face=(who,role)=>{const c=el('canvas');if(Stream.OFFICE[role]&&role!=='supervisor')Office.personPortrait(c,role);else Office.portrait(c,who);c.setAttribute('aria-hidden','true');return c;};
const time=ms=>{const d=new Date(ms),t=d.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});return !ms?'':d.toDateString()===new Date().toDateString()?t:d.toLocaleDateString([],{month:'short',day:'numeric'})+', '+t;};

// ---- Where you are. The address holds it, so a link or the back button leads to the same place.
const hashOf=s=>s.thread?'t='+s.thread:s.chat||s.role&&'r='+s.role||(s.agent?new URLSearchParams({a:s.agent,...(s.project?{p:s.project}:{})}).toString():'');
function readHash(){
  const h=decodeURIComponent(location.hash.slice(1));if(!h||h.startsWith('in/'))return {};if(chatOf(h))return {chat:h,role:chatOf(h).role};
  const q=new URLSearchParams(location.hash.slice(1)),t=taskOf(q.get('t'));if(t)return {thread:t.id,from:{agent:Stream.keyOf(t),project:t.projectId||''}};
  if(q.get('r')&&Stream.OFFICE[q.get('r')])return {role:q.get('r')};return q.get('a')?{agent:q.get('a'),project:now.projects.some(p=>p.id===q.get('p'))?q.get('p'):''}:{};
}
function go(next,{focus=true}={}){
  sel=next;many=60;manyThreads=manyFiles=12;fail('');for(const s of ['left','right'])side(s,false);
  const h=hashOf(sel);if(location.hash.slice(1)!==h)history.pushState(null,'',h?'#'+h:location.pathname);
  // A plain conversation and the people in the office keep their own box, with their own choices.
  const own=!!sel.chat||!!sel.role;$('box').hidden=!own;$('all').hidden=own;if(own)box.open(sel.role||'chat',sel.chat||'');
  nodes.clear();$('log').replaceChildren();draw();if(!own){$('log').scrollTop=$('log').scrollHeight;if(focus)composer.focus();}else if(focus)box.focus();
}
function side(which,open){$(which).classList.toggle('open',open);$('show-'+which).setAttribute('aria-expanded',String(open));}
for(const s of ['left','right'])$('show-'+s).onclick=()=>{const open=!$(s).classList.contains('open');side(s==='left'?'right':'left',false);side(s,open);};
$('up').onclick=()=>go(sel.from||{});

// ---- The left: agents, their projects and their conversations.
const shut=new Set(JSON.parse(saved('chat-shut')||'[]'));let showAll=new Set();
function marks(x){const m=el('span','marks');if(x.works)m.append(el('i','busy',''));if(x.needs)m.append(el('b','',String(x.needs)));const say=[x.works&&'working',x.needs&&x.needs+(x.needs===1?' needs you':' need you')].filter(Boolean).join(', ');if(say)m.append(el('span','unseen',say));m.title=say;return m;}
function drawTree(){
  const at=document.activeElement?.dataset?.go,t=Stream.tree(now,ready(),sel.thread?sel.from||{}:sel),spot=sel.thread?sel.from||{}:sel,out=[];
  const row=(cls,to,name,x,pic)=>{const h=hashOf(to),b=button('',()=>go(to),'node '+cls);b.dataset.go=h||'all';b.setAttribute('aria-current',String(h===hashOf(spot)));if(pic)b.append(pic);b.append(el('span','name',name),marks(x));b.title=name;return b;};
  out.push(row('top',{},'All agents',t));
  for(const a of t.agents){
    const g=el('div','agent'),head=el('div','agent-row'),kids=a.projects.length+a.chats.length,open=!shut.has(a.key);
    if(kids){const f=button(open?'▾':'▸',()=>{shut.has(a.key)?shut.delete(a.key):shut.add(a.key);store('chat-shut',JSON.stringify([...shut]));drawTree();},'fold');f.setAttribute('aria-expanded',String(open));f.setAttribute('aria-label','Projects and conversations of '+a.name);f.dataset.go='fold'+a.key;head.append(f);}else head.append(el('span','fold'));
    head.append(row('who',{agent:a.key,project:''},a.name,a,face(a.provider)));g.append(head);
    if(open){
      for(const p of a.projects)g.append(row('project',{agent:a.key,project:p.id},p.name,p));
      const list=showAll.has(a.key)?a.chats:a.chats.filter((c,i)=>i<5||c.id===spot.chat);for(const c of list){const b=row('talk',{chat:c.id,role:chatOf(c.id).role},c.name,c);if(c.where)b.append(el('small','',c.where));g.append(b);}
      if(a.chats.length>list.length)g.append(button((a.chats.length-list.length)+' more',()=>{showAll.add(a.key);drawTree();},'node talk quiet'));
    }
    out.push(g);
  }
  if(!t.agents.length)out.push(el('p','note','No agent is ready here yet.'),link('Connect one','/settings#agents'));
  out.push(el('h3','','Office'));
  for(const o of t.office){
    if(o.role==='supervisor'&&!o.chats.length)continue; // The Team page is where the supervisor is chosen.
    const mine=sel.role===o.role,last=o.chats[0];out.push(row('who office'+(mine?' here':''),{role:o.role,chat:last?.id||''},o.name,o,face('claude',o.role)));if(mine)for(const c of o.chats.slice(1,8))out.push(row('talk',{role:o.role,chat:c.id},c.name,{}));
  }
  $('tree').replaceChildren(...out);if(at)[...$('tree').querySelectorAll('[data-go]')].find(b=>b.dataset.go===at)?.focus();
}
$('new').onclick=()=>{const agent=sel.agent||sel.from?.agent||(chatOf(sel.chat)&&!Stream.OFFICE[sel.role]?Stream.keyOf(chatOf(sel.chat)):'');go({role:'chat',chat:''});const pick=$('box').querySelector('.c-agent'),i=now.agents.filter(a=>!a.roles||a.roles.includes('chat')).findIndex(a=>Stream.keyOf(a)===agent);if(pick&&i>=0)pick.value=String(i);};

// ---- The right: threads and what came out of them.
const stateOf=t=>{const n=Stream.needs(t,now.asks);return n?{step:'Asks for your yes',question:'Asks you something',change:'Change to look at',post:'Wants to post on GitHub',failed:'Stopped with an error'}[n]:Stream.works(t)?t.status==='queued'?'Waits for its turn':t.status==='answered'?'Starts next':t.status==='cancelling'?'Stopping':t.status==='waiting'?'Asks a colleague':t.status==='review'?'Being checked':'Working':t.status==='queued'?'Not started':t.work?.state==='added'?'Added to the project':{completed:'Done',cancelled:'Stopped',interrupted:'Cut off when the app closed',failed:'Failed'}[t.status]||'';};
function drawSide(){
  const at=document.activeElement?.closest('#right')?.querySelectorAll?[...$('right').querySelectorAll('button,a')].indexOf(document.activeElement):-1;
  const from=sel.thread?sel.from||{}:sel,plainChat=!!sel.chat||!!sel.role,list=plainChat?[]:Stream.threads(now,sel),shown=list.slice(0,manyThreads);
  $('threads').replaceChildren(...shown.map(t=>{const b=button('',()=>go({thread:t.id,from}),'thread'+(Stream.needs(t,now.asks)?' needs':''));b.setAttribute('aria-current',String(t.id===sel.thread));b.append(face(t.provider),el('b','',t.title),el('small','',[stateOf(t),from.project?'':projectName(t.projectId),time(Date.parse(t.finishedAt||t.createdAt))].filter(Boolean).join(' · ')));return b;}));
  if(!list.length)$('threads').append(el('p','note',plainChat?'A plain conversation has no threads.':'Each piece of work you give an agent becomes a thread here.'));$('more-threads').hidden=list.length<=shown.length;
  const all=plainChat?[]:Stream.results(now,sel),some=all.slice(0,manyFiles);
  $('files').replaceChildren(...some.map(f=>{let x;if(f.kind==='post'){x=el('a','file');x.href=f.url;x.target='_blank';x.rel='noopener noreferrer';}else if(f.to){x=el('a','file');x.href=f.to;}else x=button('',()=>{if(f.kind==='change')shownChange.add(f.task);go({thread:f.task,from});},'file');x.title=f.path||f.name;x.append(el('i',f.kind,{change:'±',post:'↗',note:'¶',library:'◆'}[f.kind]),el('b','',f.name),el('small','',f.about));return x;}));
  if(!all.length)$('files').append(el('p','note',plainChat?'Files and results of agents show up here.':'Changed files, pull requests, kept notes and library files show up here.'));$('more-files').hidden=all.length<=some.length;
  if(at>=0)$('right').querySelectorAll('button,a')[at]?.focus();
}
$('more-threads').onclick=()=>{manyThreads+=30;drawSide();};$('more-files').onclick=()=>{manyFiles+=30;drawSide();};

// ---- The middle: every message, what agents are doing, and what they ask.
const nodes=new Map(),shownChange=new Set(),whole=new Set();
const VERBS={read:'Reading',run:'Running',write:'Writing',think:'Thinking',talk:'Talking',pr:'Opening a pull request'};
const act=(t,what,b={})=>tell('/api/tasks/'+t.id+'/'+what,b);
const openThread=t=>go({thread:t.id,from:sel.thread?sel.from:sel});
function top(x,name){
  const h=el('div','m-top'),t=x.task;h.append(el('b','',name));
  if(t&&!sel.thread){const b=button(t.title,()=>openThread(t),'about');b.title='Open this thread';h.append(b);}else if(x.chat&&!sel.chat){const b=button(x.chat.title,()=>go({chat:x.chat.id,role:x.chat.role}),'about');h.append(b);}
  const p=t?.projectId||x.chat?.place?.project;if(p&&!sel.project&&!sel.thread)h.append(el('span','',projectName(p)));h.append(el('time','',time(x.ms)));return h;
}
function words(x,text){
  const long=text.length>1600&&!sel.thread&&!whole.has(x.key),b=el('div','c-msg agent'+(long?' long':''));b.append(Chat.text(text));
  if(!long)return [b];const m=button('Show all of it',()=>{whole.add(x.key);b.classList.remove('long');m.remove();},'quiet all');return [b,m];
}
function result(x){
  const t=x.task,c=x.chat,out=[],row=el('div','c-do');if(c){out.push(el('p','bad',c.error||'That did not work.'));row.append(button('Try again',()=>tell('/api/chats/'+c.id+'/retry',{})));return [...out,row];}
  if(x.text)out.push(...words(x,x.text));
  if(t.status==='failed'){out.push(el('p','bad',NAMES[t.provider]?'It stopped with an error.':'BlockDevStudio cannot run this agent.'));const d=el('details','c-note'),p=el('pre','plain',(t.log||'No details.').trim());d.append(el('summary','','What happened'),p);d.dataset.k='log';out.push(d);if(!t.dismissed)row.append(button('Try again',()=>act(t,'retry',{confirm:true}),'go'),button('Dismiss',()=>act(t,'dismiss')));}
  if(t.status==='cancelled')out.push(el('p','c-said',t.work?.state==='discarded'?'You threw this change away. The project was not touched.':'You stopped this.'));if(t.status==='interrupted')out.push(el('p','c-said','This was cut off when the app closed.'));
  if(t.status==='completed'&&!x.text)out.push(el('p','c-said','Done, without a word.'));
  const deps={typed:!!sel.thread&&Stream.canSay(t),api,load,say:fail,names:NAMES,confirm:w=>confirm(w),checks:now.tasks.filter(k=>k.checkOf===t.id),open:id=>taskOf(id)&&openThread(taskOf(id)),md:Chat.text,project:now.projects.find(p=>p.id===t.projectId)};
  if(['open','review','added'].includes(t.work?.state)){
    if(sel.thread||shownChange.has(t.id))out.push(Changes.show(t,deps));
    else{const n=t.work.files||0;out.push(el('p','c-said',t.work.state==='added'?'Its change is in the project.':n?'It changed '+n+(n===1?' file':' files')+' in its own copy. Your project is unchanged.':'It has a change in its own copy.'));row.append(button(t.work.state==='added'?'See the change':'Look at the change',()=>{shownChange.add(t.id);paint();},t.work.state==='review'&&!Stream.moving(t)?'go':''));}
  }
  if(t.changed?.some(f=>!f.back)){const n=t.changed.filter(f=>!f.back).length;out.push(el('p','c-said','It changed '+n+(n===1?' file':' files')+' on this PC directly.'));row.append(link('Look, or put them back','/#'+t.id));}
  if(t.posts?.length)out.push(Posts.show(t,deps));
  if(!sel.thread&&Stream.canSay(t))row.append(button('Reply',()=>openThread(t)));if(sel.thread)row.append(link('Everything about this task','/#'+t.id));
  return row.children.length?[...out,row]:out;
}
function make(x){
  const t=x.task,c=x.chat,b=el('article','m '+x.kind),files=x.files?.length?[Attach.show((t||c).id,x.files)]:[];
  if(x.kind==='note'){if(x.more){const d=el('details','c-note');d.dataset.k='more';d.append(el('summary','',x.text),el('p','',x.more));b.append(d);}else {b.append(el('p','c-note',x.text));for(const k of x.cards||[])b.append(Chat.card(k,{act:choice=>tell('/api/chats/'+c.id+'/card',{at:x.said,card:k.id,choice})}));}}
  else if(x.kind==='you'){
    const h=el('div','m-top'),to=t?Stream.nameOf(t):Stream.whoIs(c);h.append(el('span','',(x.via?'Through the '+x.via.toLowerCase()+', to ':'To ')+to+(t?.projectId&&!sel.project&&!sel.thread?' · '+projectName(t.projectId):'')+(x.first&&t.edit?' · may change files':x.first&&t.direct?' · may change your real files':'')),el('time','',time(x.ms)));
    const w=el('div','c-msg you',x.text.length>1600&&!whole.has(x.key)?x.text.slice(0,1500).trimEnd()+'…':x.text);if(w.textContent!==x.text){const m=button('Show all of it',()=>{whole.add(x.key);m.remove();w.firstChild.textContent=x.text;},'inside');w.append(m);}w.append(...files);b.append(h,w);
  }else{
    const pic=face((t||c).provider,c?.role),in_=el('div','m-in'),name=t?Stream.nameOf(t):Stream.whoIs(c);b.append(pic,in_);in_.append(top(x,name));
    if(x.kind==='agent'){if(x.text)in_.append(...words(x,x.text));if(x.ask)in_.append(el('p','asked',x.ask));for(const k of x.cards||[])in_.append(Chat.card(k,{preview:k=>Office.designPreview(k),act:choice=>tell('/api/chats/'+c.id+'/card',{at:x.said,card:k.id,choice})}));if(c&&!sel.chat&&x.last&&c.status==='idle'){const r=el('div','c-do');r.append(button('Reply',()=>go({chat:c.id,role:c.role})));in_.append(r);}}
    if(x.kind==='live'){
      const a=x.activity,wait=(t||c).status==='queued'||t?.status==='answered',w=el('div','c-wait',t?.status==='cancelling'?'Stopping':t?.wait||(wait?'Waits for its turn':t?.status==='waiting'?'Asks '+(t.ask?.who||'a colleague')+': '+t.ask?.question:(VERBS[a?.kind]||'Working')+(a?.detail?' '+a.detail:'')+(x.crew?' · '+x.crew+(x.crew===1?' subagent':' subagents'):'')));
      if(t?.status!=='cancelling')w.append(button('Stop',()=>t?act(t,'cancel'):tell('/api/chats/'+c.id+'/stop',{}),'quiet'));in_.append(w);b.setAttribute('aria-live','off');
    }
    if(x.kind==='step'){in_.append(Steps.show(x.step,name,async body=>{await api('/api/tasks/'+t.id+'/allow',body);await load();}));const r=el('div','c-do');r.append(button('Stop this task',()=>act(t,'cancel'),'quiet'));in_.append(r);}
    if(x.kind==='question'){
      if(x.text)in_.append(...words(x,x.text));in_.append(el('p','asked',x.ask));const cards=el('div','choices');
      for(const o of x.options){const p=button('',async()=>{for(const y of cards.children)y.disabled=true;await act(t,'say',{text:o.label});for(const y of cards.children)y.disabled=false;});p.append(el('b','',o.label));if(o.detail)p.append(el('small','',o.detail));cards.append(p);}if(x.options.length)in_.append(cards);
      const r=el('div','c-do');if(!sel.thread)r.append(button(x.options.length?'Write another answer':'Write an answer',()=>openThread(t)));r.append(button('Stop this task',()=>act(t,'cancel'),'quiet'));in_.append(r);
    }
    if(x.kind==='result')in_.append(...result(x));
  }
  if(t?.status==='queued'&&!t.go&&(x.first||x.kind==='note')){const r=el('div','c-do');r.append(el('span','',t.wait||'Not started yet.'),button('Start',()=>act(t,'run',{confirm:true}),'go'),button('Delete',()=>confirm('Delete “'+t.title+'”?')&&act(t,'delete'),'quiet'));b.append(r);}
  return b;
}
// Only what changed is drawn again, so what you are typing in a card stays.
const signOf=x=>{const t=x.task,c=x.chat;return JSON.stringify([x.text,x.ask,x.options,x.files,x.cards,x.activity,x.crew,x.step?.id,x.last,sel.thread,sel.project,sel.chat,t&&[t.status,t.title,t.go,t.wait,t.projectId],x.kind==='result'&&t&&[t.work,t.flow,t.posts,t.changed,t.dismissed,t.log,t.session,shownChange.has(t.id),now.tasks.filter(k=>k.checkOf===t.id).map(k=>[k.status,k.checked,k.finishedAt])],c&&[c.status,c.error,c.title]]);};
function paint(){
  if($('all').hidden)return;const log=$('log'),all=Stream.items(now,sel),list=all.slice(-many),end=log.scrollHeight-log.scrollTop-log.clientHeight<80;
  for(const c of now.chats){const l=list.findLast(x=>x.chat===c);if(l)l.last=true;}
  const keep=new Set(list.map(x=>x.key));for(const [k,n] of nodes)if(!keep.has(k)){n.node.remove();nodes.delete(k);}
  let cur=log.firstElementChild;
  for(const x of list){
    const sign=signOf(x),old=nodes.get(x.key);let node=old?.node;
    if(!old||old.sign!==sign){
      const fresh=make(x);if(old){const open=[...node.querySelectorAll('details[open][data-k]')].map(d=>d.dataset.k);for(const d of fresh.querySelectorAll('details[data-k]'))d.open=open.includes(d.dataset.k);const n=[...node.querySelectorAll('button')].indexOf(document.activeElement);if(cur===node)cur=fresh;node.replaceWith(fresh);if(n>=0)fresh.querySelectorAll('button')[n]?.focus({preventScroll:true});}
      node=fresh;nodes.set(x.key,{sign,node});
    }
    if(cur===node)cur=cur.nextElementSibling;else log.insertBefore(node,cur);
  }
  let empty=log.querySelector('.c-about');if(!list.length){if(!empty)log.append(el('p','c-about',sel.agent?'Nothing here yet. Write below to give this agent something to do.':'Write to any agent below. What they answer, ask and need from you all comes together here.'));}else empty?.remove();
  $('earlier').hidden=all.length<=list.length;if(end)log.scrollTop=log.scrollHeight;newest();
}
const newest=()=>{const l=$('log');$('newest').hidden=l.scrollHeight-l.scrollTop-l.clientHeight<240;};
let atEnd=true;$('log').onscroll=()=>{const l=$('log');atEnd=l.scrollHeight-l.scrollTop-l.clientHeight<80;newest();};$('newest').onclick=()=>{$('log').scrollTop=$('log').scrollHeight;};
$('earlier').onclick=()=>{const l=$('log'),h=l.scrollHeight;many+=60;paint();l.scrollTop=l.scrollHeight-h;};
// The box below grows and shrinks. The last message stays in sight when it was.
new ResizeObserver(()=>{if(atEnd)$('log').scrollTop=$('log').scrollHeight;newest();}).observe($('log'));

// ---- Where you write. In a thread it answers that agent. Elsewhere it gives an agent new work, or just talks.
const composer=(()=>{
  const drafts=new Map(),trays=new Map(),lastTalk=new Map();let spot=null,p={},busy=false,sig='';
  const field=(name,x)=>{const l=el('label','',name+' ');l.append(x);return l;},fill=(x,list,want)=>{const cur=x.value||want;x.replaceChildren(...list.map(([v,t])=>new Option(t,v)));if(list.some(o=>o[0]===cur))x.value=cur;};
  function build(){
    const area=el('textarea'),form=el('form'),send=el('button','go','Send'),tray=el('div'),row=el('div','c-row'),agent=el('select'),project=el('select'),edit=el('input'),tick=el('label','c-pass'),tickText=el('span'),note=el('p','note'),more=button('More choices',choices,'quiet');
    area.maxLength=24000;area.rows=2;area.setAttribute('aria-label','Message');area.value=drafts.get(spot)||'';edit.type='checkbox';tick.append(edit,tickText);
    area.oninput=()=>{drafts.set(spot,area.value);};area.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();form.requestSubmit();}};form.onsubmit=e=>{e.preventDefault();void submit();};
    form.append(area,send);const files=Attach.create(tray,{area,fail,store:trays.get(spot)||(trays.set(spot,{list:[]}),trays.get(spot))});
    const la=field('To',agent),lp=field('In',project);row.append(la,lp,tick,more);agent.onchange=()=>{store('agent',agent.value);sig='';show();};project.onchange=()=>{store(sel.agent?'chat-project':'project',project.value);sig='';show();};edit.onchange=()=>{sig='';show();};
    p={area,form,send,files,row,agent,project,edit,tick,tickText,note,more,la,lp};const under=el('div','under');under.append(row,tray);$('write').replaceChildren(form,under,note);
  }
  const who=()=>{const k=sel.agent||p.agent.value;return ready().find(a=>Stream.keyOf(a)===k);},office=()=>!sel.agent&&p.agent.value.startsWith('role:')?p.agent.value.slice(5):'';
  const doer=()=>tasksFor?.find(a=>a.provider===who()?.provider&&(a.model||'')===(who()?.model||'')),talker=()=>now.agents.find(a=>a.provider===who()?.provider&&(a.model||'')===(who()?.model||'')&&a.roles?.includes('chat'));
  function show(){
    const at=hashOf(sel);if(at!==spot){spot=at;build();sig='';}
    const t=sel.thread&&taskOf(sel.thread),key=JSON.stringify([busy,t&&[t.status,t.session,t.work?.state,t.flow?.state,t.ask?.at],now.agents,tasksFor,now.projects,now.boss,now.chats.map(c=>[c.id,c.role,c.status])]);if(key===sig)return;sig=key;p.note.replaceChildren();
    if(sel.thread){
      const can=!!t&&Stream.canSay(t),name=t?Stream.nameOf(t):'';p.row.hidden=true;p.area.disabled=!can;p.send.disabled=!can||busy;
      p.area.placeholder=!t?'This thread is gone':t.status==='waiting'&&can?'Answer '+name:t.work?.state==='review'&&can?'Say what should be different':can?'Go on with '+name:'You cannot write here right now';
      if(t&&!can)p.note.append(Stream.works(t)?name+' is working on this. You can write when it is done, or stop it above.':t.status==='queued'?'Start this first.':t.checkOf||t.colleague||t.pull?'This was a step of the app’s own. Write to the agent in its project instead.':['added','discarded','sent'].includes(t.work?.state)?'This change is decided on. Write to the agent in its project for what comes next.':name+' cannot carry on this conversation. Give it a new task instead.');
      else if(t)p.note.append(MAKER[t.provider]?'This goes to '+MAKER[t.provider]+' and uses your plan.':'');return;
    }
    p.row.hidden=false;p.la.hidden=!!sel.agent;p.lp.hidden=!!sel.project;p.area.disabled=false;
    if(!sel.agent&&tasksFor)fill(p.agent,[...ready().map(a=>[Stream.keyOf(a),a.name.replace(/ \(reads only\)$/,'')]),...(now.agents.some(a=>a.roles?.includes('secretary'))?[['role:secretary','Secretary']]:[]),...(now.boss?[['role:supervisor','Supervisor']]:[])],saved('agent'));
    const role=office(),a=who(),task=doer(),talk=talker();p.lp.hidden=!!sel.project||!!role;
    fill(p.project,[...(task?now.projects.map(x=>[x.id,x.name]):[]),...(talk?[[TALK,'No project, just talk']]:[])],saved(sel.agent?'chat-project':'project')||now.projects[0]?.id);
    const pid=role?'':sel.project||p.project.value,work=!!pid&&pid!==TALK,out=work&&task?.keepOut?.includes(pid),real=task?.provider==='ollama'&&task.reach==='pc',edits=p.edit.checked&&!!task?.edit&&work;
    p.tick.hidden=p.more.hidden=!work;if(!task?.edit)p.tick.hidden=true;p.tickText.textContent=real?'May change your real files, at once':'May change files, in its own copy';
    const no=!tasksFor?'Looking for your agents.':!role&&!a?'':work&&!task?'no-task':out?'out':'';p.send.disabled=busy||!tasksFor||!role&&(!a||!pid||work&&!task||!work&&!talk)||out;
    p.area.placeholder=role?role==='secretary'?'Ask the secretary, or tell it what to pass on':'What should get done?':work?'What should '+(a?Stream.nameOf(a):'an agent')+' do?':'Write a message';
    if(!tasksFor)p.note.append(no);else if(!role&&!a)p.note.append(sel.agent?'This agent is not ready here now. ':'No agent is ready here. ',link('Look at your agents','/settings#agents'));
    else if(out)p.note.append(a.name+' is kept out of '+projectName(pid)+'. ',link('Change its permissions','/settings#roles'));
    else if(work&&!task)p.note.append(a.name+' may not do tasks. ',link('Change its permissions','/settings#roles'));
    else if(!pid&&!role)p.note.append('Agents need a project. ',link('Add one','/settings#projects'));
    else{
      if(role)p.note.append(role==='secretary'?'It gets your project names, task titles, questions and usage.':'It gets the chart, project names, task titles, results and usage.');
      else if(!work)p.note.append(MAKER[a.provider]?'A plain conversation. It goes to '+MAKER[a.provider]+' and uses your plan.':'A plain conversation. It costs nothing.');
      else p.note.append((edits?real?'It changes your real files at once, without a copy. ':'You look at its changes before anything is added. ':'It reads the project and reports back. ')+(MAKER[a.provider]?'What it reads goes to '+MAKER[a.provider]+' and uses your plan.':a.machine?'What it reads goes to '+a.machine+' over your network.':'It uses a model on this PC, so it costs nothing.'));
      if(!role&&work)p.note.append(' ',link('What it may do','/settings#roles'));
    }
  }
  async function submit(){
    const text=p.area.value.trim(),mine=p,at=spot;if(!text||busy||p.send.disabled)return;if(p.files.busy){fail('A file is still being added. Try again in a moment.');return;}
    const role=office(),a=who(),task=doer(),pid=sel.project||p.project.value,files=p.files.ids,edit=p.edit.checked&&!!task?.edit;busy=true;sig='';show();fail('');let done=false,next=null;
    try{
      if(sel.thread){await api('/api/tasks/'+sel.thread+'/say',{text,files});done=true;}
      else if(role){
        const last=chatOf(Chat.latest(now.chats,role)),first=now.agents.filter(x=>x.roles?.includes(role)),want=saved('chat-agent-'+role),pick=first.find(x=>x.provider+'/'+(x.model||'')===want)||first[0]||{provider:'claude'};
        if(last)await api('/api/chats/'+last.id+'/say',{text,files});else await api('/api/chats',{role,provider:pick.provider,model:pick.model,text,files});done=true;
      }else if(pid===TALK){
        const last=!sel.agent&&chatOf(lastTalk.get(Stream.keyOf(a)));
        if(last)await api('/api/chats/'+last.id+'/say',{text,files});else{const c=await api('/api/chats',{role:'chat',provider:a.provider,model:a.model,text,files});lastTalk.set(Stream.keyOf(a),c.id);if(sel.agent)next={chat:c.id,role:'chat'};}done=true;
      }else{
        const line=text.split('\n')[0].trim(),title=line.length>90?line.slice(0,88).replace(/\s+\S*$/,'')+'…':line,made=await api('/api/tasks',{title,prompt:text,projectId:pid,provider:a.provider,model:a.model,edit,files});done=true;
        try{await api('/api/tasks/'+made.id+'/run',{confirm:true});}catch(e){fail('It is saved, but it did not start. '+e.message);}
      }
    }catch(e){fail(e.message);}
    if(done){mine.area.value='';drafts.delete(at);mine.files.clear();mine.edit.checked=false;}
    busy=false;sig='';await load().catch(()=>{});if(next&&spot===at)go(next);else{show();if(done)$('log').scrollTop=$('log').scrollHeight;if(spot===at)mine.area.focus({preventScroll:true});}
  }
  // The Tasks page has the rest: model, effort, and a second agent that checks. Your words go along.
  function choices(){
    if(p.files.ids.length||p.files.busy){fail('Files stay here. Take them off first, and add them again on the Tasks page.');return;}const pid=sel.project||p.project.value;
    store('agent',sel.agent||p.agent.value);store('project',pid);if(p.area.value.trim())try{sessionStorage.setItem('draft',JSON.stringify({text:p.area.value,project:projectName(pid),edit:p.edit.checked}));p.area.value='';drafts.delete(spot);}catch{}goTo('/');
  }
  return {show,focus:()=>{if(matchMedia('(hover:hover)').matches)p.area?.focus({preventScroll:true});}};
})();

function drawHead(){
  const t=sel.thread&&taskOf(sel.thread),c=sel.chat&&chatOf(sel.chat),agent=sel.agent&&(ready().find(a=>Stream.keyOf(a)===sel.agent)||{provider:sel.agent.split('|')[0],model:sel.agent.split('|').slice(1).join('|')});
  $('where').textContent=t?t.title:c&&!Stream.OFFICE[c.role]?c.title:sel.role?Stream.OFFICE[sel.role]||'New conversation':agent?Stream.nameOf(agent):'All agents';
  $('about').textContent=t?[Stream.nameOf(t),projectName(t.projectId),stateOf(t)].filter(Boolean).join(' · '):c?Stream.nameOf(c):agent?sel.project?projectName(sel.project):'Every project':sel.role?'':'Every project and conversation';
  $('up').hidden=!sel.thread;$('rename').hidden=$('remove').hidden=!c;$('to-task').hidden=!c||c.role!=='chat'||!c.messages.some(m=>m.from!=='note');const need=Stream.tree(now).needs;document.title=(need?'('+need+') ':'')+'Chat';$('show-right').textContent='Threads';
}
$('to-task').onclick=()=>{const c=chatOf(sel.chat);if(!c)return;try{sessionStorage.setItem('home-after',c.id);if(c.place?.project)store('project',c.place.project);}catch{}goTo('/');};
$('rename').onclick=()=>{const h=$('where'),i=el('input','edit'),c=chatOf(sel.chat);if(!c)return;i.value=c.title;i.maxLength=120;i.setAttribute('aria-label','Name of this conversation');h.replaceChildren(i);i.focus();i.select();let done=false;const end=async save=>{if(done)return;done=true;if(save&&i.value.trim())await call('/api/chats/'+c.id+'/rename',{title:i.value.trim()}).catch(()=>{});drawHead();};i.onblur=()=>end(true);i.onkeydown=e=>{if(e.key==='Enter')end(true);if(e.key==='Escape')end(false);};};
let sure=0;$('remove').onclick=async()=>{const b=$('remove');if(Date.now()-sure>4000){sure=Date.now();b.textContent='Click again to delete';setTimeout(()=>b.textContent='Delete',4000);return;}sure=0;b.textContent='Delete';const c=chatOf(sel.chat);try{await call('/api/chats/'+c.id+'/remove',{});go(Stream.OFFICE[c.role]?{role:c.role}:{agent:Stream.keyOf(c),project:''});}catch(e){alert(e.message);}};

function draw(){
  if(sel.thread&&!taskOf(sel.thread)){go(sel.from||{});return;}if(sel.chat&&!chatOf(sel.chat)){go(sel.role?{role:sel.role}:{});return;}
  if(!$('where').querySelector('input'))drawHead();drawTree();drawSide();if($('all').hidden)box.show();else{composer.show();paint();}
}
async function load(){
  const d=await api('/api/state'),s=d.state,next={...now,projects:s.projects,vaults:s.vaults||[],chats:s.chats||[],running:d.running||{},asks:d.asks||[],passOn:s.settings?.passOn===true,boss:!!s.team?.supervisor,tasks:s.tasks.map(({log,...t})=>({...t,log:t.status==='failed'?String(log||'').slice(-3000):''}))};
  const key=JSON.stringify([next,Math.floor(Date.now()/60e3)]);now=next;if(key===was)return;was=key;Office.setCast(s.look?.people);if(box)draw();
}
(async()=>{
  const every=(fn,ms)=>{const go=async()=>{try{await fn();}catch{}setTimeout(go,ms);};void go();};
  await load().catch(()=>{});
  box=Chat.create($('box'),{call,preview:k=>Office.designPreview(k),data:()=>now,opened:id=>{const c=chatOf(id);sel={role:c?.role||sel.role,chat:id};history.replaceState(null,'',hashOf(sel)?'#'+hashOf(sel):location.pathname);draw();}});
  go(readHash(),{focus:false});
  const back=async()=>{await load().catch(()=>{});const s=readHash();if(hashOf(s)!==hashOf(sel))go(s);};addEventListener('hashchange',back);addEventListener('popstate',back);
  let lost=false;every(async()=>{try{await load();if(lost){lost=false;fail('');}}catch{if(!lost)fail('BlockDevStudio is not responding. Check that it is still running.');lost=true;}},1000);
  every(async()=>{const [a,b]=await Promise.all([api('/api/chat-agents'),api('/api/task-agents')]);now={...now,agents:a};tasksFor=b;draw();},60e3);
  every(async()=>{const {files}=await api('/api/tools/files');now={...now,files};drawSide();},60e3);
})();
}
