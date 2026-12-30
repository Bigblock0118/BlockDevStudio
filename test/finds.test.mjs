import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {findConnectors,freeSpace,goodModel,marketPlugins,modelFolder,pulling,readServer,startPull,stopPull} from '../finds.mjs';
import {notesFor} from '../hub.mjs';
test('plugins come from the lists Claude Code saved, with safe names and links only',async()=>{
  const home=await mkdtemp(path.join(os.tmpdir(),'forge-finds-'));
  try{
    assert.deepEqual(await marketPlugins({home}),{markets:0,plugins:[]});
    const root=path.join(home,'.claude','plugins'),at=path.join(root,'marketplaces','claude-plugins-official');await mkdir(path.join(at,'.claude-plugin'),{recursive:true});
    await writeFile(path.join(root,'known_marketplaces.json'),JSON.stringify({'claude-plugins-official':{installLocation:at},'bad & name':{installLocation:at}}));
    await writeFile(path.join(root,'installed_plugins.json'),JSON.stringify({plugins:{'unity@claude-plugins-official':[{}]}}));
    await writeFile(path.join(at,'.claude-plugin','marketplace.json'),JSON.stringify({plugins:[{name:'unity',description:'Unity\nhelp',homepage:'javascript:alert(1)'},{name:'x; del',description:'bad'},{name:'context7',homepage:'https://context7.com'}]}));
    const r=await marketPlugins({home});assert.equal(r.markets,1);assert.deepEqual(r.plugins.map(p=>[p.name,p.here,p.site,p.about,p.add,p.official]),[['unity',true,'','Unity help','claude plugin install unity@claude-plugins-official',true],['context7',false,'https://context7.com/','','claude plugin install context7@claude-plugins-official',true]]);
    assert.ok((await marketPlugins({home,have:['Context7']})).plugins.every(p=>p.here));
  }finally{await rm(home,{recursive:true,force:true});}
});
test('connector search sends only the words and never offers an unsafe command',async()=>{
  let asked='';const server=(name,url,x={})=>({server:{name,description:'d',remotes:[{type:'streamable-http',url,...x}],repository:{url:'https://github.com/a/b'}},_meta:{}});
  const get=async u=>{asked=u;return {ok:true,json:async()=>({servers:[server('io.x/good','https://x.example/mcp'),server('io.x/evil','https://x.example/mcp & del *'),server('io.x/quote','https://x.example/$(whoami)'),server('io.x/key','https://x.example/mcp',{headers:[{name:'X-Key'}]}),{...server('io.x/old','https://x.example/mcp'),_meta:{'io.modelcontextprotocol.registry/official':{status:'deleted'}}},server('no slash','https://x.example')]})};};
  const list=await findConnectors(' god ot&x=1 ',{get});assert.match(asked,/^https:\/\/registry\.modelcontextprotocol\.io\/v0\/servers\?.*search=god%20ot%26x%3D1$/);
  assert.deepEqual(list.map(s=>[s.name,s.add?.claude||null]),[['io.x/good','claude mcp add --transport http good https://x.example/mcp'],['io.x/evil',null],['io.x/quote',null],['io.x/key',null]]);
  assert.equal(readServer({name:'a/--help',remotes:[{type:'streamable-http',url:'https://x.example'}]}).add.codex,'codex mcp add help --url https://x.example');
  await assert.rejects(findConnectors('g',{get}),/two letters/);await assert.rejects(findConnectors('godot',{get:async()=>{throw Error('secret detail');}}),e=>e.status===502&&!/secret/.test(e.message));
});
test('model downloads report progress, refuse odd names and stop when asked',async()=>{
  for(const n of ['qwen3:8b','library/qwen3','gpt-oss:20b'])assert.ok(goodModel(n),n);for(const n of ['','../x','a b','http://x/y','x:y:z','gpt-oss:120b-cloud','-x',{}])assert.equal(goodModel(n),false,String(n));
  let mode='ok',sent='';const s=http.createServer(async(q,r)=>{let b='';for await(const c of q)b+=c;sent=q.url+b;const say=o=>r.write(JSON.stringify(o)+'\n');say({status:'pulling manifest'});
    if(mode==='ok'){say({status:'pulling a',digest:'a',total:100,completed:50});say({status:'verifying sha256 digest'});say({status:'success'});r.end();}if(mode==='missing'){say({error:'pull model manifest: file does not exist'});r.end();}if(mode==='cut')r.end();if(mode==='slow')say({status:'pulling a',digest:'a',total:100,completed:30});});
  await new Promise(d=>s.listen(0,'127.0.0.1',d));const url='http://127.0.0.1:'+s.address().port;
  try{
    await startPull('qwen3:8b',{url});assert.equal(sent,'/api/pull{"model":"qwen3:8b"}');assert.deepEqual(pulling(),{model:'qwen3:8b',state:'done',percent:100,message:'Ready to use'});
    mode='missing';await startPull('nope',{url});assert.equal(pulling().state,'failed');assert.match(pulling().message,/does not know/);
    mode='cut';await startPull('qwen3',{url});assert.equal(pulling().state,'failed');
    mode='slow';const run=startPull('qwen3',{url});assert.throws(()=>startPull('other',{url}),/still downloading/);while(pulling().percent!==30)await new Promise(d=>setTimeout(d,10));stopPull();await run;assert.equal(pulling().state,'stopped');
    assert.throws(()=>startPull('a;b',{url}),/not a model name/);
  }finally{s.closeAllConnections();s.close();}
});
test('notes in a Reference folder are for people, not agents',async()=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'forge-ref-'));
  try{
    await mkdir(path.join(root,'Everyone'),{recursive:true});await mkdir(path.join(root,'Projects/Game/Reference/Old'),{recursive:true});await writeFile(path.join(root,'Everyone/Rules.md'),'Rules');await mkdir(path.join(root,'Projects/Reference/Reference'),{recursive:true});await writeFile(path.join(root,'Projects/Reference/Start here.md'),'Named so');await writeFile(path.join(root,'Projects/Reference/Reference/Old.md'),'Old');assert.deepEqual((await notesFor(root,'Reference','x')).given.sort(),['Everyone/Rules.md','Projects/Reference/Start here.md']);await writeFile(path.join(root,'Projects/Game/Start here.md'),'Go');await writeFile(path.join(root,'Projects/Game/Reference/Old/Rights.md'),'Long page');
    const r=await notesFor(root,'Game','rights page');assert.deepEqual(r.given.sort(),['Everyone/Rules.md','Projects/Game/Start here.md']);assert.deepEqual(r.left,[]);assert.doesNotMatch(r.text,/Long page/);
  }finally{await rm(root,{recursive:true,force:true});}
});
// Every link in the guide has to lead somewhere real, so the steps never go stale unnoticed.
test('guide links, page help links and room for every topic exist',async()=>{
  const read=f=>readFile(new URL('../public/'+f,import.meta.url),'utf8'),[guide,nav,setup,more,html,server]=await Promise.all([read('guide.js'),read('nav.js'),read('setup.js'),read('more.js'),read('setup.html'),readFile(new URL('../server.mjs',import.meta.url),'utf8')]);
  const ids=new Set([...guide.matchAll(/\{id:'([\w-]+)',name:/g)].map(m=>m[1])),parts=new Set([...html.matchAll(/<section id="(\w+)"/g)].map(m=>m[1])),shops=new Set(more.match(/^const kinds=.*$/m)[0].match(/\['(\w+)'/g).map(x=>x.slice(2,-1)));assert.ok(ids.size>25);
  for(const [,id] of guide.matchAll(/'#([\w-]+)'\]/g))assert.ok(ids.has(id),'guide #'+id);for(const [,id] of (setup+more).matchAll(/\/guide#([\w-]+)/g))assert.ok(ids.has(id),'link to '+id);
  for(const [,id] of nav.match(/const helps=\{.*\}/)[0].matchAll(/:'([\w-]+)'/g))assert.ok(ids.has(id),'page help '+id);for(const [,id] of setup.match(/const helps=\{.*\}/)[0].matchAll(/:'([\w-]+)'/g))assert.ok(ids.has(id),'settings help '+id);
  for(const [,part] of guide.matchAll(/'\/settings#(\w+)'/g))assert.ok(parts.has(part),'settings '+part);for(const [,shop] of guide.matchAll(/'\/more#(\w+)'/g))assert.ok(shops.has(shop),'more '+shop);
  for(const [,route] of guide.matchAll(/'(\/\w*)(?:#\w+)?'\]/g))assert.ok(server.includes("'"+route+"':["),'page '+route);
});
test('free space is measured where Ollama says its models are, and names that drive',async()=>{
  const log='msg="server config" env="map[HTTPS_PROXY: OLLAMA_KEEP_ALIVE:5m0s OLLAMA_MODELS:B:\\\\my dev engine OLLAMA_MULTIUSER_CACHE:false]"';assert.equal(modelFolder(log),'B:\\my dev engine');assert.equal(modelFolder('nothing here'),'');
  const home=await mkdtemp(path.join(os.tmpdir(),'forge-free-')),asked=[],space=async d=>{asked.push(d);return {bavail:5,bsize:1e9};};
  try{await mkdir(path.join(home,'Ollama'));await writeFile(path.join(home,'Ollama','server.log'),log);assert.deepEqual(await freeSpace({env:{LOCALAPPDATA:home},home,space}),{gb:5,place:'B:'});assert.deepEqual(await freeSpace({env:{},home:'/home/x',space}),{gb:5,place:''});assert.deepEqual(asked,['B:\\my dev engine','/home/x']);assert.equal(await freeSpace({env:{},space:async()=>{throw Error();}}),null);}
  finally{await rm(home,{recursive:true,force:true});}
});
