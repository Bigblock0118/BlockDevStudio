import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {choices,PERMISSIONS,setControl} from '../controls.mjs';
import {LIMITS,ownFor,ownWords,ruled,setGuard} from '../guardrails.mjs';
import {ABILITIES} from '../abilities.mjs';
import {POSTS} from '../posting.mjs';

const offered=await choices(async()=>[]),Limits=vm.runInNewContext(await readFile(new URL('../public/limits.js',import.meta.url),'utf8')+';Limits');
const rows=Limits.groups([{id:'p1',name:'Game'}]).flatMap(g=>g[1]),plain=v=>JSON.parse(JSON.stringify(v));

test('the list has every restriction the app knows, and each choice it offers can be saved',()=>{
  const keys=rows.map(r=>r.key);assert.deepEqual(plain(keys).sort(),[...Object.keys(PERMISSIONS),...Object.keys(ABILITIES).map(w=>'w'+w),...Object.keys(LIMITS).map(w=>'l'+w),...Object.keys(POSTS).map(w=>'p'+w),'p1'].sort());
  for(const id of Object.keys(offered))for(const row of rows){
    const a={id,name:id},k=offered[id],opts=row.options(a,k);if(!opts){assert.ok(row.why(id),id+' '+row.key+' says why');continue;}
    assert.ok(opts.some(([v])=>v===row.first(a,k)));assert.equal(row.value(a,k,{}),row.first(a,k),id+' '+row.key+' starts at its standard');
    for(const [v] of opts){const now=setControl({},id,plain(row.change(v)),offered);assert.equal(row.value(a,k,now[id]||{}),v,id+' '+row.key+' '+v);}
    if(opts.some(([v])=>v==='auto'))assert.match(row.warn(a,'auto'),/^Let /);
  }
});
test('back to the standard clears restrictions and keeps the model, the stop point and the off switch',()=>{
  const was={claude:{off:true,model:'opus',stopAt:80,deny:['edit'],keepOut:['p1'],posts:{pr:'auto'},able:{web:'never'},limits:{risky:'auto'}},ollama:{reach:'pc'}};
  assert.deepEqual(setControl(was,'claude',{standard:true},offered).claude,{off:true,model:'opus',stopAt:80});assert.deepEqual(setControl(was,'ollama',{standard:true},offered),{claude:was.claude});
  assert.throws(()=>setControl(was,'claude',{standard:false},offered),/Unknown/);assert.throws(()=>setControl(was,'claude',{standard:true,off:false},offered),/Unknown/);
});
test('one of the person’s own rules can be switched off for one agent only, and editing it keeps that',()=>{
  const at={agents:['claude','codex'],projects:[],words:{},newId:(n=>()=>'r'+n++)(1)};let g=setGuard({},{do:'step',kind:'command',match:'npm publish',act:'never'},at);g=setGuard(g,{do:'rule',text:'Be brief.'},at);
  const says=id=>[ruled(ownFor({guard:g},id),'command','npm publish'),ownWords({guard:g},id).includes('Be brief.')];
  g=setGuard(g,{do:'skip',id:'r1',agent:'codex',on:false},at);g=setGuard(g,{do:'skip',id:'r2',agent:'codex',on:false},at);assert.deepEqual(says('codex'),['',false]);assert.deepEqual(says('claude'),['never',true]);
  g=setGuard(g,{do:'step',id:'r1',kind:'command',match:'npm publish',act:'ask'},at);assert.deepEqual(says('codex'),['',false]);assert.equal(says('claude')[0],'ask');
  g=setGuard(g,{do:'skip',id:'r1',agent:'codex',on:true},at);assert.equal(says('codex')[0],'ask');assert.ok(!('skip' in g.steps[0]));
  for(const [b,e] of [[{id:'x',agent:'codex',on:false},/not there/],[{id:'r1',agent:'x',on:false},/agent/],[{id:'r1',agent:'codex'},/on or off/]])assert.throws(()=>setGuard(g,{do:'skip',...b},at),e);
});
