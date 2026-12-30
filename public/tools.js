{
const $=id=>document.getElementById(id),el=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
const button=(text,fn,cls)=>{const b=el('button',cls,text);b.type='button';b.onclick=()=>fn(b);return b;},link=(text,to,cls)=>{const a=el('a',cls,text);a.href=to;return a;},out=(text,url,cls)=>{const a=link(text,url,cls);a.target='_blank';a.rel='noopener noreferrer';return a;};
const say=t=>{$('notice').textContent=t||'';$('notice').hidden=!t;if(t)$('notice').scrollIntoView({block:'nearest'});};let token='';
async function api(url,b){if(!token)token=(await (await fetch('/api/bootstrap')).json()).token;const r=await fetch(url,{method:b?'POST':'GET',headers:{'X-Forge-Token':token,...(b?{'Content-Type':'application/json'}:{})},body:b?JSON.stringify(b):undefined}),d=await r.json();if(!r.ok)throw Error(d.error||'That did not work.');return d;}
const doing=fn=>async b=>{say('');b.disabled=true;try{await fn(b);}catch(e){say(e.message);}finally{b.disabled=false;}};
const pages={pixelorama:'https://github.com/Orama-Interactive/Pixelorama',aseprite:'https://www.aseprite.org',krita:'https://krita.org',ldtk:'https://ldtk.io',tiled:'https://www.mapeditor.org',blender:'https://www.blender.org',blockbench:'https://www.blockbench.net',audacity:'https://www.audacityteam.org',lmms:'https://lmms.io',obs:'https://obsproject.com',godot:'https://godotengine.org',obsidian:'https://obsidian.md',github:'https://desktop.github.com',vscode:'https://code.visualstudio.com',cursor:'https://cursor.com',capcut:'https://www.capcut.com'};
let d=null,names={},files=[],open=[],timer=0;
function card(t,...more){const c=el('article'),row=el('div','do');c.append(el('b','',t.name));if(t.about)c.append(el('p','',t.about));for(const m of more)if(m&&!Array.isArray(m))c.append(m);row.append(...more.filter(Array.isArray).flat().filter(Boolean));if(row.children.length)c.append(row);return c;}
const remove=t=>button('Remove',doing(async()=>{if(!confirm('Remove '+t.name+' from this page? '+(t.url?'What you made there stays in its own storage.':'The program stays on your computer.')))return;await api('/api/tools/remove',{id:t.id});await load();}));
// ---- Everything on the shelf
function web(){
  $('web-note').textContent=d.inside?'These need no install. Pick a library once, and files you save in them go there by themselves.':'These need no install. In the desktop app they open inside the window and save into your library. Here they open in a new tab.';
  $('web').replaceChildren(...d.web.map(t=>card(t,t.tip&&el('small','',t.tip),open.includes(t.id)&&el('span','live','Open now'),[d.inside?(()=>{const a=link(open.includes(t.id)?'Go back to it':'Open','/tools#'+t.id,'btn go');a.target='_top';return a;})():out('Open in a new tab',t.url,'btn'),t.own&&remove(t)])));
}
const start=async(t,b)=>{let r=await api('/api/tools/'+t.id+'/open',b);if(r.gap&&confirm('This project was last saved with Godot '+r.gap.project+', and yours is '+r.gap.program+'. Opening it can change its files. Open it anyway?'))await api('/api/tools/'+t.id+'/open',{...b,agreed:true});};
function here(){
  const have=d.tools.filter(t=>t.path||t.own);$('here-note').textContent=have.length?'Found on this computer. Files are the newest ones in your library that the tool can open.':'None found yet. Install one below, or add your own.';
  $('here').replaceChildren(...have.map(t=>{
    if(!t.path)return card(t,el('p','where','It is not at '+t.was+' any more. Remove it and add it again.'),[remove(t)]);
    const can=Object.keys(names).filter(id=>d.projects[id]?.includes(t.id)),mine=files.filter(f=>t.opens.includes(f.path.split('.').at(-1).toLowerCase())).slice(0,3),list=mine.length?el('div','files'):null,pick=can.length?el('select'):null;
    if(pick){pick.setAttribute('aria-label','What to open in '+t.name);pick.append(new Option('Without a project',''),...can.map(id=>new Option(names[id],id)));if(can.length===1)pick.value=can[0];}
    for(const f of mine)list.append(button(f.path.split('/').at(-1),doing(()=>start(t,{from:f.from,path:f.path}))));
    return card(t,list,pick,[button('Open',doing(()=>start(t,pick?.value?{project:pick.value}:{})),'go'),t.own&&remove(t)]);
  }));
}
function missing(){
  const none=d.tools.filter(t=>!t.path&&!t.own),can=none.some(t=>t.install);$('get-note').replaceChildren(can?'Install starts Windows’ own installer in a window, where you can follow it. Then come back and choose ':'Get one from its official page, then choose ',button('Look again',doing(()=>load(true))),'.');
  $('missing').replaceChildren(...none.map(t=>card(t,[t.install&&button('Install',doing(async()=>{if(confirm('Install '+t.name+' on this computer? A window opens and downloads it from its maker through winget.'))await api('/api/tools/'+t.id+'/install',{confirm:true});}),'go'),pages[t.id]&&out('Official page',pages[t.id]),link('I have it','/settings#tools')])),card({name:'More ideas',about:'Art, sound, level editors, Godot add-ons and places to find free assets.'},[link('Look through the list','/more#tools','btn')]));
}
// ---- Add your own
function add(kind){
  const box=$('add'),sw=el('div','switch');sw.setAttribute('role','group');sw.setAttribute('aria-label','What to add');for(const [k,n] of [['program','A program'],['web','A website']]){const b=button(n,()=>add(k));b.setAttribute('aria-pressed',String(k===kind));sw.append(b);}
  const f=el('form'),field=(name,text,ph,hint,need)=>{const l=el('label','',text),i=el('input');i.name=name;i.placeholder=ph;i.required=!!need;i.maxLength=2000;l.append(i);if(hint)l.append(el('small','',hint));f.append(l);return i;};
  if(kind==='program'){const i=field('path','Where the program is','C:\\Program Files\\Tool\\Tool.exe',d.inside?'':'In Windows, right-click the program and choose Copy as path.',true);if(d.inside){const p=el('div','pick');i.before(p);p.append(i,button('Choose',doing(async()=>{const r=await api('/api/tools/pick',{});if(r.path){i.value=r.path;if(!f.elements.name.value)f.elements.name.value=r.path.split(/[\\/]/).at(-1).replace(/\.exe$/i,'');}})));}field('name','Name','For example Material Maker','',true);field('opens','File types it opens (optional)','png, tga, ptex','The Studio and this page then offer it for those files.');}
  else{field('url','Website address','https://','It opens inside the app, apart from everything else here. If you sign in there, that website keeps the sign-in, as in a browser.',true);field('name','Name','For example Piskel','',true);}
  field('about','What it is for (optional)','');const row=el('div','do'),b=el('button','go','Add it');b.type='submit';row.append(b);f.append(row);
  f.onsubmit=async e=>{e.preventDefault();b.disabled=true;say('');try{await api('/api/tools/add',{kind,...Object.fromEntries(new FormData(f))});await load();add(kind);$(kind==='web'?'web':'here').lastElementChild?.scrollIntoView({block:'center'});}catch(x){say(x.message);b.disabled=false;}};box.replaceChildren(sw,f);
}
// ---- Graphify
const states={ready:['Connected',''],signin:['Added, not signed in','login'],added:['Added. Sign in once if it asks','login'],none:['Not connected','add'],missing:['Its program is not installed','']};
const signin={claude:'A window opens, then your browser asks you to sign in to Graphify.',codex:'A window opens, then your browser asks you to sign in to Graphify.',copilot:'Copilot opens in a window. Type /mcp, pick graphify and sign in.',gemini:'Antigravity opens in a window. Type /mcp, pick graphify and choose Authenticate.'};
async function map(){
  $('map').replaceChildren(el('p','lead','Asking each agent. This can take half a minute.'));const m=await api('/api/graphify'),cards=el('div','cards'),row=el('div','do');
  cards.append(...m.agents.map(a=>{const [text,step]=states[a.state],go=(name,step,why,cls)=>button(name,doing(async()=>{if(confirm(why))await api('/api/graphify',{agent:a.id,step,confirm:true});}),cls);
    return card({name:a.name},el('span',a.state==='ready'?'live':'',text),step&&m.terminal?[step==='add'&&go('Connect','add','Add Graphify to '+a.name+'? It is added for this agent everywhere on this computer, not only in this app.','go'),step==='login'&&go('Sign in','login',signin[a.id])]:null);}));
  row.append(button('Check again',()=>map().catch(e=>say(e.message))),out('Open Graphify','https://app.graphify.com'),link('How to set it up','/guide#code-map'));
  $('map').replaceChildren(cards,el('p','tip care','Graphify is an online service. It reads the repositories you add there and keeps the map on its own servers. It has a free plan with 3 repositories of up to 25,000 parts each. Pro is $15 a month. Nothing is bought from here. Prices checked on December 30, 2026.'),el('p','tip','Agents ask before they use it, unless you chose otherwise under Settings, Roles and permissions. Models on your PC and the chat room cannot use it yet.'),row);
}
$('map-check').onclick=()=>map().catch(e=>{say(e.message);});
// ---- One tool, inside the window
let now=null,shownId='',told='',seen=null;
const covered=()=>!!document.querySelector('dialog[open]');
async function place(){if(!now)return;const top=Math.ceil($('stage-bar').getBoundingClientRect().bottom),what=covered()?'hide':'show',key=what+top+now.id;if(key===told)return;told=key;try{await api('/api/tools/stage',{do:what,id:now.id,top});}catch(e){$('stage-note').textContent=e.message;}}
async function watch(){
  clearTimeout(timer);if(!now)return;const mine=now;try{const s=await api('/api/tools/stage');if(now!==mine)return;open=s.open;
    if(document.activeElement!==$('save-to')){const want=s.places.length?[['','Ask me each time'],...s.places.map(p=>[p.id,p.name])]:[['','Ask me each time']];if($('save-to').options.length!==want.length)$('save-to').replaceChildren(...want.map(([v,n])=>new Option(n,v)));$('save-to').value=s.save;}
    if(s.failed?.id===now.id){$('stage-note').replaceChildren(s.failed.text+' ',button('Try again',()=>{told='';$('stage-note').textContent='Opening.';void place();}));}
    const m=s.made[0];if(m&&m.id!==seen){const first=seen===null;seen=m.id;if(!first){$('made').className=m.problem?'bad':'';$('made').replaceChildren(m.problem?m.name+': '+m.problem:'Saved '+m.path.split('/').at(-1)+' in your library. ',m.problem?'':link('Look at it','/studio#from='+encodeURIComponent('library/'+m.library)+'&path='+encodeURIComponent(m.path)));void place();}}else if(!m)seen=seen===null?'':seen;
    if(!$('made').textContent)$('made').textContent=s.save?(now.tip||'Save or export as usual. The file goes into your library.'):s.places.length?'Choose where to save files, and they go into your library by themselves.':'Make the studio vault in Settings, and files can go into a library by themselves.';
  }catch{}timer=setTimeout(watch,1500);
}
function leave(){if(!now)return;now=null;told='';clearTimeout(timer);$('stage').hidden=true;document.body.classList.remove('staged');document.title='Game tools';void api('/api/tools/stage',{do:'hide'}).catch(()=>{});}
async function route(){
  const id=location.hash.slice(1),t=d?.web.find(t=>t.id===id);if(!t||!d.inside||window.top!==window){leave();if(d)await opened();if(id)document.getElementById(id)?.scrollIntoView();return;}
  now=t;told='';seen=null;$('made').textContent='';$('stage-name').textContent=t.name;$('stage-note').textContent='Opening.';document.title=t.name+' · Game tools';$('stage').hidden=false;document.body.classList.add('staged');await place();void watch();
}
async function opened(){try{open=(await api('/api/tools/stage')).open;web();}catch{}}
$('leave').onclick=()=>{location.hash='';};
$('again').onclick=()=>{if(confirm('Start '+now.name+' again? Work you did not save in it is lost.'))api('/api/tools/stage',{do:'reload',id:now.id}).catch(()=>{});};
$('shut').onclick=async()=>{if(!confirm('Close '+now.name+'? Work you did not save in it is lost.'))return;await api('/api/tools/stage',{do:'close',id:now.id}).catch(()=>{});location.hash='';};
$('save-to').onchange=async()=>{try{await api('/api/tools/save-to',{to:$('save-to').value});$('made').textContent='';$('made').className='';told='';await place();void watch();}catch(e){$('made').className='bad';$('made').textContent=e.message;}};
new ResizeObserver(()=>void place()).observe($('stage-bar'));addEventListener('resize',()=>void place());new MutationObserver(()=>void place()).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['open']});
async function load(again){
  const [t,s,f]=await Promise.all([api('/api/tools'+(again?'?again=1':'')),api('/api/state'),api('/api/tools/files').catch(()=>({files:[]}))]);d=t;files=f.files;names=Object.fromEntries(s.state.projects.map(p=>[p.id,p.name]));web();here();missing();if(!$('add').children.length)add('program');
}
addEventListener('hashchange',()=>void route());load().then(route).catch(e=>say(e.message));
}
