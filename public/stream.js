// Turns tasks and chats into one conversation, and into the list of agents, projects and conversations beside it.
// It only reads. What is shown, and what a press does, is in chats.js.
const Stream=(()=>{
const NAMES={claude:'Claude',codex:'Codex',gemini:'Gemini',copilot:'Copilot',grok:'Grok',cursor:'Cursor',ollama:'Local model',goose:'Goose',opencode:'OpenCode',qwen:'Qwen Code',aider:'Aider'};
const OFFICE={secretary:'Secretary',supervisor:'Supervisor',janitor:'Janitor'};
const ENDED=['review','completed','failed','cancelled','interrupted'],WORKING=['running','cancelling','answered'];
const moving=t=>['build','check','fix','test'].includes(t?.flow?.state),posts=t=>(t.posts||[]).filter(p=>p.state==='open').length;
const keyOf=x=>x.provider+'|'+(x.model||''),nameOf=x=>x.provider==='ollama'&&x.model?x.model:NAMES[x.provider]||x.provider,whoIs=c=>OFFICE[c.role]||nameOf(c);
// What waits for the person: a step to allow, a question, a change to look at, a post, or a failed task.
const needs=(t,asks=[])=>asks.some(a=>a.task===t.id)?'step':t.status==='waiting'?t.ask?.helper?'':'question':t.status==='review'?moving(t)?'':'change':t.status==='completed'&&posts(t)?'post':t.status==='failed'&&!t.dismissed?'failed':'';
const works=t=>WORKING.includes(t.status)||t.status==='waiting'&&!!t.ask?.helper||t.status==='queued'&&!!t.go||t.status==='review'&&moving(t);
// Whether the agent can get another message in the same conversation. The server checks this again.
const canSay=t=>t.status==='waiting'&&!t.ask?.helper||ENDED.includes(t.status)&&!!t.session&&(t.work?.state==='review'?!moving(t):!t.checkOf&&!t.colleague&&!t.pull&&(!t.edit||!t.work||t.work.state==='none'));
// A selection is everything, an agent, an agent in a project, one thread or one conversation.
function inScope(sel,x,chat){
  if(sel.thread)return !chat&&(x.id===sel.thread||x.checkOf===sel.thread||x.colleague===sel.thread);
  if(sel.chat)return chat&&x.id===sel.chat;if(!sel.agent)return true;if(chat&&OFFICE[x.role]||keyOf(x)!==sel.agent)return false;
  return !sel.project||(chat?x.place?.project:x.projectId)===sel.project;
}
function ofTask(t,{running={},asks=[]}={}){
  const out=[],put=(kind,at,more)=>out.push({key:t.id+':'+kind+out.length,kind,at:at||t.createdAt,task:t,...more}),who=nameOf(t);
  if(t.checkOf)put('note',t.createdAt,{text:who+' is asked to check a change'});
  else if(t.colleague)put('note',t.createdAt,{text:t.title});
  else if(t.pull)put('note',t.createdAt,{text:who+' is asked to '+(t.pull.do==='repair'?'repair':'look over')+' pull request '+t.pull.number});
  else if(t.plan)put('note',t.createdAt,{text:'The supervisor gave '+who+' a job: '+t.title});
  else put('you',t.createdAt,{text:t.prompt,files:t.files,first:true,...(t.via?{via:OFFICE[t.via]}:{})});
  for(const q of t.talk||[]){
    if(q.by){put('note',q.answered||q.at,{text:'A report from '+q.by+' went to '+who,more:q.answer});continue;}
    if(q.before||!q.more)put('agent',q.asked||q.at,{text:q.before||'',ask:q.more?'':q.question});
    put('you',q.answered||q.at,{text:q.answer,files:q.files});
  }
  const open=t.ask,said=!!t.reply&&t.status!=='waiting';
  if(open&&!open.by){if(open.more){if(open.context)put('agent',open.done||open.at,{text:open.context});}else if(t.status!=='waiting'||open.helper)put('agent',open.at,{text:open.context||'',ask:open.question});if(said)put('you',t.answeredAt,{text:t.reply,files:t.replyFiles});}
  else if(open?.by&&said)put('note',t.answeredAt,{text:'A report from '+open.by+' went to '+who,more:t.reply});
  if(t.status==='waiting'&&!open?.helper)put('question',open?.at,{text:open?.context||'',ask:open?.question||'',options:open?.options||[],pinned:true});
  else if(works(t)&&t.status!=='review'&&!asks.some(a=>a.task===t.id))put('live',t.answeredAt||t.startedAt,{activity:running[t.id]?.activity,crew:running[t.id]?.crew?.length||0,pinned:true});
  else if(ENDED.includes(t.status))put('result',t.finishedAt,{text:open?.more?'':t.answer||''});
  for(const a of asks.filter(a=>a.task===t.id))put('step',a.at,{key:t.id+':step:'+a.id,step:a,pinned:true});
  return out;
}
function ofChat(c,{running={}}={}){
  const out=c.messages.map((m,i)=>({key:c.id+':'+i,kind:m.from==='you'?'you':m.from==='agent'?'agent':'note',at:m.at,chat:c,text:m.from==='app'?'The app told the supervisor what happened':m.text,...(m.from==='app'?{more:m.text}:{}),files:m.files,cards:m.cards,said:m.at}));
  if(['running','queued'].includes(c.status))out.push({key:c.id+':live',kind:'live',at:c.updatedAt,chat:c,activity:running[c.id]?.activity,crew:0,pinned:true});
  else if(c.status==='failed')out.push({key:c.id+':failed',kind:'result',at:c.updatedAt,chat:c,text:''});
  return out;
}
// Oldest first. What is going on now, and what an agent asks, stays at the end where you write.
function items(d,sel={}){
  const all=[...d.tasks.filter(t=>inScope(sel,t,false)).flatMap(t=>ofTask(t,d)),...d.chats.filter(c=>inScope(sel,c,true)).flatMap(c=>ofChat(c,d))].map((x,i)=>({...x,i,ms:Date.parse(x.at)||0})),order={live:0,question:1,step:2};
  // One task keeps its own order, whatever its times say.
  const last=new Map();for(const x of all)if(!x.pinned){const id=(x.task||x.chat).id;x.ms=Math.max(x.ms,last.get(id)||0);last.set(id,x.ms);}
  return all.sort((a,b)=>!!a.pinned-!!b.pinned||(a.pinned?order[a.kind]-order[b.kind]:0)||a.ms-b.ms||a.i-b.i);
}
// Agents with the projects they worked in and their own conversations. "known" lists the agents that are ready here.
function tree(d,known=[],sel={}){
  const agents=new Map(),of=x=>{const k=keyOf(x);if(!agents.has(k))agents.set(k,{key:k,provider:x.provider,model:x.model||null,name:nameOf(x),projects:new Map(),chats:[],needs:0,works:0,ready:false});return agents.get(k);};
  for(const a of known)of(a).ready=true;
  const place=(a,id)=>{if(!a.projects.has(id))a.projects.set(id,{id,name:d.projects.find(p=>p.id===id)?.name||'',needs:0,works:0,at:0});return a.projects.get(id);};
  for(const t of d.tasks){const a=of(t),n=needs(t,d.asks)?1:0,w=works(t)?1:0;a.needs+=n;a.works+=w;if(d.projects.some(p=>p.id===t.projectId)){const p=place(a,t.projectId);p.needs+=n;p.works+=w;p.at=Math.max(p.at,Date.parse(t.finishedAt||t.createdAt)||0);}}
  for(const c of d.chats)if(!OFFICE[c.role]){const a=of(c),n=c.status==='failed'||c.messages.at(-1)?.cards?.some(k=>k.status==='open')?1:0,w=['running','queued'].includes(c.status)?1:0;a.needs+=n;a.works+=w;a.chats.push({id:c.id,name:c.title,needs:n,works:w,at:Date.parse(c.updatedAt)||0,where:d.projects.find(p=>p.id===c.place?.project)?.name||d.vaults?.find(v=>v.id===c.place?.vault)?.name||(c.role==='designer'?'Building design':'')});}
  if(sel.agent&&sel.project&&agents.has(sel.agent)&&d.projects.some(p=>p.id===sel.project))place(agents.get(sel.agent),sel.project);
  const office=Object.entries(OFFICE).map(([role,name])=>{const list=d.chats.filter(c=>c.role===role);return {role,name,chats:list.map(c=>({id:c.id,name:c.title,at:Date.parse(c.updatedAt)||0})),needs:list.filter(c=>c.status==='failed'||c.messages.at(-1)?.cards?.some(k=>k.status==='open')).length,works:list.filter(c=>['running','queued'].includes(c.status)).length};});
  return {agents:[...agents.values()].map(a=>({...a,projects:[...a.projects.values()].sort((x,y)=>x.name.localeCompare(y.name)),chats:a.chats.sort((x,y)=>y.at-x.at)})),office,needs:d.tasks.filter(t=>needs(t,d.asks)).length,works:d.tasks.filter(works).length+d.chats.filter(c=>c.status==='running').length};
}
// The threads beside a conversation: what needs you first, then what is being worked on, then the newest.
const threads=(d,sel)=>d.tasks.filter(t=>inScope(sel.thread?sel.from||{}:sel,t,false)&&!t.colleague).sort((a,b)=>!!needs(b,d.asks)-!!needs(a,d.asks)||works(b)-works(a)||(Date.parse(b.finishedAt||b.createdAt)||0)-(Date.parse(a.finishedAt||a.createdAt)||0));
// What came out of the work: changed files, posts on GitHub, notes that were kept, and things that were made.
function results(d,sel){
  const out=[],mine=d.tasks.filter(t=>inScope(sel,t,false)),state={review:'Not added yet',added:'Added to the project',sent:'On GitHub'};
  for(const t of mine){
    const at=Date.parse(t.finishedAt||t.createdAt)||0,add=x=>out.push({at,task:t.id,...x});
    if(state[t.work?.state]&&t.work.files){const n=t.work.names||[];for(const f of n.slice(0,12))add({kind:'change',name:f.split('/').at(-1),path:f,about:nameOf(t)+' · '+state[t.work.state]});if(t.work.files>Math.min(n.length,12))add({kind:'change',name:(n.length?t.work.files-Math.min(n.length,12)+' more':t.work.files)+(t.work.files===1?' changed file':' changed files'),about:nameOf(t)+' · '+state[t.work.state]});}
    for(const f of (t.changed||[]).filter(f=>!f.back).slice(0,12))add({kind:'change',name:f.path.split(/[\\/]/).at(-1),path:f.path,about:nameOf(t)+' · Changed on this PC'});
    for(const p of t.posts||[])if(p.state==='done'&&/^https:\/\/github\.com\//.test(p.url||''))add({kind:'post',name:p.said||'On GitHub',url:p.url,about:nameOf(t)+' · On GitHub'});
    if(t.kept)add({kind:'note',name:String(t.kept).split(/[\\/]/).at(-1),path:t.kept,about:nameOf(t)+' · Kept as a note'});
  }
  if(!sel.thread&&!sel.chat)for(const f of d.files||[]){const p=String(f.from).replace('library/','');if(sel.agent&&(!sel.project||sel.project!==p))continue;out.push({at:f.changed||0,kind:'library',name:f.path.split('/').at(-1),path:f.path,to:'/studio#'+new URLSearchParams({from:f.from,path:f.path}),about:'File library'+(p==='everyone'?'':' · '+(d.projects.find(x=>x.id===p)?.name||''))});}
  return out.sort((a,b)=>b.at-a.at);
}
return {NAMES,OFFICE,keyOf,nameOf,whoIs,needs,works,moving,canSay,items,tree,threads,results};
})();
