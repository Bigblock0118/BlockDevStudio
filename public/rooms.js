// The building's rooms: arranging them, switching them on and off, and the workspace a room opens.
// Everything is saved through deps.call, and deps.data() gives the newest projects and look.
const Rooms=(()=>{
  const el=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
  const button=(text,fn,cls)=>{const b=el('button',cls,text);b.type='button';b.onclick=fn;return b;};
  const keepFocus=(box,fill)=>{const at=box.contains(document.activeElement)?document.activeElement.dataset.key:null;fill();if(at)box.querySelector('[data-key="'+CSS.escape(at)+'"]')?.focus({preventScroll:true});};

  function arranger({building,stage,bar,list,toggle,data,call,changed}){
    let on=false,picked='',error='',past=[],busy=false,drag=null;const tiles=new Map(),mark=el('div','drop');mark.hidden=true;
    const project=id=>data().projects.find(p=>p.id===id),look=()=>data().look||{};
    const nameOf=(room,p)=>room==='office'?look().people?.manager?.name||'Your office':Office.labelOf(room,look(),p);
    const setOf=id=>(id?project(id)?.rooms:look().rooms)||{};let unit='pair';
    const titleOf=b=>b.what==='wing'?project(b.project)?.name||'':b.rooms.map(r=>nameOf(r,b.project&&project(b.project))).join(' + ');
    // Saves one or more changes together, so one Undo takes them all back.
    async function save(steps,undoing=false){
      if(busy)return;busy=true;error='';const done=[];
      try{for(const s of steps){await call(s.url,s.body);done.unshift(s.undo);}}catch(e){error=e.message||'That could not be saved. Try again.';}
      if(done.length&&!undoing)past.push(done);busy=false;await changed().catch(()=>{});show();
    }
    const step=(id,change)=>{const now=setOf(id),to=id?{projectId:id}:{};return {url:'/api/rooms',body:{...to,...change},undo:{url:'/api/rooms',body:{...to,off:now.off||[],...(id?{}:now.cols?{cols:building.cols}:{cols:null,rows:now.rows||null})}}};};
    const place=cols=>cols&&save([step('',{cols})]),after=(b,where)=>building.moved(b.what,b.id,where);
    const setOff=(id,room,off)=>{const now=setOf(id).off||[];return save([step(id,{off:off?[...now,room]:now.filter(r=>r!==room)})]);};

    // ---- Dragging with a mouse or pen. On a touch screen you tap a room and use the buttons.
    const aim=e=>{const r=stage.getBoundingClientRect();return building.dropAt(drag.box.what,drag.box.id,(e.clientX-r.left)/r.width*100,(e.clientY-r.top)/r.height*100);};
    const side=stage.parentElement;
    function grab(tile){
      tile.onpointerdown=e=>{if(e.button||e.pointerType==='touch'||busy)return;drag={box:tile.box,x:e.clientX,y:e.clientY,scroll:scrollY,across:side.scrollLeft,moved:false,id:e.pointerId};tile.setPointerCapture(e.pointerId);};
      // Near an edge of the window the page scrolls along, and a wide building does so sideways.
      let then=0;const follow=now=>{if(!drag?.last)return;const y=drag.last.clientY,x=drag.last.clientX,view=side.getBoundingClientRect(),at=stage.getBoundingClientRect(),by=(y<70&&at.top<90?-1:y>innerHeight-70&&at.bottom>innerHeight-90?1:0)*Math.min(40,(now-then)*.4),go=(x<view.left+40?-1:x>view.right-40?1:0)*Math.min(40,(now-then)*.4),was=scrollY,wasX=side.scrollLeft;then=now;if(by)scrollBy(0,by);if(go)side.scrollLeft+=go;if(scrollY!==was||side.scrollLeft!==wasX)track(drag.last);requestAnimationFrame(follow);};
      tile.onpointermove=e=>{if(!drag||drag.id!==e.pointerId)return;const first=!drag.last;track(e);if(drag.moved){drag.last=e;if(first){then=performance.now();follow(then);}}};
      const track=e=>{
        const dx=e.clientX-drag.x+side.scrollLeft-drag.across,dy=e.clientY-drag.y+scrollY-drag.scroll;if(!drag.moved&&Math.hypot(dx,dy)<6)return;
        drag.moved=true;tile.classList.add('moving');tile.style.transform='translate('+dx+'px,'+dy+'px)';const at=drag.at=aim(e);mark.hidden=!at;
        if(at){mark.className='drop '+at.side;for(const k of ['left','top','width','height'])mark.style[k]=at[k]+'%';mark.dataset.text=at.side==='swap'?'Swap places':'';}
      };
      const end=keep=>()=>{if(!drag)return;const d=drag;drag=null;mark.hidden=true;tile.classList.remove('moving');tile.style.transform='';if(!d.moved)return;tile.skip=true;setTimeout(()=>tile.skip=false);picked='';
        if(!keep||!d.at){show();return;}
        place(after(d.box,d.at.where));};
      tile.onpointerup=end(true);tile.onpointercancel=tile.onlostpointercapture=end(false);
      tile.onclick=()=>{if(tile.skip)return;picked=picked===tile.box.key?'':tile.box.key;show();};
      tile.onkeydown=e=>{const way={ArrowUp:'up',ArrowDown:'down',ArrowLeft:'left',ArrowRight:'right'}[e.key];if(!way)return;e.preventDefault();picked=tile.box.key;const cols=after(tile.box,way);if(cols)place(cols);else show();};
    }
    function show(){
      stage.classList.toggle('arranging',on);bar.hidden=list.hidden=!on;toggle.hidden=on;if(!on){for(const t of tiles.values())t.remove();tiles.clear();mark.remove();return;}
      if(drag)return;
      const boxes=building.boxes(unit);if(!mark.isConnected)stage.append(mark);if(!boxes.some(b=>b.key===picked))picked='';
      for(const [k,t] of tiles)if(!boxes.some(b=>b.key===k)){t.remove();tiles.delete(k);}
      for(const b of boxes){
        let t=tiles.get(b.key);if(!t){t=el('button');t.type='button';grab(t);tiles.set(b.key,t);stage.append(t);}
        t.box=b;const p=b.project&&project(b.project),wing=b.what==='wing',name=titleOf(b);t.className='tile'+(wing?' wing':'');t.textContent=name;t.setAttribute('aria-label',name+(wing?', all its rooms':p?' in '+p.name:'')+'. Use the arrow keys to move it.');t.setAttribute('aria-pressed',String(b.key===picked));
        for(const k of ['left','top','width','height'])t.style[k]=b[k]+'%';
      }
      keepFocus(bar,()=>{
        const b=boxes.find(x=>x.key===picked),words=el('p','',error||(b?'':'Drag '+(unit==='pair'?'a pair':'a room')+' anywhere: onto another, between two floors, on top of a column, or beside one for a new column. A project’s name moves all its rooms. Everything saves by itself.')),tools=el('div','tools');words.setAttribute('role',error?'alert':'status');if(error)words.className='bad';
        if(b){
          const p=b.project&&project(b.project);if(!error)words.append(el('b','',titleOf(b)),b.what==='wing'?', all its rooms':p?' in '+p.name:'');
          for(const [way,text] of [['up','Up'],['down','Down'],['left','Left'],['right','Right']]){const x=button(text,()=>place(after(b,way)));x.dataset.key=way;x.disabled=!after(b,way);tools.append(x);}
          if(b.rooms.length&&b.rooms[0]!=='office'){const off=setOf(b.project).off||[],last=p&&Office.wingRooms.length-off.length<=b.rooms.length,x=button('Switch off',()=>save([step(b.project,{off:[...off,...b.rooms]})]));x.dataset.key='off';x.disabled=!!last;tools.append(x);}
        }
        else for(const [key,text,to] of [['spread','Spread out',{cols:null,rows:null}],['tower','Tower in the middle',{cols:Office.towerCols(data().projects)}]]){const x=button(text,()=>save([step('',to)]));x.dataset.key=key;x.disabled=key==='spread'?!setOf('').cols&&!setOf('').rows:JSON.stringify(to.cols)===JSON.stringify(building.cols);tools.append(x);}
        const pick=el('div','switch');pick.setAttribute('role','group');pick.setAttribute('aria-label','What you move');for(const [k,text] of [['pair','Pairs'],['room','Single rooms']]){const x=button(text,()=>{unit=k;picked='';show();});x.dataset.key='unit'+k;x.setAttribute('aria-pressed',String(unit===k));pick.append(x);}
        const undo=button('Undo',()=>{const s=past.pop();if(s)save(s.map(x=>({...x,undo:null})),true);},'far');undo.dataset.key='undo';undo.disabled=!past.length;const done=button('Done',()=>{open(false);toggle.focus();},'go');done.dataset.key='done';tools.append(undo,done);bar.replaceChildren(pick,words,tools);
      });
      keepFocus(list,()=>{
        const group=(title,id,rooms)=>{
          const card=el('article','switches'),off=setOf(id).off||[],p=id&&project(id),box=el('div','ticks'),foot=el('div','tools');card.append(el('h3','',title));
          for(const room of rooms){const l=el('label','tick'),i=el('input');i.type='checkbox';i.checked=!off.includes(room);i.disabled=!off.includes(room)&&!!id&&off.length===rooms.length-1;i.dataset.key=(id||'')+room;i.onchange=()=>setOff(id,room,!i.checked);l.append(i,nameOf(room,p));box.append(l);}
          if(id&&data().projects.length>1){const same=button('Use in every project',()=>{const others=data().projects.filter(x=>x.id!==id),rows=Office.wingNow(building.cols,id);return save([...others.map(x=>step(x.id,{off})),step('',{cols:others.reduce((c,x)=>Office.reshape(c,x.id,rows),building.cols)})]);});same.dataset.key='all'+id;foot.append(same);}
          card.append(box);if(foot.children.length)card.append(foot);return card;};
        list.replaceChildren(el('p','note','Switch a room off and its work moves to another room. Your office is always there, because agents wait in it for your answers.'),
          group('Shared rooms','',Office.towerRooms.filter(r=>r!=='office')),...data().projects.map(p=>group(p.name,p.id,Office.wingRooms)));
      });
    }
    const open=v=>{on=v;picked=error='';if(!v)past=[];changed().catch(()=>{});show();};
    toggle.onclick=()=>{open(true);bar.querySelector('.go').focus({preventScroll:true});};
    return {show,open,get on(){return on;}};
  }

  // ---- The workspace of a room that has no page of its own.
  // deps: data() gives {projects, look, main: everyone in the building, tasks, chats, doing(p), names}. pick(id) shows someone in the building.
  function workspace({dialog,data,pick,arrange,give,team}){
    let at=null,was='',staff=null;
    const DONE=['completed','failed','cancelled'];
    const line=(key,title,small,to,cls)=>{const x=el(typeof to==='string'?'a':'button','item');if(typeof to==='string')x.href=to;else{x.type='button';x.onclick=()=>{dialog.close();to();};}x.dataset.key=key;x.append(el('b','',title),el('small',cls,small));return x;};
    const part=(title,rows,empty)=>{const s=el('section');s.append(el('h3','',title),...(rows.length?rows:[el('p','note',empty)]));return s;};
    const link=(text,href,cls)=>{const a=el('a','btn'+(cls?' '+cls:''),text);a.href=href;return a;};
    function fill(){
      const d=data(),{room,project:id}=at,p=id&&d.projects.find(x=>x.id===id),here=d.main.filter(x=>!id||x.floor===id),needs=x=>['waiting','failed'].includes(x.status),head=x=>x.name+': '+x.task.title,person=x=>line(x.id,(id?'':(d.projects.find(q=>q.id===x.floor)?.name||'No project')+' · ')+head(x),d.doing(x),()=>pick(x.id),needs(x)?'needs':'');
      const task=(text,cls='go')=>button(text,()=>{dialog.close();give(id);},cls);
      const tasks=d.tasks.filter(t=>!id||t.projectId===id),queued=tasks.filter(t=>t.status==='queued').map(t=>line(t.id,t.title,(d.names[t.provider]||t.provider)+' · '+(t.go?'Waits for its turn':'Saved for later'),'/#'+t.id)),chats=(d.chats||[]).filter(c=>c.role==='chat'&&c.place?.project===id).sort((a,b)=>Date.parse(b.updatedAt)-Date.parse(a.updatedAt)).slice(0,6);
      if(room==='work')return [[part('Working now',here.filter(x=>x.status==='running').map(person),'Nobody is working here right now.'),part('Up next',queued,'No tasks are waiting.')],[task('Give an agent a task'),link('Board','/board#'+id),link('Files','/studio#from='+encodeURIComponent('project/'+id)),...(programs()?.projects[id]?.includes('godot')?[link('Run and test','/godot#'+id)]:[]),link('Test builds','/builds#'+id),...opens(id)]];
      if(room==='meeting')return [[part('Questions for you',here.filter(needs).map(person),'Nobody here needs you.'),part('Working with subagents',here.filter(x=>x.crew?.length).map(x=>line(x.id,head(x),x.crew.map(s=>s.name).join(', '),()=>pick(x.id))),'No agent is using subagents right now.'),part('Chats about '+(p?.name||'this project'),chats.map(c=>line(c.id,c.title,d.names[c.provider]||c.provider,'/chats#'+c.id)),'No chats about this project yet.')],[link('Open the chat room','/chats','go')]];
      if(room==='lounge')return [[part('Taking a break',here.filter(x=>['done','out'].includes(x.status)).map(person),'Nobody is on a break.'),part('Finished lately',tasks.filter(t=>DONE.includes(t.status)&&t.finishedAt).sort((a,b)=>Date.parse(b.finishedAt)-Date.parse(a.finishedAt)).slice(0,8).map(t=>line('d'+t.id,t.title,(d.names[t.provider]||t.provider)+' · '+({completed:'Finished',failed:'Failed',cancelled:'Stopped'})[t.status]+' '+new Date(t.finishedAt).toLocaleString([],{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}),'/#'+t.id)),'No finished tasks yet.')],[task('Give an agent a task')]];
      if(room==='studio')return [d.projects.map(q=>{const mine=d.main.filter(x=>x.floor===q.id&&x.status!=='done'),n=d.tasks.filter(t=>t.projectId===q.id&&t.status==='queued').length;return part(q.name+(n?' · '+n+' queued':''),mine.map(x=>line(x.id,head(x),d.doing(x),()=>pick(x.id),needs(x)?'needs':'')),'Nobody is working on it.');}),[secretary(),task('Give an agent a task','')]];
      // Who directs the work, one press each. The Team page has the same.
      const seat=staff?.team.positions.find(x=>x.id===staff.team.supervisor),direct=seat&&staff.leads.length>1?[part('Who directs the work',staff.leads.map(l=>{const on=seat.agent===l.agent&&(l.agent!=='ollama'||seat.model===l.model),b=el('button','item');b.type='button';b.dataset.key='lead'+l.agent+l.model;b.setAttribute('aria-pressed',String(on));b.append(el('b','',l.name),el('small',l.why?'needs':'',(on?'Directs the work now. ':l.why?'':'Press to let it take over')+l.why));b.onclick=async()=>{if(on)return;said='';b.disabled=true;try{staff=await team({do:'lead',agent:l.agent,model:l.model});}catch(e){said=e.message;}was='';show();};return b;}))]:[];
      return [[part('Needs you',here.filter(needs).map(person),'Nobody needs you right now.'),part('Working now',here.filter(x=>x.status==='running').map(person),'Nobody is working right now.'),part('Up next',queued,'No tasks are waiting.'),...direct],[secretary(),link('Team and supervisor','/team'),task('Give an agent a task',''),link('Usage','#usage')]];
    }
    // Programs on this computer that open the whole project. A failed or doubtful start is said in the workspace.
    const programs=()=>window.Panel?.programs;let said='';
    const opens=id=>(programs()?.list||[]).filter(t=>programs().projects[id]?.includes(t.id)).map(t=>{const b=button('Open in '+t.name.replace('Visual Studio Code','VS Code'),async()=>{
      said='';try{const r=await programs().start(t.id,{project:id});if(r.gap&&confirm('This project was last saved with Godot '+r.gap.project+', and yours is '+r.gap.program+'. Opening it can change its files, and other people’s '+r.gap.project+' may then not open it. Save it in Git first. Open it anyway?'))await programs().start(t.id,{project:id,agreed:true});}catch(e){said=e.message;}show();});b.dataset.key='open'+t.id;return b;});
    const secretary=()=>button('Ask the secretary',()=>{dialog.close();pick('secretary');},'go');
    function show(){
      if(!at||!dialog.open)return;const d=data(),p=at.project&&d.projects.find(x=>x.id===at.project);if(at.project&&!p){dialog.close();return;}
      const [parts,tools]=fill(),name=['wait','you','office'].includes(at.room)?d.look?.people?.manager?.name||'Your office':Office.labelOf(at.room,d.look,p),box=el('div'),top=el('div','r-top'),title=el('h2','',name),words=el('div'),x=button('×',()=>dialog.close(),'x'),foot=el('div','tools');
      title.id='r-title';x.setAttribute('aria-label','Close');x.dataset.key='x';words.append(title,el('small','',p?p.name:at.room==='studio'?'Every project side by side':'Everything that is going on'));top.append(words,x);foot.append(...tools,button('Arrange rooms',()=>{dialog.close();arrange();},'far'));for(const a of foot.querySelectorAll('a[href^="#"]'))a.addEventListener('click',()=>dialog.close());
      box.append(top,...parts,...(said?[Object.assign(el('p','note',said),{role:'alert'})]:[]),foot);if(box.innerHTML===was)return;was=box.innerHTML;keepFocus(dialog,()=>dialog.replaceChildren(...box.childNodes));
    }
    dialog.addEventListener('close',()=>{at=null;was='';});dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close();});
    return {show,open(room,project){at={room,project};was=said='';if(!dialog.open)dialog.showModal();show();if(!project&&['wait','you','office'].includes(room))team?.().then(t=>{staff=t;show();}).catch(()=>{});}};
  }
  return {arranger,workspace};
})();
