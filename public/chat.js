// One conversation: messages, suggested steps as cards, and a box to write in.
// call(url, body) talks to the app. data() gives {chats, projects, vaults, agents, running}.
const Chat=(()=>{
const el=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
const button=(text,fn,cls)=>{const b=el('button',cls,text);b.type='button';b.onclick=fn;return b;};
const names={claude:'Claude',codex:'Codex',gemini:'Gemini',copilot:'Copilot',grok:'Grok',ollama:'Local model'};
const starters={
  supervisor:['Which model should do what in each project?','How can I use less of my paid plans?','Plan this for me: '],
  secretary:['Tell Claude to ','What needs me right now?','What should we work on next?','Which agent has usage left?'],
  designer:['A mossy stone dungeon','A cozy bakery with a warm oven','A warehouse with dusty shelves','A stormy purple sky'],
  janitor:['Put away old finished tasks','Find loose or duplicate files','Suggest a tidier folder layout'],chat:[]};
const about={
  supervisor:'Tell it what you want done, or ask who should do what. It gets the chart, your project names, task titles, results and usage. It splits the work up, and gives each part to the agent that fits.',
  secretary:'Asks go to the AI you pick, with your project names, task titles, questions and usage. Tell it what to pass on and to whom, such as “Tell Codex to look for slow scenes in my game”. Each step waits for your click, unless you switch on starting right away below.',
  janitor:'Only cleans and organizes. It suggests steps, and nothing moves until you click. Nothing is deleted, and each step can be undone.',
  designer:'Describe a room style or a sky, and the agent draws it. You see each design before you keep it.',
  chat:'A plain conversation. It cannot see your projects or change files.'};
const plain={embed:(box,want,alt)=>box.append(alt||want),link:(box,want,words)=>{if(/^https:/i.test(want)){const a=el('a','',words);a.href=want;a.target='_blank';a.rel='noopener noreferrer';box.append(a);}else box.append(words);}};
const drafts=new Map(),trays=new Map();
// One suggested step. act(choice) runs after a press on one of its buttons.
function cardBox(k,{act:run,preview=null,resized=()=>{}}){
  const b=el('div','c-card '+k.status),row=el('div','c-do');b.append(el('b','',k.label));if(k.design&&preview)b.append(preview(k));if(k.detail)b.append(el('p','',k.detail));if(k.why&&k.status==='open')b.append(el('p','','It did not go out by itself: '+k.why));
  if(k.more){const d=el('details');d.append(el('summary','',['new_task','plan','repeat'].includes(k.do)?'Read the instructions':k.do==='answer_task'?'Read the answer':'See the list'),el('pre','',k.more));d.ontoggle=resized;b.append(d);}
  const act=choice=>button(({do:({plan:'Start this plan',set_position:'Change the team',set_team:'Change the team',repeat:'Repeat this',stop_repeat:'Stop it',link_repo:'Add it',new_task:'Start it',answer_task:'Send it',stop_task:'Stop it',clear_tasks:'Put away',move_files:'Move them',bin_files:'Put in the bin',add_style:'Keep it',add_sky:'Keep it'})[k.do]||'Do it',skip:'No thanks',undo:'Undo'})[choice],async e=>{for(const x of row.children)x.disabled=true;await run(choice);},choice==='do'?'go':'quiet');
  if(k.status==='open')row.append(act('do'),act('skip'));else{row.append(el('span','',k.status==='skipped'?'Skipped':k.status==='busy'?'Working on it':k.result||'Done'));if(k.status==='done'&&k.undo)row.append(act('undo'));}
  b.append(row);return b;
}
function create(box,{call,data,resized=()=>{},opened=()=>{},preview=null}){
  let files=null,role='chat',id='',place='',key='',logKey='',note='';
  const log=el('div','c-log'),foot=el('div','c-foot'),err=el('p','c-err');log.setAttribute('role','log');err.setAttribute('role','alert');err.hidden=true;box.classList.add('chat');box.replaceChildren(log,err,foot);
  const chat=()=>data().chats.find(c=>c.id===id),fail=t=>{err.textContent=t||'';err.hidden=!t;resized();};
  const tell=async(url,body)=>{fail('');try{return await call(url,body);}catch(e){fail(e.message||'That did not go through. Try again.');return null;}};
  const agentsFor=()=>data().agents.filter(a=>!a.roles||a.roles.includes(role));
  const placeName=p=>p?.vault?data().vaults.find(v=>v.id===p.vault)?.name:p?.project?data().projects.find(v=>v.id===p.project)?.name:'';
  function drawLog(c){
    const busy=c&&['running','queued'].includes(c.status),now=JSON.stringify([id,c?.messages,c?.status,c?.error,busy&&data().running?.[id]?.activity]);if(now===logKey)return;logKey=now;
    const open=new Set([...log.querySelectorAll('details[open]')].map(d=>d.dataset.k)),stay=log.scrollHeight-log.scrollTop-log.clientHeight>60&&log.childElementCount;
    log.replaceChildren();if(!c){log.append(el('p','c-about',about[role]));const s=el('div','c-start');for(const t of starters[role])s.append(button(t.trim().replace(/:$/,''),()=>{if(!t.endsWith(' '))return send(t);const a=foot.querySelector('textarea');a.value=t;a.focus();}));if(s.children.length)log.append(s);}
    for(const m of c?.messages||[]){
      if(m.from==='note'){log.append(el('p','c-note',m.text));if(!m.cards)continue;}
      if(m.from==='app'){const d=el('details','c-note');d.dataset.k=m.at;d.open=open.has(m.at);d.append(el('summary','','The app told the supervisor what happened'),el('p','',m.text));log.append(d);continue;}
      const b=m.from==='note'?null:el('div','c-msg '+m.from);if(!b){}else if(m.from==='you'){b.textContent=m.text;if(m.files?.length){const keep=log.scrollHeight-log.scrollTop-log.clientHeight<60;b.append(Attach.show(c.id,m.files,()=>{if(keep)log.scrollTop=log.scrollHeight;}));}}else b.append(Markdown(m.text,plain));if(b)log.append(b);
      for(const k of m.cards||[]){const x=cardBox(k,{preview,resized,act:async choice=>{await tell('/api/chats/'+id+'/card',{at:m.at,card:k.id,choice});logKey='';show();}}),d=x.querySelector('details');if(d){d.dataset.k=m.at+k.id;d.open=open.has(d.dataset.k);}log.append(x);}
      if(m.dropped)log.append(el('p','c-note',m.dropped===1?'One suggestion was left out because it is not allowed here or no longer fits.':m.dropped+' suggestions were left out because they are not allowed here or no longer fit.'));
    }
    if(busy){const waits=c.status==='queued',a=data().running?.[id]?.activity,w=el('div','c-wait',waits?'Waits for its turn':a?.kind==='read'&&a.detail?'Looking at '+a.detail:'Thinking');w.append(button('Stop',()=>tell('/api/chats/'+id+'/stop',{}),'quiet'));log.append(w);}
    if(c?.status==='failed'){const w=el('div','c-wait bad',c.error||'That did not work.');w.append(button('Try again',()=>tell('/api/chats/'+id+'/retry',{}),'quiet'));log.append(w);}
    if(!stay)log.scrollTop=log.scrollHeight;resized();
  }
  async function send(text){
    const c=chat(),area=foot.querySelector('textarea');if(!text.trim())return;if(files?.busy){fail('A file is still being added. Try again in a moment.');return;}const extra=files?.ids.length?{files:files.ids}:{};for(const b of foot.querySelectorAll('button'))b.disabled=true;let ok;
    if(c)ok=await tell('/api/chats/'+id+'/say',{text,...extra});
    else{const pick=foot.querySelector('.c-agent'),a=agentsFor()[Number(pick?.value)||0];if(!a){fail('No agent is connected yet. Connect one in Settings.');ok=null;}
      else{try{localStorage.setItem('chat-agent-'+role,a.provider+'/'+(a.model||''));}catch{}const at=foot.querySelector('.c-place'),[kind,which]=(at?at.value:place).split(':');ok=await tell('/api/chats',{role,provider:a.provider,model:a.model,text,...extra,...(which?{place:{[kind]:which}}:{})});if(ok?.id){id=ok.id;opened(id);}}}
    if(ok)files?.clear();if(ok&&area){area.value='';drafts.delete(role+(c?id:''));}for(const b of foot.querySelectorAll('button'))b.disabled=false;key='';show();foot.querySelector('textarea')?.focus({preventScroll:true});
  }
  function drawFoot(c){
    const now=JSON.stringify([data().passOn,id,role,!!c,c?0:data().agents,c?0:[data().vaults,data().projects.map(p=>p.id)]]);if(now===key)return;key=now;
    const had=document.activeElement===foot.querySelector('textarea'),form=el('form'),input=el('textarea'),go=el('button','go','Send'),spot=role+(c?id:'');
    input.placeholder=role==='supervisor'?'What should get done?':role==='secretary'?'Ask the secretary':role==='janitor'?'What should be cleaned up?':role==='designer'?'Describe your style':'Write a message';input.setAttribute('aria-label','Message');input.maxLength=24000;input.value=drafts.get(spot)||'';input.oninput=()=>drafts.set(spot,input.value);
    input.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();form.requestSubmit();}};form.onsubmit=e=>{e.preventDefault();send(input.value);};form.append(input,go);const tray=el('div');form.append(tray);files=Attach.create(tray,{area:input,fail,changed:resized,store:trays.get(spot)||(trays.set(spot,{list:[]}),trays.get(spot))});
    const row=el('div','c-row');
    if(c){row.append(el('span','',(c.provider==='ollama'?c.model:names[c.provider])+(c.place?' · '+(placeName(c.place)||'removed place'):'')));if(role!=='chat')row.append(button('New conversation',()=>{id='';key=logKey='';fail('');opened('');show();},'quiet'));}
    else{
      const l=el('label','','Agent '),s=el('select','c-agent');const can=agentsFor();can.forEach((a,i)=>s.append(new Option(a.name,String(i))));let last='';try{last=localStorage.getItem('chat-agent-'+role)||'';}catch{}const at=can.findIndex(a=>a.provider+'/'+(a.model||'')===last);if(at>0)s.value=String(at);l.append(s);if(can.length)row.append(l);else row.append(el('span','',data().agents.length?'No agent is allowed to do this. Change it in Settings, Roles and permissions.':'No agent is connected yet.'));
      if(!['secretary','designer','supervisor'].includes(role)){const p=el('label','',role==='janitor'?'Clean up ':'About '),o=el('select','c-place');o.append(new Option(role==='janitor'?'Tasks in this app':'Nothing in particular',''));for(const v of data().projects)o.append(new Option(v.name,'project:'+v.id));for(const v of data().vaults)o.append(new Option(v.name+' (vault)','vault:'+v.id));o.value=place;if(o.selectedIndex<0)o.selectedIndex=0;o.onchange=()=>place=o.value;p.append(o);row.append(p);}
    }
    if(role==='secretary'&&data().passOn!==undefined){const l=el('label','c-pass'),i=el('input');i.type='checkbox';i.checked=data().passOn;i.onchange=()=>tell('/api/settings',{passOn:i.checked}).then(ok=>{if(!ok)i.checked=!i.checked;});l.append(i,'Start right away when I name the agent');l.title='Work that changes your real files directly still waits for your click.';row.append(l);}
    foot.replaceChildren(form,row);if(had)input.focus({preventScroll:true});
  }
  function show(){const c=chat();if(id&&!c&&data().chats.length)id='';drawFoot(chat());drawLog(chat());}
  return {show,open(r,which=''){role=r;id=which;key=logKey='';fail('');show();log.scrollTop=log.scrollHeight;},get id(){return id;},focus:()=>foot.querySelector('textarea')?.focus({preventScroll:true})};
}
return {create,card:cardBox,text:t=>Markdown(t,plain),latest:(chats,role)=>chats.find(c=>c.role===role)?.id||''};
})();
