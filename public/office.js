// The pixel-art building. Knows nothing about where the data comes from.
// floors: [{id, name, queued}]
// agent: {id, provider, status:'running'|'waiting'|'done'|'failed', kind, floor, parent?, reporting?}
// kind: read | run | write | think | talk | pr | vault | model | studio
const Office=(()=>{
  const W=320,FH=58,BAND=11,ROOF=26,LIFT=22,SCALE=5,SPEED=46;
  const looks={claude:['#e08a5b','#a9552f','spark'],codex:['#d9e2e8','#5d7a8c','visor'],gemini:['#6ea2ff','#3657b8','bow'],copilot:['#b48cf2','#6b45b0','goggles'],ollama:['#f2ead8','#a08a68','ears'],cursor:['#8d97a3','#4a525c','cap'],grok:['#e2607e','#8f2f49','horns']};
  const walls=[['#39405f','#4d5680','#7a5a3e'],['#2f5550','#3f716a','#6a5a72'],['#5b3b4c','#7a5067','#50636f'],['#4e4a33','#6b6646','#6e5050'],['#3a3560','#554e85','#5d6b48']];
  const own={files:[22,62],work:[84,96],meeting:[180,76],lounge:[256,64]};
  const common={vault:[22,70],studio:[92,88],model:[180,66],pr:[246,74]};
  const names={files:'Files',work:'Work',meeting:'Meeting',lounge:'Break',vault:'Shared vault',studio:'Studio meeting',model:'3D workshop',pr:'PR dock'};
  const slots={files:[14,28,42,52],work:[19,49,79,34,64],meeting:[12,64,26,50],lounge:[14,28,46,56],vault:[16,32,48,60],studio:[12,76,28,60,44],model:[14,30,50],pr:[14,28,42]};
  const place=a=>a.status==='waiting'||a.status==='failed'?'meeting':a.status==='done'?'lounge':({read:'files',talk:'meeting',pr:'pr',vault:'vault',model:'model',studio:'studio'})[a.kind]||'work';
  const still=matchMedia('(prefers-reduced-motion: reduce)');
  function sprite(c,x,y,provider,t,{walk=false,act='',small=false}={}){
    const [main,dark,hat]=looks[provider]||looks.cursor;c.save();c.translate(Math.round(x),Math.round(y));if(small)c.scale(.6,.6);
    const r=(dx,dy,w,h,f)=>{c.fillStyle=f;c.fillRect(dx-6,dy-16,w,h);};
    const step=walk?Math.floor(t*8)%2:0,bob=!walk&&act?Math.floor(t*3)%2:0;
    r(3,13-step,2,3,'#20242c');r(7,12+step,2,3,'#20242c');r(2,8,8,5,dark);r(4,8,4,1,main);
    const arm=act==='type'?Math.floor(t*9)%2:0;
    if(act==='wave'){r(0,4+bob,2,5,dark);r(10,8,2,4,dark);}else{r(0,8+arm,2,4,dark);r(10,9-arm,2,4,dark);}
    r(1,1+bob,10,7,main);r(1,7+bob,10,1,dark);
    const lid=t%4<.15?1:2;r(3,4+bob,2,lid,'#15181d');r(7,4+bob,2,lid,'#15181d');
    if(hat==='spark'){r(5,-2+bob,2,3,main);r(3,0+bob,6,1,main);}
    if(hat==='visor'){r(1,3+bob,10,3,'#1e3440');r(3,4+bob,2,1,'#6ff0d0');r(7,4+bob,2,1,'#6ff0d0');}
    if(hat==='bow'){r(3,-1+bob,2,2,'#ffd76b');r(7,-1+bob,2,2,'#ffd76b');r(5,0+bob,2,1,'#d99b2b');}
    if(hat==='goggles'){r(2,3+bob,4,4,'#2a1c44');r(6,3+bob,4,4,'#2a1c44');r(3,4+bob,2,2,'#c8f3ff');r(7,4+bob,2,2,'#c8f3ff');}
    if(hat==='ears'){r(1,-3+bob,2,4,main);r(9,-3+bob,2,4,main);}
    if(hat==='cap'){r(1,0+bob,10,2,dark);r(9,2+bob,4,1,dark);}
    if(hat==='horns'){r(1,-1+bob,1,2,dark);r(10,-1+bob,1,2,dark);}
    c.restore();
  }
  // Furniture. o is the room's left edge, f the floor line.
  const books=(r,x,y,w,rows)=>{r(x,y,w,rows*11+2,'#4a3222');for(let s=0;s<rows;s++){r(x+2,y+2+s*11,w-4,9,'#2d1e15');let b=x+3;for(let i=0;b<x+w-5;i++){const k=2+(i*7+s*5)%3,h=5+(i*3+s)%3;r(b,y+11+s*11-h,k,h,['#c8553d','#e9a35c','#5b8e7d','#7f9ccb','#d9cfa8'][(i+s*2)%5]);b+=k+((i+s)%5===4?3:0);}}};
  const back={
    files(r,o,f){books(r,o+4,f-36,26,3);for(let i=0;i<2;i++){r(o+34+i*12,f-28,11,28,'#6f7b88');for(let k=0;k<3;k++){r(o+35+i*12,f-26+k*9,9,7,'#8a97a5');r(o+38+i*12,f-23+k*9,3,1,'#3a434f');}}},
    work(r,o,f){r(o+8,f-40,20,14,'#20242c');r(o+10,f-38,16,10,'#1b2a4a');r(o+13,f-36,1,1,'#fff');r(o+21,f-32,1,1,'#ffe9a8');r(o+68,f-40,20,14,'#20242c');r(o+70,f-38,16,10,'#1b2a4a');r(o+74,f-31,1,1,'#fff');},
    meeting(r,o,f,q){r(o+17,f-42,42,21,'#20242c');r(o+19,f-40,38,17,'#e9ecef');for(let i=0;i<Math.min(q,8);i++){const x=o+21+i%4*9,y=f-39+Math.floor(i/4)*8;r(x,y,7,6,['#ffd76b','#ff9f80','#8fd3ff','#a8e6a1'][i%4]);r(x+1,y+2,5,1,'#00000050');}},
    lounge(r,o,f){r(o+5,f-14,30,8,'#7c3f46');r(o+5,f-7,30,5,'#9a525a');r(o+3,f-10,4,10,'#6b343b');r(o+33,f-10,4,10,'#6b343b');r(o+46,f-32,13,32,'#2b2f63');r(o+48,f-29,9,8,'#0f1230');r(o+48,f-18,9,3,'#e9a35c');r(o+10,f-36,18,12,'#20242c');r(o+12,f-34,14,8,'#d98a5b');r(o+12,f-29,14,3,'#5b8e7d');},
    vault(r,o,f){books(r,o+4,f-38,30,3);books(r,o+37,f-38,30,3);},
    studio(r,o,f){r(o+22,f-43,44,24,'#20242c');r(o+24,f-41,40,20,'#16243a');for(const [x,y] of [[30,-36],[42,-27],[54,-35],[46,-37]])r(o+x,f+y,4,4,'#69c7a0');r(o+33,f-33,10,1,'#4d7fa0');r(o+46,f-32,8,1,'#4d7fa0');},
    model(r,o,f){r(o+34,f-30,24,30,'#2c333d');r(o+36,f-28,20,18,'#11151a');r(o+36,f-10,20,2,'#8a97a5');r(o+4,f-36,22,2,'#6f7b88');r(o+6,f-42,5,6,'#e2607e');r(o+13,f-41,4,5,'#69c7a0');r(o+19,f-43,5,7,'#6ea2ff');},
    pr(r,o,f){r(o+50,f-38,20,38,'#20242c');r(o+52,f-36,16,36,'#27466b');for(let i=0;i<5;i++)r(o+52,f-30+i*7,16,1,'#1b3352');r(o+59,f-31,2,14,'#8ff0d2');r(o+58,f-29,4,2,'#8ff0d2');r(o+56,f-27,8,2,'#8ff0d2');r(o+4,f-7,46,3,'#3a434f');for(let i=0;i<6;i++)r(o+6+i*8,f-4,3,4,'#20242c');}
  };
  const front={
    work(r,o,f,t,busy){[8,38,68].forEach((x,i)=>{r(o+x,f-10,22,3,'#c08a5a');r(o+x+1,f-7,2,7,'#5b3e28');r(o+x+19,f-7,2,7,'#5b3e28');r(o+x+12,f-17,9,7,'#20242c');r(o+x+13,f-16,7,4,busy[i]?(Math.floor(t*4+i)%2?'#8ff0d2':'#6fd8ba'):'#37404c');});},
    meeting(r,o,f){r(o+22,f-8,32,3,'#b98a5e');r(o+36,f-5,4,5,'#6b4a30');},
    studio(r,o,f){r(o+22,f-8,46,3,'#b98a5e');r(o+28,f-5,3,5,'#6b4a30');r(o+59,f-5,3,5,'#6b4a30');},
    model(r,o,f,t){const w=[8,6,3,6][Math.floor(t*4)%4];r(o+46-w/2,f-20,w,8,'#e9a35c');r(o+46-w/2,f-20,Math.max(1,w/3),8,'#ffd0a0');r(o+37+Math.floor(t*6)%16,f-27,3,3,'#e9ecef');},
    pr(r,o,f,t){for(let i=0;i<2;i++){const x=(t*7+i*23)%46;r(o+4+x,f-13,6,6,'#c99a63');r(o+6+x,f-13,2,6,'#8f6a3e');}}
  };
  class Building{
    constructor(canvas){this.canvas=canvas;this.c=canvas.getContext('2d');this.base=document.createElement('canvas');this.people=new Map();this.floors=[];}
    line(i){return ROOF+(i+1)*FH-3;}
    update(floors,agents){
      const changed=JSON.stringify(floors)!==JSON.stringify(this.floors);this.floors=floors;
      if(changed){this.H=ROOF+(floors.length+1)*FH+4;for(const k of [this.canvas,this.base]){k.width=W*SCALE;k.height=this.H*SCALE;}this.paint();}
      for(const id of this.people.keys())if(!agents.some(a=>a.id===id))this.people.delete(id);
      const used={},spot=new Map();
      for(const a of [...agents.filter(a=>!a.parent),...agents.filter(a=>a.parent)]){
        const home=Math.max(0,floors.findIndex(f=>f.id===a.floor)),boss=a.parent&&a.reporting&&spot.get(a.parent);let to;
        if(boss){const n=used['r'+a.parent]=(used['r'+a.parent]??-1)+1;to={floor:boss.floor,x:boss.x+(n%2?-1:1)*(11+Math.floor(n/2)*8),room:boss.room};}
        else{const room=place(a),floor=common[room]?floors.length:home,[left,width]=(common[room]||own[room]),key=floor+room,n=used[key]=(used[key]??-1)+1,s=slots[room];to={floor,room,x:left+Math.min(width-6,s[n%s.length]+Math.floor(n/s.length)*6)};}
        spot.set(a.id,to);let p=this.people.get(a.id);
        if(!p){const b=a.parent&&this.people.get(a.parent);p=still.matches?{x:to.x,y:this.line(to.floor)}:b?{x:b.x,y:b.y}:{x:LIFT/2,y:this.line(floors.length)};this.people.set(a.id,p);}
        p.a=a;p.to=to;
      }
    }
    paint(){
      const c=this.base.getContext('2d'),r=(x,y,w,h,f)=>{c.fillStyle=f;c.fillRect(x,y,w,h);};c.setTransform(SCALE,0,0,SCALE,0,0);
      r(0,0,W,this.H,'#0c1020');for(let i=0;i<34;i++)r((i*83)%W,(i*37)%20,1,1,i%4?'#8d97b8':'#fff');r(270,4,9,9,'#f4ecc8');r(273,3,7,7,'#0c1020');
      r(0,ROOF-4,W,4,'#4a5160');r(14,8,1,14,'#6f7b88');r(12,8,5,1,'#6f7b88');r(14,6,1,2,'#f0806c');r(40,14,26,8,'#3a414e');r(44,16,18,1,'#20242c');r(44,19,18,1,'#20242c');
      for(let i=0;i<=this.floors.length;i++){
        const top=ROOF+i*FH,f=this.line(i),shared=i===this.floors.length,[wall,trim,floor]=shared?['#3b4048','#535a66','#5a5148']:walls[i%walls.length];
        r(0,top,W,FH,wall);r(0,top,W,BAND,'#14171b');r(0,f,W,3,floor);r(0,f+2,W,1,'#00000040');
        r(0,top+BAND,LIFT,FH-BAND,'#1c2027');r(3,top+BAND,1,FH-BAND,'#3a434f');r(LIFT-5,top+BAND,1,FH-BAND,'#3a434f');
        for(const [room,[left,width]] of Object.entries(shared?common:own)){
          r(left,top+BAND,width,2,trim);r(left,f-4,width,4,trim);back[room](r,left,f,this.floors[i]?.queued||0);
          if(left>LIFT){r(left-1,top+BAND,2,FH-BAND-22,'#14171b');}else r(left-1,top+BAND,2,FH-BAND-22,'#535a66');
        }
      }
      r(0,this.H-4,W,4,'#2b2f36');
    }
    move(p,dt){
      const ty=this.line(p.to.floor);if(still.matches){p.x=p.to.x;p.y=ty;}
      const d=SPEED*dt,go=(v,to)=>Math.abs(to-v)<=d?to:v+Math.sign(to-v)*d;
      p.ride=p.y!==ty&&p.x===LIFT/2;p.walk=!p.ride&&(p.x!==p.to.x||p.y!==ty);
      if(p.y!==ty){if(p.x!==LIFT/2)p.x=go(p.x,LIFT/2);else p.y=go(p.y,ty);}else p.x=go(p.x,p.to.x);
    }
    draw(t,dt,selected){
      if(!this.floors.length)return;
      const c=this.c,r=(x,y,w,h,f)=>{c.fillStyle=f;c.fillRect(x,y,w,h);};c.setTransform(1,0,0,1,0,0);c.drawImage(this.base,0,0);c.setTransform(SCALE,0,0,SCALE,0,0);
      const all=[...this.people.values()];for(const p of all)this.move(p,dt);
      const car=all.find(p=>p.ride)?.y??this.line(this.floors.length);r(3,car-24,LIFT-7,24,'#59626f');r(5,car-22,LIFT-11,20,'#d9c79a');
      const behind=p=>!p.walk&&!p.ride&&['work','meeting','studio'].includes(p.to.room)&&!p.a.parent;
      for(const p of all)if(behind(p))this.person(p,t,selected);
      for(let i=0;i<=this.floors.length;i++)for(const [room,[left]] of Object.entries(i===this.floors.length?common:own))
        front[room]?.(r,left,this.line(i),still.matches?0:t,room==='work'?[19,49,79].map(x=>all.some(p=>behind(p)&&p.to.floor===i&&p.x===left+x)):null);
      for(const p of all)if(!behind(p))this.person(p,t,selected);
    }
    person(p,t,selected){
      const c=this.c,a=p.a,small=!!a.parent,h=small?10:17,x=Math.round(p.x),y=Math.round(p.y),r=(dx,dy,w,k,f)=>{c.fillStyle=f;c.fillRect(x+dx,y+dy,w,k);},room=p.to.room,moving=p.walk||p.ride;
      if(selected===a.id)r(-7,0,14,2,'#ffd76b');
      const act=moving||still.matches?'':a.status==='waiting'||a.status==='failed'?'wave':room==='work'&&a.kind!=='think'||room==='model'?'type':'nod';
      sprite(c,x,y,a.provider,still.matches?1:t+x,{walk:p.walk,act,small});if(moving)return;
      const bubble=(w,k)=>{r(4,-h-k-1,w,k,'#fff');r(4,-h-1,2,2,'#fff');};
      if(a.reporting){bubble(9,6);r(6,-h-5,5,1,'#5b6470');r(6,-h-3,3,1,'#5b6470');}
      else if(a.status==='waiting'||a.status==='failed'){const f=a.status==='failed'?'#d8432b':'#d97a1c';bubble(6,9);r(6,-h-9,2,4,f);r(6,-h-4,2,1,f);}
      else if(a.status==='done'){if(Math.floor(t)%3){r(5,-h-5,4,1,'#fff');r(7,-h-4,1,1,'#fff');r(5,-h-3,4,1,'#fff');}}
      else if(a.kind==='think'){bubble(11,5);for(let i=0;i<3;i++)r(6+i*3,-h-4,2,2,Math.floor(t*3)%3===i?'#20242c':'#b8c0c9');}
      else if(a.kind==='talk'||a.kind==='studio'){if(Math.floor(t+x)%2){bubble(10,6);r(6,-h-5,6,1,'#3657b8');r(6,-h-3,4,1,'#3657b8');}}
      else if(room==='files'||room==='vault'){const k=small?.6:1;r(-4*k,-7*k,8*k,5*k,'#f4efe0');r(0,-7*k,1,5*k,'#b9ac8c');}
    }
    at(id){const p=this.people.get(id);return p&&{left:p.x/W*100,top:(p.y-(p.a.parent?12:20))/this.H*100};}
    signs(){
      const out=[];for(let i=0;i<=this.floors.length;i++){const top=(ROOF+i*FH)/this.H*100,shared=i===this.floors.length;
        for(const [room,[left]] of Object.entries(shared?common:own))out.push({key:i+room,text:names[room],left:(left+2)/W*100,top,floor:shared?null:this.floors[i]});}
      return {signs:out,height:BAND/this.H*100,ratio:W/this.H};
    }
    where(a){return names[place(a)];}
  }
  function portrait(canvas,provider,small){canvas.width=64;canvas.height=80;const c=canvas.getContext('2d');c.scale(4,4);sprite(c,8,19,provider,1,{small});}
  return {Building,portrait,color:p=>(looks[p]||looks.cursor)[0]};
})();
