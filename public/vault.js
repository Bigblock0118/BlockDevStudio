{
const $=id=>document.getElementById(id),el=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
const kinds=[['','Everything'],['picture','Pictures'],['video','Videos'],['note','Notes'],['sound','Sounds']],PAGE=90;
let api,fileUrl,hub='',projects=[],vaults=[],vault=null,items=[],kind='',shown=PAGE,list=[],at=-1,openToken=0;
const say=t=>{$('notice').textContent=t||'';$('notice').hidden=!t;},folderOf=i=>i.path.includes('/')?i.path.slice(0,i.path.lastIndexOf('/')):'';
const when=t=>t?new Date(t).toLocaleDateString([],{month:'short',day:'numeric',year:'numeric'}):'',size=n=>n>=1e9?(n/1e9).toFixed(1)+' GB':n>=1e6?(n/1e6).toFixed(1)+' MB':Math.max(1,Math.round(n/1e3))+' KB';
const chip=(text,on,fn,cls)=>{const b=el('button',cls,text);b.type='button';b.setAttribute('aria-pressed',String(on));b.onclick=fn;return b;};
function picture(i,alt=''){const m=el('img');m.loading='lazy';m.alt=alt;m.src=fileUrl(vault.id,i.path||i);m.onerror=()=>m.remove();return m;}
function card(i,n){
  const b=el('button','item'+(i.kind==='note'?' note-card':'')),words=el('span','words');b.type='button';b.onclick=()=>show(n);
  if(i.kind==='picture')b.append(picture(i));
  if(i.kind==='video'){const f=el('span','film'),v=el('video');v.preload='metadata';v.muted=true;v.playsInline=true;v.tabIndex=-1;v.src=fileUrl(vault.id,i.path)+'#t=0.5';f.append(v);b.append(f);}
  if(i.kind==='sound'){const w=el('span','wave');let h=0;for(const c of i.path)h=(h*31+c.charCodeAt(0))>>>0;for(let k=0;k<26;k++){const x=el('i');h=(h*1103515245+12345)>>>0;x.style.height=14+(h>>>16)%58+'%';w.append(x);}b.append(w);}
  if(i.kind==='note'&&i.picture)b.append(picture(i.picture));
  words.append(el('b','',i.title));if(i.text)words.append(el('p','',i.text));
  if(i.tags?.length){const t=el('span','tags');for(const x of i.tags.slice(0,5))t.append(el('i','',x));words.append(t);}
  words.append(el('small','',[when(i.changed),i.kind!=='note'?size(i.size):''].filter(Boolean).join(' · ')));b.append(words);return b;
}
function render(){
  const q=$('find').value.trim().toLowerCase().split(/\s+/).filter(Boolean),folder=$('folder').value;
  const pool=items.filter(i=>(!folder||(folderOf(i)+'/').startsWith(folder+'/'))&&q.every(w=>(i.title+' '+i.path+' '+(i.text||'')+' '+(i.tags||[]).join(' ')).toLowerCase().includes(w)));
  list=pool.filter(i=>!kind||i.kind===kind);if($('sort').value==='name')list=[...list].sort((a,b)=>a.title.localeCompare(b.title,undefined,{numeric:true}));
  $('kinds').replaceChildren(...kinds.map(([k,t])=>[k,t,k?pool.filter(i=>i.kind===k).length:pool.length]).filter(([k,,n])=>!k||n||k===kind).map(([k,t,n])=>chip(t+' '+n,k===kind,()=>{kind=k;shown=PAGE;render();$('kinds').querySelector('[aria-pressed=true]')?.focus();})));
  $('count').textContent=list.length?'':items.length?'Nothing matches. Try another word, type or folder.':'This vault has no notes, pictures, videos or sounds yet.';
  $('grid').replaceChildren(...list.slice(0,shown).map(card));$('more').hidden=list.length<=shown;
}
function lookUp(want,near){
  let w=want.split('#')[0].trim().replaceAll('\\','/');try{w=decodeURIComponent(w);}catch{}w=w.toLowerCase().replace(/^\.?\//,'');const parts=[...folderOf(near).toLowerCase().split('/').filter(Boolean)];for(const p of w.split('/'))if(p==='..')parts.pop();else if(p!=='.')parts.push(p);
  const has=p=>items.find(i=>{const x=i.path.toLowerCase();return x===p||x===p+'.md';}),end=w.split('/').pop();return has(parts.join('/'))||has(w)||items.find(i=>{const n=i.path.toLowerCase().split('/').pop();return n===end||n===end+'.md';});
}
function embed(box,want,near,alt){
  if(/^https?:/i.test(want)){const a=el('a','',alt||want);a.href=want;a.target='_blank';a.rel='noopener noreferrer';box.append(a);return;} // Pictures from the web are not loaded by themselves.
  const i=lookUp(want,near);if(!i){box.append(el('em','','Missing file: '+want));return;}
  if(i.kind==='picture')box.append(picture(i,alt||i.title));else if(i.kind==='video'||i.kind==='sound'){const v=el(i.kind==='video'?'video':'audio');v.controls=true;v.preload='metadata';v.src=fileUrl(vault.id,i.path);box.append(v);}else link(box,want,i.title,near);
}
function link(box,want,text,near){
  if(/^https:/i.test(want)){const a=el('a','',text);a.href=want;a.target='_blank';a.rel='noopener noreferrer';box.append(a);return;}
  const i=!/^[a-z]+:/i.test(want)&&lookUp(want,near);if(!i){box.append(text);return;}
  const b=el('button','link',text);b.type='button';b.onclick=()=>{let n=list.indexOf(i);if(n<0){list=[i,...list];n=0;}show(n);};box.append(b);
}
const markdown=(text,near)=>Markdown(text,{embed:(box,want,alt)=>embed(box,want,near,alt),link:(box,want,words)=>link(box,want,words,near)});
async function show(n){
  const i=list[n];if(!i)return;at=n;const mine=++openToken;$('v-title').textContent=i.title;$('v-path').textContent=i.path;$('prev').disabled=!n;$('next').disabled=n>=list.length-1;const box=$('v-body');
  if(i.kind==='picture')box.replaceChildren(picture(i,i.title));
  else if(i.kind==='note'){box.replaceChildren(el('p','empty','Opening the note.'));try{const text=(await api('/api/vaults/'+vault.id+'/note?path='+encodeURIComponent(i.path))).text;if(mine===openToken)box.replaceChildren(markdown(text,i));}catch(e){if(mine===openToken)box.replaceChildren(el('p','empty',e.message));}}
  else{const v=el(i.kind==='video'?'video':'audio');v.controls=true;v.autoplay=true;v.src=fileUrl(vault.id,i.path);box.replaceChildren(v);}
  if(!$('viewer').open)$('viewer').showModal();$('viewer').scrollTop=0;
}
$('viewer').onclose=()=>{openToken++;$('v-body').replaceChildren();};$('close').onclick=()=>$('viewer').close();$('viewer').onclick=e=>{if(e.target===$('viewer'))$('viewer').close();};
$('prev').onclick=()=>show(at-1);$('next').onclick=()=>show(at+1);$('viewer').onkeydown=e=>{if(/VIDEO|AUDIO/.test(e.target.tagName))return;if(e.key==='ArrowLeft'&&at)show(at-1);if(e.key==='ArrowRight'&&at<list.length-1)show(at+1);};
// ---- Choosing and adding vaults.
function tabs(){$('vaults').replaceChildren(...vaults.map(v=>chip(v.id===hub?'★ '+v.name:v.name,v===vault&&$('adding').hidden,()=>pick(v))),chip('+ Add a vault',!$('adding').hidden,()=>adding(true),'quiet'));}
// ---- The studio vault: one shared folder, split by project.
async function refresh(){const s=(await api('/api/state')).state;vaults=s.vaults||[];hub=s.hub||'';projects=s.projects||[];if(vault)vault=vaults.find(v=>v.id===vault.id)||vault;}
const act=async(url,b,then)=>{say('');try{const r=await api(url,b);await refresh();await then?.(r);}catch(e){say(e.message);await refresh().catch(()=>{});tabs();studio();}};
function studio(){
  const box=$('hub'),make=!hub&&!$('adding').hidden;box.hidden=!(make||(hub&&vault?.id===hub&&$('adding').hidden)||(!hub&&vault&&$('adding').hidden));box.replaceChildren();if(box.hidden)return;
  if(hub){
    const row=el('div','shares');for(const p of projects){const l=el('label'),c=el('input');c.type='checkbox';c.checked=!!p.notes;c.onchange=()=>act('/api/projects/'+p.id+'/share',{on:c.checked},()=>pick(vault));l.append(c,p.name);row.append(l);}
    box.append(el('h2','','Projects that share this vault'),el('p','','An agent is given the notes in Everyone and in its own project’s folder, and no other project’s notes. Turning a project off keeps its folder.'),row);if(!projects.length)row.append(el('span','','Add a project in Settings first.'));return;
  }
  if(!make){const b=el('button','','Use this as the studio vault');b.type='button';b.onclick=()=>{if(confirm('Use '+vault.name+' as the studio vault? This adds an Everyone folder, a Projects folder and a short Start here note. Your notes stay as they are.'))act('/api/hub',{vault:vault.id,confirm:true},()=>pick(vault));};const d=el('details');d.append(el('summary','','No studio vault yet'),el('p','','The studio vault holds notes for all your shared projects and gives each agent only the ones it needs.'),b);box.append(d);return;}
  const f=el('form'),field=(t,v,h)=>{const l=el('label','',t),i=el('input');i.required=true;i.value=v;i.placeholder=h;i.maxLength=t==='Name'?80:2000;l.append(i);f.append(l);return i;},name=field('Name','Block N Jimbo','Studio name'),at=field('Where it should live','','Paste a folder path'),go=el('button','go','Make it');
  if(!$('pick').hidden){const b=el('button','','Choose');b.type='button';b.onclick=async()=>{try{const r=await api('/api/projects/pick',{});if(r.path)at.value=r.path;}catch(e){say(e.message);}};f.append(b);}
  go.type='submit';f.append(go);f.onsubmit=e=>{e.preventDefault();act('/api/hub',{name:name.value,parent:at.value.trim().replace(/^"|"$/g,'')},v=>pick(vaults.find(x=>x.id===v.id)));};
  box.append(el('h2','','Make the studio vault'),el('p','','One folder of notes for all your shared projects, with a folder for each. Agents get only the notes for the project they work on.'),f);
}
async function pick(v){
  vault=v;say('');$('adding').hidden=true;$('browse').hidden=false;$('find').value='';kind='';shown=PAGE;items=[];tabs();studio();$('grid').replaceChildren();$('kinds').replaceChildren();$('count').textContent='Opening the vault.';
  try{const data=await api('/api/vaults/'+v.id+'/items');if(vault!==v)return;items=data.items;if(data.more)say('This vault is very large, so only part of it is shown.');}catch(e){if(vault===v){$('count').textContent='';say(e.message);}return;}
  const folders=new Set();for(const i of items){let f=folderOf(i);while(f){folders.add(f);f=f.includes('/')?f.slice(0,f.lastIndexOf('/')):'';}}
  $('folder').replaceChildren(new Option('All folders',''),...[...folders].sort((a,b)=>a.localeCompare(b)).map(f=>new Option(f,f)));render();
}
async function adding(open){
  $('adding').hidden=!open;$('browse').hidden=open||!vault;tabs();studio();if(!open)return;$('found').replaceChildren(el('p','note','Looking for Obsidian vaults.'));
  try{const [found,setup]=await Promise.all([api('/api/vaults/find'),api('/api/setup').catch(()=>({}))]);$('pick').hidden=!setup.desktop;if(setup.desktop)studio();
    $('found').replaceChildren(...found.map(v=>{const r=el('div','hit'),w=el('div');w.append(el('b','',v.name),el('small','',v.path));const b=el('button','','Add');b.type='button';b.onclick=()=>add(v.path,v.name);r.append(w,b);return r;}));if(!found.length)$('found').append(el('p','note','No other Obsidian vaults found. You can add any folder with notes, pictures or videos.'));
  }catch(e){$('found').replaceChildren(el('p','note',e.message));}
}
async function add(path,name){say('');try{const v=await api('/api/vaults',{path,name:name||path.split(/[\\/]/).filter(Boolean).pop()||path});$('path').value='';vaults.push(v);await pick(v);}catch(e){say(e.message);}}
$('by-path').onsubmit=e=>{e.preventDefault();const p=$('path').value.trim().replace(/^"|"$/g,'');if(p)add(p);};$('pick').onclick=async()=>{try{const r=await api('/api/projects/pick',{});if(r.path)add(r.path);}catch(e){say(e.message);}};
let typing;$('find').oninput=()=>{clearTimeout(typing);typing=setTimeout(()=>{shown=PAGE;render();},150);};$('folder').onchange=$('sort').onchange=()=>{shown=PAGE;render();};$('more').onclick=()=>{shown+=PAGE;render();};
(async()=>{
  if(window.VaultSample){$('sample').hidden=false;$('back').hidden=true;$('sample').textContent=VaultSample.label;api=VaultSample.api;fileUrl=VaultSample.file;}
  else{let token='';fileUrl=(id,p)=>'/vault-files/'+id+'?path='+encodeURIComponent(p);api=async(url,b)=>{if(!token)token=(await (await fetch('/api/bootstrap')).json()).token;const res=await fetch(url,{method:b?'POST':'GET',headers:{'X-Forge-Token':token,...(b?{'Content-Type':'application/json'}:{})},body:b?JSON.stringify(b):undefined}),data=await res.json();if(!res.ok)throw Error(data.error||'That did not work.');return data;};}
  try{await refresh();}catch{say('BlockDevStudio is not responding. Check that it is still running.');return;}
  // An address may name one file: the vault, a slash, then the path.
  const asked=async()=>{const [id,file]=location.hash.slice(1).split('/'),v=vaults.find(v=>v.id===id);if(!v||!file)return false;let want='';try{want=decodeURIComponent(file);}catch{}if(vault!==v||!$('adding').hidden||!items.some(i=>i.path===want))await pick(v);if(vault!==v)return true;let n=list.findIndex(i=>i.path===want);if(n<0){const i=items.find(i=>i.path===want);if(!i){say('That file is not in this vault any more.');return true;}list=[i,...list];n=0;}show(n);return true;};addEventListener('hashchange',async()=>{if(await asked())return;const v=vaults.find(v=>v.id===location.hash.slice(1));if(v&&v!==vault)void pick(v);});
  if(await asked())return;if(vaults.length)pick(vaults.find(v=>v.id===location.hash.slice(1))||vaults.find(v=>v.id===hub)||vaults[0]);else adding(true);
})();
}
