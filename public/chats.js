{
const $=id=>document.getElementById(id),el=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
let api,now={chats:[],projects:[],vaults:[],agents:[],running:{}},was='',box;
const call=async(url,body)=>{const r=await api(url,body);await load();return r;};
async function load(){const d=await api('/api/state'),next={...now,chats:d.state.chats||[],projects:d.state.projects,vaults:d.state.vaults||[],running:d.running||{},passOn:d.state.settings?.passOn===true},key=JSON.stringify([next,Math.floor(Date.now()/60e3)]);now=next;if(key===was)return;was=key;Office.setCast(d.state.look?.people);list();box?.show();}
const role=c=>c.role==='secretary'?'Secretary':c.role==='janitor'?'Janitor':c.role==='designer'?'Building design':c.role==='supervisor'?'Supervisor':'';
function list(){
  const at=document.activeElement?.dataset?.id;
  $('list').replaceChildren(...now.chats.map(c=>{const b=el('button'),face=el('canvas');b.type='button';b.dataset.id=c.id;b.setAttribute('aria-current',String(c.id===box?.id));if(!['secretary','janitor'].includes(c.role))Office.portrait(face,c.provider);else Office.personPortrait(face,c.role);face.setAttribute('aria-hidden','true');
    const open=c.messages.at(-1)?.cards?.filter(k=>k.status==='open').length,place=c.place?.project?now.projects.find(p=>p.id===c.place.project)?.name:c.place?.vault?now.vaults.find(p=>p.id===c.place.vault)?.name:'';
    const s=el('small',open||c.status==='failed'?'needs':'',c.status==='running'?'Answering':c.status==='queued'?'Waiting to start':c.status==='failed'?'Did not finish':open?open+(open===1?' suggestion':' suggestions'):[role(c),place,new Date(c.updatedAt).toLocaleDateString([],{month:'short',day:'numeric'})].filter(Boolean).join(' · '));
    b.append(face,el('b','',c.title),s);b.onclick=()=>open_(c.id);return b;}));
  if(at)document.querySelector('[data-id="'+CSS.escape(at)+'"]')?.focus();head();
}
function head(){const c=now.chats.find(c=>c.id===box?.id);$('title').querySelector('h2').textContent=c?c.title:'New chat';$('rename').hidden=$('remove').hidden=!c;}
function open_(id){const c=now.chats.find(c=>c.id===id);box.open(c?.role||'chat',id);if(!window.ChatSample)history.replaceState(null,'',id?'#'+id:location.pathname);list();box.focus();}
$('new').onclick=()=>open_('');
$('rename').onclick=()=>{const h=$('title').querySelector('h2'),i=el('input'),c=now.chats.find(c=>c.id===box.id);if(!c)return;i.value=c.title;i.maxLength=120;i.setAttribute('aria-label','Chat name');i.className='edit';h.textContent='';h.append(i);i.focus();i.select();let done=false;const end=async save=>{if(done)return;done=true;if(save&&i.value.trim())await call('/api/chats/'+c.id+'/rename',{title:i.value.trim()}).catch(()=>{});head();};i.onblur=()=>end(true);i.onkeydown=e=>{if(e.key==='Enter')end(true);if(e.key==='Escape')end(false);};};
let sure=0;$('remove').onclick=async()=>{const b=$('remove');if(Date.now()-sure>4000){sure=Date.now();b.textContent='Click again to delete';setTimeout(()=>b.textContent='Delete',4000);return;}sure=0;b.textContent='Delete';try{await call('/api/chats/'+box.id+'/remove',{});open_('');}catch{}};
(async()=>{
  if(window.ChatSample){$('sample').hidden=false;$('back').hidden=true;$('sample').textContent=ChatSample.label;api=ChatSample.api;}
  else{let token='';api=async(url,b)=>{if(!token)token=(await (await fetch('/api/bootstrap')).json()).token;const res=await fetch(url,{method:b?'POST':'GET',headers:{'X-Forge-Token':token,...(b?{'Content-Type':'application/json'}:{})},body:b?JSON.stringify(b):undefined}),data=await res.json();if(res.status===403)token='';if(!res.ok)throw Error(data.error||'That did not work.');return data;};}
  box=Chat.create($('box'),{call,preview:k=>Office.designPreview(k),data:()=>now,opened:id=>{if(!window.ChatSample)history.replaceState(null,'',id?'#'+id:location.pathname);list();}});
  const agents=async()=>{try{const list=await api('/api/chat-agents');now={...now,agents:list};}catch{}};
  await Promise.all([load().catch(()=>{}),agents()]);open_(now.chats.some(c=>c.id===location.hash.slice(1))?location.hash.slice(1):window.ChatSample?ChatSample.open:'');
  addEventListener('hashchange',async()=>{await load().catch(()=>{});const id=location.hash.slice(1);if(now.chats.some(c=>c.id===id))open_(id);});
  const poll=async()=>{try{await load();}catch{}setTimeout(poll,1000);};poll();
})();
}
