// The building as the hub: a shelf with every tool, and a panel that opens any page of the app on top of the building.
// Each page keeps its own tab, so what you were typing is still there when you come back to it.
window.Panel=(()=>{
  const el=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
  const button=(text,fn,cls)=>{const b=el('button',cls,text);b.type='button';b.onclick=fn;return b;};
  const NAMES={'/':'Tasks','/newproject':'New project','/board':'Board','/team':'Team','/chats':'Chat','/godot':'Run and test','/builds':'Test builds','/pulls':'Pull requests','/vault':'Vaults','/studio':'Studio','/research':'Research','/tools':'Toolbox','/toolbox':'Add-ons','/more':'Get more','/settings':'Settings','/guide':'Guide'};
  const pathOf=url=>{const p=new URL(url,location.href).pathname;return p==='/setup'?'/settings':p;},isBuilding=url=>pathOf(url)==='/live';
  const box=document.getElementById('panel'),bar=el('div','p-bar'),list=el('div','p-tabs'),hold=el('div','p-pages'),tabs=new Map();let now='';
  const full=el('a','p-full','Open full page'),shut=button('×',()=>box.close(),'p-shut');shut.setAttribute('aria-label','Back to the building');shut.title='Back to the building';list.setAttribute('role','group');list.setAttribute('aria-label','Open pages');bar.append(list,full,shut);box.append(bar,hold);
  const win=t=>{try{return t.frame.contentWindow.location.origin===location.origin?t.frame.contentWindow:null;}catch{return null;}};
  // Sound and video stop when their page is out of sight.
  function quiet(t){const w=win(t);if(!w)return;for(const m of w.document.querySelectorAll('audio,video'))m.pause();for(const f of w.document.querySelectorAll('iframe'))f.src=f.src;}
  function show(){
    for(const [k,t] of tabs)t.frame.hidden=k!==now;
    list.replaceChildren(...[...tabs].map(([k,t])=>{const s=el('span','p-tab'),b=button(t.name,()=>go(k)),x=button('×',()=>drop(k));if(k===now)b.setAttribute('aria-current','page');x.setAttribute('aria-label','Close '+t.name);x.title='Close '+t.name;s.append(b,x);return s;}));
    list.querySelector('[aria-current]')?.scrollIntoView({block:'nearest',inline:'nearest'});
    if(box.open&&now)history.replaceState(null,'','#in'+now);else if(location.hash.startsWith('#in/'))history.replaceState(null,'',location.pathname+location.search);
  }
  function go(k){if(k!==now&&tabs.has(now))quiet(tabs.get(now));now=k;show();tabs.get(k)?.frame.focus();}
  function drop(k){
    const keys=[...tabs.keys()],at=keys.indexOf(k);tabs.get(k)?.frame.remove();tabs.delete(k);
    if(!tabs.size){now='';box.close();return;}if(k===now)now=[...tabs.keys()][Math.min(at,tabs.size-1)];show();list.querySelector('[aria-current]')?.focus();
  }
  // A page that went to another page by itself takes that page's tab.
  function loaded(t){
    const w=win(t),k=w&&pathOf(w.location.href),was=[...tabs].find(([,x])=>x===t)?.[0];if(!w||!was||k===was)return;
    if(k==='/live'){const hash=w.location.hash;drop(was);home(hash);return;}
    if(!NAMES[k])return;tabs.get(k)?.frame.remove();tabs.delete(k);tabs.delete(was);t.name=NAMES[k];tabs.set(k,t);if(now===was)now=k;show();
  }
  function home(hash){if(box.open)box.close();if(!hash)return;if(location.hash===hash)dispatchEvent(new Event('hashchange'));else location.hash=hash;}
  // Opens a page of the app. A page that is already open keeps what is in it and only goes to the asked part.
  function open(url){
    const to=new URL(url,location.href),k=pathOf(to);if(to.origin!==location.origin)return false;if(isBuilding(to)){home(to.hash);return true;}if(!NAMES[k])return false;
    for(const d of document.querySelectorAll('dialog[open]'))if(d!==box)d.close();
    let t=tabs.get(k);if(!t){t={name:NAMES[k],frame:el('iframe')};t.frame.title=t.name;t.frame.src=to.pathname+to.search+to.hash;t.frame.onload=()=>loaded(t);tabs.set(k,t);hold.append(t.frame);}
    else{const w=win(t);if(w){if(to.hash&&w.location.hash!==to.hash)w.location.hash=to.hash;else if(to.hash)w.dispatchEvent(new w.Event('hashchange'));w.dispatchEvent(new w.Event('panelshow'));}}
    if(!box.open)box.showModal();go(k);return true;
  }
  box.addEventListener('close',()=>{const t=tabs.get(now);if(t)quiet(t);show();});box.addEventListener('click',e=>{if(e.target===box)box.close();});
  full.onclick=()=>{const w=tabs.get(now)&&win(tabs.get(now));full.href=w?w.location.href:now;};full.dataset.leave='';full.href='/';
  // Every link to another page opens here. With Ctrl or Shift, or in the menu at the top, it works as usual.
  addEventListener('click',e=>{
    const a=e.target.closest?.('a[href]');if(!a||e.defaultPrevented||e.button||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey||a.target||a.hasAttribute('download')||a.closest('.top-nav')||'leave' in a.dataset||a.origin!==location.origin||isBuilding(a.href))return;
    if(open(a.href))e.preventDefault();
  });

  // ---- The shelf. 10 by 10 icons: # is the color, + is its shade, o is light.
  const art={
    task:'..######..|..#oooo#..|..#o++o#..|..#oooo#..|..#o++o#..|..#oooo#..|..#o++o#..|..#oooo#..|..######..|..........',
    board:'##########|#oo#oo#oo#|#oo#oo#oo#|#oo#++#oo#|#++#oo#oo#|#oo#oo#++#|#oo#++#++#|#++#++#++#|##########|..........',
    chat:'.########.|#oooooooo#|#o++++++o#|#oooooooo#|#o++++ooo#|#oooooooo#|.########.|..##......|.##.......|..........',
    cube:'....##....|..##oo##..|##oooooo##|#+##oo##o#|#++.##.oo#|#++.++.oo#|#++.++.oo#|.#+.++.o#.|..##++##..|....##....',
    picture:'##########|#oooooooo#|#ooooo##o#|#ooooo##o#|#oo+ooooo#|#o+++oo+o#|#+++++++++|#++++++++#|##########|..........',
    sound:'....####..|....#oo#..|....####..|....#..#..|....#..#..|....#..#..|..###.###.|.####.###.|.###..##..|..........',
    film:'#o#o#o#o##|##########|#++++++++#|#+++o++++#|#+++oo+++#|#+++o++++#|#++++++++#|##########|#o#o#o#o##|..........',
    pad:'..........|..######..|.########.|##o####+##|#ooo##+#+#|##o####+##|##########|###....###|##......##|..........',
    box:'..######..|.#oo++oo#.|##########|#ooo++ooo#|#ooo++ooo#|#oooooooo#|#oooooooo#|#oooooooo#|##########|..........',
    lens:'..####....|.#oooo#...|#oooooo#..|#oooooo#..|#oooooo#..|.#oooo#...|..#####...|......###.|.......###|........##',
    merge:'.##....##.|#oo#..#oo#|#oo#..#oo#|.##....##.|.++....++.|.++...++..|.++++++...|.##.......|#oo#......|.##.......',
    book:'.####.###.|#oooo#ooo#|#o++o#++o#|#oooo#ooo#|#o++o#++o#|#oooo#ooo#|#o++o#++o#|#oooo#ooo#|.####.###.|..........',
    chart:'#.........|#.......++|#.......++|#....oo.++|#....oo.++|#.##.oo.++|#.##.oo.++|#.##.oo.++|##########|..........',
    tools:'...####...|...#..#...|##########|#oooooooo#|#ooo++ooo#|####++####|#oooooooo#|#oooooooo#|##########|..........',
    plus:'..........|....##....|....##....|....##....|.########.|.########.|....##....|....##....|....##....|..........',
    gear:'....##....|.#.####.#.|.########.|..##oo##..|###o..o###|###o..o###|..##oo##..|.########.|.#.####.#.|....##....',
    people:'...####...|...#oo#...|...####...|....##....|.########.|.#......#.|####..####|#oo#..#oo#|####..####|..........',
    help:'..######..|.##oooo##.|.##...##..|.....##...|....##....|....##....|..........|....##....|....##....|..........',
    screen:'##########|#oooooooo#|#o+oooooo#|#oo+ooooo#|#o+oo++oo#|#oooooooo#|##########|....##....|..######..|..........'};
  function icon(name,color){
    const c=el('canvas'),x=c.getContext('2d');c.width=c.height=20;c.setAttribute('aria-hidden','true');
    art[name].split('|').forEach((row,j)=>[...row].forEach((k,i)=>{if(k==='.')return;x.fillStyle=color;x.fillRect(i*2,j*2,2,2);if(k!=='#'){x.fillStyle=k==='o'?'#ffffffb0':'#00000060';x.fillRect(i*2,j*2,2,2);}}));return c;
  }
  // [name, address, icon, color]
  const GROUPS=[
    ['Work',[['Tasks','/','task','#c8743a'],['New project','/newproject','plus','#4d9a6c'],['Board','/board','board','#4f7fc4'],['Team','/team','people','#8a6bbf'],['Chat','/chats','chat','#3f8f86']]],
    ['Make',[['3D models','/studio#kind=model','cube','#c9853f'],['Pictures','/studio#kind=picture','picture','#b0567c'],['Sounds','/studio#kind=sound','sound','#4d9a6c'],['Videos','/studio#kind=video','film','#8a5fc0']]],
    ['Play',[['Run and test','/godot','pad','#3f86b8'],['Test builds','/builds','box','#b08a45'],['Pull requests','/pulls','merge','#5a8fb5']]],
    ['Find',[['Search','','lens','#5b7f9c'],['Vaults','/vault','book','#9a6a44'],['Research','/research','chart','#4b8f5c']]],
    ['Set up',[['Toolbox','/tools','tools','#b5533f'],['Get more','/more','plus','#4d9a6c'],['Settings','/settings','gear','#7a8794'],['Guide','/guide','help','#7d6bc0']]]];
  const shelf=document.getElementById('shelf'),said=el('p','note');said.setAttribute('role','alert');said.hidden=true;
  const group=(name,items)=>{const g=el('div','h-group'),row=el('div','h-row');g.setAttribute('role','group');g.setAttribute('aria-label',name);row.append(...items);g.append(el('h2','',name),row);return g;};
  const tile=(name,to,face,color)=>{const x=to?el('a','tool'):button('',()=>document.getElementById('search-open')?.click(),'tool');if(to)x.href=to;x.append(icon(face,color),el('span','',name));return x;};
  const pc=group('On this computer',[]);pc.hidden=true;
  async function programs(){
    const {token}=await (await fetch('/api/bootstrap')).json(),head={'X-Forge-Token':token},r=await fetch('/api/tools',{headers:head});if(!r.ok)return;const d=await r.json();
    const start=async(id,body)=>{said.hidden=true;const fresh=(await (await fetch('/api/bootstrap')).json()).token,r=await fetch('/api/tools/'+id+'/open',{method:'POST',headers:{'X-Forge-Token':fresh,'Content-Type':'application/json'},body:JSON.stringify(body)}),d=await r.json();if(!r.ok)throw Error(d.error||'That program could not be opened.');return d;};
    const have=d.tools.filter(t=>t.path);api.programs={list:have.filter(t=>t.projects),projects:d.projects,start};
    const row=pc.querySelector('.h-row');row.replaceChildren(...have.map(t=>{const b=button('',async()=>{b.disabled=true;try{await start(t.id,{});}catch(e){said.textContent=e.message;said.hidden=false;}b.disabled=false;},'tool');b.title=t.about;b.append(icon('screen','#6f7f90'),el('span','',t.name.replace('Visual Studio Code','VS Code')));return b;}),tile(have.length?'Add':'Add your game tools','/settings#tools','plus','#7a8794'));pc.hidden=false;
  }
  const api={open,close:()=>box.close(),home,programs:null,get on(){return box.open;}};
  if(shelf&&!window.LiveSample){shelf.append(...GROUPS.map(([n,items])=>group(n,items.map(i=>tile(...i)))),pc,said);shelf.hidden=false;void programs().catch(()=>{});}
  if(location.hash.startsWith('#in/')&&!open(location.hash.slice(3)))history.replaceState(null,'',location.pathname);
  return api;
})();
