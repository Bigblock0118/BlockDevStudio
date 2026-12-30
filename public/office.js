// The pixel-art building. Knows nothing about where the data comes from.
// floors: [{id, name, queued}]
// agent: {id, provider, status:'running'|'waiting'|'done'|'failed'|'out', kind, floor, parent?, reporting?}
// kind: read | run | write | think | talk | pr | vault | model | studio
const Office=(()=>{
  // Shared rooms stand in the middle between two lifts. Projects branch off left and right.
  const WING=132,CORE=168,SHAFT=18,W=WING*2+CORE,FH=58,BAND=11,HEAD=10,ROOF=24,SCALE=4,SPEED=60;
  const INNER=WING+SHAFT,INW=CORE-SHAFT*2,LIFTS=[WING+SHAFT/2,WING+CORE-SHAFT/2];
  const looks={claude:['#e08a5b','#a9552f','spark'],codex:['#d9e2e8','#5d7a8c','visor'],gemini:['#6ea2ff','#3657b8','bow'],copilot:['#b48cf2','#6b45b0','goggles'],ollama:['#f2ead8','#a08a68','ears'],cursor:['#8d97a3','#4a525c','cap'],grok:['#e2607e','#8f2f49','horns']};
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
  const wingRows={'work-top':0,'files-top':1};
  const names={files:'Files',work:'Work',meeting:'Meeting',lounge:'Break',vault:'Shared vault',studio:'Studio meeting',model:'3D workshop',pr:'PR dock',spare:'Open floor'};
  const wing=[[['work',76],['meeting',56]],[['files',62],['lounge',70]]],shared=['vault','studio','model','pr'];
  const slots={files:[14,28,42,52],work:[15,39,63,27,51],meeting:[8,48,20,36],lounge:[14,28,46,60],vault:[14,30,46,58],studio:[8,58,22,44,33],model:[12,26,58],pr:[10,24,36],office:[11,24,37,50,63]};
  const place=a=>a.status==='waiting'||a.status==='failed'?'office':a.status==='done'||a.status==='out'?'lounge':({read:'files',talk:'meeting',pr:'pr',vault:'vault',model:'model',studio:'studio'})[a.kind]||'work';
  const still=matchMedia('(prefers-reduced-motion: reduce)');
  const inset=m=>shared.includes(m.room)&&m.w>100?33:0;

  function sprite(c,x,y,provider,t,{walk=false,act='',small=false,off=false}={}){
    let [main,dark,hat]=looks[provider]||looks.cursor;if(off)[main,dark]=['#7b838d','#4b525b'];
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
  const back={
    files(r,o,f){books(r,o+4,f-36,26,3);for(let i=0;i<2;i++){r(o+34+i*12,f-28,11,28,'#6f7b88');for(let k=0;k<3;k++){r(o+35+i*12,f-26+k*9,9,7,'#8a97a5');r(o+38+i*12,f-23+k*9,3,1,'#3a434f');}}},
    work(r,o,f){for(const x of [6,50]){r(o+x,f-40,20,14,'#20242c');r(o+x+2,f-38,16,10,'#1b2a4a');r(o+x+5,f-36,1,1,'#fff');r(o+x+13,f-32,1,1,'#ffe9a8');}},
    meeting(r,o,f,q){r(o+7,f-42,42,21,'#20242c');r(o+9,f-40,38,17,'#e9ecef');for(let i=0;i<Math.min(q,8);i++){const x=o+11+i%4*9,y=f-39+Math.floor(i/4)*8;r(x,y,7,6,['#ffd76b','#ff9f80','#8fd3ff','#a8e6a1'][i%4]);r(x+1,y+2,5,1,'#00000050');}},
    lounge(r,o,f){r(o+5,f-14,30,8,'#7c3f46');r(o+5,f-7,30,5,'#9a525a');r(o+3,f-10,4,10,'#6b343b');r(o+33,f-10,4,10,'#6b343b');r(o+10,f-38,18,12,'#20242c');r(o+12,f-36,14,8,'#d98a5b');r(o+12,f-31,14,3,'#5b8e7d');r(o+53,f-32,13,32,'#2b2f63');r(o+55,f-29,9,8,'#0f1230');r(o+55,f-18,9,3,'#e9a35c');},
    vault(r,o,f){books(r,o+3,f-38,29,3);books(r,o+34,f-38,29,3);},
    studio(r,o,f){r(o+11,f-43,44,24,'#20242c');r(o+13,f-41,40,20,'#16243a');for(const [x,y] of [[19,-36],[31,-27],[43,-35],[35,-37]])r(o+x,f+y,4,4,'#69c7a0');r(o+22,f-33,10,1,'#4d7fa0');r(o+35,f-32,8,1,'#4d7fa0');},
    model(r,o,f){r(o+34,f-30,24,30,'#2c333d');r(o+36,f-28,20,18,'#11151a');r(o+36,f-10,20,2,'#8a97a5');r(o+4,f-36,22,2,'#6f7b88');r(o+6,f-42,5,6,'#e2607e');r(o+13,f-41,4,5,'#69c7a0');r(o+19,f-43,5,7,'#6ea2ff');},
    pr(r,o,f){r(o+44,f-38,20,38,'#20242c');r(o+46,f-36,16,36,'#27466b');for(let i=0;i<5;i++)r(o+46,f-30+i*7,16,1,'#1b3352');r(o+53,f-31,2,14,'#8ff0d2');r(o+52,f-29,4,2,'#8ff0d2');r(o+50,f-27,8,2,'#8ff0d2');r(o+3,f-7,41,3,'#3a434f');for(let i=0;i<5;i++)r(o+5+i*8,f-4,3,4,'#20242c');},
    spare(r,o,f){plant(r,o+12,f);plant(r,o+108,f);},
    office(r,o,f,q,h){
      const top=f-h+BAND+3;
      if(h>90){ // Room for a tall window over the city.
        const k=h-76;r(o+16,top+4,100,k+4,'#20242c');r(o+18,top+6,96,k,'#16233f');
        for(let i=0;i<13;i++){const x=o+19+Math.floor(i*7.3),b=8+(i*11)%Math.max(9,k-14);r(x,top+6+k-b,6,b,i%2?'#0f1830':'#0c1428');for(let j=2;j<b-2;j+=4)if((i+j)%3)r(x+(j%8<4?1:3),top+6+k-b+j,1,1,'#ffd76b');}
        for(const x of [41,66,91])r(o+x,top+6,1,k,'#20242c');
      }
      for(let i=0;i<5;i++){const x=o+6+i*13;r(x,f-12,10,6,'#3657b8');r(x,f-6,10,2,'#5478d8');r(x+1,f-4,1,4,'#20242c');r(x+8,f-4,1,4,'#20242c');}
      r(o+8,f-42,22,15,'#20242c');r(o+10,f-40,18,11,'#e9ecef');for(let i=0;i<3;i++)r(o+12,f-38+i*3,[10,13,8][i],1,'#8a97a5');
      r(o+76,f-24,2,24,'#8a6a45');r(o+75,f-26,4,2,'#c08a5a');
      r(o+86,f-42,14,10,'#c99a4b');r(o+88,f-40,10,6,'#7f9ccb');r(o+108,f-43,12,12,'#20242c');r(o+109,f-42,10,10,'#e9ecef');r(o+113,f-40,1,4,'#20242c');r(o+113,f-37,4,1,'#20242c');
    }
  };
  const front={
    work(r,o,f,t,m){[4,28,52].forEach((x,i)=>{r(o+x,f-10,22,3,'#c08a5a');r(o+x+1,f-7,2,7,'#5b3e28');r(o+x+19,f-7,2,7,'#5b3e28');r(o+x+12,f-17,9,7,'#20242c');r(o+x+13,f-16,7,4,m.busy.has(o+x+11)?(Math.floor(t*4+i)%2?'#8ff0d2':'#6fd8ba'):'#37404c');});},
    meeting(r,o,f){r(o+13,f-8,30,3,'#b98a5e');r(o+26,f-5,4,5,'#6b4a30');},
    studio(r,o,f){r(o+13,f-8,40,3,'#b98a5e');r(o+18,f-5,3,5,'#6b4a30');r(o+45,f-5,3,5,'#6b4a30');},
    model(r,o,f,t){const w=[8,6,3,6][Math.floor(t*4)%4];r(o+46-w/2,f-20,w,8,'#e9a35c');r(o+46-w/2,f-20,Math.max(1,w/3),8,'#ffd0a0');r(o+37+Math.floor(t*6)%16,f-27,3,3,'#e9ecef');},
    pr(r,o,f,t){for(let i=0;i<2;i++){const x=(t*7+i*20)%36;r(o+3+x,f-13,6,6,'#c99a63');r(o+5+x,f-13,2,6,'#8f6a3e');}},
    office(r,o,f,t,m){
      const x=o+104,you=m.you;
      r(x-7,f-24,14,22,'#2d333a');
      if(you){ // The manager is a person, so they stand apart from the agents.
        const b=Math.floor(t*3)%2,k=Math.floor(t*9)%2;
        r(x-5,f-15,10,8,'#c0392b');r(x-1,f-15,2,8,'#f4efe0');r(x-5,f-24+b,10,9,'#e8b48c');r(x-6,f-27+b,12,4,'#3b2618');r(x-6,f-24+b,2,4,'#3b2618');r(x-5,f-17+b,10,2,'#4a2f1d');r(x-4,f-15+b,8,3,'#4a2f1d');r(x-2,f-16+b,4,1,'#c98d6b'); // Beard and mouth.
        r(x-6,f-22+b,12,1,'#20242c');for(const e of [x-4,x+1]){r(e,f-21+b,3,3,'#eaf6ff');r(e+1,f-20+b,1,1,'#15181d');r(e-1,f-21+b,1,2,'#20242c');r(e+3,f-21+b,1,2,'#20242c');} // Glasses.
        r(x-8,f-13+k,3,3,'#e8b48c');r(x+5,f-12-k,3,3,'#e8b48c');
      }else r(x-5,f-22,10,9,'#3a434f');
      r(x-20,f-10,40,3,'#d3a06c');r(x-19,f-7,38,7,'#8f6240');r(x-15,f-6,10,4,'#a8764f');r(x+5,f-6,10,4,'#a8764f');
      r(x+9,f-19,11,9,'#20242c');r(x+10,f-18,9,6,you?(Math.floor(t*4)%2?'#8ff0d2':'#6fd8ba'):'#2c333d');r(x-17,f-13,4,3,'#e9ecef');
    }
  };

  class Building{
    constructor(canvas){this.canvas=canvas;this.c=canvas.getContext('2d');this.base=document.createElement('canvas');this.people=new Map();this.rooms=[];this.heads=[];this.was='';this.you=false;this.look={};}
    // Works out every room: {room, x, w, y, h, f: floor line, project?}
    plan(){
      const n=this.floors.length,pairs=Math.max(1,Math.ceil(n/2)),section=FH*2+HEAD,side=pairs===1?1:pairs-1,tall=Math.max(FH*3,section*pairs),bottom=ROOF+tall;
      this.H=bottom+4;this.rooms=[];this.heads=[];
      const add=(room,x,w,y,h,project)=>this.rooms.push({room,x,w,y,h,f:y+h-3,project,busy:new Set()});
      const upper=side===1?[['vault','studio']]:[['vault'],['studio']],lower=side===1?[['model','pr']]:[['model'],['pr']];
      while(upper.length<side){upper.push(['spare']);lower.unshift(['spare']);}
      const stack=(rows,y)=>rows.forEach((row,i)=>row.forEach((room,j)=>add(room,INNER+j*INW/row.length,INW/row.length,y+i*FH,FH)));
      stack(upper,ROOF);add('office',INNER,INW,ROOF+side*FH,tall-side*2*FH);stack(lower,bottom-side*FH);
      this.floors.forEach((project,i)=>{
        const right=i%2===1,count=right?Math.floor(n/2):Math.ceil(n/2),y=bottom-(count-Math.floor(i/2))*section,left=right?WING+CORE:0;
        this.heads.push({project,x:left,y,right,colors:styles[project.style]?.walls||walls[i%walls.length]});
        const layout=project.layout||'work-top',flip=layout.endsWith('-flip')!==right,rows=wingRows[layout.replace('-flip','')]?[...wing].reverse():wing;
        rows.forEach((row,k)=>{let x=left;for(const [room,w] of flip?[...row].reverse():row){add(room,x,w,y+HEAD+k*FH,FH,project);x+=w;}});
      });
    }
    find(room,project){return this.rooms.find(m=>m.room===room&&(!m.project||m.project.id===project));}
    update(floors,agents,you,look={}){
      this.you=you;this.look=look;const key=JSON.stringify([floors,look]);
      if(key!==this.was){this.was=key;this.floors=floors;this.plan();for(const k of [this.canvas,this.base]){k.width=W*SCALE;k.height=this.H*SCALE;}this.paint();}
      for(const id of this.people.keys())if(!agents.some(a=>a.id===id))this.people.delete(id);
      const used={},spot=new Map(),next=k=>used[k]=(used[k]??-1)+1;
      for(const a of [...agents.filter(a=>!a.parent),...agents.filter(a=>a.parent)]){
        const boss=a.parent&&a.reporting&&spot.get(a.parent),m=boss?boss.m:this.find(place(a),a.floor);if(!m)continue;let x;
        if(boss){const n=next('r'+a.parent);x=boss.x+(n%2?-1:1)*(11+Math.floor(n/2)*8);x=Math.max(m.x+5,Math.min(m.x+m.w-5,x));}
        else{const n=next(m.room+(m.project?.id||'')),s=slots[m.room];x=m.x+inset(m)+Math.min(66,s[n%s.length]+Math.floor(n/s.length)*6);}
        const to={m,x,y:m.f};spot.set(a.id,to);let p=this.people.get(a.id);
        if(!p){const b=a.parent&&this.people.get(a.parent);p=still.matches?{x,y:m.f}:b?{x:b.x,y:b.y}:{x:LIFTS[x<W/2?0:1],y:this.find('pr').f};this.people.set(a.id,p);}
        if(!p.to||p.to.x!==x||p.to.y!==to.y)p.path=this.route(p,to);
        p.a=a;p.to=to;
      }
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
      if(mood==='night'||mood==='snow'){for(let i=0;i<(mood==='snow'?170:90);i++)r((i*83)%W,(i*53)%Math.max(20,this.H-10),mood==='snow'&&i%3===0?2:1,mood==='snow'&&i%3===0?2:1,i%4?mood==='snow'?'#c9d8ee':'#8d97b8':'#fff');r(W-30,5,10,10,'#f4ecc8');r(W-27,3,9,9,sky.bg);}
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
        back[m.room](r,m.x+inset(m),m.f,m.project?.queued||0,m.h);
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
      const all=[...this.people.values()];for(const p of all)this.move(p,dt);
      for(const x of LIFTS){const y=all.find(p=>p.ride&&p.x===x)?.y??this.find('office').f;r(x-7,y-25,14,25,'#59626f');r(x-5,y-23,10,21,'#d9c79a');}
      const behind=p=>!p.walk&&!p.ride&&['work','meeting','studio'].includes(p.to.m.room)&&!p.a.parent;
      for(const m of this.rooms){m.busy.clear();m.you=this.you;}
      for(const p of all)if(behind(p)){p.to.m.busy.add(p.x);this.person(p,t,selected);}
      for(const m of this.rooms)front[m.room]?.(r,m.x+inset(m),m.f,still.matches?0:t,m);
      for(const p of all)if(!behind(p))this.person(p,t,selected);
    }
    person(p,t,selected){
      const c=this.c,a=p.a,small=!!a.parent,room=p.to.m.room,moving=p.walk||p.ride,out=a.status==='out',needs=a.status==='waiting'||a.status==='failed';
      const seat=!moving&&(room==='office'||room==='lounge'&&p.x-p.to.m.x<36)&&!small?3:0,x=Math.round(p.x),y=Math.round(p.y)-seat,h=small?10:17,r=(dx,dy,w,k,f)=>{c.fillStyle=f;c.fillRect(x+dx,y+dy,w,k);};
      if(selected===a.id)r(-7,seat,14,2,'#ffd76b');
      const act=moving||still.matches||out?'':needs?(Math.floor(t/2+x)%3?'nod':'wave'):room==='work'&&a.kind!=='think'||room==='model'?'type':'nod';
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
    at(id){const p=this.people.get(id);return p&&{left:p.x/W*100,top:(p.y-(p.a.parent?12:p.a.status==='out'?31:22))/this.H*100};}
    signs(){
      const at=(key,text,x,y,w,h,head=false)=>({key,text,left:(x+3)/W*100,top:y/this.H*100,width:(w-5)/W*100,height:h/this.H*100,head}),out=[];
      for(const h of this.heads)out.push(at('h'+h.project.id,h.project.name,h.x,h.y,WING,HEAD,true));
      for(const m of this.rooms)if(m.room==='office')out.push(at('wait','Waiting area',m.x,m.y,74,BAND,true),at('you','Your office',m.x+80,m.y,52,BAND,true));else out.push(at(m.room+(m.project?.id||m.y),names[m.room],m.x,m.y,m.w,BAND));
      return {ratio:W/this.H,signs:out};
    }
  }
  function portrait(canvas,provider,{small=false,off=false}={}){canvas.width=64;canvas.height=80;const c=canvas.getContext('2d');c.scale(4,4);sprite(c,8,19,provider,1,{small,off});}
  return {Building,portrait,styles:Object.entries(styles).map(([id,s])=>({id,name:s.name})),skies:Object.entries(skies).map(([id,s])=>({id,name:s.name})),color:p=>(looks[p]||looks.cursor)[0]};
})();
