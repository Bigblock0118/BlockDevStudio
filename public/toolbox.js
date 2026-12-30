{
const $=id=>document.getElementById(id),el=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
const kinds={plugin:'Plugins',skill:'Skills',connector:'Connectors',hook:'Hooks',agent:'Custom agents'},colors={'Claude Code':'#e08a5b',Codex:'#d9e2e8'};
let box=null,kind='',view='tool';
// The same skill or connector set up for both tools is one row.
function merge(items){
  const by=new Map();
  for(const i of items){const id=i.kind+'|'+i.name.toLowerCase(),o=by.get(id);if(!o){by.set(id,{...i,apps:[i.app],projects:[...i.projects]});continue;}
    if(!o.apps.includes(i.app))o.apps.push(i.app);o.projects=[...new Set([...o.projects,...i.projects])];o.everywhere||=i.everywhere;o.off&&=i.off;o.plugin||=i.plugin;if(i.note&&!o.note.includes(i.note))o.note=[o.note,i.note].filter(Boolean).join('. ');}
  return [...by.values()];
}
const same=(i,u)=>i.kind===u.kind&&i.apps.includes(u.app)&&i.name.toLowerCase()===u.name.toLowerCase();
const sum=list=>list.reduce((n,u)=>n+u.count,0);
// A plugin is used when any of its skills or connectors is.
const usesOf=i=>{
  const direct=i.kind==='plugin'?box.uses.filter(u=>box.items.some(x=>x.plugin===i.name&&same(x,u))):box.uses.filter(u=>same(i,u)),by=new Map();
  for(const u of direct){const key=u.place+'|'+u.app,o=by.get(key)||{...u,count:0};o.count+=u.count;o.last=Math.max(o.last||0,u.last||0);o.estimated||=u.estimated;by.set(key,o);}
  return [...by.values()].sort((a,b)=>b.count-a.count);
};
const available=i=>(i.off?'Turned off. ':'')+(i.everywhere?'All projects':i.projects.length?i.projects.join(', '):'Not listed');
const when=t=>t?' · last used '+new Date(t).toLocaleDateString([],{month:'short',day:'numeric'}):'';
function bar(label,u,max){const row=el('div','use'),track=el('div','track'),i=el('i');i.style.width=u.count/max*100+'%';i.style.background=colors[u.app]||'var(--accent)';track.append(i);const name=el('span','',label);name.title=label;row.append(name,track,el('b','',(u.estimated?'~':'')+u.count));return row;}
function toolRow(i,uses,max){
  const row=el('div','tool'),name=el('div'),from=el('div','from',available(i)),right=el('div','uses');
  name.append(el('strong','',i.name),el('small','',i.apps.join(' and ')+(i.plugin&&i.kind!=='plugin'?' · from '+i.plugin:'')+when(Math.max(0,...uses.map(u=>u.last||0)))));
  if(i.note)name.append(el('small',/sign-in|not found/.test(i.note)?'warn':'',i.note));
  for(const u of uses.slice(0,5))right.append(bar(u.place,u,max));if(uses.length>5)right.append(el('span','unused','and '+(uses.length-5)+' more places'));
  if(!uses.length)right.append(el('span','unused',i.kind==='hook'?'Runs automatically, not counted':i.kind==='plugin'&&!i.apps.includes('Claude Code')?'Codex does not record this':'Not used in the last '+box.days+' days'));
  row.append(name,from,right);return row;
}
function card(title,count,rows){const a=el('article'),b=el('div','bar');b.append(el('h2','',title),el('span','',count));a.append(b,...rows);return a;}
function render(){
  if(!box)return;const q=$('find').value.trim().toLowerCase(),hit=(...s)=>!q||s.some(x=>x&&x.toLowerCase().includes(q)),list=[];
  if(view==='tool'){
    for(const [k,title] of Object.entries(kinds)){
      if(kind&&kind!==k)continue;
      const rows=box.items.filter(i=>i.kind===k).map(i=>({i,uses:usesOf(i)})).filter(({i,uses})=>hit(i.name,i.plugin,...i.apps,...i.projects,...uses.map(u=>u.place))).sort((a,b)=>sum(b.uses)-sum(a.uses)||a.i.name.localeCompare(b.i.name));
      if(!rows.length)continue;const max=Math.max(1,...rows.flatMap(r=>r.uses.map(u=>u.count)));
      list.push(card(title,rows.length+' installed · '+rows.filter(r=>r.uses.length).length+' used',rows.map(r=>toolRow(r.i,r.uses,max))));
    }
  }else{
    const places=new Map();
    for(const u of box.uses)if((!kind||u.kind===kind)&&!u.builtin){if(!places.has(u.place))places.set(u.place,{uses:[],project:u.project});places.get(u.place).uses.push(u);}
    for(const i of box.items)if(!kind||i.kind===kind)for(const p of i.projects)if(!places.has(p))places.set(p,{uses:[],project:true});
    for(const [place,{uses}] of [...places].sort((a,b)=>b[1].project-a[1].project||sum(b[1].uses)-sum(a[1].uses))){
      const own=box.items.filter(i=>i.projects.includes(place)&&(!kind||i.kind===kind)),show=uses.filter(u=>hit(place,u.name,u.app)).sort((a,b)=>b.count-a.count);if(!show.length&&!hit(place,...own.map(i=>i.name)))continue;
      const body=el('div','tool'),left=el('div'),mid=el('div','from',own.length?'Has its own: '+own.map(i=>i.name).join(', '):'Uses only add-ons shared by all projects'),right=el('div','uses'),max=Math.max(1,...show.map(u=>u.count));
      left.append(el('strong','',show.length+(show.length===1?' add-on used':' add-ons used')),el('small','',[...new Set(show.map(u=>u.app))].join(' and ')||'No recorded use'));
      for(const u of show)right.append(bar(u.name+' ('+u.kind+')',u,max));if(!show.length)right.append(el('span','unused','Nothing used in the last '+box.days+' days'));
      body.append(left,mid,right);list.push(card(place,sum(show)+' uses',[body]));
    }
  }
  $('list').replaceChildren(...(list.length?list:[el('p','empty','Nothing matches.')]));
  const n=k=>box.items.filter(i=>i.kind===k).length;$('summary').textContent=Object.entries(kinds).filter(([k])=>n(k)).map(([k,t])=>n(k)+' '+t.toLowerCase()).join(' · ');
}
for(const [k,t] of [['','All'],...Object.entries(kinds)]){const b=el('button','',t);b.setAttribute('aria-pressed',String(!k));b.onclick=()=>{kind=k;for(const x of $('kinds').children)x.setAttribute('aria-pressed',String(x===b));render();};$('kinds').append(b);}
for(const [on,off,v] of [['by-tool','by-place','tool'],['by-place','by-tool','place']])$(on).onclick=()=>{view=v;$(on).setAttribute('aria-pressed','true');$(off).setAttribute('aria-pressed','false');render();};
$('find').oninput=render;
function show(b){
  box={...b,items:merge(b.items)};const apps=b.uses.filter(u=>u.builtin),count=sum(apps);
  $('about').textContent='Counts cover the last '+b.days+' days of Claude Code and Codex sessions saved on this computer. Numbers with ~ are estimates, because Codex does not record skill use. Connectors on your Claude account appear once a session on this computer has loaded them.'+(count?' Tools built into the Claude app ('+[...new Set(apps.map(u=>u.name))].join(', ')+') are left out: '+count.toLocaleString()+' uses.':'');render();
}
(async()=>{
  if(window.ToolboxSample){$('back').hidden=true;$('sample').hidden=false;$('sample').textContent=ToolboxSample.label;return show(ToolboxSample);}
  try{const {token}=await (await fetch('/api/bootstrap')).json(),res=await fetch('/api/toolbox',{headers:{'X-Forge-Token':token}});if(!res.ok)throw Error();show(await res.json());}
  catch{$('summary').textContent='Could not read your add-ons. Check that BlockDevStudio is running, then reload this page.';}
})();
}
