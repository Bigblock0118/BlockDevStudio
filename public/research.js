{
const $=id=>document.getElementById(id),el=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
const button=(text,fn,cls)=>{const b=el('button',cls,text);b.type='button';b.onclick=()=>fn(b);return b;},out=(text,url,cls)=>{const a=el('a',cls,text);a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a;};
const say=t=>{$('notice').textContent=t||'';$('notice').hidden=!t;if(t)$('notice').scrollIntoView({block:'nearest'});};let token='';
async function api(url,b){if(!token)token=(await (await fetch('/api/bootstrap')).json()).token;const r=await fetch(url,{method:b?'POST':'GET',headers:{'X-Forge-Token':token,...(b?{'Content-Type':'application/json'}:{})},body:b?JSON.stringify(b):undefined}),d=await r.json();if(!r.ok)throw Error(d.error||'That did not work.');return d;}
const number=n=>n.toLocaleString('en-US'),day=t=>new Date(t).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});
const kinds=[['steam','Steam',['steam']],['youtube','YouTube',['channel','video']],['tiktok','TikTok',['account','tiktok']]];
let items=[],projects=[],only='',turn=0;
const projectName=id=>projects.find(p=>p.id===id)?.name||'';
const picture=(url,cls)=>{if(!url)return '';const i=el('img',cls);i.src=url;i.alt='';i.loading='lazy';i.referrerPolicy='no-referrer';i.onerror=()=>i.remove();return i;};
const still=id=>'https://i.ytimg.com/vi/'+id+'/mqdefault.jpg';
// The site's own player, made only after a press. YouTube refuses to play without knowing which page asks, so it gets this page's address without the rest.
function player(kind,id,name){const f=el('iframe','player'+(kind==='tiktok'?' tall':''));f.title=name;f.referrerPolicy='strict-origin-when-cross-origin';f.setAttribute('sandbox','allow-scripts allow-same-origin allow-popups allow-presentation');f.src=kind==='tiktok'?'https://www.tiktok.com/player/v1/'+id+'?rel=0':'https://www.youtube-nocookie.com/embed/'+id;return f;}
const playButton=(place,kind,id,name)=>button('Play',b=>{const old=place.querySelector('.player');if(old){old.remove();b.textContent='Play';}else{place.prepend(player(kind,id,name));b.textContent='Close the player';}});
async function refresh(){const d=await api('/api/research');items=d.items;projects=d.projects;}
async function keep(link,b){say('');b.disabled=true;try{await api('/api/research',{link,projectId:only});await refresh();return true;}catch(e){say(e.message);return false;}finally{b.disabled=false;}}
function form(label,text,go){const f=el('form','say'),i=el('input'),b=el('button','go',text);i.placeholder=label;i.setAttribute('aria-label',label);i.maxLength=500;i.required=true;b.type='submit';f.append(i,b);f.onsubmit=e=>{e.preventDefault();void go(i.value.trim(),b,i);};return f;}
const own=(title,text,...links)=>{const o=el('div','own'),d=el('div','do');d.append(...links);o.append(el('h3','',title),el('p','lead',text),d);return o;};
function ask(i,g){
  const lines=[g.reviews?'reviews: '+g.reviews.says+(g.reviews.total?', '+g.reviews.percent+'% good of '+number(g.reviews.total):''):'',g.players!==null?number(g.players)+' playing on '+day(g.at):'',g.price?'price: '+g.price:'',g.kinds.length?'kinds: '+g.kinds.join(', '):''].filter(Boolean).join('; ');
  try{sessionStorage.setItem('draft',JSON.stringify({text:'Compare our game with '+i.name+' on Steam ('+i.url+').'+(lines?' Steam says: '+lines+'.':'')+(i.note?'\n\nMy note about it: '+i.note:'')+'\n\nLook at what our game does now, then tell me what we could learn from this one: what players of this kind of game expect, where ours is different, and three things worth trying, smallest first. Do not change anything.',edit:false,...(projectName(i.projectId)?{project:projectName(i.projectId)}:{})}));}catch{}location.href='/';
}
// The part every kept thing has: your note, its project, and taking it off the list.
function kept(i,extra=[]){
  const c=el('article'),d=el('div','do'),edit=el('details'),f=el('form'),note=el('textarea'),pick=el('select'),l1=el('label','','What did you learn?'),l2=el('label','','For which project?'),done=el('button','','Save');
  c.append(el('b','',i.name));if(i.by)c.append(el('small','',(i.kind==='tiktok'?'@':'')+i.by));
  const place=el('div','body');c.append(place);if(projectName(i.projectId))c.append(el('small','','For '+projectName(i.projectId)));if(i.note)c.append(el('p','mine',i.note));
  note.rows=3;note.maxLength=1000;note.value=i.note;pick.append(new Option('None in particular',''),...projects.map(p=>new Option(p.name,p.id)));pick.value=i.projectId;l1.append(note);l2.append(pick);done.type='submit';f.append(l1,l2,done);
  f.onsubmit=async e=>{e.preventDefault();done.disabled=true;say('');try{await api('/api/research/'+i.id,{note:note.value,projectId:pick.value});await refresh();list();}catch(x){say(x.message);done.disabled=false;}};
  edit.append(el('summary','','Note and project'),f);
  let sure=false;const gone=button('Remove',async b=>{if(!sure){sure=true;b.textContent='Remove it and its note?';setTimeout(()=>{sure=false;b.textContent='Remove';},5000);return;}b.disabled=true;try{await api('/api/research/'+i.id,{remove:true});await refresh();list();}catch(x){say(x.message);b.disabled=false;}});
  d.append(...extra,out(i.kind==='steam'?'Open on Steam':['video','channel'].includes(i.kind)?'Open on YouTube':'Open on TikTok',i.url),gone);c.append(edit,d);return {c,place,d};
}
// Steam limits how fast its store may be read, so games are read two at a time.
let line=[],busy=0;const next=()=>{while(busy<2&&line.length){busy++;line.shift()().finally(()=>{busy--;next();});}},later=fn=>{line.push(fn);next();};
function facts(i,g){
  const n=el('dl','numbers'),add=(k,v)=>n.append(el('dt','',k),el('dd','',v));
  add('Price',(g.price||(g.soon?'Not out yet':'Not sold on its own'))+(g.off?' ('+g.off+'% off now)':''));add(g.soon?'Comes out':'Came out',g.released||'Not said');
  add('Reviews',g.reviews?g.reviews.total?g.reviews.says+', '+g.reviews.percent+'% good of '+number(g.reviews.total):'None yet':'Could not be read');add('Playing now',g.players===null?'Could not be read':number(g.players));if(g.kinds.length)add('Kinds',g.kinds.join(', '));
  return [picture(g.picture,'shot wide'),g.about?el('p','',g.about):'',n];
}
function game(i,mine){const {c,place,d}=kept(i);place.style.display='grid';place.style.gap='10px';
  const read=async()=>{if(mine!==turn)return;place.replaceChildren(el('p','lead','Reading Steam.'));try{const g=await api('/api/research/game/'+i.ref);if(mine!==turn)return;place.replaceChildren(...facts(i,g));if(!d.querySelector('.ask'))d.prepend(button('Ask an agent',()=>ask(i,g),'ask'));}catch(e){place.replaceChildren(el('p','lead',e.message),button('Try again',()=>later(read)));}};
  place.append(el('p','lead','Waiting for Steam.'));later(read);return c;}
function channel(i,mine){const {c,place}=kept(i);
  const read=async()=>{if(mine!==turn)return;place.replaceChildren(el('p','lead','Reading the newest videos.'));try{const d=await api('/api/research/channel/'+i.ref);if(mine!==turn)return;const l=el('ul','new');let all=false;const fill=()=>{l.replaceChildren(...d.videos.slice(0,all?15:3).map(v=>{const li=el('li'),b=button(v.name,()=>{const old=li.querySelector('.player');if(old)old.remove();else li.append(player('video',v.id,v.name));});b.append(el('small','',[v.views===null?'':number(v.views)+(v.views===1?' view':' views'),v.at?day(v.at):''].filter(Boolean).join(' · ')));li.append(picture(still(v.id))||'',b);return li;}));};fill();
      place.replaceChildren(d.videos.length?l:el('p','lead','No videos yet.'));if(d.videos.length>3)place.append(button('Show '+(d.videos.length-3)+' more',b=>{all=true;fill();b.remove();}));}catch(e){place.replaceChildren(el('p','lead',e.message),button('Try again',()=>later(read)));}};
  later(read);return c;}
function video(i){const r=kept(i),b=playButton(r.place,i.kind,i.ref,i.name);r.d.prepend(b);if(i.kind==='video')r.place.append(picture(still(i.ref),'shot'));return r.c;}
const empty={steam:'No games yet. Search above and choose Keep on one.',youtube:'Nothing kept yet. Paste a link above.',tiktok:'Nothing kept yet. Paste a link above.'};
let here='steam';
function list(){
  const box=$('kept');if(!box)return;const mine=++turn;line=[];const [,,types]=kinds.find(k=>k[0]===here),all=items.filter(i=>types.includes(i.kind)),show=all.filter(i=>!only||i.projectId===only),parts=[];
  if(projects.length&&all.length){const p=el('label','','Show'),s=el('select');p.id='pick';s.append(new Option('Every project',''),...projects.map(x=>new Option(x.name,x.id)));s.value=only;s.onchange=()=>{only=s.value;list();$('pick')?.querySelector('select').focus();};p.append(s);parts.push(p);}
  const cards=l=>{const c=el('div','cards');c.append(...l);return c;};
  if(!show.length)parts.push(el('p','lead',all.length?'Nothing is kept for this project yet.':empty[here]));
  for(const [type,title,make] of [['steam','',game],['channel','Channels',channel],['account','Accounts',i=>kept(i).c],['video','Videos',video],['tiktok','Videos',video]]){const some=show.filter(i=>i.kind===type);if(some.length){if(title)parts.push(el('h3','',title));parts.push(cards(some.map(i=>make(i,mine))));}}
  box.replaceChildren(...parts);
}
const lead=(title,text)=>[el('h2','',title),el('p','lead',text)],home=()=>{const k=el('div');k.id='kept';return k;};
const paste=label=>form(label,'Keep',async(v,b,i)=>{const want=kinds.find(k=>k[0]===here);if(await keep(v,b)){i.value='';const at=items[0]&&kinds.find(k=>k[2].includes(items[0].kind));if(at&&at!==want)location.hash=at[0];else list();}});
const searchSite=(site,label,make)=>form(label,'Search on '+site,v=>{window.open(make(encodeURIComponent(v)),'_blank','noopener');});
const views={
  steam(){const found=el('div');let last=0;
    const find=form('A game’s name, or its Steam address','Search',async(v,b,i)=>{say('');if(/^(https?:\/\/)?store\.steampowered\.com\//i.test(v)){if(await keep(v,b)){i.value='';found.replaceChildren();list();}return;}
      const mine=++last;b.disabled=true;found.replaceChildren(el('p','lead','Searching.'));try{const games=await api('/api/research/find?q='+encodeURIComponent(v));if(mine!==last)return;const c=el('div','cards');
        c.append(...games.map(g=>{const a=el('article'),d=el('div','do'),have=()=>el('span','on','In your list');const link='https://store.steampowered.com/app/'+g.id+'/';d.append(items.some(x=>x.kind==='steam'&&x.ref===g.id)?have():button('Keep',async k=>{if(await keep(link,k)){k.replaceWith(have());list();}},'go'),out('Open on Steam',link));a.append(picture(g.picture,'shot small'),el('b','',g.name),el('small','',g.price||'No price shown'),d);return a;}));
        found.replaceChildren(el('p','lead',games.length?games.length+(games.length===1?' game found':' games found'):'Nothing found. Try fewer words.'),c);if(games.length)found.append(button('Close the results',()=>{found.replaceChildren();}));}catch(e){if(mine===last)found.replaceChildren(el('p','lead',e.message));}finally{b.disabled=false;}});
    return [...lead('Games on Steam','Follow games like yours: what they cost, how players rate them and how many play right now. Prices are for the United States.'),find,found,el('h3','','Games you follow'),home(),
      own('Your own games','Steam gives sales and wishlists only to a special key with financial rights. BlockDevStudio does not ask for one, so look at those numbers in Steamworks.',out('Sales and wishlists','https://partner.steampowered.com/','btn'),out('Your games in Steamworks','https://partner.steamgames.com/','btn'))];},
  youtube:()=>[...lead('Channels and videos on YouTube','Follow a channel to see its newest videos, or keep one video with a note. Paste a video’s address or a channel’s ID. To find the ID, open the channel, choose “more” beside its description, then Share channel and Copy channel ID.'),paste('A video’s address or a channel’s ID'),searchSite('YouTube','Find trailers, devlogs or reviews',q=>'https://www.youtube.com/results?search_query='+q),home(),
      own('Your own channel','Upload and see your numbers in YouTube Studio. Posting is not done from here.',out('Open YouTube Studio','https://studio.youtube.com/','btn'))],
  tiktok:()=>[...lead('Videos on TikTok','Keep videos and accounts worth learning from, with a note on why they work. Paste the full address of a video or an account.'),paste('A TikTok address'),searchSite('TikTok','Find videos, such as cozy game dev',q=>'https://www.tiktok.com/search?q='+q),home(),
      own('Your own account','TikTok lets apps made for one team post only as private, so upload on TikTok itself. Its Creative Center shows songs and hashtags that are popular now.',out('Upload on TikTok','https://www.tiktok.com/tiktokstudio/upload','btn'),out('Open Creative Center','https://ads.tiktok.com/business/creativecenter/','btn'))]
};
function show(){say('');const want=location.hash.slice(1);here=kinds.some(k=>k[0]===want)?want:'steam';document.title=kinds.find(k=>k[0]===here)[1]+' · Research';$('kinds').replaceChildren(...kinds.map(([id,name])=>{const a=el('a','',name);a.href='#'+id;if(id===here)a.setAttribute('aria-current','page');return a;}));$('shop').replaceChildren(...views[here]());list();}
addEventListener('hashchange',()=>{show();$('shop').focus({preventScroll:true});});
refresh().then(show,e=>{show();say(e.message);});
}
