import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {ROOMS,setRooms} from '../setup.mjs';

globalThis.matchMedia=()=>({matches:true});
const Office=new Function(await readFile(new URL('../public/office.js',import.meta.url),'utf8')+';return Office;')();
const ctx=new Proxy({},{get:(o,k)=>k in o?o[k]:()=>{},set:(o,k,v)=>(o[k]=v,true)});
const canvas=()=>({getContext:()=>ctx,width:0,height:0});globalThis.document={createElement:canvas};
const build=(projects,look={},agents=[])=>{const b=new Office.Building(canvas());b.update(projects.map((p,i)=>({id:'p'+i,name:'P'+i,...p})),agents,true,look);b.draw(1,0,'');return b;};
const names=b=>b.rooms.filter(m=>!m.project).map(m=>m.room);
const tower=[['vault','studio'],['model','art'],['office'],['sound','film'],['board','test'],['research','tools'],['chat','pr']];

test('the page and the server know the same rooms',()=>{
  assert.deepEqual([...Office.towerRooms].sort(),[...ROOMS.shared.filter(r=>!['spare','wait'].includes(r)),'office'].sort());assert.deepEqual([...Office.wingRooms].sort(),[...ROOMS.project].sort());
});
const shown=b=>[...new Set(b.rooms.map(m=>m.col))].map(c=>b.rooms.filter(m=>m.col===c).map(m=>m.id));
const solid=b=>{
  let area=0;for(const m of b.rooms){area+=m.w*m.h;assert.ok(m.x>=0&&m.x+m.w<=b.W&&m.y>=24&&m.y+m.h<=b.H-4);for(const o of b.rooms)if(o!==m)assert.ok(m.x+m.w<=o.x||o.x+o.w<=m.x||m.y+m.h<=o.y||o.y+o.h<=m.y,m.id+' over '+o.id);}
  assert.equal(area+b.heads.length*1320,b.tops.reduce((n,y)=>n+132*(b.H-4-y),0));
};
const everywhere=b=>assert.deepEqual(b.cols.flat(2).sort(),[...tower.flat(),...b.floors.flatMap(p=>Office.wingRooms.map(r=>r+'@'+p.id))].sort());
test('a building nobody arranged is wide and low, with every room, for any number of projects',()=>{
  for(let n=1;n<=16;n++){const b=build(Array(n).fill({}));solid(b);everywhere(b);assert.equal(b.heads.length,n);assert.ok(b.tops.length>=3);if(n<13)assert.ok(b.W/b.H>1.9,n+' projects: '+b.W+' by '+b.H);assert.ok(b.H<24+4+(n<13?8:11)*68);}
  const none=build([]);solid(none);assert.ok(none.tops.length>=3);
});
test('an arrangement from before stays a tower with the projects beside it',()=>{
  const b=build([{rooms:{rows:[['lounge','work'],['files'],['meeting']]}},{}],{rooms:{rows:tower,off:['pr','spare']}});solid(b);everywhere(b);
  assert.deepEqual(shown(b),[['lounge@p0','work@p0','files@p0','meeting@p0'],tower.flat().filter(r=>r!=='pr'),['meeting@p1','work@p1','lounge@p1','files@p1']]);
});
test('every arrangement fills its columns without gaps or overlaps',()=>{
  const layouts=[{},{layout:'files-top-flip'},{rooms:{rows:[['work','lounge'],['files','meeting']]}},{rooms:{rows:[['lounge'],['work'],['meeting'],['files']],off:['meeting','files']}}];
  for(const off of [[],['vault','pr','chat'],Office.towerRooms.filter(r=>r!=='office')])for(const cols of [undefined,Office.towerCols(layouts.map((p,i)=>({id:'p'+i,...p}))),[[['work@p1','files@p1'],['pr'],['meeting@p1','lounge@p1']],[['office']],[['chat','vault'],['work@p0']]]]){
    const b=build(layouts,{rooms:{cols,off}});solid(b);everywhere(b);for(const r of off)assert.ok(!b.rooms.some(m=>m.id===r));
  }
  assert.equal(build([{}],{rooms:{cols:[[['work@p0','meeting@p0'],['office'],['files@p0','lounge@p0']]]}}).heads.length,2,'a project in two places has its name on both');
});
test('new projects and rooms get a place in a saved arrangement, and removed ones leave it',()=>{
  const cols=[[['office'],['chat','pr']],[['work@gone','files@gone']],[['vault','studio']]],b=build([{}],{rooms:{cols}});solid(b);everywhere(b);assert.ok(shown(b)[0].join().endsWith('office,chat,pr'));assert.ok(b.cols.flat().some(r=>r.join()==='model,art'));assert.equal(b.heads.length,1);
  for(const bad of ['x',[],[['office']],[[['office','chat'],['work@p0','vault']]],[[null,[3]]]]){const b=build([{}],{rooms:{cols:bad}});solid(b);everywhere(b);}
});
test('an agent goes to the next best room when its room is off',()=>{
  const at=(a,look,rooms)=>build([{rooms}],look,[{id:'a',provider:'claude',status:'running',floor:'p0',...a}]).people.get('a').to.m;
  assert.equal(at({kind:'read',room:'art'},{}).room,'art');assert.equal(at({kind:'read',room:'art'},{rooms:{off:['art']}}).room,'files');assert.equal(at({kind:'write',room:'art'},{rooms:{off:['art']}},{off:['work']}).room,'meeting');
  assert.equal(at({kind:'pr'},{rooms:{off:['pr']}}).room,'work');assert.equal(at({kind:'think'},{},{off:['work','meeting','files']}).room,'lounge');assert.equal(at({status:'waiting'},{},{off:['work']}).room,'office');
  assert.equal(at({kind:'think',floor:'none'},{rooms:{off:['chat']}}).room,'studio');assert.equal(at({kind:'think',floor:'none'},{rooms:{off:[...Office.towerRooms.filter(r=>r!=='office')]}}).room,'office');
});
test('rooms, pairs and wings move by steps and by dropping, to any place',()=>{
  const flat=[[['vault','studio'],['office']],[['work@a','meeting@a'],['files@a','lounge@a'],['chat','pr']],[['art']]],go=(what,id,where,off=[],cols=flat)=>Office.moveIn(cols,new Set(off),what,id,where),[A,B,C]=flat;
  assert.deepEqual(go('pair','studio','down'),[[A[1],A[0]],B,C]);assert.equal(go('pair','vault','up'),null);
  assert.deepEqual(go('pair','chat','up'),[A,[B[2],B[0],B[1]],C],'over a whole wing');assert.deepEqual(go('wing','work@a','down'),[A,[B[2],B[0],B[1]],C]);
  assert.deepEqual(go('pair','vault','right'),[[A[1]],[B[0],B[1],A[0],B[2]],C],'at the same height');assert.deepEqual(go('pair','vault','left'),[[A[0]],[A[1]],B,C]);assert.equal(go('pair','art','right'),null);assert.deepEqual(go('pair','art','left'),[A,[...B,C[0]]]);assert.deepEqual(go('pair','art','left',[],[A,[B[0],B[1]],[C[0],B[2]]]),[A,[C[0],B[0],B[1]],[B[2]]],'never inside a wing');
  assert.deepEqual(go('pair','vault',{to:'chat',side:'swap'}),[[B[2],A[1]],[B[0],B[1],A[0]],C]);assert.deepEqual(go('wing','files@a',{to:'art',side:'swap'}),[A,[C[0],B[2]],[B[0],B[1]]]);
  assert.deepEqual(go('pair','files@a',{col:0}),[[B[1]],A,[B[0],B[2]],C]);assert.equal(go('pair','art',{col:3}),null);assert.deepEqual(go('pair','art',{col:0}),[C,A,B]);assert.deepEqual(go('wing','work@a',{top:2}),[A,[B[2]],[B[0],B[1],C[0]]]);
  assert.deepEqual(go('room','vault',{to:'art',side:'left'}),[[['studio'],['office']],B,[['vault','art']]]);assert.equal(go('room','vault',{to:'work@a',side:'swap'}),null);assert.equal(go('room','vault',{to:'chat',side:'left'}),null);
  assert.deepEqual(go('room','vault',{to:'pr',side:'swap'}),[[['pr','studio'],['office']],[B[0],B[1],['chat','vault']],C]);assert.deepEqual(go('room','vault','right')[0][0],['studio','vault']);assert.deepEqual(go('room','vault','up')[0],[['vault'],['studio'],['office']]);
  assert.deepEqual(go('room','chat',{to:'art',side:'right'},['pr']),[A,[B[0],B[1],['pr']],[['art','chat']]],'a room that is off stays behind');
  assert.deepEqual(Office.reshape(flat,'a',[['work'],['files','meeting']])[1].slice(0,2),[['work@a'],['files@a','meeting@a']]);assert.equal(Office.layoutOf(Office.wingNow(flat,'a')),'work-top');
  // Any number of moves keeps every room, in pairs of the same project, and the server takes each result.
  const ids=['a','b'],off=new Set(['art','chat','files@a']),all=[...tower.flat(),...ids.flatMap(p=>Office.wingRooms.map(r=>r+'@'+p))],sorted=[...all].sort();let cols=Office.towerCols(ids.map(id=>({id}))),seed=7,moved=0;const pick=n=>(seed=seed*16807%2147483647)%n;
  for(let i=0;i<8000;i++){
    const id=all[pick(all.length)],where=[['up','down','left','right'][pick(4)],{to:all[pick(all.length)],side:['above','below','left','right','swap'][pick(5)]},{col:pick(6)},{top:pick(5)}][pick(4)],next=Office.moveIn(cols,off,['room','pair','wing'][pick(3)],id,where);if(!next)continue;moved++;cols=next;
    assert.deepEqual(cols.flat(2).sort(),sorted);setRooms({},{cols},false,ids);
  }
  assert.ok(moved>2000);
});
test('people walk only along floors and ride only in lifts, between any two rooms',()=>{
  const cols=[[['work@p0','files@p0'],['pr'],['meeting@p0','lounge@p0']],[['office']],[['chat','vault'],['studio'],['tools'],['test']],[['art'],['model']]],b=build([{}],{rooms:{cols}});
  for(const a of b.rooms)for(const m of b.rooms){let at=[a.x+9,a.f];const steps=b.route({x:at[0],y:at[1]},{m,x:m.x+20,y:m.f});
    for(const [x,y] of steps){if(x!==at[0]&&y!==at[1])assert.fail('diagonal');
      if(y!==at[1])assert.ok(b.lifts.some(l=>l.x===x&&Math.min(y,at[1])>l.top),'rides in a lift');
      else for(const c of new Set(b.rooms.map(r=>r.col)))if(Math.min(x,at[0])<c*150+132&&Math.max(x,at[0])>c*150)assert.ok(b.rooms.some(r=>r.col===c&&r.f===y),'walks on a floor');
      at=[x,y];}
    assert.deepEqual(at,[m.x+20,m.f]);}
});
test('dropping shows where it lands: between floors, on top, beside a column, or in its place',()=>{
  const b=build([{}],{rooms:{cols:[[['office']],[['vault','studio'],['chat','pr'],['tools','test']],[['work@p0','files@p0'],['meeting@p0','lounge@p0']],[['model','art'],['sound','film'],['research','board']]]}}),at=(what,id,x,y)=>b.dropAt(what,id,x/b.W*100,y/b.H*100),m=b.find('vault');
  assert.deepEqual(at('pair','sound',m.x+40,m.y+5).where,{to:'vault',side:'above'});assert.deepEqual(at('pair','sound',m.x+40,m.y+30).where,{to:'vault',side:'swap'});assert.deepEqual(at('pair','sound',m.x+40,m.y+55).where,{to:'vault',side:'below'});
  assert.deepEqual(at('pair','sound',60,40).where,{top:0});assert.deepEqual(at('pair','sound',141,150).where,{col:1});assert.deepEqual(at('pair','sound',-20,150).where,{col:0});assert.deepEqual(at('pair','sound',b.W+30,150).where,{col:4});
  assert.equal(at('pair','vault',m.x+40,m.y+30),null);assert.equal(at('room','sound',m.x+30,m.y+30).side,'swap');assert.deepEqual(at('wing','work@p0',60,40).where,{top:0});
});
test('only real arrangements are saved',()=>{
  assert.deepEqual(setRooms(undefined,{rows:tower,off:['vault','spare']}),{rows:tower,off:['vault','spare']});assert.deepEqual(setRooms({rows:tower,off:['pr']},{rows:null}),{off:['pr']});assert.equal(setRooms({off:['pr']},{off:[]}),undefined);
  for(const bad of [{},null,{off:['office']},{off:['nope']},{off:['pr','pr']},{off:'pr'},{rows:[]},{rows:'x'},{rows:[...tower,['pr']]},{rows:tower.flat()},{rows:[tower.flat()]},{rows:[['vault','office'],['studio'],...tower.slice(1,2),...tower.slice(3)]}])assert.throws(()=>setRooms({},bad),e=>e.status===400);
  assert.throws(()=>setRooms({},{off:[...ROOMS.project]},true),/at least one/);assert.throws(()=>setRooms({},{off:['spare']},true));assert.deepEqual(setRooms({},{off:['meeting']},true),{off:['meeting']});
});
test('only real columns are saved',()=>{
  const cols=[[['office'],['chat','pr']],[['work@a']]],ok=c=>setRooms({rows:tower,off:['pr']},{cols:c},false,['a']);assert.deepEqual(ok(cols),{off:['pr'],cols});assert.deepEqual(setRooms({cols},{rows:tower},false,['a']),{rows:tower});assert.deepEqual(setRooms({cols,off:['pr']},{cols:null}),{off:['pr']});
  for(const bad of ['x',[],[[]],[[[]]],[['office']],[[['office','chat']]],[[['office'],['chat'],['chat']]],[[['office'],['work@b']]],[[['office'],['work']]],[[['office'],['chat','work@a']]],[[['chat']]],[[['office'],['chat','pr','vault']]],[[['office'],[{}]]]])assert.throws(()=>ok(bad),e=>e.status===400,JSON.stringify(bad));
  assert.throws(()=>setRooms({},{cols},true,['a']));
});
test('the Research room has a screen for each site, also in half a row, and none when it is off',()=>{
  const half=[['vault','studio'],['model','art'],['office'],['sound','film'],['research','chat'],['pr']];
  for(const rows of [undefined,half]){const b=build([{}],{rooms:{rows}}),m=b.rooms.find(m=>m.room==='research'),box=b.boxes('room').find(x=>x.id==='research'),{spots}=b.signs();assert.equal(m.w,66);assert.deepEqual(spots.map(s=>s.part),['steam','youtube','tiktok']);
    spots.forEach((s,i)=>{assert.ok(s.left>=box.left&&s.left+s.width<=box.left+box.width&&s.top>box.top&&s.top+s.height<box.top+box.height);if(i)assert.ok(spots[i-1].left+spots[i-1].width<=s.left);});}
  assert.deepEqual(build([{}],{rooms:{off:['research']}}).signs().spots,[]);
  assert.ok(names(build([{}],{rooms:{rows:[['office'],['chat','pr'],['vault','studio'],['model','art'],['sound','film']]}})).includes('research'),'a building arranged earlier gets it too');
});
