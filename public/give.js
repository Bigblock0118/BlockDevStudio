// The place in the building where you give an agent a task. live.js tells it which projects there are.
window.Give=(()=>{
  const box=document.getElementById('give'),el=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
  const saved=k=>{try{return localStorage.getItem(k)||'';}catch{return '';}},store=(k,v)=>{try{localStorage.setItem(k,v);}catch{}}; // The same choices as on the Tasks page.
  const MAKER={claude:'Anthropic',codex:'OpenAI',gemini:'Google',copilot:'GitHub',grok:'SpaceXSI (Grok)'};
  let token='',projects=[],auto=false,agents=null,working=false,was='';
  async function api(url,b){
    for(let again=0;;again++){
      if(!token)token=(await (await fetch('/api/bootstrap')).json()).token;
      const r=await fetch(url,{method:b?'POST':'GET',headers:{'X-Forge-Token':token,...(b?{'Content-Type':'application/json'}:{})},body:b?JSON.stringify(b):undefined});if(r.status===403&&!again){token='';continue;}
      const d=await r.json();if(!r.ok)throw Error(d.error||'That did not work.');return d;
    }
  }
  const form=el('form'),text=el('textarea'),more=el('div','g-more'),picks=el('div','g-picks'),project=el('select'),agent=el('select'),edit=el('input'),editText=el('span'),tray=el('div'),note=el('p','note'),said=el('p','g-said'),go=el('button','go','Start'),later=el('button','',''),full=el('button','quiet','More choices');
  text.rows=1;text.maxLength=24000;text.placeholder='What should an agent do?';text.setAttribute('aria-label','What should an agent do?');edit.type='checkbox';go.type='submit';later.type=full.type='button';said.setAttribute('role','status');said.hidden=true;more.hidden=true;
  const field=(name,x)=>{const l=el('label','',name);l.append(x);return l;},tick=el('label','g-edit');tick.append(edit,editText);
  const doing=el('div','g-do');doing.append(full,later);picks.append(field('Project',project),field('Agent',agent),tick,doing);const foot=el('div','g-foot');foot.append(note,tray);more.append(picks,foot);form.append(text,go,more);box.append(form,said);
  const tell=(words,bad)=>{said.textContent=words||'';said.hidden=!words;said.classList.toggle('bad',!!bad);};
  const added=Attach.create(tray,{area:text,fail:m=>tell(m,true)});
  const who=()=>agents?.find(a=>a.provider+'|'+(a.model||'')===agent.value),keep=(x,list,want)=>{const now=x.value||want;x.replaceChildren(...list.map(([v,t])=>new Option(t,v)));if(list.some(o=>o[0]===now))x.value=now;};
  const link=(words,to)=>{const a=el('a','',words);a.href=to;return a;};
  function draw(){
    keep(project,projects.map(p=>[p.id,p.name]),saved('project'));if(agents)keep(agent,agents.map(a=>[a.provider+'|'+(a.model||''),a.name]),saved('agent'));
    const a=who(),p=projects.find(p=>p.id===project.value),out=!!p&&!!a?.keepOut?.includes(p.id),real=a?.provider==='ollama'&&a.reach==='pc',edits=edit.checked&&!!a?.edit;
    tick.hidden=!a?.edit;editText.textContent=real?'May change your real files, at once':'May change files, in its own copy';later.textContent=auto?'Post it':'Save for later';later.title=auto?'An agent starts it as soon as it is free':'';
    go.disabled=later.disabled=working||!a||!p||out;note.replaceChildren();
    if(!projects.length)note.append('Agents need a project. ',link('Add one','/settings#projects'));
    else if(!agents)note.append('Looking for your agents.');
    else if(!agents.length)note.append('No agent is ready here. ',link('Connect one or switch one on','/settings#agents'));
    else if(out)note.append(a.name+' is kept out of '+p.name+'. Pick another agent, or ',link('change its permissions','/settings#roles'),'.');
    else if(real&&edits)note.append('It changes your real files at once, without a copy. You can put them back from the task afterwards, except what its commands change.');
    else if(a.machine)note.append((edits?'You look at its changes before anything is added. ':'It cannot change files. ')+'What it reads goes to '+a.machine+' over your network.');
    else note.append((edits?'You look at its changes before anything is added. ':'It reads the project and reports back. ')+(MAKER[a.provider]?'What it reads goes to '+MAKER[a.provider]+' and uses your plan.':'It uses a model on this PC, so it costs nothing.'));
  }
  const opened=()=>{if(more.hidden){more.hidden=false;draw();void look();}};
  async function look(){try{const list=await api('/api/task-agents'),key=JSON.stringify(list);if(key!==was){was=key;agents=list;draw();}}catch{}}
  async function send(start){
    const prompt=text.value.trim(),a=who(),p=projects.find(p=>p.id===project.value);if(!prompt){opened();text.focus();return;}if(added.busy){tell('A file is still being added. Try again in a moment.',true);return;}if(working||!a||!p){opened();return;}
    const line=prompt.split('\n')[0].trim(),title=line.length>90?line.slice(0,88).replace(/\s+\S*$/,'')+'…':line,name=a.model||a.name.replace(/ \(.*\)$/,'');working=true;tell('');draw();let made=null;
    try{
      made=await api('/api/tasks',{title,prompt,projectId:p.id,provider:a.provider,model:a.model,edit:edit.checked&&!!a.edit,files:added.ids});text.value='';text.style.height='';added.clear();edit.checked=false;
      if(start){await api('/api/tasks/'+made.id+'/run',{confirm:true});const t=(await api('/api/state')).state.tasks.find(t=>t.id===made.id);tell(t?.status==='queued'?'Added. '+name+' starts on it when another agent is done.':name+' is on it in '+p.name+'.');}
      else tell(auto?'Posted. '+name+' starts on it when it is free.':'Saved. Start it any time from the Tasks page.');
    }catch(e){tell(made?'The task is saved, but it did not start. '+e.message:e.message,true);}
    working=false;draw();text.focus({preventScroll:true});
  }
  form.onsubmit=e=>{e.preventDefault();void send(true);};later.onclick=()=>void send(false);
  text.onfocus=opened;text.oninput=()=>{tell('');text.style.height='auto';text.style.height=Math.min(220,text.scrollHeight+2)+'px';};text.onkeydown=e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();form.requestSubmit();}};
  project.onchange=()=>{store('project',project.value);draw();};agent.onchange=()=>{store('agent',agent.value);draw();};edit.onchange=draw;
  // The Tasks page has the rest: model, effort, and handing the change on to a checker. Your words go along.
  full.onclick=()=>{
    if(added.ids.length||added.busy){tell('Files stay here. Take them off first, and add them again on the Tasks page.',true);return;}
    if(text.value.trim())try{sessionStorage.setItem('draft',JSON.stringify({text:text.value,project:projects.find(p=>p.id===project.value)?.name||'',edit:edit.checked}));text.value='';text.style.height='';}catch{}Panel.open('/');
  };
  function open(id=''){
    if(id&&projects.some(p=>p.id===id)){project.value=id;store('project',id);}opened();draw();box.scrollIntoView({block:'nearest'});text.focus({preventScroll:true});
  }
  const asked=()=>{if(location.hash==='#give')open();};addEventListener('hashchange',asked);
  let first=true;
  return {open,show(list,starts){const key=JSON.stringify([list.map(p=>[p.id,p.name]),starts]);if(box.dataset.key===key)return;box.dataset.key=key;projects=list;auto=!!starts;box.hidden=false;draw();if(first){first=false;void look();setInterval(()=>void look(),60e3);asked();}}};
})();
