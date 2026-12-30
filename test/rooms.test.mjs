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
test('a building nobody arranged looks as before, and grows with its projects',()=>{
  assert.deepEqual(names(build([{}])),tower.flat());assert.equal(build([{}]).H,24+58*7+4);
  const six=build([{},{},{},{},{},{}]);assert.equal(six.H,24+58*7+4);const seven=build(Array(7).fill({}));assert.equal(six.rooms.find(m=>m.room==='chat').w,66);assert.ok(build(Array(8).fill({})).rooms.find(m=>m.room==='chat').w>100);assert.equal(seven.H,24+126*4+4);
  assert.deepEqual(names(build(Array(10).fill({}))),['vault','studio','model','art','office','spare','sound','film','board','test','research','tools','chat','pr']);
});
test('every arrangement fills the building without gaps or overlaps',()=>{
  const layouts=[{},{layout:'files-top-flip'},{rooms:{rows:[['work','lounge'],['files','meeting']]}},{rooms:{rows:[['lounge'],['work'],['meeting'],['files']]}},{rooms:{rows:[['files','work'],['meeting','lounge']],off:['meeting','files']}}];
  for(const off of [[],['vault','pr','chat'],['spare'],Office.towerRooms.filter(r=>r!=='office')])for(const rows of [undefined,[['office'],['chat'],['vault','pr'],['studio'],['model','art'],['sound','film'],['board','research'],['tools'],['test']]]){
    const b=build(layouts,{rooms:{rows,off}});let area=0;
    for(const m of b.rooms){area+=m.w*m.h;assert.ok(m.x>=0&&m.x+m.w<=432&&m.y>=24&&m.y+m.h<=b.H-4);for(const o of b.rooms)if(o!==m)assert.ok(m.x+m.w<=o.x||o.x+o.w<=m.x||m.y+m.h<=o.y||o.y+o.h<=m.y,m.room+' over '+o.room);}
    assert.equal(area,132*(b.H-28)+b.heads.reduce((n,h)=>n+132*(h.h-10),0));for(const r of off)assert.ok(!b.rooms.some(m=>!m.project&&m.room===r));
  }
});
test('an agent goes to the next best room when its room is off',()=>{
  const at=(a,look,rooms)=>build([{rooms}],look,[{id:'a',provider:'claude',status:'running',floor:'p0',...a}]).people.get('a').to.m;
  assert.equal(at({kind:'read',room:'art'},{}).room,'art');assert.equal(at({kind:'read',room:'art'},{rooms:{off:['art']}}).room,'files');assert.equal(at({kind:'write',room:'art'},{rooms:{off:['art']}},{off:['work']}).room,'meeting');
  assert.equal(at({kind:'pr'},{rooms:{off:['pr']}}).room,'work');assert.equal(at({kind:'think'},{},{off:['work','meeting','files']}).room,'lounge');assert.equal(at({status:'waiting'},{},{off:['work']}).room,'office');
  assert.equal(at({kind:'think',floor:'none'},{rooms:{off:['chat']}}).room,'studio');assert.equal(at({kind:'think',floor:'none'},{rooms:{off:['spare',...Office.towerRooms.filter(r=>r!=='office')]}}).room,'office');
});
test('rooms move by steps and by dropping, and hidden rooms keep their place',()=>{
  const go=(id,where,off=[],rows=tower)=>Office.moveRoom(rows,off,id,where);
  assert.deepEqual(go('vault','right')[0],['studio','vault']);assert.equal(go('vault','left'),null);assert.deepEqual(go('vault','up').slice(0,2),[['vault'],['studio']]);
  assert.deepEqual(go('office','up').slice(0,3),[['vault','studio'],['office'],['model','art']]);assert.equal(go('office','up',[],[['office'],...tower.filter(r=>r[0]!=='office')]),null);
  assert.deepEqual(go('a','down',[],[['a'],['b'],['c']]),[['b','a'],['c']]);
  assert.deepEqual(go('vault',{to:'pr',side:'swap'}),[['pr','studio'],['model','art'],['office'],['sound','film'],['board','test'],['research','tools'],['chat','vault']]);assert.equal(go('vault',{to:'pr',side:'left'}),null);
  assert.deepEqual(go('pr',{to:'vault',side:'above'})[0],['pr']);assert.deepEqual(go('office',{to:'chat',side:'swap'}).at(-1),['office']);
  assert.deepEqual(go('model','down',['studio','film'])[0],['vault','studio']);assert.deepEqual(go('model','down',['studio','film']).flat().sort(),tower.flat().sort());
  // Any number of moves keeps every room, at most two in a row, with the office by itself.
  let rows=tower,seed=7;const pick=n=>(seed=seed*16807%2147483647)%n,all=tower.flat(),off=['art','chat'];
  for(let i=0;i<4000;i++){const id=all[pick(all.length)],where=i%2?['up','down','left','right'][pick(4)]:{to:all[pick(all.length)],side:['above','below','left','right','swap'][pick(5)]};if(off.includes(where.to))continue;rows=go(id,where,off,rows)||rows;assert.deepEqual(rows.flat().sort(),[...all].sort());assert.ok(rows.every(r=>r.length===1||r.length===2&&!r.includes('office')),JSON.stringify(rows));setRooms({},{rows});}
});
test('only real arrangements are saved',()=>{
  assert.deepEqual(setRooms(undefined,{rows:tower,off:['vault','spare']}),{rows:tower,off:['vault','spare']});assert.deepEqual(setRooms({rows:tower,off:['pr']},{rows:null}),{off:['pr']});assert.equal(setRooms({off:['pr']},{off:[]}),undefined);
  for(const bad of [{},null,{off:['office']},{off:['nope']},{off:['pr','pr']},{off:'pr'},{rows:[]},{rows:'x'},{rows:[...tower,['pr']]},{rows:tower.flat()},{rows:[tower.flat()]},{rows:[['vault','office'],['studio'],...tower.slice(1,2),...tower.slice(3)]}])assert.throws(()=>setRooms({},bad),e=>e.status===400);
  assert.throws(()=>setRooms({},{off:[...ROOMS.project]},true),/at least one/);assert.throws(()=>setRooms({},{off:['spare']},true));assert.deepEqual(setRooms({},{off:['meeting']},true),{off:['meeting']});
});
test('the Research room has a screen for each site, also in half a row, and none when it is off',()=>{
  const half=[['vault','studio'],['model','art'],['office'],['sound','film'],['research','chat'],['pr']];
  for(const rows of [undefined,half]){const b=build([{}],{rooms:{rows}}),m=b.rooms.find(m=>m.room==='research'),box=b.boxes().find(x=>x.room==='research'),{spots}=b.signs();assert.equal(m.w,66);assert.deepEqual(spots.map(s=>s.part),['steam','youtube','tiktok']);
    spots.forEach((s,i)=>{assert.ok(s.left>=box.left&&s.left+s.width<=box.left+box.width&&s.top>box.top&&s.top+s.height<box.top+box.height);if(i)assert.ok(spots[i-1].left+spots[i-1].width<=s.left);});}
  assert.deepEqual(build([{}],{rooms:{off:['research']}}).signs().spots,[]);
  assert.deepEqual(names(build([{}],{rooms:{rows:[['office'],['chat','pr'],['vault','studio'],['model','art'],['sound','film']]}})).slice(-4),['board','test','research','tools'],'a building arranged earlier gets it too');
});
