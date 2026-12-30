{
const $=id=>document.getElementById(id),el=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
const kinds={plugin:'Plugin',skill:'Skill',connector:'Connector',hook:'Hook',agent:'Custom agent'},face={'Claude Code':'claude',Codex:'codex'};
const colors=['#7f8ddb','#5fb3a3','#d583a8','#d9b85c','#a08be8','#e08a5b','#6fb7e0','#9cc46a'];
// 10 by 10 icons. # is light, + is shade.
const art={
  brush:['........##','.......###','......###.','.....###..','....###...','...++#....','..+++.....','.++++.....','.+++......','++........'],
  cube:['....##....','..######..','.########.','.+##..##+.','.+++##+++.','.++++++++.','.++++++++.','..++++++..','....++....','..........'],
  pad:['..........','..######..','.########.','##+####+##','#+++##+###','##+####+##','##########','###....###','##......##','..........'],
  flask:['...####...','....##....','....##....','....##....','...#..#...','..#....#..','.#++++++#.','.#++++++#.','.########.','..........'],
  branch:['.##....##.','.##....##.','..#.....#.','..#.....#.','..#....##.','..######..','..#.......','..#.......','.##.......','.##.......'],
  book:['..........','.####.####','.#++#.#++#','.#++###++#','.#++###++#','.#++###++#','.#++###++#','.#########','.....#....','..........'],
  page:['.######...','.#....##..','.#.++.###.','.#......#.','.#.++++.#.','.#......#.','.#.++++.#.','.#......#.','.########.','..........'],
  lens:['..####....','.#++++#...','#++++++#..','#++++++#..','#++++++#..','.#++++#...','..#####...','......##..','.......##.','........##'],
  screen:['##########','#++++++++#','#+#++++++#','#++#+++++#','#+#++##++#','#++++++++#','##########','....##....','..######..','..........'],
  gear:['....##....','.#.####.#.','.########.','..##++##..','####++####','####++####','..##++##..','.########.','.#.####.#.','....##....'],
  plug:['..#....#..','..#....#..','..#....#..','.########.','.#++++++#.','.#++++++#.','..######..','....##....','....##....','.....###..'],
  bolt:['.....###..','....###...','...###....','..######..','.######...','....###...','...###....','..###.....','..##......','.##.......']
};
const groups=[
  {id:'game',name:'Building the game',color:'#2f6b5c',icon:'pad',match:/godot|game|playtest|^add-|save-version|benchmark|check_gd/},
  {id:'art',name:'Art, 3D and sound',color:'#8a3f5e',icon:'brush',match:/sprite|meshy|(^|-)art(-|$)|image|draw|3d|audio|video|anim|visuali/},
  {id:'code',name:'Code and testing',color:'#3c4f94',icon:'branch',match:/test|review|pull-request|(^|-)pr(-|$)|check|github|repl|coder|start-work|open-question|context7|graphify|claude-api|codex_apps/},
  {id:'docs',name:'Notes and documents',color:'#80602a',icon:'book',match:/doc|pdf|pptx|xlsx|presentation|spreadsheet|obsidian|note|template|workspace|memory/},
  {id:'look',name:'Research and computer use',color:'#356a86',icon:'lens',match:/research|browser|chrome|computer|flockbay|search|web|cua/},
  {id:'auto',name:'Runs by itself',color:'#7a4a22',icon:'bolt',match:null},
  {id:'help',name:'Agent helpers',color:'#5b4690',icon:'gear',match:/./}];
const icons=[[/meshy|3d/,'cube'],[/context7|graphify/,'book'],[/test|check|benchmark/,'flask'],[/pdf|doc|template|pptx|presentation/,'page'],[/computer|browser|chrome|cua/,'screen']];
let box=null,switches=null,token='',shown=null,kind='',place='',group='',issue='',allPlaces=false;const open=new Set();
const groupOf=i=>i.kind==='hook'?groups[5]:groups.find(g=>g.match?.test(i.name.toLowerCase()));
const iconOf=i=>i.kind==='hook'?'bolt':icons.find(([m])=>m.test(i.name.toLowerCase()))?.[1]||(i.kind==='connector'?'plug':groupOf(i).icon);
function picture(name,color,seed=''){
  const c=el('canvas');c.width=c.height=56;c.setAttribute('aria-hidden','true');const x=c.getContext('2d');x.fillStyle=color;x.fillRect(0,0,56,56);
  let n=0;for(const s of seed)n=(n*31+s.charCodeAt(0))>>>0;const light=seed?['#ffffff','#ffe9a8','#c9f2e4','#ffd3c2','#d5e4ff'][n%5]:'#ffffff';
  art[name].forEach((row,j)=>[...row].forEach((p,i)=>{if(p==='.')return;x.fillStyle='#00000040';x.fillRect(10+i*4,10+j*4,4,4);x.fillStyle=p==='#'?light:light+'80';x.fillRect(8+i*4,8+j*4,4,4);}));return c;
}
// The same skill or connector set up for both tools is one card.
function merge(items){
  const by=new Map();
  for(const i of items){const id=i.kind+'|'+i.name.toLowerCase(),o=by.get(id);if(!o){by.set(id,{...i,id,apps:[i.app],from:{[i.app]:i.plugin},offs:{[i.app]:i.off},projects:[...i.projects]});continue;}
    if(!o.apps.includes(i.app))o.apps.push(i.app);o.from[i.app]||=i.plugin;o.offs[i.app]=(o.offs[i.app]??true)&&i.off;o.projects=[...new Set([...o.projects,...i.projects])];o.everywhere||=i.everywhere;o.off&&=i.off;o.plugin||=i.plugin;if(i.note&&!o.note.includes(i.note))o.note=[o.note,i.note].filter(Boolean).join('. ');}
  return [...by.values()];
}
const same=(i,u)=>i.kind===u.kind&&i.apps.includes(u.app)&&i.name.toLowerCase()===u.name.toLowerCase(),sum=list=>list.reduce((n,u)=>n+u.count,0);
// A plugin is used when any of its skills or connectors is.
function usesOf(i){
  const by=new Map();for(const u of box.uses.filter(u=>i.kind==='plugin'?box.items.some(x=>x.plugin===i.name&&x!==i&&same(x,u)):same(i,u))){const o=by.get(u.place)||{...u,count:0,last:0};o.count+=u.count;o.last=Math.max(o.last,u.last||0);o.estimated||=u.estimated;by.set(u.place,o);}
  return [...by.values()].sort((a,b)=>b.count-a.count);
}
const uncounted=i=>i.kind==='hook'||i.kind==='plugin'&&!i.apps.includes('Claude Code');
const issues={signin:['need sign-in',i=>/sign-in/.test(i.note)],off:['turned off',i=>i.off],unused:['not used lately',i=>!uncounted(i)&&!i.uses.length]};
const colorOf=p=>colors[box.places.indexOf(p)%colors.length];
const amount=(list)=>(list.some(u=>u.estimated)?'about ':'')+sum(list)+(sum(list)===1?' use':' uses');
const usesHere=i=>place?i.uses.filter(u=>u.place===place):i.uses;
function visible(skipGroup){
  const q=$('find').value.trim().toLowerCase();
  return box.items.filter(i=>(!kind||i.kind===kind)&&(!place||usesHere(i).length||i.projects.includes(place))&&(!issue||issues[issue][1](i))&&(skipGroup||!group||groupOf(i).id===group)&&(!q||[i.name,i.plugin,...i.apps,...i.projects].some(s=>s&&s.toLowerCase().includes(q))));
}
function track(list,max){const t=el('div','track');for(const u of list){const b=el('i');b.style.width=u.count/max*100+'%';b.style.background=colorOf(u.place);b.title=u.place+' '+u.count;t.append(b);}return t;}
function card(i,max){
  const here=usesHere(i),b=el('button','card'+(here.length||uncounted(i)?'':' idle')),text=el('div'),faces=el('div','faces'),meter=el('div','meter');b.type='button';b.onclick=()=>detail(i);
  for(const a of i.apps){const c=el('canvas');Office.portrait(c,face[a]);c.setAttribute('role','img');c.setAttribute('aria-label',a);c.title=a;faces.append(c);}
  text.append(el('b','',i.name),faces);b.append(picture(iconOf(i),groupOf(i).color,i.name),text);
  if(here.length)meter.append(track(here,max),el('span','',amount(here)));else meter.append(el('span','',i.kind==='hook'?i.note.split(',')[0]||'Runs by itself':uncounted(i)?'Use is not recorded':'Not used lately'));
  b.append(meter);if(i.off)b.append(el('span','flag','Turned off'));else if(/sign-in/.test(i.note))b.append(el('span','flag','Needs sign-in'));return b;
}
function detail(i){
  const top=el('div','top'),words=el('div'),name=el('h2','',i.name),facts=el('dl'),fact=(k,v)=>facts.append(el('dt','',k),el('dd','',v));name.id='detail-name';
  words.append(name,el('p','',kinds[i.kind]+' for '+i.apps.join(' and ')));top.append(picture(iconOf(i),groupOf(i).color,i.name),words);
  fact('Available in',i.everywhere?'All projects':i.projects.join(', ')||'Not in the installed lists');if(i.plugin&&i.kind!=='plugin')fact('Comes from',i.plugin+' plugin');
  if(i.kind==='plugin'){const parts=box.items.filter(x=>x!==i&&x.plugin===i.name).map(x=>x.name);if(parts.length)fact('Includes',[...new Set(parts)].join(', '));}
  if(i.note)fact('Note',i.note);if(i.off)fact('Status','Turned off');const last=Math.max(0,...i.uses.map(u=>u.last||0));if(last)fact('Last used',new Date(last).toLocaleDateString([],{weekday:'short',month:'short',day:'numeric'}));
  const uses=el('div');uses.append(el('h3','','Where it was used, last '+box.days+' days'));const max=Math.max(1,...i.uses.map(u=>u.count));
  for(const u of i.uses){const r=el('div','use');r.append(el('span','',u.place),track([u],max),el('b','',(u.estimated?'~':'')+u.count));uses.append(r);}
  if(!i.uses.length)uses.append(el('p','note',i.kind==='hook'?'Hooks run by themselves and are not counted.':uncounted(i)?'Codex does not record plugin use.':'Not used.'));
  shown=i;$('detail-body').replaceChildren(top,facts,...(window.ToolboxSample?[]:[controls(i)]),uses);if(!$('detail').open){$('detail').showModal();$('detail').scrollTop=0;}
}
// ---- On and off. A plugin's own skills and connectors follow the plugin.
const switchesOf=i=>(switches?.items||[]).filter(s=>s.kind===i.kind&&i.apps.includes(s.app)&&s.name.toLowerCase()===i.name.toLowerCase());
function applySwitches(){
  if(!box||!switches)return;
  // The programs know of some add-ons that their settings files do not mention. Those get a card too.
  for(const s of switches.items){const own=box.items.find(i=>i.kind===s.kind&&i.name.toLowerCase()===s.name.toLowerCase());if(own){if(!own.apps.includes(s.app)){own.apps.push(s.app);own.from[s.app]=s.plugin;own.offs[s.app]=!s.on;}continue;}
    const i={id:s.kind+'|'+s.name.toLowerCase(),kind:s.kind,name:s.name,apps:[s.app],plugin:s.plugin,from:{[s.app]:s.plugin},offs:{[s.app]:!s.on},projects:[],everywhere:true,note:/^cc-plugin-/.test(s.name)?'Comes with Claude Code':'',off:!s.on,uses:[]};i.uses=usesOf(i);box.items.push(i);}
  summary();
  // A card counts as off only when every program that has it has it off, by itself or through its plugin there.
  const state=(kind,name,app)=>{const m=switches.items.filter(s=>s.kind===kind&&s.app===app&&s.name.toLowerCase()===String(name).toLowerCase());return m.length?m.some(s=>s.on):null;};
  for(const i of box.items)i.off=i.apps.every(a=>{const on=state(i.kind,i.name,a)??(i.from[a]&&i.kind!=='plugin'?state('plugin',i.from[a],a):null);return on===null?!!i.offs[a]:!on;});
  render();
}
function controls(i){
  const part=el('div','onoff'),status=el('p','note');part.append(el('h3','','On or off'));
  if(!switches){part.append(el('p','note','Checking what can be switched.'));return part;}
  const mine=switchesOf(i);
  for(const s of mine){
    const row=el('div','onoff-row'),b=el('button','',s.on?'Turn off':'Turn on');b.type='button';row.append(el('span','',s.app+(s.plugin?', from '+s.plugin:'')),el('b','',s.on?'On':'Off'),b);
    b.setAttribute('aria-label',(s.on?'Turn off ':'Turn on ')+i.name+' in '+s.app);
    b.onclick=async()=>{for(const x of part.querySelectorAll('button'))x.disabled=true;status.textContent='Changing it in '+s.app+'.';
      try{const res=await fetch('/api/switches',{method:'POST',headers:{'X-Forge-Token':token,'Content-Type':'application/json'},body:JSON.stringify({key:s.key,on:!s.on,confirm:true})}),d=await res.json();if(!res.ok)throw Error(d.error||'It could not be changed.');s.on=d.on;applySwitches();if(shown===i){detail(i);$('detail-body').querySelector('.onoff button')?.focus();}}
      catch(e){status.textContent=e.message;for(const x of part.querySelectorAll('button'))x.disabled=false;}};
    part.append(row);
  }
  status.setAttribute('role','status');status.textContent=mine.length?'This changes '+[...new Set(mine.map(s=>s.app))].join(' and ')+' everywhere on this computer. Sessions that are already open keep what they had until you restart them.'
    :i.plugin&&i.kind!=='plugin'?'It belongs to the '+i.plugin+' plugin. Open that plugin to turn it on or off.'
    :i.kind==='connector'&&i.apps.includes('Claude Code')?'Claude Code switches connectors for one project at a time. Open Claude Code in that project, type /mcp, and choose it there.'
    :'This one cannot be switched from here yet.';
  part.append(status);if(switches.problems.length)part.append(el('p','note',switches.problems.join(' ')));return part;
}
function chip(text,on,fn,color){const b=el('button');b.type='button';if(color){const i=el('i');i.style.background=color;b.append(i);}b.append(text);b.setAttribute('aria-pressed',String(on));b.onclick=()=>{fn();render();};return b;}
// Rebuilding the buttons would drop keyboard focus, so put it back.
function keepFocus(box,build){const at=[...box.children].indexOf(document.activeElement);box.replaceChildren(...build());box.children[at]?.focus();}
function render(){
  if(!box)return;
  keepFocus($('places'),()=>[chip('All projects',!place,()=>place=''),...box.places.filter((p,i)=>allPlaces||i<7||p===place||box.own.has(p)).map(p=>chip(p,place===p,()=>place=place===p?'':p,colorOf(p))),
    ...(box.places.length>8?[chip(allPlaces?'Show fewer folders':'More folders',allPlaces,()=>allPlaces=!allPlaces)]:[])]);
  keepFocus($('issues'),()=>Object.entries(issues).map(([k,[text,test]])=>[k,text,box.items.filter(test).length]).filter(x=>x[2]).map(([k,text,n])=>chip(n+' '+text,issue===k,()=>issue=issue===k?'':k)));
  const pool=visible(true);
  keepFocus($('groups'),()=>groups.map(g=>{const mine=pool.filter(i=>groupOf(i)===g),b=el('button');b.type='button';b.style.background=g.color;b.style.opacity=mine.length?1:.45;b.setAttribute('aria-pressed',String(group===g.id));b.onclick=()=>{group=group===g.id?'':g.id;render();};
    b.append(picture(g.icon,'#00000040'),el('b','',g.name),el('small','',mine.length+(mine.length===1?' add-on':' add-ons')));return b;}));
  const list=visible(),max=Math.max(1,...list.map(i=>sum(usesHere(i))));
  const shelves=groups.map(g=>{
    const mine=list.filter(i=>groupOf(i)===g).sort((a,b)=>sum(usesHere(b))-sum(usesHere(a))||a.name.localeCompare(b.name));if(!mine.length)return null;
    const all=open.has(g.id)||group===g.id||issue||$('find').value.trim(),first=mine.filter(i=>usesHere(i).length),show=all?mine:mine.slice(0,Math.max(first.length,6)),s=el('section','shelf'),h=el('h2','',g.name),cards=el('div','cards');
    s.style.padding='0';h.append(el('small','',first.length+' of '+mine.length+' used'));if(g.id==='auto')h.lastChild.textContent=mine.length+' set up';cards.append(...show.map(i=>card(i,max)));s.append(h,cards);
    if(show.length<mine.length){const b=el('button','more','Show '+(mine.length-show.length)+' more');b.type='button';b.onclick=()=>{open.add(g.id);render();};s.append(b);}return s;}).filter(Boolean);
  $('list').replaceChildren(...(shelves.length?shelves:[el('p','empty',box.items.length?'Nothing matches. Try another project or group.':'No add-ons for Claude Code or Codex were found on this computer yet.')]));
}
$('kind').append(new Option('All types',''),...Object.entries(kinds).map(([k,t])=>new Option(t+'s',k)));$('kind').onchange=()=>{kind=$('kind').value;render();};$('find').oninput=render;
$('detail').onclose=()=>{shown=null;};$('close').onclick=()=>$('detail').close();$('detail').onclick=e=>{if(e.target===$('detail'))$('detail').close();};
function summary(){const n=k=>box.items.filter(i=>i.kind===k).length;$('summary').textContent=Object.entries(kinds).filter(([k])=>n(k)).map(([k,t])=>n(k)+' '+t.toLowerCase()+(n(k)===1?'':'s')).join(' · ')||'No add-ons found.';}
function show(b){
  const apps=b.uses.filter(u=>u.builtin),uses=b.uses.filter(u=>!u.builtin),by=new Map();for(const i of b.items)for(const p of i.projects)by.set(p,0);for(const u of uses)by.set(u.place,(by.get(u.place)||0)+u.count);
  box={...b,uses,own:new Set([...b.items.flatMap(i=>i.projects),...uses.filter(u=>u.project).map(u=>u.place)]),items:merge(b.items),places:[...by].sort((x,y)=>y[1]-x[1]).map(x=>x[0])};box.places.sort((x,y)=>box.own.has(y)-box.own.has(x));for(const i of box.items)i.uses=usesOf(i);
  summary();
  $('about').textContent='Counts cover the last '+b.days+' days of Claude Code and Codex sessions saved on this computer. Skill counts for Codex are estimates, because it does not record them. Groups are guessed from names. Connectors on your Claude account appear once a session on this computer has loaded them.'+(apps.length?' Tools built into the Claude app are left out ('+sum(apps).toLocaleString()+' uses).':'');render();
}
(async()=>{
  if(window.ToolboxSample){$('back').hidden=true;$('sample').hidden=false;$('sample').textContent=ToolboxSample.label;return show(ToolboxSample);}
  try{token=(await (await fetch('/api/bootstrap')).json()).token;const res=await fetch('/api/toolbox',{headers:{'X-Forge-Token':token}});if(!res.ok)throw Error();show(await res.json());}
  catch{$('summary').textContent='Could not read your add-ons. Check that BlockDevStudio is running, then reload this page.';return;}
  try{const res=await fetch('/api/switches',{headers:{'X-Forge-Token':token}});switches=res.ok?await res.json():{items:[],problems:['The on and off switches could not be read.']};}catch{switches={items:[],problems:['The on and off switches could not be read.']};}
  applySwitches();if(shown)detail(shown);
})();
}
