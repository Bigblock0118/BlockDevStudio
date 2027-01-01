{
const $=id=>document.getElementById(id),el=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
const button=(text,fn,cls)=>{const b=el('button',cls,text);b.type='button';b.onclick=fn;return b;},link=(text,to,web)=>{const a=el('a','',text);if(!web)a.href=to;else if(/^https:\/\/github\.com\//.test(to||'')){a.href=to;a.target='_blank';a.rel='noopener noreferrer';}return a;};
const COLUMNS=[['later','Backlog'],['doing','Working on it'],['review','In review'],['playtest','Playtesting'],['done','Done']],LEVELS=[['urgent','Urgent'],['high','High'],['normal','Normal'],['low','Low']],KINDS=['Code','Art','Sound','Level','Design','Testing','Bug'];
const AGENTS={claude:'Claude',codex:'Codex',gemini:'Gemini',copilot:'Copilot',grok:'Grok',ollama:'A local model',goose:'Goose',opencode:'OpenCode',qwen:'Qwen Code',aider:'Aider'},DOING={running:'is working on it',cancelling:'is stopping',waiting:'needs an answer',answered:'has the answer and starts next',review:'has a change to look at',queued:'is waiting to start',completed:'is done',failed:'stopped with an error',cancelled:'was stopped',interrupted:'was cut off'};
let token='',data=null,pick='',shown='',open=null,was=null,checking=0,turn=0;
const say=t=>{$('notice').textContent=t||'';$('notice').hidden=!t;if(t)$('notice').scrollIntoView({block:'nearest'});};
async function api(url,b){if(!token)token=(await (await fetch('/api/bootstrap')).json()).token;const res=await fetch(url,{method:b?'POST':'GET',headers:{'X-Forge-Token':token,...(b?{'Content-Type':'application/json'}:{})},body:b?JSON.stringify(b):undefined});if(res.status===403)token='';const d=await res.json();if(!res.ok)throw Error(d.error||'That did not work.');return d;}
const ago=t=>{const m=Math.round((Date.now()-Date.parse(t))/6e4);return !t?'':m<1?'just now':m<60?m+' min ago':m<1440?Math.round(m/60)+' h ago':new Date(t).toLocaleDateString([],{month:'short',day:'numeric'});};
const today=()=>{const d=new Date();return new Date(d-d.getTimezoneOffset()*6e4).toISOString().slice(0,10);},day=d=>new Date(d+'T12:00').toLocaleDateString([],{month:'short',day:'numeric'});
const person=id=>data.people.find(p=>p.id===id)?.name||'Someone',project=id=>data.projects.find(p=>p.id===id),count=(n,w)=>n+' '+w+(n===1?'':'s');
const joined=l=>l.length<2?l.join(''):l.slice(0,-1).join(', ')+' and '+l.at(-1);
// Says in words who else is in the same place.
function overlap(o){
  const li=el('li'),at=' ('+joined(o.at)+(o.count>o.at.length?' and '+(o.count-o.at.length)+' more':'')+')',mine=o.owner===data.me?.id,whose=mine?'Your':person(o.owner)+'’s';
  if(o.type==='card')li.append('Card “'+o.label+'”'+(o.who?', '+person(o.who):'')+at);
  else if(o.type==='pr')li.append('Open ',link('pull request '+o.number,o.url,true),o.by?' by '+o.by:'',': '+o.label+at);
  else if(o.type==='agent')li.append(whose+' '+(AGENTS[o.agent]||'agent')+' on “'+o.label+'”'+at);
  else li.append((mine?'Your':person(o.owner)+'’s')+' unsaved changes'+at);
  return li;
}
function overlapBox(list,title){const d=el('div','warnbox'),u=el('ul');u.append(...list.map(overlap));d.append(el('b','',title),u);return d;}
function people(){
  $('people').replaceChildren(...data.people.sort((a,b)=>!!b.me-!!a.me||b.online-a.online).map(p=>{
    const d=el('div','person'+(p.online?' on':'')),at=p.work.map(w=>(AGENTS[w.agent]||'An agent')+' on “'+w.title+'”');d.append(el('b','',p.name+(p.me?' (you)':'')));
    d.append(el('small','',p.me?(data.around?'Online':'Hidden from others'):p.online?'Online'+(at.length?'. '+at.slice(0,2).join(', ')+(at.length>2?' and '+(at.length-2)+' more':''):''):p.seen?'Last seen '+ago(p.seen):'Not seen yet'));return d;}));
}
function notes(){
  const out=[],p=(cls,...x)=>{const n=el('p',cls);n.append(...x);out.push(n);return n;},list=data.projects.filter(x=>!pick||x.id===pick);
  for(const x of list){
    if(x.problem)p('bad',x.name+': '+x.problem);
    if(x.bad)p('bad',x.name+': '+count(x.bad,'file')+' from other computers could not be read, so some changes may be missing.');
    if(x.waiting)p('',x.name+' is shared now, but '+count(x.waiting,'card')+(x.waiting===1?' is':' are')+' still only on this computer.').append(button('Put on the shared board',async()=>{say('');try{await api('/api/board/'+x.id+'/share',{confirm:true});await load();}catch(e){say(e.message);}}));
    for(const o of x.loose.slice(0,4))p('warn',x.name+': '+(o.mine==='Your unsaved changes'?'your unsaved changes':'your agent’s task “'+o.mine+'”')+' and ',...(o.type==='pr'?[link('pull request '+o.number,o.url,true),' ('+o.label+')']:[person(o.owner)+'’s '+(o.type==='agent'?'agent':'unsaved changes')]),' are in the same files: '+joined(o.at)+(o.count>o.at.length?' and '+(o.count-o.at.length)+' more':'')+'.');
  }
  const unread=list.filter(x=>x.prs.state==='unknown'&&x.prs.problem!=='This project is not connected to a repository on GitHub.');if(unread.length)p('','Open pull requests were not checked for '+joined(unread.map(x=>x.name))+'. '+unread[0].prs.problem);
  const cut=list.filter(x=>x.prs.more);if(cut.length)p('','Only the 25 newest pull requests are checked for overlaps in '+joined(cut.map(x=>x.name))+'.');
  const alone=list.filter(x=>!x.shared);
  if(data.projects.length&&!data.hub)p('','This board is only on this computer. To share it, ',link('make the studio vault','/guide#studio-vault'),' and ',link('share the project','/guide#share-board'),'.');
  else if(pick&&alone.length)p('',alone[0].name+' is not shared, so its board is only on this computer. ',link('Share it','/settings#notes'));
  else if(data.hub&&data.me&&!data.people.some(p=>!p.me))p('','Nobody else has joined yet. ',link('How to share the board','/guide#share-board'));
  $('says').replaceChildren(...out);
}
async function change(c,b){say('');try{await api('/api/board/'+c.projectId+'/card',{id:c.id,...b});document.activeElement?.blur();await load();$('columns').querySelector('[data-id="'+c.id+'"]')?.focus({preventScroll:true});return true;}catch(e){shown='';document.activeElement?.blur();render();say(e.message);return false;}}
function item(c){
  const a=el('article','item '+c.level),n=button(c.title,()=>show(c),'name'),bits=[pick?'':project(c.projectId)?.name,c.kind].filter(Boolean);n.dataset.id=c.id;a.append(n);if(bits.length)a.append(el('small','',bits.join(' · ')));
  a.append(el('small','',(c.who?person(c.who):'Nobody yet')+(c.agent?', with '+AGENTS[c.agent]:'')));
  if(c.due){const late=c.due<today()&&c.column!=='done';a.append(el('small',late?'late':'',(late?'Was due ':'Due ')+day(c.due)));}
  const waits=c.after.map(id=>data.cards.find(x=>x.id===id)).filter(x=>x&&x.column!=='done');if(c.stuck&&c.column!=='done')a.append(el('p','warnbox stuck','Stuck on: '+c.stuck));if(waits.length&&c.column!=='done')a.append(el('small','','Waits for '+joined(waits.map(x=>'“'+x.title+'”'))));
  for(const [name,w] of work(c)){const s=el('small','',name+' '+w.text+(w.to?'. ':''));if(w.to)s.append(link('Open',w.to));a.append(s);}
  const pr=prOf(c);if(c.pr||pr){const s=el('small');s.append(pr?link('Pull request '+pr.number,pr.url,true):'Pull request '+c.pr,pr?' is open':'');a.append(s);}
  if(c.overlaps.length)a.append(overlapBox(c.overlaps.slice(0,3),'Overlap'+(c.overlaps.length>3?', '+c.overlaps.length+' in all':'')));
  else if(!c.placed&&['doing','review'].includes(c.column))a.append(el('small','','Add its files or systems to check for overlaps.'));
  const m=el('label','move','Move to'),s=el('select');s.append(...COLUMNS.map(([v,t])=>new Option(t,v,false,v===c.column)));s.setAttribute('aria-label','Move “'+c.title+'” to');s.onchange=()=>change(c,{change:{column:s.value}});m.append(s);a.append(m);
  a.draggable=true;a.ondragstart=e=>{e.dataTransfer.setData('text/card',c.id);e.dataTransfer.effectAllowed='move';};return a;
}
const prOf=c=>project(c.projectId)?.prs.list.find(p=>c.pr?p.number===c.pr:c.branch&&p.branch===c.branch);
// The newest task of each agent on this card, here and on other computers.
function work(c){
  const out=[];if(c.tasks[0]){const t=c.tasks[0];out.push(['Your '+(AGENTS[t.agent]||'agent'),{text:DOING[t.status]||t.status,to:t.status==='waiting'?'/live#'+t.id:'/#'+t.id}]);}
  for(const p of data.people)if(!p.me&&p.online)for(const w of p.work)if(w.card===c.id)out.push([p.name+'’s '+(AGENTS[w.agent]||'agent'),{text:DOING[w.state]||'is on it'}]);return out;
}
function render(){
  people();notes();$('who-form').hidden=!!data.me;$('new').disabled=!data.me||!data.projects.length;
  $('projects').replaceChildren(...[['','All projects'],...data.projects.map(p=>[p.id,p.name])].map(([id,name])=>{const b=button(name,()=>{pick=id;history.replaceState(null,'',id?'#'+id:location.pathname);render();});b.setAttribute('aria-pressed',String(id===pick));return b;}));
  const at=document.activeElement?.dataset?.id,rank=c=>LEVELS.findIndex(l=>l[0]===c.level),list=data.cards.filter(c=>(!pick||c.projectId===pick)&&(!$('mine').checked||c.who===data.me?.id)).sort((a,b)=>rank(a)-rank(b)||(a.due||'9').localeCompare(b.due||'9')||a.made.localeCompare(b.made));
  $('status').textContent=!data.projects.length?'Add a project in Settings first.':!data.cards.length?'No cards yet. A card is one piece of work, for a person or an agent.':'';$('status').hidden=!$('status').textContent;
  $('columns').hidden=!data.projects.length;$('columns').replaceChildren(...COLUMNS.map(([id,name])=>{
    const box=el('section','column'),h=el('h2','',name),all=list.filter(c=>c.column===id),l=el('div','list');h.append(el('span','',String(all.length)));if(id==='done')all.sort((a,b)=>(b.log.at(-1)?.at||'').localeCompare(a.log.at(-1)?.at||''));l.append(...all.slice(0,id==='done'?20:200).map(item));if(!all.length)l.append(el('p','none','Nothing here'));else if(id==='done'&&all.length>20)l.append(el('p','none','And '+(all.length-20)+' older'));
    box.append(h,l);box.ondragover=e=>{if([...e.dataTransfer.types].includes('text/card')){e.preventDefault();box.classList.add('over');}};box.ondragleave=e=>{if(!box.contains(e.relatedTarget))box.classList.remove('over');};
    box.ondrop=e=>{e.preventDefault();box.classList.remove('over');const c=data.cards.find(c=>c.id===e.dataTransfer.getData('text/card'));if(c&&c.column!==id)change(c,{change:{column:id}});};return box;}));
  if(at)$('columns').querySelector('[data-id="'+at+'"]')?.focus();
}
async function load(){const mine=++turn,d=await api('/api/board');if(mine!==turn)return;const now=JSON.stringify({...d,people:d.people.map(p=>p.me?{...p,seen:''}:{...p,seen:ago(p.seen)})}),busy=document.activeElement?.closest?.('.move')&&shown;data=d;if(pick&&!project(pick))pick='';if(now!==shown&&!busy){shown=now;render();}if($('card').open&&open)extras();}
// ---- One card.
const lines=t=>[...new Set(t.split(/[\n,]/).map(x=>x.trim()).filter(Boolean))].slice(0,30);
const values=()=>({title:$('f-title').value.trim(),column:$('f-column').value,who:$('f-who').value,level:$('f-level').value,kind:$('f-kind').value,due:$('f-due').value,about:$('f-about').value.trim(),goal:$('f-goal').value.trim(),places:lines($('f-places').value),branch:$('f-branch').value.trim(),pr:Number($('f-pr').value)||0,stuck:$('f-stuck').value.trim(),after:[...$('f-after').querySelectorAll('input:checked')].map(i=>i.value)});
function waitsFor(id,now){$('f-after').replaceChildren(...data.cards.filter(c=>c.projectId===id&&c.id!==open?.id&&(c.column!=='done'||now.includes(c.id))).map(c=>{const l=el('label'),i=el('input');i.type='checkbox';i.value=c.id;i.checked=now.includes(c.id);l.append(i,c.title);return l;}));if(!$('f-after').children.length)$('f-after').append(el('p','note','No other open cards in this project.'));}
function extras(){
  const c=data.cards.find(c=>c.id===open.id);if(!c)return;$('c-work').replaceChildren(...work(c).map(([name,w])=>{const p=el('p','',name+' '+w.text+(w.to?'. ':''));if(w.to)p.append(link('Open the task',w.to));return p;}));
  $('c-log').replaceChildren(...c.log.toReversed().map(l=>{const li=el('li',l.said?'said':'',l.said?l.text:l.name+': '+l.text+', '+ago(l.at));if(l.said)li.prepend(el('small','',l.name+', '+ago(l.at)));return li;}));
}
function show(c){
  open=c||null;const v=c||{title:'',column:'later',who:'',level:'normal',kind:'',due:'',about:'',goal:'',places:[],branch:'',pr:0,stuck:'',after:[],projectId:pick||data.projects[0].id};
  $('c-head').textContent=c?c.title:'New card';$('f-project').replaceChildren(...data.projects.map(p=>new Option(p.name+(p.shared?'':' (only on this computer)'),p.id)));$('f-project').value=v.projectId;$('f-project-row').hidden=!!c;
  $('f-column').replaceChildren(...COLUMNS.map(([i,t])=>new Option(t,i)));$('f-level').replaceChildren(...LEVELS.map(([i,t])=>new Option(t,i)));$('f-kind').replaceChildren(new Option('Not set',''),...KINDS.map(k=>new Option(k,k)));$('f-who').replaceChildren(new Option('Nobody yet',''),...data.people.map(p=>new Option(p.name+(p.me?' (you)':''),p.id)));if(v.who&&!data.people.some(p=>p.id===v.who))$('f-who').append(new Option('Someone',v.who));
  for(const k of ['title','column','who','level','kind','due','about','goal','branch','stuck'])$('f-'+k).value=v[k];$('f-places').value=v.places.join('\n');$('f-pr').value=v.pr||'';waitsFor(v.projectId,v.after);$('c-more').open=!!(v.branch||v.pr||v.stuck||v.after.length);
  $('c-talk').hidden=$('c-gone').hidden=!c;$('c-agent').hidden=!c||c.column==='done';$('c-save').textContent=c?'Save':'Add card';$('c-error').hidden=true;$('say').value='';$('c-work').replaceChildren();if(c)extras();for(const b of $('card').querySelectorAll('.do button,#say-form button'))b.disabled=!data.me;
  was=values();$('c-overlaps').replaceChildren();void check();if(!$('card').open)$('card').showModal();$('card').scrollTop=0;if(!c)$('f-title').focus();
}
const failed=t=>{$('c-error').textContent=t;$('c-error').hidden=false;$('c-error').scrollIntoView({block:'nearest'});};
// Looks for overlaps while you type, before the card is saved.
let wait=0;async function check(){
  const mine=++checking,v=values(),box=$('c-overlaps');if(!v.places.length&&!open?.tasks.length){box.replaceChildren();return;}
  try{const r=await api('/api/board/'+(open?.projectId||$('f-project').value)+'/check',{id:open?.id,places:v.places,who:v.who});if(mine!==checking)return;
    const gap=r.prs==='checking'?'Still looking at open pull requests.':r.prs==='unknown'?'Open pull requests were not checked. '+r.problem:'';
    box.replaceChildren(...(r.overlaps.length?[overlapBox(r.overlaps,'Overlap with work that is going on')]:[el('p','note','No overlap found.')]),...(gap?[el('p','note',gap)]:[]));if(r.prs==='checking'&&$('card').open){clearTimeout(wait);wait=setTimeout(check,3000);}
  }catch{if(mine===checking)box.replaceChildren(el('p','note','Overlaps could not be checked.'));}
}
for(const id of ['f-places','f-who','f-project'])$(id).addEventListener('input',()=>{clearTimeout(wait);wait=setTimeout(check,400);});$('f-project').addEventListener('change',()=>waitsFor($('f-project').value,[]));
// Only what you changed is sent, so a teammate's change to another part stays.
const edits=()=>{const v=values();return Object.fromEntries(Object.entries(v).filter(([k,x])=>JSON.stringify(x)!==JSON.stringify(was[k])));};
async function save(){
  const change=edits();if(!values().title){$('f-title').focus();return false;}if(open&&!Object.keys(change).length)return true;$('c-save').disabled=true;$('c-error').hidden=true;
  try{await api('/api/board/'+(open?.projectId||$('f-project').value)+'/card',{id:open?.id,change});was=values();await load();return true;}catch(e){failed(e.message);return false;}finally{$('c-save').disabled=false;}
}
$('card-form').onsubmit=async e=>{e.preventDefault();if(await save())$('card').close();};
const leave=()=>{if($('say').value.trim()||Object.keys(edits()).length){if(!confirm('Close without saving what you changed?'))return;}$('card').close();};
$('c-close').onclick=leave;$('card').oncancel=e=>{e.preventDefault();leave();};$('card').onclose=()=>{clearTimeout(wait);checking++;open=null;};
$('c-gone').onclick=async()=>{if(!confirm('Remove “'+open.title+'” from the board for everyone?'))return;try{await api('/api/board/'+open.projectId+'/card',{id:open.id,change:{gone:true}});$('card').close();await load();}catch(e){failed(e.message);}};
$('say-form').onsubmit=async e=>{e.preventDefault();const text=$('say').value.trim();if(!text)return;try{await api('/api/board/'+open.projectId+'/card',{id:open.id,say:text});$('say').value='';await load();}catch(x){failed(x.message);}};
$('c-agent').onclick=async()=>{const c=open;if(!await save())return;const v=values(),text=v.title+(v.about?'\n\n'+v.about:'')+(v.goal?'\n\nDone when:\n'+v.goal:'')+(v.places.length?'\n\nFiles and systems this is about:\n'+v.places.map(p=>'- '+p).join('\n'):'');
  try{sessionStorage.setItem('draft',JSON.stringify({text:text.slice(0,24000),edit:false,project:project(c.projectId).name,projectId:c.projectId,card:c.id}));}catch{}goTo('/');};
$('new').onclick=()=>show(null);$('mine').onchange=()=>render();
$('who-form').onsubmit=async e=>{e.preventDefault();say('');try{await api('/api/settings',{myName:$('my-name').value.trim()});await load();}catch(x){say(x.message);}};
(async()=>{
  pick=location.hash.slice(1);addEventListener('hashchange',()=>{pick=location.hash.slice(1);render();});let lost=false;
  const poll=async()=>{if(!document.hidden||!data)try{await load();if(lost){lost=false;say('');}}catch(e){if(!data)$('status').textContent='';lost=true;say(e instanceof TypeError?'BlockDevStudio is not responding. Check that it is still running.':e.message);}setTimeout(poll,data?.projects.some(p=>p.prs.state==='checking')?3000:8000);};await poll();
})();
}
