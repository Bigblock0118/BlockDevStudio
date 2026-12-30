// The same menu on every page, with the light and dark switch.
{
const bar=document.querySelector('.top-nav'),pages=[['/','BlockDevStudio'],['/live','Building'],['/chats','Chat room'],['/builds','Test builds'],['/vault','Vaults'],['/toolbox','Toolbox'],['/settings','Settings']],here=location.pathname==='/setup'?'/settings':location.pathname,root=document.documentElement;
const isDark=()=>root.dataset.theme?root.dataset.theme==='dark':matchMedia('(prefers-color-scheme: dark)').matches;
// Shows a theme at once and saves it. Settings uses this too.
window.setTheme=async theme=>{if(theme==='system')delete root.dataset.theme;else root.dataset.theme=theme;dispatchEvent(new Event('themechange'));const {token}=await (await fetch('/api/bootstrap')).json(),r=await fetch('/api/settings',{method:'POST',headers:{'X-Forge-Token':token,'Content-Type':'application/json'},body:JSON.stringify({theme})});if(!r.ok)throw Error('The choice could not be saved.');};
if(bar){
  bar.setAttribute('aria-label','Pages');bar.replaceChildren(...pages.map(([to,name],i)=>{const a=document.createElement('a');a.href=to;a.textContent=name;if(!i)a.className='home';if(here===to)a.setAttribute('aria-current','page');return a;}));
  const b=document.createElement('button'),label=()=>{b.textContent=isDark()?'Light mode':'Dark mode';};b.type='button';b.id='theme';b.onclick=()=>{void setTheme(isDark()?'light':'dark').catch(()=>{});};label();addEventListener('themechange',label);matchMedia('(prefers-color-scheme: dark)').addEventListener('change',label);bar.append(b);
  const on=bar.querySelector('[aria-current]');if(on)bar.scrollLeft=on.offsetLeft-bar.clientWidth/2+on.offsetWidth/2;
}
}
