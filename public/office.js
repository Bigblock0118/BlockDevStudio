// The pixel-art building. Knows nothing about where the data comes from.
// floors: [{id, name, queued}]
// agent: {id, provider, status:'running'|'waiting'|'done'|'failed'|'out', kind, floor, parent?, reporting?}
// room: art | model | sound | film, when the work is on such a file
// kind: read | run | write | think | talk | pr | vault | model | studio
// Agents on floor 'none' belong to no project and sit in the chat room.
const Office=(()=>{
  // Shared rooms stand in the middle between two lifts. Projects branch off left and right.
  const WING=132,CORE=168,SHAFT=18,W=WING*2+CORE,FH=58,BAND=11,HEAD=10,ROOF=24,SCALE=4,SPEED=60;
  const INNER=WING+SHAFT,INW=CORE-SHAFT*2,LIFTS=[WING+SHAFT/2,WING+CORE-SHAFT/2];
  const looks={claude:['#e08a5b','#a9552f','spark'],codex:['#d9e2e8','#5d7a8c','visor'],gemini:['#6ea2ff','#3657b8','bow'],copilot:['#b48cf2','#6b45b0','goggles'],ollama:['#f2ead8','#a08a68','ears'],cursor:['#8d97a3','#4a525c','cap'],grok:['#e2607e','#8f2f49','horns'],goose:['#f7f3e6','#d9822b','cap'],opencode:['#6a7280','#343a44','visor'],qwen:['#8a7bff','#4a3cc0','ears'],aider:['#6fcf7a','#2f7d45','goggles']};
  const walls=[['#39405f','#4d5680','#7a5a3e'],['#2f5550','#3f716a','#6a5a72'],['#5b3b4c','#7a5067','#50636f'],['#4e4a33','#6b6646','#6e5050'],['#3a3560','#554e85','#5d6b48']];
  // Room styles: [wall, trim, floor] and what is painted on the wall behind the furniture.
  const styles={
    classic:{name:'Classic'},
    cabin:{name:'Log cabin',walls:['#5a3f2b','#7d5a3c','#8a6238'],wall(r,x,y,w,h){for(let i=5;i<h;i+=7)r(x,y+i,w,1,'#452e1e');for(let i=0;i*17<w;i++)r(x+(i*17+9)%w,y+(i*7)%h-(i*7)%h%7+5,1,7,'#452e1e');for(let i=3;i<w-2;i+=7){r(x+i,y+(i%2?2:3),1,2,'#20140c');r(x+i,y+(i%2?4:5),2,2,['#ffd76b','#ff9f80','#a8e6a1'][i%3]);}}},
    castle:{name:'Castle',walls:['#5c6069','#7a7f8a','#4b4038'],wall(r,x,y,w,h){for(let j=0;j<h;j+=6){r(x,y+j,w,1,'#494d56');for(let i=j%12?0:7;i<w;i+=14)r(x+i,y+j,1,6,'#494d56');}for(let i=Math.floor(w/2)-3;i<w;i+=60){r(x+i,y,7,13,'#8f2f3f');r(x+i,y+13,2,2,'#8f2f3f');r(x+i+5,y+13,2,2,'#8f2f3f');r(x+i+2,y+4,3,4,'#e9c25c');}}},
    space:{name:'Space station',walls:['#2a3550','#5fd0d8','#3f4a63'],wall(r,x,y,w,h){for(let i=0;i<w;i+=19)r(x+i,y,1,h,'#1d263c');r(x,y+Math.floor(h*.55),w,1,'#1d263c');for(let i=0;i<w;i+=11)r(x+(i*5+4)%w,y+(i*3+4)%Math.max(8,h-14),1,1,i%2?'#ffffff':'#7fd9ff');for(let i=9;i<w;i+=38)r(x+i-2,y+h-9,5,2,'#5fd0d8');}},
    arcade:{name:'Arcade',walls:['#2b1746','#ff4fa3','#1a1030'],wall(r,x,y,w,h){for(let i=0;i<w;i+=8)r(x+i,y+h-16,1,16,'#4a2a78');for(let j=h-16;j<h;j+=5)r(x,y+j,w,1,'#4a2a78');for(let i=0;i<w-3;i+=8){r(x+i,y+3,4,1,'#35e0ff');r(x+i+4,y+5,4,1,'#ffe14f');}}},
    garden:{name:'Garden',walls:['#3f6b4a','#8b6a45','#7a5b3a'],wall(r,x,y,w,h){for(let i=0;i<w;i+=10)r(x+i,y,1,h,'#355c3f');for(let i=2;i<w-3;i+=6){const k=4+(i*7)%11;r(x+i,y,1,k,'#79c46a');r(x+i-1,y+k-2,3,2,'#96dc84');if(i%4===2)r(x+i,y+k,2,2,['#ffb3d1','#ffe08a','#ffffff'][i%3]);}}},
    beach:{name:'Beach house',walls:['#79b7c4','#f4e6c4','#d9b77a'],wall(r,x,y,w,h){for(let i=0;i<w;i+=12)r(x+i,y,6,h,'#8cc6d1');for(let i=5;i<w;i+=26){r(x+i,y+3,6,4,'#f7f3e6');r(x+i+2,y+4,2,2,'#e2705c');}r(x,y+h-6,w,6,'#e6cf9c');}}
  };
  const skies={night:{name:'Night',bg:'#0c1020'},sunset:{name:'Sunset',bg:'#5a3358',bands:['#3a2850','#5a3358','#8f4560','#c9694f','#e9a35c']},day:{name:'Day',bg:'#6fb3dd',bands:['#5aa3d4','#6fb3dd','#8cc6e8','#b0daf0']},snow:{name:'Snow',bg:'#1b2740'}};
  // Designs made by an agent: colors and repeating rectangles.
  const builtIn=[Object.keys(styles),Object.keys(skies)];
  function setDesigns(own={}){
    setDesigns.own=own;
    for(const [set,keep] of [[styles,builtIn[0]],[skies,builtIn[1]]])for(const k of Object.keys(set))if(!keep.includes(k))delete set[k];
    for(const s of own.styles||[])styles[s.id]={name:s.name,walls:s.walls,wall(r,x,y,w,h){for(const m of s.marks)for(let j=m.y;j<h;j+=m.stepY||999){for(let i=m.x;i<w;i+=m.stepX||999)r(x+i,y+j,Math.min(m.w,w-i),Math.min(m.h,h-j),m.color);}}};
    for(const s of own.skies||[])skies[s.id]={name:s.name,bg:s.bands[0],bands:s.bands,stars:s.stars};
  }
  const wingRows={'work-top':0,'files-top':1};
  const names={files:'Files',work:'Work',meeting:'Meeting',lounge:'Break',vault:'Shared vault',studio:'Studio meeting',model:'3D workshop',art:'Art room',sound:'Sound room',film:'Screening room',research:'Research',board:'Planning room',test:'Test lab',tools:'Tool room',pr:'Shipping',chat:'Chat room',spare:'Open floor',wait:'Waiting area'};
  // A project's own label comes first, then the one for the whole building, then the standard name.
  const labelOf=(room,look,project)=>project?.labels?.[room]||look?.labels?.[room]||names[room];
  const shared=['vault','studio','model','art','sound','film','research','board','test','tools','pr','chat'],wingRooms=['work','meeting','files','lounge'],widths={work:76,meeting:56,files:62,lounge:70};
  // ---- Which rooms there are and where. A saved arrangement is {rows:[[room, room?], ...], off:[room, ...]}.
  // Rows go from top to bottom. A wing's rows are kept as they look on the left side and are mirrored on the right.
  // Every room stays in the rows, also one that is off, so it comes back where it was.
  const towerBase=[['vault','studio'],['model','art'],['office'],['sound','film'],['board','test'],['research','tools'],['chat','pr']];
  const wingBase=(layout='work-top')=>{const rows=wingRows[layout.replace('-flip','')]?[['files','lounge'],['work','meeting']]:[['work','meeting'],['files','lounge']];return layout.endsWith('-flip')?rows.map(r=>[...r].reverse()):rows;};
  // Drops what is unknown or double, and adds rooms that are newer than the saved arrangement.
  function tidy(rows,base){
    const known=base.flat(),seen=new Set(),out=[];
    for(const row of rows||base){const r=(Array.isArray(row)?row:[]).filter(x=>known.includes(x)&&!seen.has(x)&&seen.add(x));if(r.includes('office')&&r.length>1)out.push(...r.map(x=>[x]));else for(let i=0;i<r.length;i+=2)out.push(r.slice(i,i+2));}
    return [...out,...known.filter(x=>!seen.has(x)).map(x=>[x])];
  }
  const seenRows=(rows,off=[])=>rows.map(r=>r.filter(x=>!off.includes(x))).filter(r=>r.length);
  const rowsOf=project=>tidy(project.rooms?.rows,wingBase(project.layout));
  // Moves one room. where: up | down | left | right by one step, or {to, side} to drop it on another room,
  // with side above | below | left | right | swap. Gives new rows, or null when nothing would change.
  function moveRoom(all,off,id,where){
    const rows=seenRows(all,off).map(r=>[...r]),i=rows.findIndex(r=>r.includes(id)),row=rows[i];if(!row)return null;
    const own=()=>{if(row.length===1)rows.splice(rows.indexOf(row),1);else row.splice(row.indexOf(id),1);},full=r=>r.length>1||r[0]==='office'||id==='office';
    if(where==='left'||where==='right'){if(row.length<2||row[where==='left'?0:1]===id)return null;row.reverse();}
    else if(where==='up'||where==='down'){
      const d=where==='up'?-1:1,next=rows[i+d];
      if(row.length>1){own();rows.splice(d<0?i:i+1,0,[id]);} // Out of a pair, into a row of its own.
      else if(!next)return null;
      else if(full(next)){rows[i+d]=row;rows[i]=next;}
      else{own();next.push(id);}
    }else{
      const target=rows.find(r=>r.includes(where?.to));if(!target||where.to===id)return null;let side=where.side;
      if(side==='swap'){if(target!==row&&(id==='office'||where.to==='office'))side=rows.indexOf(target)<i?'above':'below';else{const a=row.indexOf(id),b=target.indexOf(where.to);row[a]=where.to;target[b]=id;}}
      if(side==='left'||side==='right'){if(target===row){if((row[0]===id)===(side==='left'))return null;row.reverse();}else if(full(target))return null;else{own();target[side==='left'?'unshift':'push'](id);}}
      if(side==='above'||side==='below'){if(target===row&&row.length===1)return null;own();rows.splice(rows.indexOf(target)+(side==='below'?1:0),0,[id]);}
    }
    // Rooms that are off go back next to the room they stood beside, or under the row they followed.
    let last=null;
    for(const r of all)for(const x of r){if(!off.includes(x)){last=x;continue;}
      const mate=r.find(y=>y!==x&&!off.includes(y)&&y!==id),beside=mate&&rows.find(q=>q.includes(mate));
      if(beside?.length===1)beside[r.indexOf(x)<r.indexOf(mate)?'unshift':'push'](x);else rows.splice(last?rows.findIndex(q=>q.includes(last))+1:0,0,[x]);last=x;}
    return JSON.stringify(rows)===JSON.stringify(all)?null:rows;
  }
  // Two rooms share a wing's width. The work room keeps its three desks, and a break room beside it is smaller.
  const share=(a,b)=>a==='work'||b==='work'?(k=>a==='work'?[k,WING-k]:[WING-k,k])(a==='files'||b==='files'?75:76):a==='lounge'?[70,62]:b==='lounge'?[62,70]:[66,66];
  const slots={files:[14,28,42,52],work:[15,39,63,27,51],meeting:[8,48,20,36],lounge:[14,28,46,60],vault:[14,30,46,58],studio:[8,58,22,44,33],model:[12,26,58],art:[12,34,50],sound:[13,33,53],film:[14,34,54],research:[14,33,52],board:[14,34,54],test:[12,30,50],tools:[14,34,54],pr:[10,24,36],chat:[14,34,54,24,44],spare:[30,46,62],office:[11,24,37]};
  const place=a=>a.floor==='none'&&a.status!=='waiting'&&a.status!=='failed'?'chat':a.status==='waiting'||a.status==='failed'?'office':a.status==='done'||a.status==='out'?'lounge':({read:'files',talk:'meeting',pr:'pr',vault:'vault',model:'model',art:'art',sound:'sound',film:'film',studio:'studio'})[a.room||a.kind]||'work';
  // When a room is off, its work happens in the first of these that is there.
  const instead={files:['work','meeting','lounge'],work:['meeting','files','lounge'],meeting:['work','files','lounge'],lounge:['meeting','files','work'],vault:['files'],studio:['meeting'],pr:['work'],chat:['studio','vault']};
  const still=matchMedia('(prefers-reduced-motion: reduce)');
  const inset=m=>m.w<=100||m.room==='office'||m.room==='spare'?0:m.project?Math.floor((m.w-widths[m.room])/2):33;

  // ---- People. Everyone here can be changed on the Set up page.
  const people={
    manager:{name:'You',skin:'#e8b48c',hair:'short',hairColor:'#3b2618',beard:'full',beardColor:'#4a2f1d',glasses:'square',hat:'none',outfit:'jacket',color:'#c0392b',accent:'#f4efe0',item:'mug',chair:'#2d333a'},
    secretary:{name:'Secretary',skin:'#c98a62',hair:'bun',hairColor:'#2a1a14',beard:'none',beardColor:'#2a1a14',glasses:'none',hat:'headset',outfit:'jacket',color:'#5b4b9a',accent:'#f4efe0'},
    janitor:{name:'Janitor',skin:'#f0c39c',hair:'short',hairColor:'#8a8f96',beard:'moustache',beardColor:'#8a8f96',glasses:'none',hat:'cap',outfit:'overalls',color:'#3f6f9a',accent:'#d9cfa8'}};
  const parts={
    hair:[['none','Bald'],['short','Short'],['spiky','Spiky'],['curly','Curly'],['long','Long'],['bun','Bun'],['ponytail','Ponytail'],['mohawk','Mohawk']],
    beard:[['none','None'],['stubble','Stubble'],['moustache','Moustache'],['goatee','Goatee'],['full','Full beard'],['long','Long beard']],
    glasses:[['none','None'],['square','Square'],['round','Round'],['shades','Sunglasses']],
    hat:[['none','None'],['cap','Cap'],['beanie','Beanie'],['cowboy','Cowboy hat'],['crown','Crown'],['wizard','Wizard hat'],['headset','Headset']],
    outfit:[['tee','T-shirt'],['jacket','Jacket'],['hoodie','Hoodie'],['flannel','Flannel'],['suit','Suit'],['overalls','Overalls']],
    item:[['none','Nothing'],['mug','Mug'],['plant','Plant'],['cat','Cat'],['trophy','Trophy'],['pad','Game controller']]};
  const agentHats=[['spark','Spark'],['visor','Visor'],['bow','Bow'],['goggles','Goggles'],['ears','Ears'],['cap','Cap'],['horns','Horns']];
  let cast={};
  const personOf=id=>({...people[id],...cast[id]});
  const robotOf=id=>{const base=looks[id]||looks.cursor,own=cast.agents?.[id];if(!own)return base;const c=own.color;return [c||base[0],c?shade(c,.62):base[1],own.hat||base[2]];};
  const shade=(hex,k)=>'#'+[1,3,5].map(i=>Math.round(parseInt(hex.slice(i,i+2),16)*k).toString(16).padStart(2,'0')).join('');
  // Draws a body and head. (0,0) is the middle of the waist line, so it works seated and standing.
  function figure(r,p,{b=0,tall=8,blink=false}={}){
    const top=-tall,h=top-9+b,dark=shade(p.color,.68);
    r(-5,top,10,tall,p.color);
    if(p.outfit==='jacket'){r(-1,top,2,tall,p.accent);}
    if(p.outfit==='suit'){r(-2,top,4,tall-1,'#f4efe0');r(-1,top,2,tall-1,p.accent);r(-3,top,1,3,dark);r(2,top,1,3,dark);}
    if(p.outfit==='hoodie'){r(-4,top,8,2,dark);r(-3,top+4,6,Math.max(1,tall-5),dark);r(-1,top+2,1,2,p.accent);r(1,top+2,1,2,p.accent);}
    if(p.outfit==='flannel'){for(let i=0;i<tall;i+=3)r(-5,top+i,10,1,dark);r(-3,top,1,tall,p.accent);r(2,top,1,tall,p.accent);}
    if(p.outfit==='overalls'){r(-5,top,10,3,p.accent);r(-3,top,2,3,p.color);r(1,top,2,3,p.color);r(-2,top+4,4,2,dark);}
    if(['long'].includes(p.hair))r(-6,h,12,12,p.hairColor);
    if(p.hair==='ponytail'){r(5,h+1,3,3,p.hairColor);r(6,h+3,3,8,p.hairColor);}
    r(-5,h,10,9,p.skin);
    const hc=p.hairColor,bc=p.beardColor;
    if(['short','long','ponytail'].includes(p.hair)){r(-6,h-3,12,4,hc);r(-6,h,2,p.hair==='long'?8:4,hc);if(p.hair==='long')r(4,h,2,8,hc);}
    if(p.hair==='bun'){r(-3,h-6,6,4,hc);r(-6,h-2,12,3,hc);r(-6,h,1,4,hc);r(5,h,1,4,hc);}
    if(p.hair==='spiky'){r(-6,h-1,12,2,hc);for(let i=-6;i<6;i+=3)r(i,h-4,2,4,hc);}
    if(p.hair==='curly'){r(-6,h-2,12,3,hc);for(const i of [-7,-4,-1,2,5])r(i,h-4+Math.abs(i+1)%2,3,3,hc);r(-7,h,2,5,hc);r(5,h,2,5,hc);}
    if(p.hair==='mohawk'){r(-1,h-6,3,7,hc);}
    for(const x of [-3,2])r(x,h+4,1,blink?1:2,'#15181d');
    if(p.beard==='full'||p.beard==='long'){r(-5,h+7,10,2,bc);r(-4,h+9,8,p.beard==='long'?6:2,bc);if(p.beard==='long')r(-2,h+15,4,2,bc);r(-2,h+8,4,1,shade(p.skin,.85));}
    if(p.beard==='goatee'){r(-2,h+7,4,4,bc);r(-1,h+7,2,1,shade(p.skin,.85));}
    if(p.beard==='moustache'){r(-3,h+6,6,1,bc);r(-4,h+7,2,1,bc);r(2,h+7,2,1,bc);}
    if(p.beard==='stubble'){for(let i=-5;i<5;i+=2){r(i,h+7,1,1,bc);r(i+1,h+8,1,1,bc);}}
    if(p.beard==='none')r(-1,h+7,2,1,shade(p.skin,.7));
    if(p.glasses==='square'||p.glasses==='round'){const f='#20242c';r(-6,h+2,12,1,f);for(const e of [-4,1]){r(e,h+3,3,3,'#eaf6ff');r(e+1,h+4,1,1,'#15181d');r(e-1,h+3,1,p.glasses==='round'?1:3,f);r(e+3,h+3,1,p.glasses==='round'?1:3,f);if(p.glasses==='square')r(e-1,h+6,5,1,f);else r(e,h+6,3,1,f);}}
    if(p.glasses==='shades'){r(-6,h+3,12,1,'#15181d');r(-4,h+3,4,3,'#15181d');r(1,h+3,4,3,'#15181d');r(-3,h+4,1,1,'#5d6b80');r(2,h+4,1,1,'#5d6b80');}
    if(p.hat==='cap'){r(-6,h-4,12,5,p.color);r(3,h,6,1,dark);r(-6,h,12,1,dark);}
    if(p.hat==='beanie'){r(-6,h-4,12,4,p.color);r(-6,h-1,12,2,p.accent);r(-1,h-6,3,2,p.accent);}
    if(p.hat==='cowboy'){r(-9,h-1,18,2,'#7a5230');r(-5,h-6,10,5,'#8f6240');r(-5,h-2,10,1,'#4a3222');}
    if(p.hat==='crown'){r(-5,h-3,10,3,'#ffd34d');for(const i of [-5,-1,3])r(i,h-6,2,3,'#ffd34d');r(-1,h-2,2,1,'#d8432b');}
    if(p.hat==='wizard'){r(-8,h-1,16,2,'#3b3f8f');r(-5,h-5,10,4,'#4a4fb0');r(-3,h-9,6,4,'#4a4fb0');r(-1,h-13,3,4,'#4a4fb0');r(-2,h-6,1,1,'#ffd76b');r(2,h-3,1,1,'#ffd76b');}
    if(p.hat==='headset'){r(-6,h-4,12,1,'#20242c');r(-7,h-3,1,5,'#20242c');r(6,h-3,1,5,'#20242c');r(-8,h+2,3,4,'#20242c');r(5,h+2,3,4,'#20242c');r(-5,h+7,3,1,'#20242c');}
  }
  // A person on their feet. The janitor carries a broom.
  function standing(c,x,y,id,t,{walk=false,work=false,broom=false}={}){
    const p=personOf(id),r=(dx,dy,w,h,f)=>{c.fillStyle=f;c.fillRect(Math.round(x)+dx,Math.round(y)+dy,w,h);},step=walk?Math.floor(t*8)%2:0,s=broom?Math.round(Math.sin(t*5)*(walk||work?2:0)):0;
    const legs=p.outfit==='overalls'?p.color:'#2b3140';r(-4,-4,3,4-step,legs);r(1,-4,3,3+step,legs);
    figure((dx,dy,w,h,f)=>r(dx,dy-4,w,h,f),p,{b:!walk&&Math.floor(t*2)%2?1:0,tall:6,blink:t%4<.15});
    r(-7,-9,2,4,p.outfit==='overalls'?p.accent:shade(p.color,.8));r(5,-9,2,4,p.outfit==='overalls'?p.accent:shade(p.color,.8));
    if(broom){r(7+s,-17,1,15,'#b98045');r(5+s,-3,6,3,'#e2c04b');r(6,-7,2,2,p.skin);}
  }
  const deskItem=(r,x,y,item)=>{
    if(item==='mug'){r(x,y-3,4,3,'#e9ecef');r(x+4,y-2,1,1,'#e9ecef');}
    if(item==='plant'){r(x,y-3,4,3,'#a8623f');r(x-1,y-7,6,4,'#5aa667');}
    if(item==='trophy'){r(x,y-7,5,4,'#ffd34d');r(x+2,y-3,1,2,'#ffd34d');r(x+1,y-1,3,1,'#8a6a2a');}
    if(item==='cat'){r(x-1,y-4,7,4,'#d98a3d');r(x-1,y-7,4,4,'#d98a3d');r(x-1,y-8,1,1,'#d98a3d');r(x+2,y-8,1,1,'#d98a3d');r(x,y-6,1,1,'#15181d');r(x+6,y-6,1,3,'#d98a3d');}
    if(item==='pad'){r(x-1,y-3,7,3,'#3a414e');r(x,y-2,1,1,'#8ff0d2');r(x+4,y-2,1,1,'#f0806c');}
  };

  function sprite(c,x,y,provider,t,{walk=false,act='',small=false,off=false}={}){
    let [main,dark,hat]=robotOf(provider);if(off)[main,dark]=['#7b838d','#4b525b'];
    c.save();c.translate(Math.round(x),Math.round(y));if(small)c.scale(.6,.6);
    const r=(dx,dy,w,h,f)=>{c.fillStyle=f;c.fillRect(dx-6,dy-16,w,h);};
    const step=walk?Math.floor(t*8)%2:0,bob=!walk&&act?Math.floor(t*3)%2:0;
    r(3,13-step,2,3,'#20242c');r(7,12+step,2,3,'#20242c');r(2,8,8,5,dark);r(4,8,4,1,main);
    const arm=act==='type'?Math.floor(t*9)%2:0;
    if(act==='wave'){r(0,4+bob,2,5,dark);r(10,8,2,4,dark);}else{r(0,8+arm,2,4,dark);r(10,9-arm,2,4,dark);}
    r(1,1+bob,10,7,main);r(1,7+bob,10,1,dark);
    if(off){r(3,5,2,1,'#15181d');r(7,5,2,1,'#15181d');}
    else{const lid=t%4<.15?1:2;r(3,4+bob,2,lid,'#15181d');r(7,4+bob,2,lid,'#15181d');}
    if(hat==='spark'){r(5,-2+bob,2,3,main);r(3,0+bob,6,1,main);}
    if(hat==='visor'){const eye=off?'#3a434f':'#6ff0d0';r(1,3+bob,10,3,'#1e3440');r(3,4+bob,2,1,eye);r(7,4+bob,2,1,eye);}
    if(hat==='bow'){r(3,-1+bob,2,2,off?main:'#ffd76b');r(7,-1+bob,2,2,off?main:'#ffd76b');r(5,0+bob,2,1,off?dark:'#d99b2b');}
    if(hat==='goggles'){const lens=off?'#59626f':'#c8f3ff';r(2,3+bob,4,4,'#2a1c44');r(6,3+bob,4,4,'#2a1c44');r(3,4+bob,2,2,lens);r(7,4+bob,2,2,lens);}
    if(hat==='ears'){r(1,-3+bob,2,4,main);r(9,-3+bob,2,4,main);}
    if(hat==='cap'){r(1,0+bob,10,2,dark);r(9,2+bob,4,1,dark);}
    if(hat==='horns'){r(1,-1+bob,1,2,dark);r(10,-1+bob,1,2,dark);}
    c.restore();
  }

  // Furniture. o is the room's left edge, f the floor line, r draws a rectangle.
  const books=(r,x,y,w,rows)=>{r(x,y,w,rows*11+2,'#4a3222');for(let s=0;s<rows;s++){r(x+2,y+2+s*11,w-4,9,'#2d1e15');let b=x+3;for(let i=0;b<x+w-5;i++){const k=2+(i*7+s*5)%3,h=5+(i*3+s)%3;r(b,y+11+s*11-h,k,h,['#c8553d','#e9a35c','#5b8e7d','#7f9ccb','#d9cfa8'][(i+s*2)%5]);b+=k+((i+s)%5===4?3:0);}}};
  const plant=(r,x,f)=>{r(x+2,f-7,8,7,'#a8623f');r(x+5,f-18,2,11,'#3f7d4d');r(x,f-20,7,5,'#5aa667');r(x+5,f-24,7,7,'#6fc07c');};
  const SCREENS=[['steam',2],['youtube',24],['tiktok',46]];
  const back={
    files(r,o,f){books(r,o+4,f-36,26,3);for(let i=0;i<2;i++){r(o+34+i*12,f-28,11,28,'#6f7b88');for(let k=0;k<3;k++){r(o+35+i*12,f-26+k*9,9,7,'#8a97a5');r(o+38+i*12,f-23+k*9,3,1,'#3a434f');}}},
    work(r,o,f){for(const x of [6,50]){r(o+x,f-40,20,14,'#20242c');r(o+x+2,f-38,16,10,'#1b2a4a');r(o+x+5,f-36,1,1,'#fff');r(o+x+13,f-32,1,1,'#ffe9a8');}},
    meeting(r,o,f,q){r(o+7,f-42,42,21,'#20242c');r(o+9,f-40,38,17,'#e9ecef');for(let i=0;i<Math.min(q,8);i++){const x=o+11+i%4*9,y=f-39+Math.floor(i/4)*8;r(x,y,7,6,['#ffd76b','#ff9f80','#8fd3ff','#a8e6a1'][i%4]);r(x+1,y+2,5,1,'#00000050');}},
    lounge(r,o,f,q,h,w){const v=w<66?o-11:o;r(o+5,f-14,30,8,'#7c3f46');r(o+5,f-7,30,5,'#9a525a');r(o+3,f-10,4,10,'#6b343b');r(o+33,f-10,4,10,'#6b343b');r(o+10,f-38,18,12,'#20242c');r(o+12,f-36,14,8,'#d98a5b');r(o+12,f-31,14,3,'#5b8e7d');r(v+53,f-32,13,32,'#2b2f63');r(v+55,f-29,9,8,'#0f1230');r(v+55,f-18,9,3,'#e9a35c');},
    vault(r,o,f){books(r,o+3,f-38,29,3);books(r,o+34,f-38,29,3);},
    studio(r,o,f){r(o+11,f-43,44,24,'#20242c');r(o+13,f-41,40,20,'#16243a');for(const [x,y] of [[19,-36],[31,-27],[43,-35],[35,-37]])r(o+x,f+y,4,4,'#69c7a0');r(o+22,f-33,10,1,'#4d7fa0');r(o+35,f-32,8,1,'#4d7fa0');},
    model(r,o,f){r(o+34,f-30,24,30,'#2c333d');r(o+36,f-28,20,18,'#11151a');r(o+36,f-10,20,2,'#8a97a5');r(o+4,f-36,22,2,'#6f7b88');r(o+6,f-42,5,6,'#e2607e');r(o+13,f-41,4,5,'#69c7a0');r(o+19,f-43,5,7,'#6ea2ff');},
    art(r,o,f){r(o+4,f-41,24,18,'#8a6238');r(o+6,f-39,20,14,'#9fd0ea');r(o+6,f-31,20,6,'#6fb06a');r(o+19,f-37,4,4,'#ffe08a');r(o+11,f-33,2,3,'#7a5a3e');r(o+9,f-37,6,5,'#4f8a55');r(o+36,f-37,24,2,'#6f7b88');for(let i=0;i<5;i++){r(o+37+i*5,f-42,3,5,['#d8574b','#f0b04a','#69c7a0','#6ea2ff','#b48cf2'][i]);}r(o+38,f-28,20,14,'#f4efe0');r(o+41,f-26,5,5,'#d8574b');r(o+48,f-24,7,6,'#6ea2ff');r(o+40,f-16,2,16,'#8a6a45');r(o+54,f-16,2,16,'#8a6a45');r(o+47,f-31,2,3,'#8a6a45');},
    sound(r,o,f){for(let i=0;i<8;i++)for(let j=0;j<3;j++)r(o+2+i*8,f-43+j*6,7,5,(i+j)%2?'#2c3440':'#343e4c');for(const x of [3,51]){r(o+x,f-24,12,24,'#20242c');r(o+x+3,f-22,6,6,'#59626f');r(o+x+5,f-20,2,2,'#15181d');r(o+x+2,f-13,8,8,'#59626f');r(o+x+4,f-11,4,4,'#15181d');}},
    film(r,o,f){r(o+6,f-43,54,28,'#20242c');r(o+4,f-43,3,30,'#8f2f3f');r(o+59,f-43,3,30,'#8f2f3f');},
    // One screen each for Steam, YouTube and TikTok. SCREENS says where they hang, so each can be clicked.
    research(r,o,f){
      SCREENS.forEach(([,x],i)=>{r(o+x,f-41,18,17,'#20242c');r(o+x+1,f-40,16,15,['#1b3a57','#f4efe0','#11151a'][i]);r(o+x+8,f-24,2,3,'#20242c');});
      r(o+5,f-35,12,5,'#dfe9f2');r(o+4,f-33,3,5,'#dfe9f2');r(o+15,f-33,3,5,'#dfe9f2');r(o+7,f-33,3,1,'#1b3a57');r(o+8,f-34,1,3,'#1b3a57');r(o+13,f-34,2,2,'#5fa8dc');
      r(o+26,f-37,14,9,'#d8342b');r(o+31,f-35,2,5,'#fff');r(o+33,f-34,1,3,'#fff');r(o+34,f-33,1,1,'#fff');
      for(const [dx,c] of [[-1,'#4fe3e0'],[1,'#ff4f73'],[0,'#fff']]){r(o+53+dx,f-38,2,9,c);r(o+55+dx,f-37,3,2,c);r(o+50+dx,f-31,4,3,c);}
      books(r,o+2,f-14,14,1);books(r,o+50,f-14,14,1);
    },
    board(r,o,f){r(o+4,f-43,58,30,'#8a6238');r(o+6,f-41,54,26,'#e9ecef');for(const x of [19,32,46])r(o+x+1,f-41,1,26,'#b8c0c9');for(const [x,y,c] of [[8,-38,'#ffd76b'],[8,-31,'#8fd3ff'],[8,-24,'#ff9f80'],[22,-38,'#a8e6a1'],[22,-31,'#ffd76b'],[35,-38,'#8fd3ff'],[49,-38,'#a8e6a1'],[49,-31,'#a8e6a1'],[49,-24,'#ffd76b']]){r(o+x,f+y,9,5,c);r(o+x+1,f+y+2,6,1,'#00000050');}},
    test(r,o,f){r(o+4,f-40,18,40,'#8f2f3f');r(o+4,f-43,18,5,'#ffd34d');r(o+6,f-35,14,12,'#15181d');r(o+3,f-20,20,4,'#6b2230');r(o+8,f-23,1,3,'#e9ecef');r(o+7,f-24,3,2,'#f0806c');r(o+14,f-21,2,1,'#69c7a0');r(o+17,f-21,2,1,'#6ea2ff');r(o+30,f-41,32,16,'#20242c');r(o+32,f-39,28,12,'#16243a');for(let i=0;i<3;i++){r(o+34,f-37+i*3,2,2,'#69c7a0');r(o+38,f-37+i*3,[16,12,18][i],1,'#8a97a5');}},
    tools(r,o,f){r(o+4,f-43,58,22,'#a8764f');for(let i=0;i<9;i++)for(let j=0;j<3;j++)r(o+7+i*6,f-40+j*7,1,1,'#6b4a30');r(o+10,f-38,2,13,'#d9c79a');r(o+7,f-40,8,4,'#8a97a5');r(o+20,f-39,2,14,'#8a97a5');r(o+18,f-41,6,3,'#8a97a5');r(o+20,f-41,2,2,'#a8764f');r(o+29,f-39,10,6,'#c0392b');r(o+37,f-37,3,12,'#e2c04b');r(o+45,f-40,2,8,'#e9ecef');r(o+44,f-32,4,7,'#3657b8');r(o+52,f-39,7,7,'#8a97a5');r(o+54,f-37,3,3,'#a8764f');r(o+54,f-32,3,7,'#8a97a5');},
    chat(r,o,f){r(o+2,f-12,20,7,'#3d6b78');r(o+2,f-5,20,4,'#4f8794');r(o+46,f-12,20,7,'#3d6b78');r(o+46,f-5,20,4,'#4f8794');r(o+12,f-41,44,20,'#20242c');for(const [x,y,w,k] of [[15,-38,18,'#e9ecef'],[30,-31,22,'#8fd3ff'],[15,-25,12,'#e9ecef']])r(o+x,f+y,w,4,k);},
    pr(r,o,f){r(o+44,f-38,20,38,'#20242c');r(o+46,f-36,16,36,'#27466b');for(let i=0;i<5;i++)r(o+46,f-30+i*7,16,1,'#1b3352');r(o+53,f-31,2,14,'#8ff0d2');r(o+52,f-29,4,2,'#8ff0d2');r(o+50,f-27,8,2,'#8ff0d2');r(o+3,f-7,41,3,'#3a434f');for(let i=0;i<5;i++)r(o+5+i*8,f-4,3,4,'#20242c');},
    spare(r,o,f){plant(r,o+12,f);plant(r,o+108,f);},
    office(r,o,f,q,h){
      const top=f-h+BAND+3;
      if(h>90){ // Room for a tall window over the city.
        const k=h-76;r(o+16,top+4,100,k+4,'#20242c');r(o+18,top+6,96,k,'#16233f');
        for(let i=0;i<13;i++){const x=o+19+Math.floor(i*7.3),b=8+(i*11)%Math.max(9,k-14);r(x,top+6+k-b,6,b,i%2?'#0f1830':'#0c1428');for(let j=2;j<b-2;j+=4)if((i+j)%3)r(x+(j%8<4?1:3),top+6+k-b+j,1,1,'#ffd76b');}
        for(const x of [41,66,91])r(o+x,top+6,1,k,'#20242c');
      }
      for(let i=0;i<3;i++){const x=o+6+i*13;r(x,f-12,10,6,'#3657b8');r(x,f-6,10,2,'#5478d8');r(x+1,f-4,1,4,'#20242c');r(x+8,f-4,1,4,'#20242c');}
      r(o+8,f-42,22,15,'#20242c');r(o+10,f-40,18,11,'#e9ecef');for(let i=0;i<3;i++)r(o+12,f-38+i*3,[10,13,8][i],1,'#8a97a5');
      r(o+76,f-24,2,24,'#8a6a45');r(o+75,f-26,4,2,'#c08a5a');
      r(o+86,f-42,14,10,'#c99a4b');r(o+88,f-40,10,6,'#7f9ccb');r(o+108,f-43,12,12,'#20242c');r(o+109,f-42,10,10,'#e9ecef');r(o+113,f-40,1,4,'#20242c');r(o+113,f-37,4,1,'#20242c');
    }
  };
  const front={
    work(r,o,f,t,m){[4,28,52].forEach((x,i)=>{r(o+x,f-10,22,3,'#c08a5a');r(o+x+1,f-7,2,7,'#5b3e28');r(o+x+19,f-7,2,7,'#5b3e28');r(o+x+12,f-17,9,7,'#20242c');r(o+x+13,f-16,7,4,m.busy.has(o+x+11)?(Math.floor(t*4+i)%2?'#8ff0d2':'#6fd8ba'):'#37404c');});},
    meeting(r,o,f){r(o+13,f-8,30,3,'#b98a5e');r(o+26,f-5,4,5,'#6b4a30');},
    studio(r,o,f){r(o+13,f-8,40,3,'#b98a5e');r(o+18,f-5,3,5,'#6b4a30');r(o+45,f-5,3,5,'#6b4a30');},
    chat(r,o,f){r(o+26,f-8,16,3,'#b98a5e');r(o+32,f-5,4,5,'#6b4a30');r(o+29,f-11,3,3,'#e9ecef');r(o+36,f-11,3,3,'#e9a35c');},
    research(r,o,f,t){r(o+18,f-10,30,3,'#c08a5a');r(o+20,f-7,2,7,'#5b3e28');r(o+44,f-7,2,7,'#5b3e28');r(o+28,f-18,12,8,'#20242c');r(o+29,f-17,10,6,'#e9ecef');for(let i=0;i<3;i++){const h=1+Math.floor(t*1.5+i*2)%4;r(o+30+i*3,f-11-h,2,h,['#69c7a0','#e9a35c','#6ea2ff'][i]);}r(o+42,f-12,3,2,'#e9ecef');},
    test(r,o,f,t){const k=Math.floor(t*5)%10,j=Math.abs(Math.floor(t*4)%6-3);r(o+7+k,f-27-j,3,3,'#ffd34d');r(o+7,f-24,12,1,'#69c7a0');r(o+30,f-10,32,3,'#c08a5a');r(o+32,f-7,2,7,'#5b3e28');r(o+58,f-7,2,7,'#5b3e28');r(o+52,f-13,7,3,'#3a414e');r(o+53,f-12,1,1,'#8ff0d2');r(o+57,f-12,1,1,'#f0806c');},
    tools(r,o,f,t){r(o+6,f-11,54,4,'#c08a5a');r(o+9,f-7,4,7,'#5b3e28');r(o+53,f-7,4,7,'#5b3e28');r(o+38,f-17,14,6,'#c0392b');r(o+42,f-19,6,2,'#8f2f3f');r(o+44,f-15,2,2,'#ffd34d');r(o+14,f-14,9,3,'#6f7b88');if(Math.floor(t*3)%3)r(o+16+Math.floor(t*6)%5,f-17,2,2,'#ffe08a');},
    art(r,o,f,t){const k=Math.floor(t*2)%4;r(o+41+k*3,f-20,3,1,'#69c7a0');r(o+41,f-20,k*3,1,'#69c7a0');},
    sound(r,o,f,t){r(o+18,f-11,30,3,'#c08a5a');r(o+20,f-8,2,8,'#5b3e28');r(o+44,f-8,2,8,'#5b3e28');r(o+22,f-20,22,9,'#11151a');for(let i=0;i<6;i++){const h=2+Math.abs(Math.round(Math.sin(t*3+i*1.7)*4));r(o+24+i*3,f-12-h,2,h,h>4?'#f0b04a':'#69c7a0');}},
    film(r,o,f,t){const k=Math.floor(t*.7)%3;r(o+9,f-40,48,22,['#27466b','#4a3560','#2f5550'][k]);r(o+9,f-24,48,6,['#1b3352','#33244a','#23413d'][k]);r(o+14+Math.floor(t*6)%36,f-30,5,6,'#ffe08a');r(o+49,f-38,4,4,'#f4ecc8');for(const x of [8,28,48]){r(o+x,f-7,12,5,'#8f2f3f');r(o+x+1,f-2,2,2,'#20242c');r(o+x+9,f-2,2,2,'#20242c');}},
    model(r,o,f,t){const w=[8,6,3,6][Math.floor(t*4)%4];r(o+46-w/2,f-20,w,8,'#e9a35c');r(o+46-w/2,f-20,Math.max(1,w/3),8,'#ffd0a0');r(o+37+Math.floor(t*6)%16,f-27,3,3,'#e9ecef');},
    pr(r,o,f,t){for(let i=0;i<2;i++){const x=(t*7+i*20)%36;r(o+3+x,f-13,6,6,'#c99a63');r(o+5+x,f-13,2,6,'#8f6a3e');}},
    office(r,o,f,t,m){
      const x=o+104,you=m.you,b=Math.floor(t*3)%2,k=Math.floor(t*9)%2,boss=personOf('manager'),at=(cx,cy)=>(dx,dy,w,h,c)=>r(cx+dx,cy+dy,w,h,c);
      // The secretary's desk stands between the waiting area and you.
      const s=o+61,sec=personOf('secretary');figure(at(s,f-6),sec,{b:Math.floor(t*2)%2,blink:t%4<.15});r(s-7,f-11-(m.desk?k:0),2,3,sec.skin);r(s+5,f-11+(m.desk?k-1:0),2,3,sec.skin);
      r(s-13,f-9,26,3,'#c99a6a');r(s-12,f-6,24,6,'#83603f');r(s-13,f-12,5,3,'#e9ecef');r(s+7,f-13,6,4,'#20242c');r(s+8,f-12,4,2,m.desk?'#8ff0d2':'#3a434f');
      r(x-7,f-24,14,22,boss.chair);
      if(you){figure(at(x,f-7),boss,{b,blink:t%4<.15});r(x-8,f-13+k,3,3,boss.skin);r(x+5,f-12-k,3,3,boss.skin);}
      else r(x-5,f-22,10,9,shade(boss.chair,1.25));
      r(x-20,f-10,40,3,'#d3a06c');r(x-19,f-7,38,7,'#8f6240');r(x-15,f-6,10,4,'#a8764f');r(x+5,f-6,10,4,'#a8764f');
      r(x+9,f-19,11,9,'#20242c');r(x+10,f-18,9,6,you?(Math.floor(t*4)%2?'#8ff0d2':'#6fd8ba'):'#2c333d');deskItem(r,x-17,f-10,boss.item);
    }
  };

  class Building{
    constructor(canvas){this.canvas=canvas;this.c=canvas.getContext('2d');this.base=document.createElement('canvas');this.people=new Map();this.rooms=[];this.heads=[];this.was='';this.you=false;this.desk=false;this.held=false;this.look={};}
    // Works out every room: {room, x, w, y, h, f: floor line, project?}
    plan(){
      const off=this.look.rooms?.off||[],saved=this.look.rooms?.rows,high=p=>HEAD+FH*p.rows.length;
      const wings=this.floors.map((project,i)=>{const all=rowsOf(project),rows=seenRows(all,project.rooms?.off);return {project,all,rows:rows.length?rows:[['work']],right:i%2===1};});
      const tallest=Math.max(...[false,true].map(right=>wings.filter(p=>p.right===right).reduce((n,p)=>n+high(p),0)));
      // A taller building first gives the busiest rooms a whole row, unless you arranged them, then has open floors.
      let tower=tidy(saved,towerBase),more=Math.floor((tallest-FH*seenRows(tower,off).length)/FH);
      if(!saved)for(const pair of [['chat','pr'],['vault','studio']])if(more>0&&!pair.some(x=>off.includes(x))){tower=tower.flatMap(r=>r[0]===pair[0]?r.map(x=>[x]):[r]);more--;}
      const rows=seenRows(tower,off),tall=Math.max(FH*rows.length,tallest),bottom=ROOF+tall;this.tower=tower;
      if(!off.includes('spare'))for(let i=0;i<more;i++){const at=rows.findIndex(r=>r[0]==='office');rows.splice(i%2?at:at+1,0,['spare']);}
      this.H=bottom+4;this.ground=bottom-3;this.rooms=[];this.heads=[];
      const add=(room,x,w,y,h,project)=>this.rooms.push({room,x,w,y,h,f:y+h-3,project,busy:new Set()});let top=ROOF;
      for(const row of rows){const h=row[0]==='office'?tall-(rows.length-1)*FH:FH;row.forEach((room,j)=>add(room,INNER+j*INW/row.length,INW/row.length,top,h));top+=h;}
      wings.forEach(({project,rows,right},i)=>{
        const y=bottom-wings.filter((p,k)=>k>=i&&p.right===right).reduce((n,p)=>n+high(p),0),left=right?WING+CORE:0;
        this.heads.push({project,x:left,y,right,h:HEAD+FH*rows.length,colors:styles[project.style]?.walls||walls[i%walls.length]});
        rows.forEach((row,k)=>{let x=left;const shown=right?[...row].reverse():row,w=shown.length>1?share(...shown):[WING];shown.forEach((room,j)=>{add(room,x,w[j],y+HEAD+k*FH,FH,project);x+=w[j];});});
      });
    }
    // The room for an agent, or the next best one when that room is off.
    roomFor(a){
      const first=place(a),art=['model','art','sound','film'].includes(first)?[a.kind==='read'?'files':'work']:[],tried=[first,...art];
      for(const room of tried)for(const next of instead[room]||[])if(!tried.includes(next))tried.push(next);
      for(const room of [...tried,...shared,'spare','office']){const m=this.find(room,a.floor);if(m)return m;}
    }
    find(room,project){return this.rooms.find(m=>m.room===room&&(!m.project||m.project.id===project));}
    update(floors,agents,you,look={}){
      this.you=you;this.look=look;cast=look.people||{};setDesigns(look.own);const key=JSON.stringify([floors,look]);
      if(key!==this.was){this.was=key;this.floors=floors;this.plan();for(const k of [this.canvas,this.base]){k.width=W*SCALE;k.height=this.H*SCALE;}this.paint();}
      for(const id of this.people.keys())if(!agents.some(a=>a.id===id))this.people.delete(id);
      // People stay with their rooms when the building was rearranged.
      const shape=this.rooms.map(m=>[m.room,m.project?.id,m.x,m.y,m.w,m.h]).join(),fresh=shape!==this.shape;this.shape=shape;
      const used={},spot=new Map(),next=k=>used[k]=(used[k]??-1)+1;
      for(const a of [...agents.filter(a=>!a.parent),...agents.filter(a=>a.parent)]){
        const boss=a.parent&&a.reporting&&spot.get(a.parent),m=boss?boss.m:this.roomFor(a);if(!m)continue;let x;
        if(boss){const n=next('r'+a.parent);x=boss.x+(n%2?-1:1)*(11+Math.floor(n/2)*8);x=Math.max(m.x+5,Math.min(m.x+m.w-5,x));}
        else{const n=next(m.room+(m.project?.id||'')),s=slots[m.room];x=m.x+inset(m)+Math.min(66,m.w-inset(m)-6,s[n%s.length]+Math.floor(n/s.length)*6);}
        const to={m,x,y:m.f};spot.set(a.id,to);let p=this.people.get(a.id);
        if(!p){const b=a.parent&&this.people.get(a.parent);p=still.matches?{x,y:m.f}:b?{x:b.x,y:b.y}:{x:LIFTS[x<W/2?0:1],y:this.ground};this.people.set(a.id,p);}
        if(fresh&&p.to){p.x=x;p.y=to.y;p.path=[];}
        else if(!p.to||p.to.x!==x||p.to.y!==to.y)p.path=this.route(p,to);
        p.a=a;p.to=to;
      }
    }
    // The janitor sweeps through every room and stops while you talk.
    roam(dt){
      let j=this.janitor;const pick=()=>{const list=this.rooms.filter(m=>m!==j?.to?.m),m=list[Math.floor(Math.random()*list.length)];return {m,x:Math.round(m.x+10+Math.random()*(m.w-20)),y:m.f};};
      if(!j){const m=this.find('chat')||this.rooms[0];j=this.janitor={x:m.x+m.w/2,y:m.f,to:{m,x:m.x+m.w/2,y:m.f},path:[],rest:1};}
      if(!this.rooms.includes(j.to.m)){const m=this.find('chat')||this.rooms[0];Object.assign(j,{x:m.x+m.w/2,y:m.f,path:[],to:{m,x:m.x+m.w/2,y:m.f}});} // The building changed.
      if(still.matches||this.held&&!j.ride){j.walk=false;return;}
      if(!j.path.length){j.walk=j.ride=false;j.rest-=dt;if(j.rest<=0){j.to=pick();j.path=this.route(j,j.to);j.rest=2+Math.random()*5;}return;}
      this.move(j,dt*.6);
    }
    // A list of points: along the floor, up or down a lift, along the floor again.
    route(from,to){
      const zone=x=>x<WING?0:x>WING+CORE?2:1,a=zone(from.x),b=zone(to.x),end=[to.x,to.y];
      const cores=this.rooms.filter(m=>!m.project).map(m=>m.f),near=cores.reduce((p,q)=>Math.abs(q-from.y)<Math.abs(p-from.y)?q:p);
      const at=LIFTS.indexOf(from.x); // Standing in a lift, perhaps between floors.
      const first=at>=0?at:a===0?0:a===2?1:b===0?0:b===2?1:from.x<W/2?0:1,last=b===0?0:b===2?1:first;
      if(from.y===to.y&&(a===b||at===last))return [end];
      const path=[[LIFTS[first],from.y]];
      if(first!==last)path.push([LIFTS[first],near],[LIFTS[last],near]);
      return [...path,[LIFTS[last],to.y],end];
    }
    paint(){
      const c=this.base.getContext('2d'),r=(x,y,w,h,f)=>{c.fillStyle=f;c.fillRect(x,y,w,h);};c.setTransform(SCALE,0,0,SCALE,0,0);
      const mood=skies[this.look.sky]?this.look.sky:'night',sky=skies[mood];r(0,0,W,this.H,sky.bg);
      sky.bands?.forEach((f,i,all)=>r(0,Math.floor(this.H*i/all.length),W,Math.ceil(this.H/all.length),f));
      if(mood==='night'||mood==='snow'||sky.stars){for(let i=0;i<(mood==='snow'?170:90);i++){let k=Math.imul(i+1,2654435761)>>>0;k=Math.imul(k^k>>>15,2246822519)>>>0;const m=Math.imul(k^k>>>13,3266489917)>>>0,d=mood==='snow'&&i%3===0?2:1;r(k%W,m%Math.max(20,this.H-10),d,d,i%4?mood==='snow'?'#c9d8ee':'#8d97b8':'#fff');}
        const disc=(x,y,c)=>[[3,4],[1,8],[1,8],[0,10],[0,10],[0,10],[0,10],[1,8],[1,8],[3,4]].forEach(([a,n],q)=>r(x+a,y+q,n,1,c));disc(W-32,5,'#f4ecc8');disc(W-28,3,sky.bg);}
      else{r(W-34,4,13,13,mood==='day'?'#ffe58a':'#ffd08a');for(const [x,y,w] of [[18,7,26],[92,4,20],[W-90,13,30],[W-60,this.H*.35,24],[W-118,this.H*.22,22]]){r(x,y,w,4,mood==='day'?'#eef7fc':'#e9a07a');r(x+5,y-2,w-11,2,mood==='day'?'#ffffff':'#f0b890');}}
      const roof=(x,w,y)=>{r(x-1,y-4,w+2,4,'#4a5160');if(mood==='snow'){r(x-1,y-6,w+2,3,'#eef4fb');for(let i=3;i<w;i+=9)r(x+i,y-3,4,1+i%2,'#eef4fb');}};
      r(WING,ROOF,CORE,this.H-ROOF,'#23272e');roof(WING,CORE,ROOF);r(WING+20,ROOF-18,1,14,'#6f7b88');r(WING+18,ROOF-18,5,1,'#6f7b88');r(WING+20,ROOF-20,1,2,'#f0806c');r(WING+110,ROOF-12,26,8,'#3a414e');r(WING+114,ROOF-9,18,1,'#20242c');
      for(const h of this.heads){if(!this.heads.some(o=>o.right===h.right&&o.y<h.y))roof(h.x,WING,h.y);r(h.x,h.y,WING,HEAD,h.colors[1]);}
      for(const x of [WING,WING+CORE-SHAFT]){r(x,ROOF,SHAFT,this.H-ROOF,'#1c2027');r(x+3,ROOF,1,this.H-ROOF,'#3a434f');r(x+SHAFT-4,ROOF,1,this.H-ROOF,'#3a434f');}
      for(const m of this.rooms){
        const style=styles[m.project?m.project.style:m.room==='office'?this.look.office:''];
        const [wall,trim,floor]=style?.walls||(m.project?walls[this.floors.indexOf(m.project)%walls.length]:m.room==='office'?['#4a3b33','#7a5c40','#6b4a30']:['#3b4048','#535a66','#5a5148']);
        r(m.x,m.y,m.w,m.h,wall);style?.wall?.(r,m.x,m.y+BAND+2,m.w,m.f-4-(m.y+BAND+2));r(m.x,m.y,m.w,BAND,'#14171b');r(m.x,m.y+BAND,m.w,2,trim);r(m.x,m.f-4,m.w,4,trim);r(m.x,m.f,m.w,3,floor);r(m.x,m.f+2,m.w,1,'#00000040');
        if(inset(m))back.spare(r,m.x,m.f);
        back[m.room](r,m.x+inset(m),m.f,m.project?.queued||0,m.h,m.w);
        if(m.x>0)r(m.x-1,m.y+BAND,2,m.h-BAND-24,'#14171b');
        for(const s of [WING,WING+CORE-SHAFT])if(m.x+m.w===s||m.x===s+SHAFT)r(s,m.f,SHAFT,1,'#59626f'); // Landing.
      }
      r(0,this.H-4,W,4,'#2b2f36');
    }
    move(p,dt){
      p.walk=p.ride=false;if(still.matches){p.x=p.to.x;p.y=p.to.y;p.path=[];return;}
      let d=SPEED*dt;
      while(p.path.length&&d>0){
        const [x,y]=p.path[0],dx=x-p.x,dy=y-p.y,left=Math.abs(dx)+Math.abs(dy);
        if(left)p[dx?'walk':'ride']=true;
        if(left<=d){p.x=x;p.y=y;p.path.shift();d-=left;}
        else{if(dx)p.x+=Math.sign(dx)*d;else p.y+=Math.sign(dy)*d;d=0;}
      }
      if(p.ride)p.walk=false;
    }
    draw(t,dt,selected){
      if(!this.rooms.length)return;
      const c=this.c,r=(x,y,w,h,f)=>{c.fillStyle=f;c.fillRect(x,y,w,h);};c.setTransform(1,0,0,1,0,0);c.drawImage(this.base,0,0);c.setTransform(SCALE,0,0,SCALE,0,0);
      const all=[...this.people.values()];for(const p of all)this.move(p,dt);this.roam(dt);const jan=this.janitor;
      for(const x of LIFTS){const y=[...all,jan].find(p=>p.ride&&p.x===x)?.y??this.find('office').f;r(x-7,y-25,14,25,'#59626f');r(x-5,y-23,10,21,'#d9c79a');}
      const behind=p=>!p.walk&&!p.ride&&['work','meeting','studio'].includes(p.to.m.room)&&!p.a.parent;
      for(const m of this.rooms){m.busy.clear();m.you=this.you;m.desk=this.desk;}
      for(const p of all)if(behind(p)){if(p.a.status==='running')p.to.m.busy.add(p.x);this.person(p,t,selected);}
      for(const m of this.rooms)front[m.room]?.(r,m.x+inset(m),m.f,still.matches?0:t,m);
      if(selected==='janitor')r(Math.round(jan.x)-7,Math.round(jan.y),14,2,'#ffd76b');standing(c,jan.x,jan.y,'janitor',still.matches?1:t,{walk:jan.walk,work:!jan.walk&&!jan.ride,broom:true});
      for(const p of all)if(!behind(p))this.person(p,t,selected);
    }
    person(p,t,selected){
      const c=this.c,a=p.a,small=!!a.parent,room=p.to.m.room,moving=p.walk||p.ride,out=a.status==='out',needs=a.status==='waiting'||a.status==='failed';
      const seat=!moving&&(room==='office'||room==='lounge'&&p.x-p.to.m.x-inset(p.to.m)<36)&&!small?3:0,x=Math.round(p.x),y=Math.round(p.y)-seat,h=small?10:17,r=(dx,dy,w,k,f)=>{c.fillStyle=f;c.fillRect(x+dx,y+dy,w,k);};
      if(selected===a.id)r(-7,seat,14,2,'#ffd76b');
      const act=moving||still.matches||out?'':needs?(Math.floor(t/2+x)%3?'nod':'wave'):a.status==='running'&&(room==='work'&&a.kind!=='think'||room==='model')?'type':'nod';
      sprite(c,x,y,a.provider,still.matches?1:t+x,{walk:p.walk,act,small,off:out});
      const bubble=(w,k)=>{r(4,-h-k-1,w,k,'#fff');r(4,-h-1,2,2,'#fff');};
      if(out){bubble(15,9);r(6,-h-8,10,5,'#d8432b');r(16,-h-7,1,3,'#d8432b');r(7,-h-7,8,3,'#fff');if(Math.floor(t*1.5)%2)r(7,-h-7,2,3,'#d8432b');return;} // An empty battery.
      if(moving)return;
      if(a.reporting){bubble(9,6);r(6,-h-5,5,1,'#5b6470');r(6,-h-3,3,1,'#5b6470');}
      else if(needs){const f=a.status==='failed'?'#d8432b':'#d97a1c';bubble(6,9);r(6,-h-9,2,4,f);r(6,-h-4,2,1,f);}
      else if(a.status==='done'){if(Math.floor(t)%3){r(5,-h-5,4,1,'#fff');r(7,-h-4,1,1,'#fff');r(5,-h-3,4,1,'#fff');}}
      else if(a.kind==='think'){bubble(11,5);for(let i=0;i<3;i++)r(6+i*3,-h-4,2,2,Math.floor(t*3)%3===i?'#20242c':'#b8c0c9');}
      else if(a.kind==='talk'||a.kind==='studio'){if(Math.floor(t+x)%2){bubble(10,6);r(6,-h-5,6,1,'#3657b8');r(6,-h-3,4,1,'#3657b8');}}
      else if(room==='files'||room==='vault'){const k=small?.6:1;r(-4*k,-7*k,8*k,5*k,'#f4efe0');r(0,-7*k,1,5*k,'#b9ac8c');}
    }
    at(id){
      if(id==='janitor'){const j=this.janitor;return j&&{left:j.x/W*100,top:(j.y-26)/this.H*100};}
      if(id==='secretary'){const m=this.find('office');return m&&{left:(m.x+61)/W*100,top:(m.f-29)/this.H*100};}
      const p=this.people.get(id);return p&&{left:p.x/W*100,top:(p.y-(p.a.parent?12:p.a.status==='out'?31:22))/this.H*100};}
    // Every room and wing as a box, to pick up and move.
    boxes(){
      const at=(key,x,y,w,h,more)=>({key,left:x/W*100,top:y/this.H*100,width:w/W*100,height:h/this.H*100,...more});
      return [...this.heads.map(h=>at('wing '+h.project.id,h.x,h.y,WING,HEAD,{project:h.project.id,right:h.right})),
        ...this.rooms.filter(m=>m.room!=='spare').map(m=>at(m.room+' '+(m.project?.id||''),m.x,m.y,m.w,m.h,{room:m.room,project:m.project?.id,right:!!m.project&&m.x>W/2}))];
    }
    signs(){
      const at=(key,text,x,y,w,h,head=false)=>({key,text,left:(x+3)/W*100,top:y/this.H*100,width:(w-5)/W*100,height:h/this.H*100,head}),out=[];
      for(const h of this.heads)out.push(at('h'+h.project.id,h.project.name,h.x,h.y,WING,HEAD,true));
      for(const m of this.rooms)if(m.room==='office')out.push(at('wait',labelOf('wait',this.look),m.x,m.y,74,BAND,true),at('you',cast.manager?.name?cast.manager.name:'Your office',m.x+80,m.y,52,BAND,true));else out.push({...at(m.room+(m.project?.id||(m.room==='spare'?m.y:'')),labelOf(m.room,this.look,m.project),m.x,m.y,m.w,BAND),room:m.room,project:m.project?.id,deep:m.h/this.H*100});
      // Things inside a room that open a part of its page.
      const m=this.find('research'),spots=m?SCREENS.map(([id,x])=>({...at('screen '+id,'',m.x+inset(m)+x-3,m.f-41,23,17),part:id})):[];
      return {ratio:W/this.H,signs:out,spots};
    }
  }
  function portrait(canvas,provider,{small=false,off=false}={}){canvas.width=64;canvas.height=80;const c=canvas.getContext('2d');c.scale(4,4);sprite(c,8,19,provider,1,{small,off});}
  function personPortrait(canvas,id){canvas.width=64;canvas.height=84;const c=canvas.getContext('2d');c.scale(2.4,2.4);standing(c,13,34,id,1,{broom:id==='janitor'});}
  // Draws one part choice for the Set up page.
  function sample(canvas,id,change){canvas.width=60;canvas.height=64;const c=canvas.getContext('2d');c.scale(2.4,2.4);figure((x,y,w,h,f)=>{c.fillStyle=f;c.fillRect(12.5+x,26+y,w,h);},{...personOf(id),...change});}
  // Shows a design in a small building before it is kept.
  function designPreview(k){
    const id='my-preview',full=document.createElement('canvas'),b=new Building(full),style=k.do==='add_style',was=cast,own=setDesigns.own||{};b.update([{id:1,name:'',queued:3,style:style?id:'classic'}],[],true,{people:was,sky:style?'night':id,own:{styles:style?[{id,...k.design}]:[],skies:style?[]:[{id,...k.design}]}});b.draw(1,0,'');
    const out=document.createElement('canvas'),[x,y,w,h]=style?[0,b.heads[0].y+HEAD,132,FH*2]:[0,0,W,b.H];out.width=w*3;out.height=h*3;out.className='c-design';out.getContext('2d').drawImage(full,x*SCALE,y*SCALE,w*SCALE,h*SCALE,0,0,out.width,out.height);out.setAttribute('role','img');out.setAttribute('aria-label','Preview of '+k.design.name);setDesigns(own);return out;
  }
  function robotSample(canvas,id,own){const was=cast;cast={...was,agents:{...was.agents,[id]:own}};portrait(canvas,id);cast=was;}
  return {Building,labelOf,rowsOf,moveRoom,towerRooms:towerBase.flat(),wingRooms,setDesigns,designPreview,portrait,personPortrait,sample,robotSample,parts,agentHats,personOf,robotOf,setCast:v=>cast=v||{},get styles(){return Object.entries(styles).map(([id,s])=>({id,name:s.name}));},get skies(){return Object.entries(skies).map(([id,s])=>({id,name:s.name}));},color:p=>robotOf(p)[0]};
})();
