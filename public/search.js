// One search for tasks, chats, notes and files. It asks only this computer.
{
const el=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
const names={task:'Tasks',chat:'Chats',note:'Notes and documents',file:'Files'},states={queued:'Saved',running:'Working',cancelling:'Stopping',answered:'Working',waiting:'Needs you',review:'Needs you',completed:'Finished',failed:'Failed',cancelled:'Stopped',interrupted:'Cut off'};
const box=el('dialog'),top=el('div','s-top'),input=el('input'),shut=el('button','s-shut','×'),kinds=el('div','s-kinds'),note=el('p','s-note'),out=el('div','s-out'),page=el('div','s-page');
box.id='search';box.setAttribute('aria-label','Search everything');input.type='search';input.maxLength=200;input.placeholder='Search tasks, chats, notes and files';input.setAttribute('aria-label','Search everything');shut.type='button';shut.setAttribute('aria-label','Close');kinds.setAttribute('role','group');kinds.setAttribute('aria-label','Type');note.setAttribute('role','status');page.hidden=true;top.append(input,shut);box.append(top,kinds,note,out,page);document.body.append(box);
let token='',kind='',turn=0,timer=0,canShow=false,last=null;
const saved=()=>{try{return sessionStorage.getItem('search')||'';}catch{return '';}};
async function api(url,b){if(!token)token=(await (await fetch('/api/bootstrap')).json()).token;const r=await fetch(url,{method:b?'POST':'GET',headers:{'X-Forge-Token':token,...(b?{'Content-Type':'application/json'}:{})},body:b?JSON.stringify(b):undefined});if(r.status===403)token='';const d=await r.json();if(!r.ok)throw Error(d.error||'That did not work.');return d;}
// Shows the words you typed in bold.
function marked(text,cls,tag){const x=el(tag,cls),words=input.value.toLowerCase().split(/\s+/).filter(Boolean).sort((a,b)=>b.length-a.length).map(w=>w.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'));if(!words.length){x.textContent=text;return x;}for(const [i,p] of text.split(new RegExp('('+words.join('|')+')','gi')).entries())x.append(i%2?el('mark','',p):p);return x;}
function row(i,k){
  const r=el(i.to?'a':'button','s-row'),head=el('span','s-head'),day=i.when?new Date(i.when).toLocaleDateString([],{month:'short',day:'numeric'}):'';
  head.append(marked(i.title,'','b'));if(i.status)head.append(el('em',['waiting','review','failed'].includes(i.status)?'hot':'',states[i.status]||''));
  r.append(head,el('small','',[i.about,day].filter(Boolean).join(' · ')));if(i.text)r.append(marked(i.text,'s-text','span'));
  if(i.to){r.href=i.to;r.onclick=e=>{if(e.ctrlKey||e.metaKey||e.shiftKey)return;box.close();if(r.href===location.href){e.preventDefault();dispatchEvent(new Event('hashchange'));}};}
  else{r.type='button';r.onclick=()=>i.read?read(i):show(i);}
  return r;
}
async function show(i){
  if(!canShow){note.textContent='There is no preview for this kind of file. It is in '+i.about.replaceAll(' · ',', ')+'.';return;}
  try{await api('/api/show',i.show);note.textContent='Opened the folder with '+i.title+'.';}catch(e){note.textContent=e.message;}
}
// Documents of a project have no page of their own, so they open here.
async function read(i){
  const mine=++turn;try{
    const d=await api('/api/search/note?'+new URLSearchParams(i.read));if(typeof Markdown==='undefined')await new Promise((ok,no)=>{const s=el('script');s.src='/markdown.js';s.onload=ok;s.onerror=()=>no(Error('The note could not be opened.'));document.head.append(s);});if(mine!==turn)return;
    const back=el('button','','‹ Back to results');back.type='button';back.onclick=()=>{list(true);out.querySelector('[data-open]')?.focus();};for(const x of out.querySelectorAll('.s-row'))delete x.dataset.open;document.activeElement?.closest?.('.s-row')?.setAttribute('data-open','');
    page.replaceChildren(back,el('small','',i.read.path),Markdown(d.text,{embed:(b,w,a)=>b.append(a||w),link:(b,w,x)=>{if(/^https:/i.test(w)){const a=el('a','',x);a.href=w;a.target='_blank';a.rel='noopener noreferrer';b.append(a);}else b.append(x);}}));list(false);page.scrollTop=0;back.focus();
  }catch(e){if(mine===turn)note.textContent=e.message;}
}
function list(on){page.hidden=on;out.hidden=kinds.hidden=note.hidden=!on;}
function render(d){
  const all=d.groups.reduce((n,g)=>n+g.total,0),at=document.activeElement?.closest?.('.s-out')?[...out.querySelectorAll('.s-row,.s-more')].indexOf(document.activeElement):-1,on=document.activeElement?.dataset?.kind;
  kinds.replaceChildren(...[['','Everything',all],...Object.keys(names).map(k=>[k,names[k],d.groups.find(g=>g.kind===k)?.total||0])].filter(([k,,n])=>n||k===kind).map(([k,t,n])=>{const b=el('button','',t+' '+n.toLocaleString());b.type='button';b.dataset.kind=k;b.setAttribute('aria-pressed',String(k===kind));b.onclick=()=>{kind=k;void ask();};return b;}));if(on!==undefined)kinds.querySelector('[data-kind="'+on+'"]')?.focus();
  const said=[];if(!all)said.push(d.looking?'':'Nothing matches. Try fewer or shorter words.');if(d.looking)said.push('Still looking through your files.');if(d.problems.length)said.push('Could not look in '+d.problems.join(', ')+'.');if(d.more.length)said.push(d.more.join(', ')+(d.more.length===1?' is':' are')+' very large, so only part was searched.');note.textContent=said.filter(Boolean).join(' ');
  out.replaceChildren(...d.groups.filter(g=>g.items.length).map(g=>{const s=el('section');s.append(el('h2','',names[g.kind]),...g.items.map(i=>row(i,g.kind)));if(g.total>g.items.length){if(kind)s.append(el('p','s-note','The best '+g.items.length+' of '+g.total.toLocaleString()+'. Add a word to narrow it down.'));else{const b=el('button','s-more','Show more of '+g.total.toLocaleString());b.type='button';b.onclick=()=>{kind=g.kind;void ask();input.focus();};s.append(b);}}return s;}));
  if(at>=0)[...out.querySelectorAll('.s-row,.s-more')][at]?.focus();
}
async function ask(){
  clearTimeout(timer);const mine=++turn,q=input.value.trim();try{sessionStorage.setItem('search',q);}catch{}list(true);
  if(!q){kind='';last=null;kinds.replaceChildren();out.replaceChildren();note.textContent='Looks through task requests and answers, chats, the words in notes, and file names, in every project and vault.';return;}
  try{const d=await api('/api/search?'+new URLSearchParams({q,kind}));if(mine!==turn||!box.open)return;canShow=d.canShow;last=q+kind;render(d);if(d.looking)timer=setTimeout(ask,900);}catch(e){if(mine===turn)note.textContent=e.message==='Failed to fetch'?'BlockDevStudio is not responding. Check that it is still running.':e.message;}
}
input.oninput=()=>{turn++;clearTimeout(timer);timer=setTimeout(ask,180);};shut.onclick=()=>box.close();box.onclose=()=>{turn++;clearTimeout(timer);};box.onclick=e=>{if(e.target===box)box.close();};
box.onkeydown=async e=>{
  if(e.key==='Escape'){e.preventDefault();box.close();return;} // A search box would first clear itself.
  const rows=[...out.querySelectorAll('.s-row,.s-more')],at=rows.indexOf(document.activeElement);if(!page.hidden)return;
  if(e.key==='Enter'&&e.target===input){e.preventDefault();if(last!==input.value.trim()+kind)await ask();out.querySelector('.s-row')?.click();}
  if(e.key==='ArrowDown'&&rows.length&&(e.target===input||at>=0)){e.preventDefault();rows[Math.min(rows.length-1,at+1)].focus();}
  if(e.key==='ArrowUp'&&at>=0){e.preventDefault();at?rows[at-1].focus():input.focus();}
};
window.openSearch=()=>{if(box.open){input.focus();input.select();return;}kind='';input.value=saved();box.showModal();input.focus();input.select();void ask();};
}
