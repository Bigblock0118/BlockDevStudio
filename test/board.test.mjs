import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {mkdir,mkdtemp,readFile,readdir,realpath,rm,writeFile} from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {beat,boardPlace,loose,meets,merge,moveBoard,newId,overlaps,readBoard,readPrs,readTeam,readWriter,saveCard} from '../board.mjs';
import {notesFor} from '../hub.mjs';
const folder=()=>mkdtemp(path.join(os.tmpdir(),'forge-board-')).then(realpath),clear=d=>rm(d,{recursive:true,force:true,maxRetries:5,retryDelay:200});
const block={id:newId(),name:'Block'},kyle={id:newId(),name:'Kyle'};

test('two computers change the board apart, and both changes count once the folders meet',async()=>{
  const root=await folder();try{
    const at=boardPlace(root,'Game'),{id}=await saveCard(at,block,{change:{title:'Traps',places:['hunting']}}),dir=path.join(root,at.rel);
    await saveCard(at,kyle,{id,change:{column:'doing',who:kyle.id},say:'On it'});await saveCard(at,block,{id,change:{level:'high'}});
    assert.deepEqual((await readdir(dir)).sort(),[block.id+'.json',kyle.id+'.json'].sort());
    const [c]=(await readBoard(at,block.id)).cards;assert.equal(c.title,'Traps');assert.equal(c.column,'doing');assert.equal(c.level,'high');assert.equal(c.who,kyle.id);assert.deepEqual(c.log.filter(l=>l.said).map(l=>[l.name,l.text]),[['Kyle','On it']]);
    // Someone whose clock is an hour behind still has the last word when they saw the newer change.
    await saveCard(at,kyle,{id,change:{level:'low'}},{now:Date.now()-3600e3});assert.equal((await readBoard(at,block.id)).cards[0].level,'low');
    // The same field, changed on both sides while apart: everyone ends up with the same, newest one.
    const mine=await readFile(path.join(dir,block.id+'.json'),'utf8');await saveCard(at,block,{id,change:{title:'Older'}},{now:Date.now()+10e3});const b=await readFile(path.join(dir,block.id+'.json'),'utf8');await writeFile(path.join(dir,block.id+'.json'),mine);await saveCard(at,kyle,{id,change:{title:'Newer'}},{now:Date.now()+20e3});await writeFile(path.join(dir,block.id+'.json'),b);
    assert.equal((await readBoard(at,block.id)).cards[0].title,'Newer');
    // Files a sync program leaves behind are not a third person.
    await writeFile(path.join(dir,block.id+'.sync-conflict-20261230-101010-ABCDEFG.json'),b);assert.equal((await readBoard(at,block.id)).cards.length,1);
    const notes=await notesFor(root,'Game','traps');assert.equal(notes.text,'','cards are not handed to agents as notes');
    await saveCard(at,kyle,{id,change:{gone:true}});assert.equal((await readBoard(at,block.id)).cards.length,0);await assert.rejects(saveCard(at,block,{id,change:{level:'high'}}),/no longer/);
  }finally{await clear(root);}
});
test('files from others are checked, and a damaged or missing own file never loses cards',async()=>{
  const root=await folder(),copy=await folder();try{
    const at=boardPlace(root,'Game'),dir=path.join(root,at.rel),{id}=await saveCard(at,block,{change:{title:'Keep me'}},{copy});
    const bad={cards:{[newId()]:{f:{title:[1e300,'x']}},[newId()]:{f:{title:[5,{a:1}]}},nope:{f:{title:[5,'x']}},[id]:{f:{column:[Date.now()+5e3,'<b>'],pr:[Date.now()+5e3,'1; rm'],about:[Date.now()+5e3,'fine']},log:[{at:'x',text:'y'},7]}}};
    await writeFile(path.join(dir,kyle.id+'.json'),JSON.stringify(bad));let r=await readBoard(at,block.id,copy);assert.equal(r.cards.length,1);assert.equal(r.cards[0].column,'later');assert.equal(r.cards[0].pr,0);assert.equal(r.cards[0].about,'fine');
    await writeFile(path.join(dir,kyle.id+'.json'),'{half');assert.equal((await readBoard(at,block.id,copy)).bad,1);
    await rm(path.join(dir,block.id+'.json'));assert.equal((await readBoard(at,block.id,copy)).cards[0].title,'Keep me');await saveCard(at,block,{id,change:{level:'high'}},{copy});assert.equal((await readBoard(at,block.id)).cards[0].title,'Keep me');
    await writeFile(path.join(dir,block.id+'.json'),'{half');await assert.rejects(saveCard(at,block,{id,change:{level:'low'}},{copy}),/could not be read/);assert.equal(await readFile(path.join(dir,block.id+'.json'),'utf8'),'{half');
    for(const change of [{title:''},{column:'x'},{branch:'../x'},{due:'soon'},{made:'2026-01-01'},{odd:1},{places:['']}])await assert.rejects(saveCard({dir:path.join(copy,'b')},block,{change:{title:'T',...change}}));
    await assert.rejects(readBoard(boardPlace(path.join(root,'gone'),'Game'),block.id),/not found/);assert.throws(()=>readWriter('[]',block.id));assert.deepEqual(merge([]),[]);
  }finally{await clear(root);await clear(copy);}
});
test('cards kept on this computer move to the shared board once',async()=>{
  const root=await folder(),home=await folder();try{
    const from={dir:path.join(home,'b')},to=boardPlace(root,'Game'),{id}=await saveCard(from,block,{change:{title:'Mine',column:'doing'},say:'Note'});
    assert.equal(await moveBoard(from,to,block),1);assert.equal(await moveBoard(from,to,block),0);const [c]=(await readBoard(to,block.id)).cards;assert.equal(c.id,id);assert.equal(c.column,'doing');assert.ok(c.log.some(l=>l.said&&l.text==='Note'));assert.equal((await readBoard(from,block.id)).cards.length,0);
  }finally{await clear(root);await clear(home);}
});
test('who is online follows this computer’s clock, not the other one',async()=>{
  const root=await folder(),t=Date.now();try{
    await beat(root,kyle,{work:[{card:'',agent:'claude',title:'Terrain',project:'Game',state:'running',files:['a.gd',7]}],edits:[{project:'Game',files:['b.gd']}]},t-3600e3);
    let [k]=await readTeam(root,t);assert.equal(k.online,false);assert.deepEqual(k.work[0].files,['a.gd']);
    await beat(root,kyle,{},t-3600e3+60e3);[k]=await readTeam(root,t+60e3);assert.equal(k.online,true,'a clock an hour behind still counts as here');
    [k]=await readTeam(root,t+10*60e3);assert.equal(k.online,false);await beat(root,kyle,{off:true},t+11*60e3);[k]=await readTeam(root,t+11*60e3);assert.equal(k.online,false);
    await beat(path.join(root,'gone'),kyle);assert.deepEqual(await readTeam(path.join(root,'gone')),[]);
  }finally{await clear(root);}
});
test('overlaps match files, folders and system names, and leave out a card’s own work',()=>{
  for(const [a,b] of [['scripts/inventory','scripts/inventory/item.gd'],['scripts\\Inventory\\','scripts/inventory'],['item.gd','scripts/inventory/item.gd'],['inventory','scripts/ui/InventoryPanel.gd'],['Inventory system','inventory system'],['item transfer','scripts/item_transfers.gd'],['inventories','scripts/inventory.gd']])assert.ok(meets(a,b)&&meets(b,a),a+' '+b);
  for(const [a,b] of [['scripts/inv','scripts/inventory/item.gd'],['inventory','scripts/crafting.gd'],['item.gd','big_item.gd'],['ui','scripts/build.gd'],['','x']])assert.ok(!meets(a,b)&&!meets(b,a),a+' '+b);
  const card=(id,more)=>({id,title:id,column:'doing',who:'',agent:'',places:[],branch:'',pr:0,...more}),a=card('a',{who:'me',places:['inventory'],pr:7}),b=card('b',{who:'k',places:['scripts/inventory']}),later=card('c',{column:'later',places:['inventory']});
  const others=[{type:'pr',number:7,files:['scripts/inventory/x.gd']},{type:'pr',number:8,files:['scripts/inventory/x.gd']},{type:'edits',owner:'me',files:['scripts/inventory/x.gd']},{type:'edits',owner:'k',files:['scripts/inventory/x.gd']},{type:'agent',card:'a',owner:'me',files:['scripts/inventory/x.gd']},{type:'agent',card:'b',owner:'k',files:['scripts/inventory/x.gd']}];
  assert.deepEqual(overlaps(a,[a,b,later],others).map(o=>o.type+(o.number||o.id||o.owner)),['cardb','pr8','editsk']);assert.deepEqual(overlaps({...a,column:'done'},[a,b],others),[]);
  // A card without files still counts through what its agent changed.
  const bare=card('d');assert.deepEqual(overlaps(bare,[bare,b],[{type:'agent',card:'d',files:['scripts/inventory/y.gd']}]).map(o=>o.id),['b']);
  const free=loose([{type:'edits',owner:'me',branch:'x',label:'Your unsaved changes',files:['a.gd']},{type:'pr',number:1,branch:'x',files:['a.gd']},{type:'pr',number:2,branch:'y',files:['a.gd']},{type:'edits',owner:'k',files:['a.gd','b.gd']}],'me');assert.deepEqual(free.map(o=>o.number||o.owner),[2,'k']);
});
test('open pull requests are read with their files',async()=>{
  const asked=[],api=async r=>{asked.push(r);return r.includes('/files')?(r.endsWith('page=1')?Array.from({length:100},(_,i)=>({filename:'f'+i})):[{filename:'last'}]):[{number:4,title:'T',user:{login:'k'},head:{ref:'b'},html_url:'https://github.com/o/r/pull/4'}];};
  const {list,more}=await readPrs(api,'o/r');assert.equal(more,0);assert.equal(list[0].files.length,101);assert.equal(list[0].by,'k');assert.equal(asked.length,3);
});

test('two BlockDevStudio copies share a board through one vault, and a card follows its agent',{skip:process.platform==='win32'},async()=>{
  const tmp=await folder(),bin=path.join(tmp,'bin'),vault=path.join(tmp,'Vault'),kids=[];
  try{
    for(const d of [bin,vault])await mkdir(d);
    await writeFile(path.join(bin,'codex'),`#!${process.execPath}\nif(process.argv[2]==='app-server')process.exit(1);process.stdin.resume().on('end',()=>setTimeout(()=>console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'Done'}})),1500));`,{mode:0o755});
    await writeFile(path.join(bin,'gh'),`#!${process.execPath}\nconst r=process.argv.at(-1);console.log(JSON.stringify(r.includes('/files')?[{filename:'scripts/inventory/bag.gd'}]:[{number:12,title:'Item transfers',user:{login:'kyle'},head:{ref:'k'},html_url:'https://github.com/o/r/pull/12'}]));`,{mode:0o755});
    const start=async name=>{
      const dir=path.join(tmp,name,'Game');await mkdir(dir,{recursive:true});const g=(...a)=>execFileSync('git',['-C',dir,...a],{stdio:'ignore'});g('init','-q','-b','main');g('config','user.name','T');g('config','user.email','t@t.invalid');g('remote','add','origin','https://github.com/o/r.git');await writeFile(path.join(dir,'weather.gd'),'1\n');g('add','.');g('commit','-qm','one');
      const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));const url='http://127.0.0.1:'+port,child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,FORGE_PORT:String(port),FORGE_DATA_DIR:path.join(tmp,name,'data'),PATH:bin+path.delimiter+process.env.PATH},stdio:['ignore','pipe','inherit']});kids.push(child);await new Promise((r,j)=>{child.stdout.once('data',r);child.once('exit',()=>j(Error('Server stopped')));});
      const {token}=await (await fetch(url+'/api/bootstrap')).json(),call=async(route,b)=>{const r=await fetch(url+route,{method:b?'POST':'GET',headers:{'X-Forge-Token':token,'Content-Type':'application/json'},body:b&&JSON.stringify(b)});return {...await r.json(),code:r.status};};
      return {dir,child,call,p:(await call('/api/projects',{name:'Game',path:dir})).id};
    };
    const b=await start('block'),k=await start('kyle'),until=async(who,what,fn)=>{for(let i=0;i<100;i++){const d=await who.call('/api/board');if(fn(d))return d;await new Promise(r=>setTimeout(r,60));}throw Error('Timed out: '+what);};
    await writeFile(path.join(k.dir,'weather.gd'),'2\n');
    // On this computer only, until the project is shared. Nothing is written before there is a name.
    assert.equal((await b.call('/api/board/'+b.p+'/card',{change:{title:'Early'}})).code,409);await b.call('/api/settings',{myName:' Block '});assert.equal((await b.call('/api/settings')).me.name,'Block');assert.equal((await b.call('/api/board/'+b.p+'/card',{change:{title:'Early'}})).code,201);
    for(const x of [b,k]){const v=await x.call('/api/vaults',{name:'Vault',path:vault});await x.call('/api/hub',{vault:v.id,confirm:true});assert.equal((await x.call('/api/projects/'+x.p+'/share',{on:true})).notes,'Game');}
    let d=await b.call('/api/board');assert.equal(d.cards.length,0);assert.equal(d.projects[0].waiting,1);assert.equal((await b.call('/api/board/'+b.p+'/share',{confirm:true})).moved,1);
    d=await k.call('/api/board');assert.equal(d.cards[0].title,'Early');assert.equal(d.people[0].name,'Block');await assert.rejects(readFile(path.join(vault,'Everyone/Team',newId()+'.json')));
    await k.call('/api/settings',{myName:'Kyle'});d=await until(b,'Kyle is online',d=>d.people.some(p=>p.name==='Kyle'&&p.online));const kyleId=d.people.find(p=>p.name==='Kyle').id;
    // Before anything is saved, the check names the pull request and Kyle's open file.
    await until(b,'pull requests',d=>d.projects[0].prs.state==='known');let seen=await b.call('/api/board/'+b.p+'/check',{places:['inventory','weather.gd'],who:''});assert.deepEqual(seen.overlaps.map(o=>o.type+(o.number||'')).sort(),['edits','pr12']);
    const card=(await b.call('/api/board/'+b.p+'/card',{change:{title:'Bags',places:['inventory']}})).id;await k.call('/api/board/'+k.p+'/card',{change:{title:'Item transfers',places:['scripts/inventory'],column:'doing',who:kyleId}});
    d=await b.call('/api/board');assert.deepEqual(d.cards.find(c=>c.id===card).overlaps.map(o=>o.type).sort(),['card','pr']);
    // The card moves along when an agent starts, and Kyle sees both.
    assert.equal((await b.call('/api/tasks',{title:'x',prompt:'x',provider:'codex',projectId:b.p,card:newId()})).code,404);const t=await b.call('/api/tasks',{title:'Bags',prompt:'Do it',provider:'codex',projectId:b.p,card});assert.equal(t.code,201,t.error);assert.equal((await b.call('/api/tasks/'+t.id+'/run',{confirm:true})).code,200);
    d=await until(k,'the card moved',d=>d.cards.find(c=>c.id===card).column==='doing');assert.equal(d.cards.find(c=>c.id===card).agent,'codex');
    await b.call('/api/settings',{around:true});d=await until(k,'Block’s agent shows',d=>d.people.some(p=>p.name==='Block'&&p.work.some(w=>w.card===card)));
    // Hidden, and gone.
    await b.call('/api/settings',{around:false});await until(k,'Block is hidden',d=>!d.people.find(p=>p.name==='Block').online);k.child.kill();await until(b,'Kyle left',d=>!d.people.find(p=>p.name==='Kyle').online);
  }finally{for(const c of kids)if(c.exitCode===null&&c.signalCode===null){c.kill();await new Promise(r=>c.once('close',r));}await clear(tmp);}
});
