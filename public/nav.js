// The same menu on every page, with the light and dark switch.
{
const bar=document.querySelector('.top-nav'),pages=[['/','BlockDevStudio'],['/live','Building'],['/chats','Chat room'],['/godot','Run and test'],['/builds','Test builds'],['/vault','Vaults'],['/studio','Studio'],['/toolbox','Toolbox'],['/more','Get more'],['/settings','Settings'],['/guide','Guide']],here=location.pathname==='/setup'?'/settings':location.pathname,root=document.documentElement;
const helps={'/':'start-task','/live':'building','/chats':'chat','/godot':'run-game','/builds':'builds','/vault':'vaults','/studio':'studio','/toolbox':'add-ons','/more':'find-more'};
const isDark=()=>root.dataset.theme?root.dataset.theme==='dark':matchMedia('(prefers-color-scheme: dark)').matches;
// Shows a theme at once and saves it. Settings uses this too.
window.setTheme=async theme=>{if(theme==='system')delete root.dataset.theme;else root.dataset.theme=theme;dispatchEvent(new Event('themechange'));const {token}=await (await fetch('/api/bootstrap')).json(),r=await fetch('/api/settings',{method:'POST',headers:{'X-Forge-Token':token,'Content-Type':'application/json'},body:JSON.stringify({theme})});if(!r.ok)throw Error('The choice could not be saved.');};
if(bar){
  bar.setAttribute('aria-label','Pages');const list=document.createElement('div');list.className='links';list.append(...pages.map(([to,name],i)=>{const a=document.createElement('a');a.href=to;a.textContent=name;if(!i)a.className='home';if(here===to)a.setAttribute('aria-current','page');return a;}));bar.replaceChildren(list);
  const b=document.createElement('button'),label=()=>{b.textContent=isDark()?'Light mode':'Dark mode';};b.type='button';b.id='theme';b.onclick=()=>{void setTheme(isDark()?'light':'dark').catch(()=>{});};label();addEventListener('themechange',label);matchMedia('(prefers-color-scheme: dark)').addEventListener('change',label);bar.append(b);
  // Each page links to its own instructions.
  const head=helps[here]&&(document.querySelector('body>header')||document.getElementById('buttons'));if(head){const a=document.createElement('a');a.className='how';a.href='/guide#'+helps[here];a.textContent='How this works';if(head.id)head.closest('form').querySelector('label').after(a);else head.append(a);}
  const on=list.querySelector('[aria-current]'),center=()=>{if(on)list.scrollLeft=on.offsetLeft-list.offsetLeft-list.clientWidth/2+on.offsetWidth/2;};center();void document.fonts?.ready.then(center);
  // A soft edge shows that the menu goes on.
  const edge=()=>{list.classList.toggle('left',list.scrollLeft>4);list.classList.toggle('right',list.scrollLeft+list.clientWidth<list.scrollWidth-4);};list.addEventListener('scroll',edge,{passive:true});new ResizeObserver(edge).observe(list);edge();
}
}
