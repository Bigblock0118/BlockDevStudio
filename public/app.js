{
const $=id=>document.getElementById(id),el=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
const button=(text,fn,cls)=>{const b=el('button',cls,text);b.type='button';b.onclick=fn;return b;};
const runs={claude:'Claude',codex:'Codex',gemini:'Gemini',copilot:'Copilot',grok:'Grok',ollama:'Local model',goose:'Goose',opencode:'OpenCode',qwen:'Qwen Code',aider:'Aider'},maker={claude:'Anthropic',codex:'OpenAI',gemini:'Google',copilot:'GitHub',grok:'SpaceXSI (Grok)'},agentNow=id=>agents?.find(a=>a.provider===id&&(!a.model||a.model===$('agent').value.split('|').slice(1).join('|'))),canEdit=id=>!!agentNow(id)?.edit,names={...runs,cursor:'Cursor'},openWork=t=>['open','review'].includes(t.work?.state),OPEN=['running','cancelling','answered'];
let token='',state={projects:[],tasks:[],chats:[]},running={},asks=[],agents=null,limits=null,was='',opened='',shown='',many=6,failed=[],git=new Map();
const say=t=>{$('notice').textContent=t||'';$('notice').hidden=!t;if(t)$('notice').scrollIntoView({block:'nearest'});};
async function api(url,b){if(!token)token=(await (await fetch('/api/bootstrap')).json()).token;const res=await fetch(url,{method:b?'POST':'GET',headers:{'X-Forge-Token':token,...(b?{'Content-Type':'application/json'}:{})},body:b?JSON.stringify(b):undefined});if(res.status===403)token='';const d=await res.json();if(!res.ok)throw Error(d.error||'That did not work.');return d;}
const projectOf=t=>state.projects.find(p=>p.id===t.projectId),ago=t=>{const m=Math.round((Date.now()-Date.parse(t))/6e4);return !t?'':m<1?'just now':m<60?m+' min ago':m<1440?Math.round(m/60)+' h ago':new Date(t).toLocaleDateString([],{month:'short',day:'numeric'});};
const act=async(t,what,b={})=>{say('');try{await api('/api/tasks/'+t.id+'/'+what,b);await load();return true;}catch(e){say(e.message);return false;}};
const face=p=>{const c=el('canvas');Office.portrait(c,p);c.setAttribute('aria-hidden','true');return c;};
const verbs={read:'Reading',run:'Running',write:'Writing',think:'Thinking',talk:'Talking',pr:'Opening a pull request'};
function about(t){
  const at=projectOf(t)?.name||(t.projectId?'Removed project':'No project');
  if(t.status==='waiting'&&t.ask?.helper)return at+' · Asks '+t.ask.who+': '+t.ask.question;
  if((t.status==='queued'||t.rest)&&t.wait)return at+' · '+t.wait;
  if(t.status==='waiting')return t.ask?.question||'Needs your answer';
  if(Flow.moving(t)&&!running[t.id]&&!['answered','waiting','queued'].includes(t.status))return at+' · '+Flow.says(t,names);
  if(t.status==='review'&&t.flow&&t.flow.state!=='off')return at+' · '+Flow.says(t,names);
  if(t.status==='answered'&&t.ask?.by)return at+' · Has the report, starts fixing next';
  if(t.work?.inTest)return at+' · In local test version';
  const last=t.autoAdds?.at(-1);if(last&&t.work?.state==='added'&&last.after===t.work.after)return at+' · Added automatically '+ago(last.at);
  if(t.status==='review'&&t.pull)return at+' · Repaired pull request '+t.pull.number+'. Look before it is sent';
  if(t.status==='review')return at+' · Changed '+t.work.files+(t.work.files===1?' file':' files')+' in its own copy. Your project is unchanged';
  if(t.status==='completed'&&Posts.open(t))return at+(t.pull?.do==='look'?' · Good to merge. Waits for your yes':' · Wants to post on GitHub');
  if(t.checkOf&&!running[t.id]&&t.status==='completed')return at+' · Checked another agent’s change '+ago(t.finishedAt);
  if(t.status==='failed')return at+' · '+(runs[t.provider]?'Stopped with an error ':'BlockDevStudio cannot run '+names[t.provider]+' yet. Failed ')+ago(t.finishedAt);
  if(t.status==='answered')return at+' · Has your answer, starts next';
  if(stepOf(t))return at+' · Waits for your yes to '+stepOf(t).what;
  if(running[t.id]){const a=running[t.id].activity;return at+' · '+(t.status==='cancelling'?'Stopping':(verbs[a?.kind]||'Working')+(a?.detail?' '+a.detail:''));}
  if(t.go)return at+' · Starts when the agent before it is done';
  return at+' · '+({completed:'Finished ',cancelled:'Stopped ',interrupted:'Cut off when the app closed '}[t.status]||'Saved ')+ago(t.finishedAt||t.createdAt);
}
function card(t,...tools){const c=el('article','task '+t.status),n=button(t.title,()=>open(t.id),'name'),d=el('div','do');d.append(...tools);c.append(face(t.provider),n,el('small','',about(t)),d);return c;}
const link=(text,to,cls='btn')=>{const a=el('a',cls,text);a.href=to;return a;};
// Buttons to open a project in the programs that are for it.
let programs=null;
const opens=p=>(programs?.tools||[]).filter(t=>t.path&&t.projects&&programs.projects[p.id]?.includes(t.id)).map(t=>{const b=button('Open in '+t.name.replace('Visual Studio Code','VS Code'),async()=>{say('');try{let r=await api('/api/tools/'+t.id+'/open',{project:p.id});if(r.gap&&confirm(p.name+' was last saved with Godot '+r.gap.project+', and yours is '+r.gap.program+'. Opening it can change its files, and other people’s '+r.gap.project+' may then not open it. Save it in Git first. Open it anyway?'))r=await api('/api/tools/'+t.id+'/open',{project:p.id,agreed:true});}catch(e){say(e.message);}});b.className='text';b.dataset.key=t.id+p.id;return b;});
const auto=()=>!!state.team?.auto;
function testVersion(card,p,game){
  const v=p.testVersion;
  if(!v){if(p.autoAdd&&p.testOnly)card.append(el('small','','Local test version · No changes yet'));return;}
  const act=async(action,question,task)=>{
    if(question&&!confirm(question))return;
    const send=agreed=>api('/api/projects/'+p.id+'/test-version/'+action,{path:p.path,head:v.head,confirm:true,task,agreed});
    say('');
    try{
      const r=await send(false);
      if(r.gap){if(!confirm('Saved with Godot '+r.gap.project+'. Play with '+r.gap.program+'?'))return;await send(true);}
      if(action==='play')goTo('/godot#'+p.id);
      if(action==='sync')say('The local test version includes the latest project commits.');
      await load();await status();
    }catch(e){say(e.message);await load();}
  };
  card.append(el('b','','Local test version · '+v.head.slice(0,8)));
  for(const e of v.entries){
    const row=el('div');
    row.append(button(e.title,()=>open(e.task),'text'),el('small','','Made by '+names[e.maker]+(e.checker==='you'?' · Added by you':' · Checked by '+names[e.checker])),button('Take out',()=>act('remove','Return “'+e.title+'” to review? Later changes based on it must come out first. Use Reapply edits in each task to restore them without this change. Conflicts need review.',e.task)));
    card.append(row);
  }
  const tools=el('div');
  if(game)tools.append(button('Play test version',()=>act('play','Run the local test version with Godot on this PC?')));
  tools.append(button('Sync project commits',()=>act('sync')),button('Move all to project',()=>act('promote','Add all '+v.entries.length+' test changes to '+p.name+' on '+v.branch+' locally? Nothing will be pushed.')));
  card.append(tools);
}
function work(){
  const project=$('work-project').value, inProject=id=>!project||id===project;
  const tasks=state.tasks.filter(t=>inProject(t.projectId)),inFlow=new Set(state.tasks.filter(t=>t.flow).map(t=>t.id));
  const live=t=>OPEN.includes(t.status)||t.status==='waiting'&&t.ask?.helper||Flow.moving(t)&&t.status==='review'||t.status==='queued'&&t.go;
  const needsAll=state.tasks.filter(t=>stepOf(t)||t.status==='waiting'&&!t.ask?.helper||t.status==='review'&&!Flow.moving(t)||t.status==='completed'&&Posts.open(t));
  const heldAll=tasks.filter(t=>t.status==='failed'&&!t.dismissed);
  const needs=needsAll.filter(t=>inProject(t.projectId)),busy=tasks.filter(t=>live(t)&&!stepOf(t)),saved=tasks.filter(t=>t.status==='queued'&&!t.go);
  const done=tasks.filter(t=>!(t.checkOf&&t.status==='completed'&&inFlow.has(t.checkOf))&&!(t.status==='completed'&&Posts.open(t))&&['completed','cancelled','interrupted'].includes(t.status)||t.status==='failed'&&t.dismissed);
  const chats=(state.chats||[]).filter(c=>inProject(c.place?.project)&&['running','queued'].includes(c.status));
  const fill=(id,list)=>{const box=$(id).querySelector('.cards'),at=document.activeElement?.closest('.cards')===box?[...box.querySelectorAll('button,a')].indexOf(document.activeElement):-1;$(id).hidden=!list.length;box.replaceChildren(...list);if(at>=0)box.querySelectorAll('button,a')[at]?.focus();};
  fill('needs',needs.map(t=>stepOf(t)?card(t,button('Look and answer',()=>open(t.id),'go'),button('Stop',()=>act(t,'cancel'))):t.status==='review'?card(t,button('Look at changes',()=>open(t.id),'go')):t.status==='completed'?card(t,button('Look at the post',()=>open(t.id),'go')):card(t,link('Answer','/live#'+t.id,'btn go'))));
  fill('held',heldAll.map(t=>card(t,...(runs[t.provider]?[button('Try again',()=>act(t,'retry',{confirm:true}),'go')]:[]),button('Dismiss',()=>act(t,'dismiss')))));
  failed=heldAll;$('clear').hidden=failed.length<3;$('held').querySelector('h2').textContent='On hold ('+failed.length+')';
  $('clear').textContent=project?'Dismiss failed in this project':'Dismiss all failed';
  fill('now',[...busy.sort((a,b)=>!!running[b.id]-!!running[a.id]).map(t=>t.status==='review'?card(t,button('Stop handing on',()=>act(t,'changes/flow',{on:false}))):card(t,...(t.rest&&!state.halt?[button('Try now',()=>act(t,'run',{confirm:true}))]:[]),button(t.go&&t.status==='queued'?'Not now':'Stop',()=>act(t,'cancel')))),...chats.map(c=>{const x=el('article','task');x.append(face(c.provider),link(c.title,['secretary','janitor'].includes(c.role)?'/live#'+c.role:c.role==='designer'?'/settings#look':c.role==='supervisor'?'/team':'/chats#'+c.id,'name'),el('small','',c.status==='running'?'Answering your chat':'Your chat waits for its turn'));return x;})]);
  fill('saved',saved.map(t=>card(t,button('Start',()=>act(t,'run',{confirm:true}),'go'),...(auto()&&!t.hold?[button('Hold',()=>act(t,'cancel'))]:[]),button('Delete',()=>remove(t)))));
  fill('done',done.slice(0,many).map(t=>card(t,button('Open',()=>open(t.id)))));$('done').hidden=false;$('more').hidden=done.length<=many;if(!done.length)$('done').querySelector('.cards').append(el('p','empty',project?'No finished tasks for this project.':'Finished work shows up here, with each agent’s answer.'));
  const q=state.paused,held=state.tasks.filter(t=>t.rest).length;$('stilled').hidden=!q||!!state.halt;if(q)$('stilled').querySelector('span').textContent=(q.by==='supervisor'?'The supervisor paused ':'You paused ')+(q.projects.length?'work on '+q.projects.map(id=>state.projects.find(p=>p.id===id)?.name||'a removed project').join(', '):'all work')+(q.why?': '+q.why.replace(/[.!?]+$/,''):'')+'. Tasks go on where they were when the pause ends.';$('halted').hidden=!state.halt;$('halted').querySelector('span').textContent='All tasks are stopped, and nothing starts by itself. '+(held?(held===1?'1 task goes':held+' tasks go')+' on when you press Go on.':'Press Go on when you are ready.');$('stop-all').hidden=!!state.halt;
  $('now').querySelector('h2').textContent='Working now ('+(busy.length+chats.length)+')';
  $('needs').querySelector('h2').textContent='Needs you ('+needs.length+')';
  $('saved').querySelector('h2').textContent=(auto()?'Posted':'Saved for later')+' ('+saved.length+')';
  $('done').querySelector('h2').textContent='Finished ('+done.length+')';
  const all=$('all-attention'),count=needsAll.length+state.tasks.filter(t=>t.status==='failed'&&!t.dismissed).length;
  all.hidden=!project;all.textContent=(count===1?'1 task needs you':count+' tasks need you')+' across all projects';
  document.title=(count?'('+count+') ':'')+'BlockDevStudio';
}
let filterOptions='';
function render(){
  $('later').textContent=auto()?'Post it':'Save for later';$('later').title=auto()?'An agent starts it as soon as it is free':'';
  const options=[['','All projects'],...state.projects.map(p=>[p.id,p.name])],key=JSON.stringify(options);
  if(key!==filterOptions){filterOptions=key;keep($('work-project'),options,saved('home-project-filter'));}
  work();
  $('projects').querySelector('.cards').replaceChildren(...state.projects.map(p=>{const c=el('article','project'),g=git.get(p.id),d=el('div');d.append(...(programs?.projects[p.id]?.includes('godot')?[link('Run and test','/godot#'+p.id,'')]:[]),link('Test builds','/builds#'+p.id,''),link('See its rooms','/live',''),...opens(p));c.append(el('b','',p.name),el('small','',!g?'Checking its files':g.missing?'Its folder is gone. Point to it in Settings, Projects':!g.available?'Not in Git yet, so agents cannot work here':'On '+g.branch+(g.dirty?', '+g.changed+(g.changed===1?' unsaved change':' unsaved changes'):', nothing unsaved')),d);testVersion(c,p,programs?.projects[p.id]?.includes('godot'));return c;}));
  if(!state.projects.length)$('projects').querySelector('.cards').append(el('p','empty','Add your first project so agents have something to work on.'));
  picks();detail();
}
const keep=(box,options,want)=>{const now=box.value||want;box.replaceChildren(...options.map(([v,t])=>new Option(t,v)));if(options.some(o=>o[0]===now))box.value=now;};
let needs='',forCard=null,submitting=false,restored=false,incoming=null;
const hasDraft=()=>!!$('prompt').value.trim()||added.busy||added.ids.length>0;
function readDraft(key){
  try{const d=JSON.parse(sessionStorage.getItem(key));return typeof d?.text==='string'?d:null;}catch{return null;}
}
function rememberDraft(){
  if(!restored)return;
  try{
    if(!hasDraft()){sessionStorage.removeItem('home-draft');return;}
    const p=state.projects.find(p=>p.id===$('project').value);
    sessionStorage.setItem('home-draft',JSON.stringify({
      text:$('prompt').value,rows:$('prompt').rows,project:p?.name||needs,projectId:p?.id,
      card:p&&forCard?.project===p.id?forCard.id:undefined,edit:$('edit').checked,files:added.files
    }));
  }catch{}
}
function fillDraft(d,returning=false){
  const p=state.projects.find(p=>returning||d.projectId?p.id===d.projectId:p.name.toLowerCase()===String(d.project).toLowerCase());
  needs=p||!d.project?'':String(d.project).slice(0,80);
  forCard=p&&typeof d.card==='string'?{id:d.card,project:p.id}:null;
  if(p)$('project').value=p.id;
  $('prompt').value=d.text;
  $('prompt').rows=returning?d.rows||3:9;
  $('edit').checked=d.edit===true;
  if(!returning)tuned='';
  picks();
  added.restore(returning?d.files:[]);
}
function clearIncoming(){
  incoming=null;
  try{sessionStorage.removeItem('draft');}catch{}
  $('incoming-draft').hidden=true;
}
function openIncoming(){
  if(submitting||!incoming)return;
  if(added.busy){say('Wait for the files to finish adding before opening the new task.');return;}
  if(hasDraft()&&!confirm('Replace the current draft and remove its attachments from the form?'))return;
  fillDraft(incoming);
  clearIncoming();
  rememberDraft();
  $('prompt').focus();
  $('prompt').setSelectionRange(0,0);
}
function draft(){
  incoming=readDraft('draft');
  if(!incoming){$('incoming-draft').hidden=true;return;}
  if(!hasDraft()&&!submitting){openIncoming();return;}
  $('incoming-note').textContent=incoming.project?'A task for '+String(incoming.project).slice(0,80)+' is ready to open.':'A new task is ready to open.';
  $('incoming-draft').hidden=false;
}
// Model and effort for this one task. They start at what is set for the agent.
const levels={none:'None',minimal:'Minimal',low:'Low',medium:'Medium',high:'High',xhigh:'Extra high',persistent:'Persistent',max:'Maximum',ultra:'Ultra'};let tuned='';
const modelNow=()=>($('model-name').hidden?$('model').value:$('model-name').value.trim());
function tune(who){
  const a=agents?.find(a=>a.provider===who),k=a?.offered,show=!!k&&(k.models.length>0||k.typed||k.efforts.length>0);$('tune').hidden=!show;if(!show){tuned='';return;}
  const key=JSON.stringify([who,k,a.now]);if(key!==tuned){tuned=key;$('model').replaceChildren(new Option(a.now.model?'As in Settings ('+(k.models.find(m=>m.id===a.now.model)?.name||a.now.model)+')':a.free?'Choose a model':'As in Settings',''),...k.models.map(m=>new Option(m.name,m.id)));$('model').hidden=!!k.typed;$('model-name').hidden=!k.typed;$('model-name').value='';$('model-name').placeholder=a.now.model?'As in Settings ('+a.now.model+')':'As in Settings';$('model').parentNode.hidden=!k.models.length&&!k.typed;$('effort').value='';}
  const m=modelNow(),was=$('effort').value,list=k.effortNeedsModel&&!m&&!a.now.model?[]:k.models.find(x=>x.id===(m||a.now.model))?.efforts||k.efforts;$('effort').parentNode.hidden=!list.length;$('effort').replaceChildren(new Option(m?'The model’s own standard':a.now.effort?'As in Settings ('+(levels[a.now.effort]||a.now.effort)+')':'As in Settings',''),...list.map(e=>new Option(levels[e]||e,e)));$('effort').value=list.includes(was)?was:'';
  const say=[k.models.find(x=>x.id===(m||a.now.model))?.name||m||a.now.model,$('effort').value?levels[$('effort').value]||$('effort').value:!m&&a.now.effort?levels[a.now.effort]||a.now.effort:''].filter(Boolean);$('tune').querySelector('summary').textContent='Model and effort: '+(say.length?say.join(', '):a.free?'choose a model first':'standard');
}
const saved=k=>{try{return localStorage.getItem(k)||'';}catch{return '';}},store=(k,v)=>{try{localStorage.setItem(k,v);}catch{}};
function picks(){
  keep($('project'),[...(needs?[['','Choose a project']]:[]),...state.projects.map(p=>[p.id,p.name])],saved('project'));if(needs)$('project').value='';if(!state.projects.length)$('project').replaceChildren(new Option('No projects yet',''));
  if(agents)keep($('agent'),agents.map(a=>[a.provider+'|'+(a.model||''),a.name]),saved('agent'));
  const [who]=$('agent').value.split('|'),p=state.projects.find(p=>p.id===$('project').value),local=who==='ollama',none=agents&&!agents.length,out=!!p&&!!agents?.find(a=>a.provider===who)?.keepOut?.includes(p.id),blocked=!!none||!!needs||out||!local&&!p||local&&$('edit').checked&&canEdit(who)&&!p&&agentNow(who)?.reach!=='pc';
  const testing=p?.autoAdd&&p.testOnly,direct=local&&!testing&&agentNow(who)?.reach==='pc';
  tune(who);$('edit-row').hidden=!canEdit(who)||!!none;$('edit-row').querySelector('span').textContent=testing?'Let it change files in a copy of the local test version.':direct?'Let it change files. It changes your real files at once, without a copy.':'Let it change files, in its own copy of the project. You look at the changes before anything is added.';const edits=$('edit').checked&&canEdit(who);handing(who,p,edits&&!direct);
  const n=$('agent-note');n.replaceChildren();
  if(none)n.append('No agent is ready here. ',link('Connect one or switch one on','/settings#agents',''));
  else if(needs)n.append('This task is for '+needs+'. ',link('Add its folder as a project first','/settings#projects',''),', or choose the project it should go to.');
  else if(out)n.append(names[who]+' is kept out of '+p.name+'. Pick another agent, or ',link('change its permissions','/settings#roles',''),'.');
  else if(!local&&!p)n.append('Agents need a project. ',link('Add one','/settings#projects',''));
  else if(local){
    const a=agentNow(who),pc=direct,on=a?.machine,runs='Runs on '+(on||'this PC'),also=p?.notes?' and '+p.name+'’s shared notes':'';
    n.textContent=!a?.tools?runs+' and sees only what you write here'+also+'. This model cannot open files.':edits?pc?runs+' and changes your real files'+(on?' on this PC':'')+' at once, wherever you ask. You can put them back from the task afterwards, except what its commands change.':runs+', reads '+(p?.name||'the project')+also+' and works in a separate copy. You look at the change first.':pc?runs+' and can read any file on '+(on?'this PC':'it')+(p?', starting in '+p.name:'')+'. It cannot change files.':p?runs+' and reads '+p.name+also+'.'+(on?'':' Nothing leaves this PC.')+' It cannot change files.':runs+' and sees only what you write here.';if(on)n.append(' What it gets to see goes to '+on+' over your network.');
  }
  else if(who)n.textContent=names[who]+' reads the project'+(p?.notes?' and its shared notes':'')+(edits?', works in a separate copy, and cannot push or merge.'+(git.get(p?.id)?.dirty?' Your unsaved changes are not in that copy.':''):' and reports back. It cannot change files.')+(agentNow(who)?.free?' It uses a model on this PC, so it costs nothing.'+(agentNow(who).web?' It can look things up on the web, and that part leaves this PC.':' Nothing leaves this PC.'):' Start sends what it reads to '+maker[who]+' and uses your plan.')+((who==='gemini'||agentNow(who)?.free)&&!edits&&git.get(p?.id)?.dirty?' It reads your last saved version, without your unsaved changes.':'');
  const f=flowNow();if(f&&!blocked)n.append((f.checkModel?' A local model checks the change, which costs nothing. It misses more than the paid agents do.':' The check sends the change to '+maker[f.check]+' and uses that plan too, once for each version.')+(f.tests==='auto'?' Its tests run the changed code on this PC before you have looked at it, except when it changes files that can run things.':''));
  if(forCard&&p?.id===forCard.project)n.append(' This is for a card on your board, which moves along when the agent starts.');
  goOn(p);if($('after').value)n.append(' It also gets '+((state.chats||[]).some(c=>c.id===$('after').value)?'that chat.':'that earlier task and its answer.'));
  const cannotStart=startStatus(who,p,direct,edits);
  $('later').disabled=blocked||!agents||submitting;
  $('start').disabled=$('later').disabled||cannotStart;
}
// A new task knows nothing of the ones before it, so the person can pick one that this one goes on from.
let afterKey='',wanted='';try{wanted=sessionStorage.getItem('home-after')||'';sessionStorage.removeItem('home-after');}catch{} // A chat you chose on the Chat page.
$('after').onchange=()=>picks();
function goOn(p){
  const list=state.tasks.filter(t=>t.projectId===(p?.id||null)&&!t.checkOf&&!t.colleague&&!t.pull&&String(t.answer||'').trim()&&['completed','review','cancelled','failed','interrupted'].includes(t.status)).slice(0,12);
  const short=t=>t.length>80?t.slice(0,78)+'…':t,chats=(state.chats||[]).filter(c=>c.role==='chat'&&(c.id===wanted||!c.place?.project||c.place.project===p?.id)&&c.messages.some(m=>m.from!=='note')).slice(0,12);
  const options=[['','A new start, without earlier answers'],...chats.filter(c=>c.id===wanted).concat(chats.filter(c=>c.id!==wanted)).map(c=>[c.id,'Chat with '+names[c.provider]+': '+short(c.title)]),...list.map(t=>[t.id,names[t.provider]+': '+short(t.title)])],key=JSON.stringify(options),was=$('after').value;
  if(key!==afterKey){afterKey=key;$('after').replaceChildren(...options.map(([v,t])=>new Option(t,v)));$('after').value=options.some(o=>o[0]===was)?was:'';}
  if(wanted&&options.some(o=>o[0]===wanted)){$('after').value=wanted;wanted='';$('prompt').focus();}
  $('after-row').hidden=options.length<2;
}
// Who checks a change by itself, and what happens after. Another agent than the author comes first.
function handing(who,p,edits){
  const value=a=>a.provider+(a.model?'|'+a.model:''),can=(agents||[]).filter(a=>a.check&&(!a.model||a.tools)&&!a.keepOut?.includes(p?.id)).sort((a,b)=>(a.provider===who)-(b.provider===who));$('flow').hidden=!edits||!can.length;
  const now=$('flow-check').value||saved('flow-check');$('flow-check').replaceChildren(...can.map(a=>new Option((a.model?a.name:names[a.provider])+(value(a)===$('agent').value||!a.model&&a.provider===who?' (the same agent, in a new conversation)':''),value(a))));
  if(can.some(a=>value(a)===now)&&(now.split('|')[0]!==who||can.length===1||picked))$('flow-check').value=now;$('flow-set').hidden=!$('flow-on').checked;
}
let picked=false;
const flowNow=()=>$('flow').hidden||!$('flow-on').checked?null:{check:$('flow-check').value.split('|')[0],...($('flow-check').value.includes('|')?{checkModel:$('flow-check').value.split('|').slice(1).join('|')}:{}),rounds:Number($('flow-rounds').value),tests:$('flow-tests').value};
$('prompt').addEventListener('input',()=>{if(forCard&&!$('prompt').value.trim()){forCard=null;picks();}rememberDraft();}); // Cleared words mean a different task.
const added=Attach.create($('files'),{area:$('prompt'),fail:say,changed:rememberDraft});
async function add(start){
  if(submitting||$(start?'start':'later').disabled)return;
  if(added.busy){say('A file is still being added. Try again in a moment.');return;}
  const text=$('prompt').value.trim();if(!text){$('prompt').focus();return;}const [provider,model]=$('agent').value.split('|'),line=text.split('\n')[0].trim(),title=line.length>90?line.slice(0,88).replace(/\s+\S*$/,'')+'…':line;say('');
  submitting=true;
  $('task-form').inert=true;
  for(const b of $('buttons').children)b.disabled=true;
  try{const t=await api('/api/tasks',{title,prompt:text,projectId:$('project').value||null,provider,model,edit:$('edit').checked&&canEdit(provider),files:added.ids,...($('after').value?{after:$('after').value}:{}),...(forCard&&forCard.project===$('project').value?{card:forCard.id}:{}),...(flowNow()&&canEdit(provider)?{flow:flowNow()}:{}),...(!$('tune').hidden&&(modelNow()||$('effort').value)?{use:{model:modelNow(),effort:$('effort').value}}:{})});tuned='';forCard=null;$('prompt').value='';$('after').value='';added.clear();$('edit').checked=false;rememberDraft();if(start)await api('/api/tasks/'+t.id+'/run',{confirm:true});}catch(e){say(e.message);}
  finally{submitting=false;$('task-form').inert=false;}
  await load().catch(()=>{});picks();
}
const stepOf=t=>asks.find(a=>a.task===t.id);
const remove=t=>{if(confirm('Delete “'+t.title+'” and its answer?'))return act(t,'delete');};
function open(id){opened=id;shown='';detail();if(!$('detail').open)$('detail').showModal();$('detail').scrollTop=0;}
function detail(){
  const t=state.tasks.find(t=>t.id===opened);if(!opened)return;if(!t){$('detail').close();return;}
  const checks=state.tasks.filter(c=>c.checkOf===t.id),step=stepOf(t),key=JSON.stringify([step?.id,t.flow,t.work,projectOf(t)?.autoAdd,projectOf(t)?.testOnly,t.posts,t.changed,checks.map(c=>[c.status,c.answer]),t.status,t.answer,t.kept,t.log?.length,t.go,t.rest,t.wait,!!running[t.id]]);if(key===shown)return;shown=key;
  $('d-title').textContent=t.title;$('d-about').textContent=names[t.provider]+(t.model||t.ran?' ('+(t.model||[t.ran.model,t.ran.effort&&t.ran.effort+' effort'].filter(Boolean).join(', '))+')':'')+' · '+about(t);
  const box=$('d-body'),md=x=>Markdown(x,{embed:(b,w,a)=>b.append(a||w),link:(b,w,x)=>{if(/^https:/i.test(w)){const a=el('a','',x);a.href=w;a.target='_blank';a.rel='noopener noreferrer';b.append(a);}else b.append(x);}}),fold=(name,text)=>{const d=el('details');d.append(el('summary','',name),el('pre','plain',text));return d;};
  const openNow=[...box.querySelectorAll('details[open] summary')].map(s=>s.textContent);box.replaceChildren();
  if(step)box.append(Steps.show(step,names[t.provider],async body=>{await api('/api/tasks/'+t.id+'/allow',body);await load();}));
  for(const [i,q] of (t.talk||[]).entries())if(q.by)box.append(fold('Report '+(t.talk.slice(0,i).filter(x=>x.by).length+1)+', from '+q.by,q.answer));else box.append(...(q.more?q.before?[el('h3','','Answer'),md(q.before)]:[]:[el('h3','','It asked'),el('p','',q.question)]),el('h3','',q.more?'You then said':'You answered'),el('p','',q.answer),...(q.files?.length?[Attach.show(t.id,q.files)]:[]));
  if(t.ask&&!t.ask.by&&!t.ask.more)box.append(el('h3','','It asks'),el('p','',t.ask.question));const answer=t.ask&&!t.ask.by?t.ask.context:t.answer;
  if(answer)box.append(el('h3','',t.ask&&!t.ask.by&&!t.ask.more?'What it found so far':'Answer'),md(answer));if(t.ask?.more&&t.reply)box.append(el('h3','','You then said'),el('p','',t.reply));if((!answer||t.ask?.more)&&t.status==='failed')box.append(el('h3','','What happened'),el('pre','plain',(t.log||'No details.').trim().slice(-3000)));
  if(t.work&&t.status!=='waiting'&&!OPEN.includes(t.status))box.append(Changes.show(t,{api,load,say,checks,names,open,md,project:projectOf(t),confirm:x=>confirm(x)}));
  if(t.changed?.length&&!OPEN.includes(t.status)){
    const now=t.changed.filter(x=>!x.back);box.append(el('h3','','Files it changed'));const list=el('ul');for(const x of t.changed)list.append(el('li','',x.path+(x.back?' (put back)':x.kept?'':' (new)')));box.append(list);
    if(now.length&&t.status!=='waiting')box.append(button('Put them back as they were',async()=>{if(!confirm('Put back '+now.length+(now.length===1?' file':' files')+' as before this task? New files it made are deleted. Files changed since are left alone.'))return;say('');try{const r=await api('/api/tasks/'+t.id+'/putback',{confirm:true});if(r.left.length)alert('Changed since, so left alone:\n'+r.left.join('\n'));}catch(e){say(e.message);}await load();}));
  }
  if(t.posts?.length&&t.status!=='waiting'&&!OPEN.includes(t.status))box.append(Posts.show(t,{api,load,names,confirm:x=>confirm(x)}));
  if(t.notes)box.append(fold('Shared notes it was given ('+t.notes.given.length+')',(t.notes.given.join('\n')||'None')+(t.notes.left?'\n'+t.notes.left+' more did not fit':'')));
  const asked=fold('What you asked for',t.prompt);if(t.files?.length)asked.append(Attach.show(t.id,t.files));box.append(asked);if(t.log&&t.status!=='failed')box.append(fold('Technical log',t.log));for(const d of box.querySelectorAll('details'))d.open=openNow.includes(d.firstChild.textContent);
  const tools=[],p=projectOf(t);if(t.status==='waiting')tools.push(link('Answer','/live#'+t.id,'btn go'));if(t.status==='failed'&&runs[t.provider])tools.push(button('Try again',()=>act(t,'retry',{confirm:true}),'go'));
  if(answer&&t.status==='completed')tools.push(button('Copy the answer',async e=>{const b=e.target;try{await navigator.clipboard.writeText(answer);b.textContent='Copied';}catch{b.textContent='Select the text to copy it';}}));
  if(state.hub&&t.status==='completed'&&t.answer){if(t.kept)tools.push(el('span','note','Kept in the studio vault: '+t.kept));else{if(p?.notes)tools.push(button('Keep in '+p.name+' notes',()=>act(t,'keep')));tools.push(button('Keep for every project',()=>act(t,'keep',{everyone:true})));}}
  if(answer&&!OPEN.includes(t.status)&&t.status!=='waiting'&&!t.checkOf&&!t.pull)tools.push(button('Give a next task from this',()=>{$('detail').close();if(p)$('project').value=p.id;picks();$('after').value=t.id;picks();$('prompt').focus();}));
  if(!OPEN.includes(t.status)&&!openWork(t))tools.push(button('Delete',()=>remove(t),'quiet'));$('d-do').replaceChildren(...tools);
}
const back=t=>new Date(t).toLocaleString([],{weekday:'short',hour:'numeric',minute:'2-digit'});
const reset=w=>w.resetsAt&&w.resetsAt<=Date.now();
const amount=w=>w.used!=null?left(w):w.state==='allowed_warning'?'Close to the limit':w.state==='allowed'?'Within the limit':'Usage unavailable';
const left=w=>Math.max(0,Math.round(100-w.used))+'% left';
function startStatus(who,p,direct,edits){
  const n=$('agent-status'),a=agentNow(who),info=limits?.[who],windows=info?.windows||[];
  n.replaceChildren();n.hidden=!a;
  if(!a)return false;
  if(p&&git.get(p.id)?.available===false&&(who!=='ollama'||edits&&!direct)){
    n.append('Starting this task requires a Git repository. ',link('Project settings','/settings#projects',''));
    return true;
  }
  if(a.free||who==='ollama'){
    n.textContent='Local model · No subscription usage';
    return false;
  }
  const current=windows.filter(w=>!reset(w)),known=current.filter(w=>w.used!=null||w.state);
  const held=info?.held&&current.some(w=>w.used>=info.stopAt||w.state==='rejected');
  const exhausted=info?.out&&current.some(w=>w.used>=100||w.state==='rejected');
  const grokUnknown=who==='grok'&&limits&&!windows.length;
  const reason=info?.off?'Agent switched off.':info?.paid?'Grok needs a subscription sign-in.':held?'Paused at your '+info.stopAt+'% stop point.':exhausted?'Reported usage limit reached.':grokUnknown?'Grok needs a usage reading to start.':'';
  const reading=known.map(w=>w.label+' · '+amount(w)+(w.resetsAt?' · resets '+back(w.resetsAt):'')).join(' / ');
  const reported=known.length&&(info.checkedAt?'Last reported '+ago(info.checkedAt)+'.':who==='claude'?'From the last Claude task.':'');
  n.append([reason,reading||'Usage unavailable.',reported,info?.stopAt&&!held&&!current.some(w=>w.used!=null)?'Stop point needs a usage reading.':''].filter(Boolean).join(' ')+' ',link('Agent settings','/settings#agents',''));
  return !!(info?.off||info?.paid||held||grokUnknown||who==='grok'&&exhausted);
}
function plans(){
  $('usage').querySelector('.cards').replaceChildren(...['claude','codex',...(limits?.grok?['grok']:[])].map(id=>{const i=limits?.[id]||{windows:[]},c=el('div','plan'+(i.out?' out':''));c.append(el('b','',names[id]+(i.off?' is switched off':i.out?' is out of usage':i.held?' is paused at your '+i.stopAt+'% stop point':'')));
    for(const w of i.windows||[]){const past=reset(w),known=w.used!=null&&!past,l=el('div','limit'),k=el('div','track'),b=el('i');b.style.width=(known?Math.max(0,100-w.used):0)+'%';b.style.background=w.used>=90?'var(--red)':w.used>=70?'var(--accent)':'var(--green)';k.append(b);l.append(el('span','',w.label+(w.resetsAt&&!past?', resets '+back(w.resetsAt):'')),el('strong','',past?'Awaiting new reading':amount(w)));if(known)l.append(k);c.append(l);}
    if(i.windows?.length&&i.checkedAt)c.append(el('p','note','Last checked '+ago(i.checkedAt)));
    if(i.message||!i.windows?.length)c.append(el('p','note',i.message||'Usage unavailable.'));return c;}));
}
async function load(){
  const d=await api('/api/state'),now=JSON.stringify(d)+Math.floor(Date.now()/6e4);
  if(now===was)return;
  const p=state.projects.find(p=>p.id===$('project').value);
  if(p&&hasDraft()&&!d.state.projects.some(x=>x.id===p.id))needs=p.name;
  was=now;state=d.state;running=d.running||{};asks=d.asks||[];render();
}
async function status(){if(!programs)programs=await api('/api/tools').catch(()=>null);await Promise.all(state.projects.map(async p=>{try{git.set(p.id,await api('/api/project-status?id='+encodeURIComponent(p.id)));}catch{}}));render();}
$('task-form').onsubmit=e=>{e.preventDefault();add(true);};$('later').onclick=()=>add(false);$('prompt').onkeydown=e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();$('task-form').requestSubmit();}};
$('work-project').onchange=()=>{many=6;store('home-project-filter',$('work-project').value);work();};
$('all-attention').onclick=()=>{$('work-project').value='';$('work-project').onchange();$('work-project').focus();};
$('incoming-open').onclick=openIncoming;
$('incoming-dismiss').onclick=()=>{clearIncoming();$('prompt').focus();};
addEventListener('pagehide',rememberDraft);
$('project').onchange=()=>{needs='';store('project',$('project').value);picks();rememberDraft();};$('edit').onchange=()=>{picks();rememberDraft();};for(const k of ['flow-on','flow-check','flow-rounds','flow-tests'])$(k).onchange=()=>{if(k==='flow-check')picked=true;store(k,k==='flow-on'?String($(k).checked):$(k).value);picks();};$('flow-on').checked=saved('flow-on')==='true';for(const k of ['flow-rounds','flow-tests'])if([...$(k).options].some(o=>o.value===saved(k)))$(k).value=saved(k);$('model').onchange=$('effort').onchange=$('model-name').oninput=picks;$('agent').onchange=()=>{picked=false;store('agent',$('agent').value);picks();};
$('clear').onclick=async()=>{for(const t of [...failed])if(!await act(t,'dismiss'))break;};$('more').onclick=()=>{many+=20;render();};$('d-close').onclick=()=>$('detail').close();$('detail').onclose=()=>{opened='';};$('detail').onclick=e=>{if(e.target===$('detail'))$('detail').close();};
(async()=>{
  let lost=false;const poll=async()=>{try{await load();if(lost){lost=false;say('');}if(!restored){const d=readDraft('home-draft');if(d)fillDraft(d,true);restored=true;draft();}}catch{lost=true;say('BlockDevStudio is not responding. Check that it is still running.');}setTimeout(poll,1500);};await poll();const direct=()=>{const id=location.hash.slice(1);if(state.tasks.some(t=>t.id===id))open(id);};direct();addEventListener('hashchange',direct);
  // Shown again on top of the building: a request may have been filled in, or a project picked, in the meantime.
  const showDraft=()=>{if(!restored)return;const p=saved('project');if(!hasDraft()&&!submitting&&[...$('project').options].some(o=>o.value===p)){$('project').value=p;picks();}draft();};
  // Settings may have changed while this page was behind another one.
  const again=async()=>{limits=await api('/api/limits').catch(()=>limits);agents=await api('/api/task-agents').catch(()=>agents);plans();picks();};
  addEventListener('panelshow',()=>{showDraft();void again();});addEventListener('focus',()=>void again());
  addEventListener('pageshow',e=>{if(e.persisted)showDraft();});
  const every=(fn,ms)=>{const go=async()=>{try{await fn();}catch{}setTimeout(go,ms);};go();};
  every(async()=>{agents=await api('/api/task-agents');const e=$('edit').checked;picks();$('edit').checked=e;},60e3);every(status,30e3);every(async()=>{limits=await api('/api/limits').catch(()=>null);plans();picks();},60e3);
})();
// Says when a newer version is ready. Nothing is downloaded until you ask for it in Settings.
const halt=async(on,b)=>{say('');b.disabled=true;try{const r=await api('/api/halt',on?{on,confirm:true}:{on});if(r.left)say(r.left===1?'One agent has not stopped yet.':r.left+' agents have not stopped yet.');await load();}catch(e){say(e.message);}b.disabled=false;};
$('stop-all').onclick=e=>confirm('Stop all tasks? Agents keep what they have done so far, and nothing starts until you press Go on.')&&halt(true,e.target);$('go-on').onclick=e=>halt(false,e.target);$('still-on').onclick=async e=>{say('');e.target.disabled=true;try{await api('/api/pause',{on:false});await load();}catch(x){say(x.message);}e.target.disabled=false;};
api('/api/update').then(d=>{if(d.found?.newer){$('newer').replaceChildren('Version '+d.found.version+' of BlockDevStudio is ready. ',link('See what is new and update','/settings#about',''));$('newer').hidden=false;}},()=>{});
}
