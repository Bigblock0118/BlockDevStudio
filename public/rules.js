// The Rules page: everything agents are told, and what they may do with single commands, files and websites.
const Rules=(()=>{
const el=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
const button=(text,fn,cls)=>{const b=el('button',cls,text);b.type='button';b.onclick=fn;return b;};
const kinds={command:'Command',file:'File or folder',site:'Website'},acts={never:'Never',ask:'Ask me every time',allow:'Without asking'},hints={command:'npm install',file:'addons/ or *.tscn or project.godot',site:'docs.godotengine.org'};
const about={
  command:'The start of the command is enough. “Without asking” counts only for a plain command that begins this way. “Never” and “Ask me” catch the usual ways to write it, but a script can hide one. To be sure, set commands to Never in the table.',
  file:'Name it from the project’s top folder. A name alone counts in every folder, and * stands for any text. A closed file that a command changed anyway is put back.',
  site:'Counts for that website and everything under it, when an agent opens a page. Searches do not name a website, and Codex does not ask before it opens one.'};
const words={project:['Reading your project’s instructions','Start of each new task by Claude and Codex.'],read:['Tasks that only read','Every agent, when it may not change files.'],edit:['Tasks that change files in a copy','Every agent.'],direct:['Changing your real files','Local models that may use every file on this PC.'],local:['How local models work','Models in Ollama.'],ask:['When to ask you a question','Every agent.'],
  commands:['Running commands','Agents that may run commands. Until you change it, Claude and Codex get wording that fits their own tools.'],web:['Looking things up on the web','Agents that may use the web.'],helpers:['Using subagents','Agents that may use them.'],addons:['Using skills, plugins and connectors','Agents that may use them. Until you change it, local models get wording that fits them.']};
function create(box,{call,projects,say}){
  let data=null,editing=null,shown='',files=null;
  const busy=async(b,fn)=>{say('');if(b)b.disabled=true;try{return await fn();}catch(e){say(e.message);}finally{if(b)b.disabled=false;}};
  const send=async(b,change)=>busy(b,async()=>{data=await call('/api/rules',change);editing=null;draw();return true;});
  const names=r=>(r.agents?.length?r.agents.map(a=>data.agents.find(x=>x.id===a)?.name||a).join(', '):'Every agent')+(r.project?', in '+(projects().find(p=>p.id===r.project)?.name||'a removed project'):'')+(r.skip?.length?'. Switched off for '+r.skip.map(a=>data.agents.find(x=>x.id===a)?.name||a).join(', '):'');
  // Who a rule is for: every agent unless some are picked.
  function scope(now={}){
    const set=el('fieldset','who'),chips=el('div','chips'),label=el('label','','Project'),pick=el('select');set.append(el('legend','','For which agents? Pick none for all of them.'));
    for(const a of data.agents){const l=el('label'),i=el('input');i.type='checkbox';i.value=a.id;i.checked=!!now.agents?.includes(a.id);l.append(i,el('span','',a.name));chips.append(l);}
    pick.append(new Option('Every project',''),...projects().map(p=>new Option(p.name,p.id)));pick.value=now.project||'';label.append(pick);set.append(chips,label);
    return {node:set,read:()=>({agents:[...chips.querySelectorAll('input:checked')].map(i=>i.value),project:pick.value})};
  }
  function form(parts,save,name){const f=el('form','rule edit'),row=el('div','do'),go=el('button','go','Save');go.type='submit';row.append(go,button('Cancel',()=>{editing=null;draw();}));f.setAttribute('aria-label',name);f.append(...parts,row);f.onsubmit=e=>{e.preventDefault();save(go);};return f;}
  function ruleForm(r={}){
    const l=el('label','','What should they always do, or never do?'),t=el('textarea'),who=scope(r);t.rows=4;t.maxLength=4000;t.required=true;t.value=r.text||'';t.placeholder='Use typed GDScript. Ask me before you rename a scene.';l.append(t);
    return form([l,who.node],b=>send(b,{do:'rule',...(r.id?{id:r.id}:{}),...(r.off?{off:true}:{}),text:t.value,...who.read()}),'Rule');
  }
  function stepForm(r={kind:'command',act:'never'}){
    const row=el('div','three'),kind=el('select'),act=el('select'),match=el('input'),note=el('p','note'),who=scope(r),field=(name,x)=>{const l=el('label','',name);l.append(x);return l;};
    for(const [v,n] of Object.entries(kinds))kind.append(new Option(n,v));match.required=true;match.maxLength=300;match.spellcheck=false;match.autocomplete='off';match.value=r.match||'';kind.value=r.kind;
    const fit=()=>{const was=act.value||r.act;act.replaceChildren(...Object.entries(acts).filter(([v])=>v!=='allow'||kind.value!=='file').map(([v,n])=>new Option(n,v)));act.value=[...act.options].some(o=>o.value===was)?was:'never';match.placeholder=hints[kind.value];note.textContent=about[kind.value];};kind.onchange=fit;fit();
    row.append(field('Kind',kind),field('Which one',match),field('Agents may do this',act));
    return form([row,note,who.node],b=>{if(act.value==='allow'&&!confirm(kind.value==='command'?'Let agents run commands that start with “'+match.value.trim()+'” without asking you? They run on this PC as you, for Codex also outside its sandbox.':'Let agents open pages on '+match.value.trim()+' without asking you?'))return;send(b,{do:'step',...(r.id?{id:r.id}:{}),kind:kind.value,match:match.value,act:act.value,...who.read()});},'Rule for a command, file or website');
  }
  const empty=text=>el('p','note',text),key=(kind,id)=>kind+(id||'');
  function tools(kind,r,extra=[]){const row=el('div','do'),what=r.text||r.match;const e=button('Edit',()=>{editing=key(kind,r.id);draw();}),x=button('Remove',()=>{if(confirm('Remove this rule?'))send(x,{do:'drop',id:r.id});});e.setAttribute('aria-label','Edit: '+what.slice(0,60));x.setAttribute('aria-label','Remove: '+what.slice(0,60));row.append(...extra,e,x);return row;}
  function mine(){
    const part=el('div','part');part.append(el('h3','','Your own rules'),el('p','note','Agents get these at the start of each new task and chat, before anything the project says.'));
    for(const r of data.rules){
      if(editing===key('rule',r.id)){part.append(ruleForm(r));continue;}
      const c=el('article','rule'+(r.off?' off':'')),l=el('label','on'),i=el('input');i.type='checkbox';i.checked=!r.off;i.onchange=()=>send(i,{do:'rule',id:r.id,text:r.text,agents:r.agents||[],project:projects().some(p=>p.id===r.project)?r.project:'',off:!i.checked});l.append(i,el('span','',r.off?'Off':'On'));c.append(el('p','says',r.text),el('small','',names(r)),tools('rule',r,[l]));part.append(c);
    }
    if(!data.rules.length&&editing!=='rule')part.append(empty('No rules of your own yet.'));part.append(editing==='rule'?ruleForm():button('Add a rule',()=>{editing='rule';draw();},'go'));return part;
  }
  function steps(){
    const part=el('div','part');part.append(el('h3','','Commands, files and websites'),el('p','note','The app holds agents to these while they work. A Never wins over an Ask, and an Ask over Without asking.'));
    for(const r of data.steps){
      if(editing===key('step',r.id)){part.append(stepForm(r));continue;}
      const c=el('article','rule'),h=el('p','says');h.append(el('span','act '+r.act,acts[r.act]),el('code','',r.match));c.append(h,el('small','',kinds[r.kind]+' · '+names(r)),tools('step',r));part.append(c);
    }
    if(!data.steps.length&&editing!=='step')part.append(empty('No rules for single commands, files or websites yet.'));part.append(editing==='step'?stepForm():button('Add one',()=>{editing='step';draw();},'go'));
    const l=el('label','set'),w=el('div'),i=el('input');i.type='checkbox';i.checked=data.acts;w.append(el('b','','Wait for me when a file can run things or steer agents'),el('small','','Such as AGENTS.md, project.godot, add-ons, scripts and workflows. With this on, such a change is never added, tested, posted or merged by itself. Files that look like keys always wait.'));
    i.onchange=()=>{if(!i.checked&&!confirm('Let changes to such files go through like any other, where you allowed that? One agent could then change what the others are told, or add something that runs on this PC, before you have looked at it.')){i.checked=true;return;}send(i,{do:'acts',on:i.checked});};l.append(w,i);part.append(l);return part;
  }
  async function open(id){shown=id;files=null;editing=null;draw();try{const got=await call('/api/rules/files/'+encodeURIComponent(id));if(shown===id){files=got;draw();}}catch(e){say(e.message);}}
  function inProjects(){
    const part=el('div','part'),places=[...projects().map(p=>[p.id,p.name]),...(data.vault?[['vault','The studio vault']]:[])];part.append(el('h3','','Files in your projects'),el('p','note','What each project itself tells agents. Everyone who shares the project gets these too.'));
    if(!places.length){part.append(empty('Add a project first.'));return part;}
    const l=el('label','pick','Project'),s=el('select');s.append(...places.map(([v,n])=>new Option(n,v)));s.value=shown;s.onchange=()=>open(s.value);l.append(s);part.append(l);if(!files){part.append(empty('Reading its files.'));return part;}
    const there=files.filter(f=>f.there),free=files.filter(f=>!f.there&&!f.problem);
    for(const f of there){
      const c=el('article','rule'),row=el('div','do');c.append(el('b','',f.name),el('small','','Read by '+f.readBy+'.'));if(f.problem){c.append(el('p','note',f.problem));part.append(c);continue;}
      if(editing===key('file',f.name)){part.append(fileForm(f));continue;}
      if(!f.saved)c.append(el('p','wait','Not saved in Git yet. Agents that change files work from the saved version, so they do not get this text.'));
      row.append(button('View and edit',()=>{editing=key('file',f.name);draw();}));if(!f.saved){const g=button('Save it in Git',()=>{if(confirm('Save '+f.name+' in Git now? Only this file goes in, on this computer.'))busy(g,async()=>{files=await call('/api/rules/files/'+encodeURIComponent(shown),{do:'commit',name:f.name,confirm:true});draw();});},'go');row.append(g);}c.append(row);part.append(c);
    }
    const adding=free.find(f=>editing===key('file',f.name));if(adding)part.append(fileForm(adding));
    else if(free.length){const row=el('div','do add'),pick=el('select');pick.setAttribute('aria-label','File to make');pick.append(...free.map(f=>new Option(f.name+' ('+f.readBy+')',f.name)));row.append(pick,button('Make this file',()=>{editing=key('file',pick.value);draw();}));part.append(row);}
    return part;
  }
  function fileForm(f){
    const l=el('label','',f.name),t=el('textarea','long');t.rows=18;t.spellcheck=false;t.value=f.text;l.append(t);
    return form([l],b=>busy(b,async()=>{files=await call('/api/rules/files/'+encodeURIComponent(shown),{name:f.name,text:t.value,was:f.mark});editing=null;draw();}),f.name);
  }
  function standard(){
    const part=el('div','part');part.append(el('h3','','The app’s own rules'),el('p','note','The words the app gives agents by itself. Changing them changes what agents are told, not what the app lets them do. That is set in Roles and permissions and in the list above.'));
    for(const [k,[name,when]] of Object.entries(words)){
      const own=data.words[k],d=el('details','rule'),s=el('summary');s.append(el('b','',name));if(own)s.append(el('span','act ask','Changed by you'));d.append(s,el('small','',when));
      const t=el('textarea','long'),row=el('div','do'),save=button('Save',()=>send(save,{do:'word',key:k,text:t.value}),'go');t.rows=6;t.maxLength=8000;t.value=own||data.standard[k];t.setAttribute('aria-label',name);row.append(save);if(own){const back=button('Back to the standard words',()=>send(back,{do:'word',key:k,text:null}));row.append(back);}d.append(t,row);part.append(d);
    }
    for(const f of data.fixed){const d=el('details','rule'),s=el('summary');s.append(el('b','',f.name),el('span','act','Fixed'));d.append(s,el('small','','The app reads the agent’s answer by these words, so they cannot be changed.'),el('pre','',f.text));part.append(d);}
    return part;
  }
  function draw(){
    if(!data)return;const open=new Set([...box.querySelectorAll('details[open] summary b')].map(b=>b.textContent));box.replaceChildren(mine(),steps(),inProjects(),standard());
    for(const d of box.querySelectorAll('details'))if(open.has(d.querySelector('b').textContent))d.open=true;box.querySelector('form.rule textarea,form.rule input[maxlength]')?.focus({preventScroll:true});
  }
  return {async show(){if(editing)return;try{data=await call('/api/rules');const all=[...projects().map(p=>p.id),...(data.vault?['vault']:[])];if(!all.includes(shown))shown=all[0]||'';draw();if(shown)await open(shown);}catch(e){say(e.message);}}};
}
return {create};
})();
