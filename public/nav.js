// The same menu on every page, with the light and dark switch.
{
const bar=document.querySelector('.top-nav'),pages=[['/','BlockDevStudio'],['/board','Board'],['/live','Building'],['/chats','Chat room'],['/godot','Run and test'],['/builds','Test builds'],['/vault','Vaults'],['/studio','Studio'],['/research','Research'],['/tools','Toolbox'],['/settings','Settings'],['/guide','Guide']],here=location.pathname==='/setup'?'/settings':location.pathname,group=[['/tools','Game tools'],['/toolbox','Add-ons'],['/more','Get more']],within=group.some(g=>g[0]===here),root=document.documentElement;
const helps={'/':'start-task','/board':'board','/live':'building','/chats':'chat','/godot':'run-game','/builds':'builds','/vault':'vaults','/studio':'studio','/research':'research','/tools':'use-tools','/toolbox':'add-ons','/more':'find-more'};
const isDark=()=>root.dataset.theme?root.dataset.theme==='dark':matchMedia('(prefers-color-scheme: dark)').matches;
// Shows a theme at once and saves it. Settings uses this too.
window.setTheme=async theme=>{if(theme==='system')delete root.dataset.theme;else root.dataset.theme=theme;dispatchEvent(new Event('themechange'));const {token}=await (await fetch('/api/bootstrap')).json(),r=await fetch('/api/settings',{method:'POST',headers:{'X-Forge-Token':token,'Content-Type':'application/json'},body:JSON.stringify({theme})});if(!r.ok)throw Error('The choice could not be saved.');};
if(bar){
  bar.setAttribute('aria-label','Pages');const list=document.createElement('div');list.className='links';list.append(...pages.map(([to,name],i)=>{const a=document.createElement('a');a.href=to;a.textContent=name;if(!i)a.className='home';if(here===to||within&&to==='/tools')a.setAttribute('aria-current','page');return a;}));bar.replaceChildren(list);
  const b=document.createElement('button'),label=()=>{b.textContent=isDark()?'Light mode':'Dark mode';};b.type='button';b.id='theme';b.onclick=()=>{void setTheme(isDark()?'light':'dark').catch(()=>{});};label();addEventListener('themechange',label);matchMedia('(prefers-color-scheme: dark)').addEventListener('change',label);
  // Search is loaded the first time it is opened. Ctrl+K opens it anywhere.
  const s=document.createElement('button');s.type='button';s.id='search-open';s.title='Search everything (Ctrl+K)';s.setAttribute('aria-label','Search');s.setAttribute('aria-keyshortcuts','Control+K');s.innerHTML='<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M13 13l5 5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg><span>Search</span>';
  let loading=null;const find=()=>{loading||=new Promise((ok,no)=>{const css=document.createElement('link'),js=document.createElement('script');css.rel='stylesheet';css.href='/search.css';js.src='/search.js';css.onload=()=>document.head.append(js);js.onload=ok;css.onerror=js.onerror=()=>{loading=null;css.remove();js.remove();no(Error('Search could not be opened.'));};document.head.append(css);});return loading.then(()=>window.openSearch(),()=>{});};
  s.onclick=find;addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey&&e.key.toLowerCase()==='k'){e.preventDefault();void find();}});bar.append(s,b);
  // Three pages share one place in the menu.
  if(within){const n=document.createElement('nav');n.className='sub-nav';n.setAttribute('aria-label','Toolbox');n.append(...group.map(([to,name])=>{const a=document.createElement('a');a.href=to;a.textContent=name;if(here===to)a.setAttribute('aria-current','page');return a;}));bar.after(n);}
  // Each page links to its own instructions.
  const head=helps[here]&&(document.querySelector('body>header')||document.getElementById('buttons'));if(head){const a=document.createElement('a');a.className='how';a.href='/guide#'+helps[here];a.textContent='How this works';if(head.id)head.closest('form').querySelector('label').after(a);else head.append(a);}
  const on=list.querySelector('[aria-current]'),center=()=>{if(on)list.scrollLeft=on.offsetLeft-list.offsetLeft-list.clientWidth/2+on.offsetWidth/2;};center();void document.fonts?.ready.then(center);
  // A soft edge shows that the menu goes on.
  const edge=()=>{list.classList.toggle('left',list.scrollLeft>4);list.classList.toggle('right',list.scrollLeft+list.clientWidth<list.scrollWidth-4);};list.addEventListener('scroll',edge,{passive:true});new ResizeObserver(edge).observe(list);edge();
}
}
