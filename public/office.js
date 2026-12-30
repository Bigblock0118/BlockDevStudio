// Pixel-art rooms. Knows nothing about where the data comes from.
// agent: {id, name, provider, status:'running'|'waiting'|'done'|'failed', kind:'read'|'run'|'write'|'think'}
const Office=(()=>{
  const W=192,H=112,SCALE=4,AISLE=82,SPEED=34;
  const looks={claude:['#e08a5b','#a9552f','spark'],codex:['#d9e2e8','#5d7a8c','visor'],gemini:['#6ea2ff','#3657b8','bow'],copilot:['#b48cf2','#6b45b0','goggles'],ollama:['#f2ead8','#a08a68','ears'],cursor:['#8d97a3','#4a525c','cap'],grok:['#e2607e','#8f2f49','horns']};
  const rooms=[['#39405f','#4d5680','#8a6748','#7d5c40'],['#2f5550','#3f716a','#6f6a86','#645f7a'],['#5b3b4c','#7a5067','#5f7380','#566974'],['#4e4a33','#6b6646','#7a5a5a','#6e5050']];
  const slots={read:[[14,56],[28,56],[42,58]],desk:[[60,66],[96,66],[132,66]],run:[[156,58],[171,58],[184,60]],wait:[[96,104],[116,104],[76,104]],rest:[[15,97],[29,97],[43,97]]};
  const zone=a=>a.status==='waiting'||a.status==='failed'?'wait':a.status==='done'?'rest':a.kind==='read'?'read':a.kind==='run'?'run':'desk';
  const still=matchMedia('(prefers-reduced-motion: reduce)');
  function sprite(c,x,y,provider,t,{walk=false,act=''}={}){
    const [main,dark,hat]=looks[provider]||looks.cursor,r=(dx,dy,w,h,f)=>{c.fillStyle=f;c.fillRect(Math.round(x)-6+dx,Math.round(y)-16+dy,w,h);};
    const step=walk?Math.floor(t*8)%2:0,bob=!walk&&act?Math.floor(t*3)%2:0;
    r(1,15,10,2,'#00000040');
    r(3,13-step,2,3,'#20242c');r(7,12+step,2,3,'#20242c');
    r(2,8,8,5,dark);r(4,8,4,1,main);
    const arm=act==='type'?Math.floor(t*9)%2:0;
    if(act==='wave'){r(0,4+bob,2,5,dark);r(10,8,2,4,dark);}else{r(0,8+arm,2,4,dark);r(10,9-arm,2,4,dark);}
    r(1,1+bob,10,7,main);r(1,7+bob,10,1,dark);
    const blink=t%4<.15;r(3,4+bob,2,blink?1:2,'#15181d');r(7,4+bob,2,blink?1:2,'#15181d');
    if(hat==='spark'){r(5,-2+bob,2,3,main);r(3,0+bob,6,1,main);}
    if(hat==='visor'){r(1,3+bob,10,3,'#1e3440');r(3,4+bob,2,1,'#6ff0d0');r(7,4+bob,2,1,'#6ff0d0');}
    if(hat==='bow'){r(3,-1+bob,2,2,'#ffd76b');r(7,-1+bob,2,2,'#ffd76b');r(5,0+bob,2,1,'#d99b2b');}
    if(hat==='goggles'){r(2,3+bob,4,4,'#2a1c44');r(6,3+bob,4,4,'#2a1c44');r(3,4+bob,2,2,'#c8f3ff');r(7,4+bob,2,2,'#c8f3ff');}
    if(hat==='ears'){r(1,-3+bob,2,4,main);r(9,-3+bob,2,4,main);}
    if(hat==='cap'){r(1,0+bob,10,2,dark);r(9,2+bob,4,1,dark);}
    if(hat==='horns'){r(1,-1+bob,1,2,dark);r(10,-1+bob,1,2,dark);}
  }
  class Room{
    constructor(canvas,index){this.canvas=canvas;canvas.width=W*SCALE;canvas.height=H*SCALE;this.c=canvas.getContext('2d');this.colors=rooms[index%rooms.length];this.people=new Map();this.queued=0;}
    update(agents,queued){
      this.queued=queued;const used={};
      for(const id of this.people.keys())if(!agents.some(a=>a.id===id))this.people.delete(id);
      for(const a of agents){
        const z=zone(a),n=used[z]=(used[z]??-1)+1,base=slots[z][n%3],over=Math.floor(n/3)*5,to=[base[0]+over,base[1]+over/2];
        let p=this.people.get(a.id);if(!p){p={x:still.matches?to[0]:100,y:still.matches?to[1]:H+8};this.people.set(a.id,p);}
        p.a=a;p.zone=z;p.to=to;
      }
    }
    move(p,dt){
      const [tx,ty]=p.to;if(still.matches){p.x=tx;p.y=ty;}
      const d=SPEED*dt,go=(v,to)=>Math.abs(to-v)<=d?to:v+Math.sign(to-v)*d;
      p.walk=p.x!==tx||p.y!==ty;if(!p.walk)return;
      if(p.x!==tx){if(p.y!==AISLE)p.y=go(p.y,AISLE);else p.x=go(p.x,tx);}else p.y=go(p.y,ty);
    }
    draw(t,dt,selected){
      const c=this.c,[wall,trim,floor,floor2]=this.colors,r=(x,y,w,h,f)=>{c.fillStyle=f;c.fillRect(x,y,w,h);};
      c.setTransform(SCALE,0,0,SCALE,0,0);
      r(0,0,W,H,floor);for(let y=36;y<H;y+=8){r(0,y,W,1,floor2);for(let x=(y/8%2)*16;x<W;x+=32)r(x,y,1,8,floor2);}
      r(0,0,W,36,wall);r(0,0,W,3,trim);r(0,33,W,3,trim);r(0,36,W,2,'#00000030');
      for(const x of [50,122]){r(x,7,22,18,'#20242c');r(x+2,9,18,14,'#1b2a4a');r(x+4,11,1,1,'#fff');r(x+13,13,1,1,'#fff');r(x+9,18,1,1,'#ffe9a8');r(x+10,9,1,14,'#20242c');}
      r(77,5,38,24,'#20242c');r(79,7,34,20,'#e9ecef');
      const notes=['#ffd76b','#ff9f80','#8fd3ff','#a8e6a1'];for(let i=0;i<Math.min(this.queued,8);i++){const x=81+i%4*8,y=9+Math.floor(i/4)*9;r(x,y,6,7,notes[i%4]);r(x+1,y+2,4,1,'#00000050');r(x+1,y+4,3,1,'#00000050');}
      r(4,8,42,38,'#4a3222');for(let s=0;s<3;s++){r(6,10+s*12,38,10,'#2d1e15');let x=7;for(let i=0;x<41;i++){const w=2+(i*7+s*5)%3,h=6+(i*3+s)%3;r(x,20+s*12-h,w,h,['#c8553d','#e9a35c','#5b8e7d','#7f9ccb','#d9cfa8'][(i+s*2)%5]);x+=w+((i+s)%5===4?3:0);}}
      r(148,8,40,38,'#1c2027');for(let k=0;k<3;k++){r(150,11+k*12,36,9,'#2c333d');for(let i=0;i<8;i++)r(153+i*4,14+k*12,2,2,Math.sin(t*(3+i)+k*2+i)>.1?(i%3?'#69c7a0':'#e9a35c'):'#3a434f');}
      r(56,84,80,24,'#00000022');r(58,86,76,20,trim);r(61,89,70,14,wall);
      r(4,82,48,10,'#7c3f46');r(4,92,48,9,'#9a525a');r(4,84,4,18,'#6b343b');r(48,84,4,18,'#6b343b');r(27,92,1,8,'#7c3f46');
      r(172,98,12,10,'#a8623f');r(171,97,14,3,'#c0754e');r(176,82,3,15,'#3f7d4d');r(170,84,8,5,'#5aa667');r(178,79,8,6,'#5aa667');r(173,76,7,7,'#6fc07c');
      for(const p of this.people.values())this.move(p,dt);
      const items=[...this.people.values()].map(p=>({y:p.zone==='desk'&&!p.walk?68:p.y,draw:()=>this.person(p,t,selected)}));
      for(const x of [48,84,120]){const busy=[...this.people.values()].some(p=>p.zone==='desk'&&!p.walk&&Math.abs(p.x-x-12)<6);
        items.push({y:74,draw:()=>{r(x,64,24,3,'#c08a5a');r(x,67,24,7,'#8f6240');r(x+1,74,2,4,'#5b3e28');r(x+21,74,2,4,'#5b3e28');r(x+13,57,10,8,'#20242c');r(x+14,58,8,5,busy?(Math.floor(t*4)%2?'#8ff0d2':'#6fd8ba'):'#37404c');r(x+3,63,7,1,'#e9ecef');}});}
      items.sort((a,b)=>a.y-b.y).forEach(i=>i.draw());
    }
    person(p,t,selected){
      const c=this.c,x=Math.round(p.x),y=Math.round(p.y),r=(dx,dy,w,h,f)=>{c.fillStyle=f;c.fillRect(x+dx,y+dy,w,h);};
      if(selected===p.a.id){r(-8,-1,16,3,'#e9a35c');}
      const act=p.walk||still.matches?'':{desk:p.a.kind==='think'?'nod':'type',run:'type',read:'nod',wait:'wave'}[p.zone]||'';
      sprite(c,x,y,p.a.provider,still.matches?1:t+x,{walk:p.walk,act});
      if(p.walk)return;
      if(p.zone==='read'){r(-4,-6,8,5,'#f4efe0');r(0,-6,1,5,'#b9ac8c');}
      if(p.zone==='wait'){r(8,-22,7,9,'#fff');r(10,-20,2,4,p.a.status==='failed'?'#d8432b':'#d97a1c');r(10,-15,2,1,p.a.status==='failed'?'#d8432b':'#d97a1c');r(8,-13,2,2,'#fff');}
      if(p.zone==='desk'&&p.a.kind==='think'){r(7,-21,11,6,'#fff');for(let i=0;i<3;i++)r(9+i*3,-19,2,2,Math.floor(t*3)%3===i?'#20242c':'#b8c0c9');}
      if(p.zone==='rest'&&Math.floor(t)%3){r(8,-18,4,1,'#fff');r(10,-17,1,1,'#fff');r(8,-16,4,1,'#fff');}
    }
    place(id){const p=this.people.get(id);return p&&{left:p.x/W*100,top:(p.y-20)/H*100};}
  }
  function portrait(canvas,provider){canvas.width=64;canvas.height=80;const c=canvas.getContext('2d');c.scale(4,4);sprite(c,8,19,provider,1);}
  return {Room,portrait,color:p=>(looks[p]||looks.cursor)[0]};
})();
