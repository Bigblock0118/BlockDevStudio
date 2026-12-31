// Every restriction there is for an agent, in one place. The table in Settings and the list for one agent both draw from here.
// Use: Limits.list(box,{call,agent}).show() on any page that also loads limits.css.
const Limits=(()=>{
const el=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
const say3={never:'Never',ask:'Ask me',auto:'By itself'},local=id=>['ollama','goose','opencode','qwen','aider'].includes(id);
const three=(levels,ask='Ask me')=>levels.map(v=>[v,v==='ask'?ask:say3[v]]),onOff=[['on','On'],['off','Off']];
const checks='Only Claude, Codex, Copilot and Grok can do this here.';
// One kind of row: what it is called, which agents have it, its choices, what is set, and what to save.
const allow=(what,label,hint,why)=>({key:what,label,hint,options:(a,k)=>k.can.includes(what)?onOff:null,value:(a,k,now)=>now.deny?.includes(what)?'off':'on',first:()=>'on',change:v=>({allow:{what,on:v==='on'}}),why:why||(()=>'Only agents that can hold a plain chat can be given this.')});
const able=(what,label,hint,warn,why)=>({key:'w'+what,label,hint,options:(a,k)=>k.able?.includes(what)?three(k.levels[what],k.start.includes(what)?'Ask at the start':'Ask me'):null,value:(a,k,now)=>now.able?.[what]||k.first[what],first:(a,k)=>k.first[what],change:v=>({able:{what,level:v}}),warn:(a,v)=>v==='auto'?'Let '+a.name+' do this without asking you each time? '+warn(a.id):'',why});
const limit=(what,label,hint,warn,why)=>({key:'l'+what,label,hint,options:(a,k)=>k.limits?.[what]?three(k.limits[what]):null,value:(a,k,now)=>now.limits?.[what]||'ask',first:()=>'ask',change:v=>({limit:{what,level:v}}),warn:(a,v)=>v==='auto'?'Let '+a.name+' do this without asking you? '+warn(a.id)+(what==='connectors'?'':' Steps that name a file with keys or sign-ins still ask you.'):'',why});
const post=(what,label,hint,warn='Its files go to GitHub before you have looked at them, where everyone who can see the repository can read them.')=>({key:'p'+what,label,hint,options:(a,k)=>k.posts?.includes(what)?three(['never','ask','auto']):null,value:(a,k,now)=>now.posts?.[what]||'ask',first:()=>'ask',change:v=>({post:{what,level:v}}),warn:(a,v)=>v==='auto'?'Let '+a.name+' post this without asking you each time? '+warn:'',why:id=>local(id)?'Agents on local models never post on GitHub.':checks});
const readable='Everyone who can see the repository can read it.',stops='“When it stops for you”';
function groups(projects=[]){return [
  ['What it may do',[
    allow('task','Take tasks and read the project','Off means you cannot start a task with it.'),
    allow('edit','Change files','It works in its own copy, and you look at the change first. Local models that may use every file on this PC change the real ones.'),
    allow('check','Check another agent’s changes','',id=>id==='gemini'?'It works from the last saved version, so it would not see the change.':checks),
    allow('notes','Get your shared notes','')]],
  ['Who it may be',[allow('chat','Talk in plain chats',''),allow('supervisor','The supervisor',''),allow('secretary','The secretary',''),allow('designer','The building designer',''),allow('janitor','The janitor, cleanup only','')]],
  ['What it may do while it works',[
    able('commands','Run commands and tests','They run on this PC as you, in tasks that may change files.',id=>id==='codex'?'Commands run in its sandbox: they can write only in its own copy and have no internet. Leaving the sandbox follows the setting under '+stops+'.':id==='gemini'?'Commands run on this PC in Gemini’s own sandbox. Ones that reach outside its copy, install things or are hard to undo follow the setting under '+stops+'.':'Commands run on this PC as you, without a sandbox. Ones that reach outside its copy, install things or are hard to undo follow the setting under '+stops+'. Looking around and deleting files inside the copy do not.',()=>'It never runs commands here.'),
    able('web','Look things up on the web','',()=>'What it looks up leaves this PC.',()=>'It has no web access here.'),
    able('helpers','Use subagents','They use more of your plan. With a local model they take turns, which takes longer.',()=>'They use more of your plan.',()=>'It has no subagents that this app can hold to your limits.'),
    able('addons','Use your skills, plugins and connectors','',id=>({codex:'Connector steps follow the setting under '+stops+'.',copilot:'Connector steps follow the setting under '+stops+'. Skills only add instructions, so Copilot opens them without asking.',gemini:'Steps from add-ons follow the setting under '+stops+'.',ollama:'It can read any skill you have. It has no plugins or connectors.'}[id]||'Its own hooks and rules load too. Connectors follow the setting under '+stops+'.'),()=>'It works without your add-ons here.')]],
  ['When it stops for you',[
    limit('risky','Commands that reach outside, install or delete','Counts where it may run commands.',id=>id==='codex'?'Its commands can then leave the sandbox, and reach your other files and the internet, without you seeing them first.':'They can then change or delete your other files, install things and send data out, without you seeing them first. This counts where commands run by themselves.',()=>'It never runs commands here.'),
    limit('outside','Read files outside the project','',()=>'It can then read your other files on this PC. What it reads goes to its company’s servers, unless it uses a local model.',id=>id==='ollama'?'Set by “Files local models may use” above.':id==='codex'?'Codex reads in its own sandbox and does not ask this app first, so it can read other files on this PC.':id==='goose'?'Goose reads through commands, so the choice above counts.':'It gets only the project here.'),
    limit('connectors','Steps with your connectors','Counts where it may use add-ons. “Never” is the choice for add-ons itself.',()=>'Connectors can act on your accounts, such as sending or deleting something. This counts where add-ons are used by itself. GitHub stays closed.',()=>'It has no connectors here.')]],
  ['What it may post on GitHub',[
    post('branch','Its change, on its own branch',''),post('pr','Pull requests',''),post('test','Its change, into the test branch',''),post('comment','Comments','',readable),post('issue','New issues','',readable),
    post('repair','Repairs, on a pull request’s branch','','Its repairs then change other people’s branches on GitHub before you have looked at them.'),
    post('merge','Merge pull requests','Only when every check passed.','A merge changes the main version for everyone. It merges only what passed its checks and what it looked over. Raising the version number can publish a release, as it does for BlockDevStudio itself, so those pull requests still wait for you unless you allow them on the Pull requests page.')]],
  ...(projects.length?[['Projects it may work on',projects.map(p=>({key:p.id,label:p.name,options:()=>onOff,value:(a,k,now)=>now.keepOut?.includes(p.id)?'off':'on',first:()=>'on',change:v=>({project:{id:p.id,on:v==='on'}})}))]]:[])];}
// Rows that only the list has. The table shows these on the agent's card.
const reach={key:'reach',label:'Files local models may use',hint:'Files with keys and sign-ins stay closed.',options:(a,k)=>k.reach?[['project','The project'],['pc','Every file']]:null,value:(a,k,now)=>now.reach||'project',first:()=>'project',change:v=>({reach:v}),
  warn:(a,v)=>v==='pc'?'Let local models use every file your Windows account can? They read any file. In a task that may change files, they change the real ones at once, without a separate copy. You can put those back from the task, but not what a command changed. Files in a synced folder change for everyone who shares it. Key, password and sign-in files stay closed.':''};
const stop={key:'stop',label:'Stop starting new work at',hint:'How much of your plan’s limit may be used before it waits.',many:true,options:(a,k)=>k.stop?[['','No stop point'],...[50,60,70,80,90,95].map(n=>[String(n),n+'% used'])]:null,value:(a,k,now)=>String(now.stopAt||''),first:()=>'',change:v=>({stopAt:Number(v)||null})};
const locked=[['Your GitHub sign-in',id=>local(id)?'It gets no GitHub access at all.':'It writes what it wants to post, and this app posts it within your choices above. It never pushes to a main branch, force-pushes or deletes there.'],['Files with keys, passwords and sign-ins',id=>id==='ollama'?'It cannot open them.':id==='codex'?'A command that names one asks you before it leaves the sandbox. Reading one inside the sandbox does not ask, so keep such files out of its reach.':'Outside the project, it gets none without your yes, whatever is chosen above.'],['Keys and paid routes','It uses your plan or a model on your own computers, never a key that costs extra.'],['Anything but cleaning, as the janitor','The janitor can only clean and organize, whichever agent it is.']];
const kinds={command:'Command',file:'File or folder',site:'Website'},acts={never:'Never',ask:'Ask me every time',allow:'Without asking'};

function list(box,{call,agent,saved=()=>{}}){
  let id=agent,data=null,busy=false,turn=0;box.classList.add('limits');
  const note=el('p','limits-said');note.setAttribute('role','alert');note.hidden=true;const said=t=>{note.textContent=t||'';note.hidden=!t;};
  async function send(fn){if(busy)return;busy=true;said('');try{await fn();}catch(e){said(e.message);}busy=false;draw();}
  const save=change=>send(async()=>{data.now=await call('/api/controls',{id,change});saved(data.now);});
  function control(row,opts,value,off,pick){
    const key=v=>row.key+':'+v,to=v=>{if(v===value)return;const w=row.warn?.({id,name:data.name},v);if(w&&!confirm(w)){draw();return;}pick(v);};
    if(opts===onOff){const i=el('input','limits-switch');i.type='checkbox';i.setAttribute('role','switch');i.checked=value==='on';i.disabled=off;i.dataset.key=row.key;i.setAttribute('aria-label',row.label);i.onchange=()=>to(i.checked?'on':'off');return i;}
    if(row.many){const s=el('select');for(const [v,t] of opts)s.append(new Option(t,v));s.value=value;s.disabled=off;s.dataset.key=row.key;s.setAttribute('aria-label',row.label);s.onchange=()=>to(s.value);return s;}
    const g=el('div','limits-pick');g.setAttribute('role','group');g.setAttribute('aria-label',row.label);for(const [v,t] of opts){const b=el('button',v,t);b.type='button';b.disabled=off;b.dataset.key=key(v);b.setAttribute('aria-pressed',String(v===value));b.onclick=()=>to(v);g.append(b);}return g;
  }
  function line(label,hint,right,changed){const r=el('div','limits-row'),w=el('div');w.append(el('b','',label));if(changed)w.append(el('span','limits-changed','Changed by you'));if(hint)w.append(el('small','',hint));r.append(w,right);return r;}
  function draw(){
    if(!data)return;const k=data.offered[id],now=data.now[id]||{},a={id,name:data.name},off=!!now.off,at=box.contains(document.activeElement)?document.activeElement.dataset.key:'';
    if(!k){box.replaceChildren(el('p','note','That agent is not in this app.'));return;}
    const out=[note],section=(name,rows)=>{const s=el('section','limits-group');s.append(el('h4','',name),...rows);out.push(s);};
    const main=[line(off?'Switched off':'Switched on','Off means it starts nothing at all. Its other choices are kept.',control({key:'off',label:a.name+' is on'},onOff,off?'off':'on',false,v=>save({off:v==='off'})),off)];
    const make=row=>{const opts=row.options(a,k),why=row.why?.(id);if(!opts){const x=el('span','limits-no','Not possible');return line(row.label,why||'',x);}const v=row.value(a,k,now);return line(row.label,row.hint,control(row,opts,v,off,x=>save(row.change(x))),v!==row.first(a,k));};
    for(const row of [reach,stop])if(row.options(a,k))main.push(make(row));section('In general',main);
    for(const [name,rows] of groups(data.projects))section(name,rows.map(make));
    // The person's own rules that reach this agent. Switching one off here leaves it on for the others.
    const mine=(r,label,hint,key)=>{const on=!r.skip?.includes(id);return line(label,hint+(r.project?' · In '+(data.projects.find(p=>p.id===r.project)?.name||'a removed project'):'')+(r.off?' · Off for everyone':''),control({key,label},onOff,on&&!r.off?'on':'off',off||!!r.off,v=>send(async()=>{data.rules=await call('/api/rules',{do:'skip',id:r.id,agent:id,on:v==='on'});})));};
    const here=r=>!r.agents?.length||r.agents.includes(id),own=[...data.rules.steps.filter(here).map(r=>mine(r,r.match,kinds[r.kind]+' · '+acts[r.act],'s'+r.id)),...data.rules.rules.filter(here).map(r=>mine(r,r.text.length>160?r.text.slice(0,160)+'…':r.text,'Told in every task','r'+r.id))];
    const more=el('p','note'),link=el('a','','Add or change a rule');link.href='/settings#rules';more.append(own.length?'Turning one off here counts for '+a.name+' only. ':'None yet. You can allow or forbid a single command, file or website. ',link);section('Your own rules for it',[...own,more]);
    section('Always closed',locked.map(([l,h])=>line(l,typeof h==='function'?h(id):h,el('span','limits-no','Locked'))));
    const back=el('button','','Put everything back to the standard');back.type='button';back.dataset.key='standard';back.onclick=()=>{if(confirm('Put every choice for '+a.name+' back to the standard? That also switches back on what you turned off for it, and opens every project to it. Its model, effort, stop point and your own rules stay.'))save({standard:true});};out.push(back);
    box.replaceChildren(...out);if(at)box.querySelector('[data-key="'+CSS.escape(at)+'"]')?.focus({preventScroll:true});
  }
  return {async show(next=id){
    const mineNow=++turn;if(next!==id){id=next;data=null;box.replaceChildren(el('p','note','Reading its restrictions.'));}
    try{const [c,r,s]=await Promise.all([call('/api/controls'),call('/api/rules'),call('/api/state')]);if(mineNow!==turn||busy)return;data={...c,rules:r,projects:s.state.projects,name:r.agents.find(a=>a.id===id)?.name||id};draw();}
    catch(e){if(mineNow!==turn)return;if(!data)box.replaceChildren(note);said(e.message);}
  }};
}
return {groups,list,onOff};
})();
