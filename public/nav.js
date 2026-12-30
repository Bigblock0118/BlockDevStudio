// The same menu on every page.
{
const bar=document.querySelector('.top-nav'),pages=[['/','BlockDevStudio'],['/live','Building'],['/chats','Chat room'],['/builds','Test builds'],['/vault','Vaults'],['/toolbox','Toolbox'],['/setup','Set up']];
if(bar){bar.setAttribute('aria-label','Pages');bar.replaceChildren(...pages.map(([to,name],i)=>{const a=document.createElement('a');a.href=to;a.textContent=name;if(!i)a.className='home';if(location.pathname===to)a.setAttribute('aria-current','page');return a;}));const on=bar.querySelector('[aria-current]');if(on)bar.scrollLeft=on.offsetLeft-bar.clientWidth/2+on.offsetWidth/2;}
}
