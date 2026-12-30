import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {chmod,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {PassThrough} from 'node:stream';
import {claudeSwitches,codexSwitches,flip} from '../switches.mjs';
// A pretend Codex app server that keeps its settings in memory.
function codexStandIn({stubborn=false,overridden=false}={}){
  const on={plugin:true,skill:true,files:true},asked=[];let version=1;
  const answer={initialize:()=>({}),'plugin/installed':()=>({marketplaces:[{plugins:[{id:'pdf@shop',installed:true,enabled:on.plugin},{id:'not-here@shop',installed:false,enabled:false},{id:'fixed@shop',installed:true,enabled:true,availability:'DISABLED_BY_ADMIN'},{id:'bad".x@shop',installed:true,enabled:true}]}]}),
    'skills/list':()=>({data:[{skills:[{name:'pdf:read',path:'/s/read/SKILL.md',enabled:on.skill,pluginId:'pdf@shop',description:'SECRET'}]}]}),
    'config/read':()=>({config:{mcp_servers:{files:{enabled:on.files}}},layers:[{name:{type:'system'},version:'x',config:{mcp_servers:{other:{}}}},{name:{type:'user',profile:null},version:'v'+version,config:{mcp_servers:{files:{enabled:on.files,env:{KEY:'SECRET'}}}}}]}),
    'skills/config/write':p=>{on.skill=p.enabled;return {};},
    'config/value/write':p=>{if(p.expectedVersion!=='v'+version)return null;version++;if(overridden)return {status:'okOverridden'};if(!stubborn)on[p.keyPath.startsWith('plugins')?'plugin':'files']=p.value;return {status:'ok'};}};
  const start=(exe,args,o)=>{assert.equal(o.shell,false);assert.deepEqual(args,['app-server']);const c=new EventEmitter();c.stdin=new PassThrough();c.stdout=new PassThrough();c.kill=()=>{};c.exitCode=0;
    c.stdin.on('data',d=>{for(const l of String(d).split('\n').filter(Boolean)){const m=JSON.parse(l);if(!m.id)continue;asked.push(m);const r=answer[m.method](m.params);c.stdout.write(JSON.stringify(r?{id:m.id,result:r}:{id:m.id,error:{message:'conflict'}})+'\n');}});return c;};
  return {on,asked,o:{start}};
}
const codex={command:'codex',prefix:[]};
test('Codex add-ons are listed by name and state, without settings values',async()=>{
  const s=codexStandIn(),list=await codexSwitches(codex,'/home/x',s.o);
  assert.deepEqual(list.map(i=>[i.key,i.name,i.on]),[['codex|plugin|pdf@shop','pdf',true],['codex|skill|/s/read/SKILL.md','read',true],['codex|connector|files','files',true]]);assert.doesNotMatch(JSON.stringify(list),/SECRET/);
});
test('Codex add-ons switch both ways, and only installed ones',async()=>{
  const s=codexStandIn(),to=(k,on)=>flip({codex,home:'/home/x'},k,on,s.o);
  await to('codex|plugin|pdf@shop',false);assert.equal(s.on.plugin,false);assert.equal(s.asked.find(m=>m.method==='config/value/write').params.keyPath,'plugins."pdf@shop".enabled');
  await to('codex|connector|files',false);await to('codex|connector|files',true);assert.equal(s.on.files,true);await to('codex|skill|/s/read/SKILL.md',false);assert.equal(s.on.skill,false);
  const writes=()=>s.asked.filter(m=>/write/.test(m.method)).length,n=writes();await to('codex|skill|/s/read/SKILL.md',false);
  for(const k of ['codex|connector|nope','codex|plugin|bad".x@shop','codex|plugin|fixed@shop','other|x'])await assert.rejects(to(k,false),/not installed/);
  await assert.rejects(to(null,false),/Choose/);await assert.rejects(to('codex|connector|files','no'),/Choose/);assert.equal(writes(),n);
  await assert.rejects(flip({codex,home:'/h'},'codex|connector|files',false,codexStandIn({stubborn:true}).o),/did not change/);await assert.rejects(flip({codex,home:'/h'},'codex|connector|files',false,codexStandIn({overridden:true}).o),/did not change/);await assert.rejects(flip({},'codex|connector|files',false),/not found/);
});
test('Claude plugins switch by their listed id; project ones are left alone',{skip:process.platform==='win32'&&'needs a stand-in script that Windows cannot start directly'},async()=>{
  const dir=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-switch-')));
  try{
    const exe=path.join(dir,'claude'),log=path.join(dir,'log');await writeFile(path.join(dir,'on'),'true');
    await writeFile(exe,`#!${process.execPath}\nconst fs=require('fs'),a=process.argv.slice(2),f=${JSON.stringify(path.join(dir,'on'))};fs.appendFileSync(${JSON.stringify(log)},JSON.stringify(a)+'\\n');if(a[1]==='list')console.log(JSON.stringify([{id:'art@synced',scope:'synced',enabled:fs.readFileSync(f,'utf8')==='true',installPath:'SECRET'},{id:'local@x',scope:'project',enabled:true},{id:'--all',scope:'user',enabled:true}]));else fs.writeFileSync(f,String(a[1]==='enable'));`);await chmod(exe,0o755);
    const list=await claudeSwitches(exe);assert.deepEqual(list.map(i=>[i.key,i.name,i.on]),[['claude|plugin|art@synced','art',true]]);assert.doesNotMatch(JSON.stringify(list),/SECRET/);
    await flip({claude:exe},'claude|plugin|art@synced',false);assert.equal((await claudeSwitches(exe))[0].on,false);assert.match(await readFile(log,'utf8'),/\["plugin","disable","art@synced","--scope","user","--json"\]/);
    await assert.rejects(flip({claude:exe},'claude|plugin|local@x',false),/not installed/);await assert.rejects(flip({claude:exe},'claude|plugin|--all',false),/not installed/);
  }finally{await rm(dir,{recursive:true,force:true});}
});
