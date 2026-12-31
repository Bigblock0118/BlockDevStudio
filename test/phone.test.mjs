import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once,EventEmitter} from 'node:events';
import {mkdir,mkdtemp,rm,rmdir,readFile} from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import tls from 'node:tls';
import {bindPhone,homeNetwork,identity,listenPhone,phoneAccess,phoneView,phoneWork,phoneMode} from '../desktop/phone.mjs';
import {phoneSettings,connectPhones,phoneStore} from '../desktop/phone-settings.mjs';

const info={category:'Private',physical:true,id:'home',adapter:'wifi',name:'Home',address:'192.168.1.34',prefix:25};
const home=homeNetwork(info);
// Decode version 8-L directly from coordinates, including the parity of both blocks.
function decodePairing(grid){
  assert.equal(grid.length,49);
  const centers=[[24,6],[6,24],[24,24],[42,24],[24,42],[42,42]];
  let bits='';
  for(let c=48,dir=-1;c>0;c-=2,dir=-dir){
    if(c===6)c--;
    for(let i=0;i<49;i++)for(const x of [c,c-1]){
      const y=dir<0?48-i:i;
      if(x===6||y===6||x<9&&y<9||x<9&&y>=41||x>=41&&y<9||x<6&&y>=38||x>=38&&y<6)continue;
      if(centers.some(([u,v])=>Math.abs(x-u)<=2&&Math.abs(y-v)<=2))continue;
      bits+=grid[y][x]^Number((x+y)%2===0);
    }
  }
  assert.equal(bits.length,242*8);
  const words=bits.match(/.{8}/g).map(v=>parseInt(v,2)),data=[];
  for(let b=0;b<2;b++){
    const block=words.filter((_,i)=>i%2===b);data.push(...block.slice(0,97));
    for(let n=0;n<24;n++){
      let sum=0;
      for(const byte of block){
        for(let i=0;i<n;i++)sum=(sum<<1)^((sum&128)?285:0);
        sum^=byte;
      }
      assert.equal(sum,0);
    }
  }
  const stream=data.map(x=>x.toString(2).padStart(8,'0')).join('');
  assert.equal(stream.slice(0,4),'0100');
  const length=parseInt(stream.slice(4,12),2);
  return String.fromCharCode(...stream.slice(12,12+8*length).match(/.{8}/g).map(x=>parseInt(x,2)));
}

test('a Windows reserved port retries once on a free port',async()=>{
  const tried=[];
  const denied=Object.assign(Error(),{code:'EACCES'});
  await bindPhone(async port=>{tried.push(port);if(port)throw denied;},4321);
  assert.deepEqual(tried,[4321,0]);
  await assert.rejects(bindPhone(async()=>{throw denied;},0),denied);
});

const settingsAction=(app,action)=>app.open({url:'http://localhost/phone-settings?action='+action,
  frame:{url:'http://localhost/settings'},method:'POST',webContentsId:1},'http://localhost',1);
test('off and remove take effect during restore and manual startup',async()=>{
  for(const auto of [true,false])for(const action of ['off','remove-1']){
    let saved={resume:auto?home.identity:null,grants:[['hash',1]]},release,starts=0;
    const store={load:()=>saved,save:s=>{saved=s;}};
    const app=phoneSettings(async()=>2,null,store,()=>new Promise(resolve=>{release=resolve;}),()=>{starts++;});
    const pending=auto?app.restore():settingsAction(app,'on');
    await settingsAction(app,action);release([home]);await pending;
    assert.equal(starts,0);
    if(action==='off')assert.equal(saved.resume,null);
    else assert.deepEqual(saved.grants,[]);
  }
});

test('off and removal reach the live listener while phone consent is pending',async()=>{
  for(const action of ['off','remove-1']){
    const dialog=Promise.withResolvers(),grants=[['hash',1],['other',2]];
    let active=true,saved={grants,resume:home.identity,identity:{}},access;
    const app=phoneSettings(()=>dialog.promise,null,{load:()=>saved,save:s=>{saved=s;}},async()=>[home],
      async(n,probe,snapshot,settings,save)=>{
        access=phoneAccess(snapshot,Date.now,settings.grants,save);
        return {address:'localhost:1234',access,active:()=>active,stop(){active=false;access.clear();}};
      });
    await app.restore();
    access.allow(1,true);
    const pending=settingsAction(app,'allow-2');
    await settingsAction(app,action);
    assert.equal(active,action!=='off');
    assert.deepEqual(access.controls(),[]);
    if(active){assert.deepEqual(access.list(),[2]);assert.deepEqual(saved.grants,[['other',2]]);}
    dialog.resolve(1);
    await pending;
    assert.deepEqual(access.controls(),[]);
  }
});

test('a cancelled check stays stopping, suppresses its error and accepts the next start',async()=>{
  const check=Promise.withResolvers();
  let probes=0;
  const app=phoneSettings(async()=>1,null,{load:()=>({grants:[]}),save(){}},
    ()=>++probes===1?check.promise:Promise.resolve([home]),
    async()=>({address:'localhost:1234',access:phoneAccess(),active:()=>true,stop(){}}));
  const starting=settingsAction(app,'on');
  assert.ok((await settingsAction(app,'off')).stopping);
  const next=settingsAction(app,'on');
  assert.ok((await settingsAction(app,'status')).stopping);
  check.reject(Error('cancelled probe'));
  assert.equal((await starting).error,'');
  assert.ok((await next).on);
});

test('temporary read failure offers retry without resetting phones',async t=>{
  const dir=await mkdtemp(path.resolve('.phone-test-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const file=path.join(dir,'phones.bin');
  await mkdir(file);
  const app=phoneSettings(assert.fail,null,phoneStore(dir,{isEncryptionAvailable:()=>true}));
  await app.restore();
  const state=await settingsAction(app,'status');
  assert.ok(state.retry);assert.equal(state.recover,false);
  await rmdir(file);
  assert.equal((await settingsAction(app,'retry')).error,'');
});

test('unreadable pairings require native confirmation before replacement',async t=>{
  const dir=await mkdtemp(path.resolve('.phone-test-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const store=phoneStore(dir,{isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>String(b)});
  store.save({grants:'damaged'});
  let answer=0;
  const app=phoneSettings(async()=>answer,null,store);
  await app.restore();
  assert.ok((await settingsAction(app,'status')).recover);
  assert.ok((await settingsAction(app,'retry')).recover);
  await settingsAction(app,'reset');assert.throws(()=>store.load(),/Cannot read/);
  answer=1;assert.equal((await settingsAction(app,'reset')).on,false);
  assert.deepEqual(store.load(),{grants:[]});
});

test('only a private physical subnet',()=>{
  for(const change of [{category:'Public'},{physical:false},{id:''},{prefix:0},
    ...['0.0.0.0','localhost','127.0.0.1','::','172.32.1.1','169.254.1.2','203.0.113.1'].map(address=>({address}))])
    assert.equal(homeNetwork({...info,...change}),null);
  assert.ok(home.allows('192.168.1.126'));
  assert.equal(home.identity,homeNetwork({...info,index:9,address:'192.168.1.45'}).identity);
  for(const change of [{id:'away'},{adapter:'wired'},{address:'192.168.1.160'}])
    assert.notEqual(home.identity,homeNetwork({...info,...change}).identity);
  for(const ip of ['192.168.1.127','192.168.1.128','192.168.1.0',info.address,'10.0.0.1','::ffff:192.168.1.3','8.8.8.8'])
    assert.equal(home.allows(ip),false);
});

test('off until desktop Settings, network check and native consent',async()=>{
  const origin='http://127.0.0.1:4317',request={url:origin+'/phone-settings?action=on',frame:{url:origin+'/settings#general'},method:'POST',webContentsId:4};
  let calls=0,starts=0,network=null,yes=0;
  const dialog=phoneSettings(async()=>{calls++;return yes;},null,{load:()=>({grants:[]}),save(){}},async()=>network?[network]:[],async n=>{
    starts++;assert.equal(n,home);return {active:()=>true,address:'localhost:1234',access:phoneAccess(),stop(){}};
  });
  for(const change of [{method:'GET'},{webContentsId:5},{frame:null},{frame:{url:origin+'/live'}},{frame:{url:'https://example.invalid/settings'}}])
    await dialog.open({...request,...change},origin,4);
  assert.equal(calls,0);
  await dialog.open(request,origin,4);
  network=home;await dialog.open(request,origin,4);assert.equal(starts,0);
  yes=1;await dialog.open(request,origin,4);assert.equal(starts,1);
});

test('encrypted restart, network selection, QR fallback, off and durable revocation',async t=>{
  const dir=await mkdtemp(path.resolve('.phone-test-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const records=[];
  const storage={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(String(records.push(s))),decryptString:b=>records[Number(b)-1]};
  const store=phoneStore(dir,storage);
  const locked=phoneStore(dir,{isEncryptionAvailable:()=>false});
  assert.throws(()=>locked.save({}),/encryption/);assert.throws(()=>locked.load(),/encryption/);
  const origin='http://127.0.0.1:4317',other={...home,identity:'other'};
  let networks=[other,home],session,starts=0;
  let consent=0;
  const create=()=>phoneSettings(async message=>message.startsWith('Allow phone')?consent:2,()=>({tasks:[]}),store,async()=>networks,async(n,probe,snapshot,saved,save)=>{
    assert.equal(n,home);starts++;
    let active=true;
    session={address:'192.168.1.34:9876',pin:saved.identity.pin,active:()=>active,stop(){active=false;},
      access:phoneAccess(snapshot,Date.now,saved.grants,save)};
    return session;
  });
  let app=create();
  const action=a=>app.open({url:origin+'/phone-settings?action='+a,frame:{url:origin+'/settings'},method:'POST',webContentsId:4},origin,4);
  await app.restore();assert.equal(starts,0);
  const send=(key,pair=false)=>session.access.request({method:pair?'POST':'GET',url:pair?'/v1/pair':'/v1/tasks',
    headers:{host:session.address,authorization:'Bearer '+key}},session.address);
  assert.ok((await action('on')).resume);
  const {pair}=await action('pair');
  const uri='blockdevstudio://pair?address=192.168.1.34&port=9876&sha256='+pair.pin.replaceAll(':','')+'&code='+pair.code;
  assert.equal(decodePairing(pair.grid),uri);
  const [,grant]=await send(pair.code,true);
  assert.deepEqual((await action('allow-1')).controls,[]);
  consent=1;
  assert.deepEqual((await action('allow-1')).controls,[1]);
  assert.deepEqual((await action('restrict-1')).controls,[]);
  await action('allow-1');
  assert.ok(!records.at(-1).includes(grant.key));assert.ok(!records.at(-1).includes(pair.code));
  assert.equal((await readFile(path.join(dir,'phones.bin'),'utf8')),String(records.length));
  const first=store.load();assert.equal(first.port,9876);assert.equal(first.grants.length,1);
  app.stop();networks=[other];app=create();await app.restore();assert.equal(starts,1);
  networks=[home];app=create();await app.restore();assert.equal(starts,2);
  assert.deepEqual((await action('status')).controls,[]);
  assert.deepEqual(store.load().identity,first.identity);
  assert.equal((await send(grant.key))[0],200);
  const pending=(await action('pair')).pair;
  assert.equal((await action('remove-1')).pair.code,pending.code);
  assert.equal((await send(grant.key))[0],403);
  assert.equal((await send(pending.code,true))[0],201);
  await action('off');assert.equal(store.load().resume,null);
  assert.equal(store.load().grants.length,1);
  await action('remove-'+pending.id);assert.deepEqual(store.load().grants,[]);
  app=create();await app.restore();assert.equal(starts,2);
});

test('exact allowlist including stored first-line titles',()=>{
  const createdAt='2026-12-30T00:00:00.000Z';
  const project={id:1,name:'Game',path:'private',key:'secret'};
  const task={projectId:1,title:'Review',status:'running',createdAt,prompt:'private',answer:'private',log:'private',files:['private'],key:'private'};
  const view=tasks=>phoneView({projects:[project],tasks});
  for(const title of ['Rain: fix','Fix: controls','UI/UX pass','Review','Hotkey: rebind jump','Donkey: add idle','Fix /settings layout','test_player_inventory_crafting_menu']){
    const row=view([{...task,title,log:title,answer:title,prompt:'Please '+title}]).tasks[0];
    assert.equal(row.title,title);
  }
  assert.equal(phoneView({projects:[{name:'Game: Part 2'}],tasks:[]}).projects[0].name,'Game: Part 2');
  assert.deepEqual(view([task]),{projects:[{name:'Game'}],tasks:[{project:'Game',title:'Review',status:'running',createdAt,startedAt:null,finishedAt:null}]});
  for(const title of ['private','private…','Check: private','Question from someone','UI/UX pass']){
    const row=view([{...task,title,prompt:title+'\nsecret details',checkOf:'other'}]).tasks[0];
    assert.equal(row.title,title);assert.ok(!JSON.stringify(row).includes('secret details'));
  }
  for(const title of ['Pause key: rebind it','Token: add pickup sound','/settings page is broken','Fix /api/settings route','C:\\private','Read `/home/me/secret.txt`'])
    assert.equal(view([{...task,title}]).tasks[0].title,title);
  assert.equal(view([{...task,title:'Set API_KEY=abc123secret'}]).tasks[0].title,'Set API_KEY=...');
  for(const title of ['x'.repeat(121),{value:'private'}])
    assert.deepEqual(view([{...task,title,projectId:null,status:'private',startedAt:'private'}]).tasks[0],
      {project:null,title:null,status:null,createdAt,startedAt:null,finishedAt:null});
});

test('one use, replacement, expiry, attempt cap and independent revocation',async()=>{
  let now=0;
  const access=phoneAccess(()=>({projects:[],tasks:[]}),()=>now);
  const send=(key,method='POST',url='/v1/pair',headers={})=>access.request({method,url,headers:{host:'host',authorization:'Bearer '+key,...headers}},'host');
  const read=key=>send(key,'GET','/v1/tasks');
  const old=access.issue();now=120000;assert.deepEqual(await send(old.code),[403]);
  const replaced=access.issue(),limited=access.issue();
  assert.deepEqual(await send(replaced.code),[403]);
  for(let i=0;i<4;i++)await send('wrong');
  assert.deepEqual(await send(limited.code),[403]);
  const first=access.issue();
  const [[status,a],again]=await Promise.all([send(first.code),send(first.code)]);
  assert.equal(status,201);assert.deepEqual(Object.keys(a),['key']);assert.deepEqual(again,[403]);
  const [,b]=await send(access.issue().code);assert.notEqual(a.key,b.key);
  assert.equal((await read(a.key))[0],200);
  access.revoke(first.id);assert.deepEqual(await read(a.key),[403]);assert.equal((await read(b.key))[0],200);
  for(const method of ['POST','PUT','PATCH','DELETE','OPTIONS','HEAD'])
    for(const route of ['/v1/tasks','/api/tasks/start','/approve','/answer','/api/settings','/api/bootstrap'])
      assert.deepEqual(await send(b.key,method,route),[404]);
  for(const h of [{origin:'null'},{host:'wrong'},{'content-length':'1'}])assert.deepEqual(await send(b.key,'GET','/v1/tasks',h),[403]);
  access.clear();assert.deepEqual(await read(b.key),[403]);
});

// Test transport only on loopback with a stand-in network. Pin before writing the request.
async function pinned(address,pin,request){
  const [host,port]=address.split(':');
  const s=tls.connect({host,port,rejectUnauthorized:false,minVersion:'TLSv1.3'});
  try{
    await once(s,'secureConnect');
    assert.equal(s.getPeerCertificate().fingerprint256,pin,'wrong pin');
    s.write(request+'\r\nHost: '+address+'\r\nConnection: close\r\n\r\n');
    let data='';for await(const chunk of s)data+=chunk;
    return data;
  }finally{s.destroy();}
}
test('phone starts bind Ollama access and refresh renews five full minutes',async()=>{
  const task={title:'Edit',provider:'ollama',edit:true,status:'queued',projectId:'p'};
  const state={tasks:[task],projects:[{id:'p',name:'Game'}]},starts=[];
  let everyFile=false,now=0;
  const work=phoneWork(state,(_,mode)=>starts.push(mode),assert.fail,assert.fail,
    job=>phoneMode(job,everyFile),()=>now);
  const list=async()=>(await work()).tasks[0].control;
  const copy=await list();
  assert.match(copy.detail,/in a copy/);
  everyFile=true;
  assert.equal((await work(copy)).reason,'stale');
  const direct=await list();
  assert.match(direct.detail,/directly on PC/);
  now=299999;
  const renewed=await list();
  now+=299999;
  assert.deepEqual(starts,[]);
  assert.ok((await work(renewed)).ok);
  assert.deepEqual(starts,['Can edit directly on PC']);
  const expired=await list();
  now+=300000;
  assert.equal((await work(expired)).reason,'stale');
  assert.equal(starts.length,1);
});

test('pinned phone starts saved work and approves only the displayed revision with session permission',async t=>{
  const local={address:'127.0.0.1',identity:'home',allows:ip=>ip==='127.0.0.1'};
  const task={id:'private-id',projectId:'p',title:'Build',provider:'codex',status:'queued',prompt:'private text'};
  const project={id:'p',name:'Game',path:'private path'};
  const state={projects:[project],tasks:[task]},calls=[];
  const work=phoneWork(state,async job=>{calls.push(job.id);job.status='running';},
    async(job,options)=>{calls.push(options);job.status='completed';},p=>p.testOnly===true);
  const {access,address,pin,stop}=await listenPhone(local,async()=>local,
    command=>command?work(command.action==='list'?null:command):phoneView(state));
  t.after(stop);
  const send=(path,key,extra='')=>pinned(address,pin,(path==='tasks'?'GET':'POST')+' /v1/'+path+' HTTP/1.1\r\nAuthorization: Bearer '+key+extra);
  const json=reply=>JSON.parse(reply.split('\r\n\r\n')[1]);
  const {id,code}=access.issue(),{key}=json(await send('pair',code));
  const read=async()=>json(await send('tasks',key,'\r\nX-Phone-Controls: 1')).tasks[0].control;
  assert.equal(await read(),undefined);
  access.allow(id,true);
  assert.doesNotMatch(await send('tasks',key),/control|private/);
  const start=await read();
  assert.equal(start.action,'start');
  assert.doesNotMatch(JSON.stringify(start),/private/);
  const run='start/'+start.token;
  assert.match(await send(run,'unpaired'),/^HTTP\/1.1 403/);
  assert.match(await send('approve/'+start.token,key),/^HTTP\/1.1 409/);
  access.allow(id,false);
  assert.match(await send(run,key),/^HTTP\/1.1 403/);
  assert.deepEqual(calls,[]);
  access.allow(id,true);
  assert.match(await send(run,key),/^HTTP\/1.1 200/);
  assert.match(await send(run,key),/^HTTP\/1.1 409/);
  assert.equal(await read(),undefined);
  task.status='review';task.work={state:'review',head:'abc'};
  const old=await read();
  task.work.head='def';
  assert.match(await send('approve/'+old.token,key),/^HTTP\/1.1 409/);
  const before=await read();
  project.testOnly=true;
  assert.match(await send('approve/'+before.token,key),/^HTTP\/1.1 409/);
  const approve=await read();
  assert.equal(approve.action,'approve');
  assert.match(approve.detail,/Test version.*def/);
  const add='approve/'+approve.token;
  assert.match(await send(add,code),/^HTTP\/1.1 403/);
  assert.match(await send(add,key,'\r\nOrigin: null'),/^HTTP\/1.1 403/);
  assert.deepEqual(calls,[task.id]);
  assert.match(await send(add,key),/^HTTP\/1.1 200/);
  assert.deepEqual(calls,[task.id,{head:'def',testOnly:true}]);
  access.revoke(id);
  assert.match(await send(add,key),/^HTTP\/1.1 403/);
});

test('isolated TLS listener, pinned first and later connections, network change and stop',async t=>{
  const local={address:'127.0.0.1',identity:'home',allows:ip=>ip==='127.0.0.1'};
  let current=local,checks=0,fail=false;
  const session=await listenPhone(local,async()=>{checks++;if(fail)throw Error();return current;},()=>({projects:[],tasks:[]}));
  const {access,address,pin,stop}=session;t.after(stop);
  const pair='POST /v1/pair HTTP/1.1\r\nAuthorization: Bearer '+access.issue().code;
  await assert.rejects(pinned(address,'wrong',pair),/wrong pin/);
  assert.match(await pinned(address,pin,'GET /v1/tasks HTTP/1.1\r\nAuthorization: Bearer wrong'),/^HTTP\/1.1 403/);
  assert.equal(checks,0);
  const result=await pinned(address,pin,pair);assert.match(result,/^HTTP\/1.1 201/);
  const key=JSON.parse(result.split('\r\n\r\n')[1]).key;
  const read='GET /v1/tasks HTTP/1.1\r\nAuthorization: Bearer '+key;
  await assert.rejects(pinned(address,'wrong',read),/wrong pin/);
  fail=true;
  assert.match(await pinned(address,pin,read),/^HTTP\/1.1 503/);
  fail=false;
  current=undefined;
  assert.match(await pinned(address,pin,read),/^HTTP\/1.1 503/);
  assert.match(session.reason(),/paused/);
  current=local;
  assert.match(await pinned(address,pin,read),/"projects":\[\],"tasks":\[\]/);
  assert.match(await pinned(address,pin,'GET /api/bootstrap HTTP/1.1'),/^HTTP\/1.1 404/);
  await assert.rejects(fetch('http://'+address+'/v1/tasks'));
  current={...local,identity:'different'};
  assert.equal(await pinned(address,pin,read).catch(()=>''),'');
  assert.equal(session.active(),false);assert.deepEqual(access.list(),[]);
});

test('real TLS listener reuses identity, port and phone grant, with busy port fallback',async t=>{
  const local={address:'127.0.0.1',identity:'home',allows:ip=>ip==='127.0.0.1'};
  const saved={identity:identity()};
  async function start(){
    const s=await listenPhone(local,async()=>local,()=>({tasks:[]}),saved,g=>{saved.grants=g;});
    t.after(s.stop);return s;
  }
  const first=await start();
  const result=await pinned(first.address,first.pin,'POST /v1/pair HTTP/1.1\r\nAuthorization: Bearer '+first.access.issue().code);
  const {key}=JSON.parse(result.split('\r\n\r\n')[1]);
  saved.port=Number(first.address.split(':')[1]);first.stop();
  const second=await start();assert.equal(second.address,first.address);
  assert.match(await pinned(second.address,first.pin,'GET /v1/tasks HTTP/1.1\r\nAuthorization: Bearer '+key),/^HTTP\/1.1 200/);
  const third=await start();assert.notEqual(third.address,second.address);
});

test('three missing network readings stop access without serving a snapshot',async t=>{
  const local={address:'127.0.0.1',identity:'home',allows:ip=>ip==='127.0.0.1'};
  const session=await listenPhone(local,async()=>undefined,assert.fail);
  t.after(session.stop);
  const pair='POST /v1/pair HTTP/1.1\r\nAuthorization: Bearer '+session.access.issue().code;
  for(let i=0;i<2;i++)assert.match(await pinned(session.address,session.pin,pair),/^HTTP\/1.1 503/);
  assert.equal(await pinned(session.address,session.pin,pair).catch(()=>''),'');
  assert.equal(session.active(),false);
  assert.match(session.reason(),/three times/);
});

test('TLS listener drops a peer outside the selected subnet before handshake',async t=>{
  const session=await listenPhone({...home,address:'127.0.0.1'},async()=>home,assert.fail);
  t.after(session.stop);
  await assert.rejects(pinned(session.address,session.pin,'GET /v1/tasks HTTP/1.1'),{code:'ECONNRESET'});
});

test('session expires after 23 hours',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const session=await listenPhone({address:'127.0.0.1',allows:()=>true},async()=>null,assert.fail);
  t.after(session.stop);
  t.mock.timers.tick(23*3600000-1);assert.equal(session.active(),true);
  t.mock.timers.tick(1);assert.equal(session.active(),false);
  assert.match(session.reason(),/23-hour/);
  const resumed=await listenPhone({address:'127.0.0.1',allows:()=>true},async()=>null,assert.fail,{resume:'home'});
  t.after(resumed.stop);
  t.mock.timers.tick(24*3600000);assert.equal(resumed.active(),true);
});

test('desktop intercept keeps read and work replies separate and stops on exit',async()=>{
  const child=new EventEmitter(),origin='http://127.0.0.1:4317';
  let intercept,opened,read,stopped=false;
  const web={onBeforeRequest(filter,fn){assert.deepEqual(filter.urls,['http://127.0.0.1/phone-settings*']);intercept=fn;}};
  connectPhones(child,web,origin,()=>4,null,null,(_,snapshot)=>{
    read=snapshot;
    return {restore(){},open:async(...args)=>{opened=args;},stop:()=>{stopped=true;}};
  });
  const request={url:origin+'/phone-settings'};
  intercept(request,result=>assert.deepEqual(result,{cancel:true}));
  assert.deepEqual(opened,[request,origin,4]);
  child.postMessage=type=>{
    assert.equal(type,'phoneView');
    child.emit('message',{type:'other',view:'private'});
    child.emit('message',{type,view:{projects:[],tasks:[]}});
  };
  assert.deepEqual(await read(),{projects:[],tasks:[]});
  const messages=[];
  child.postMessage=m=>messages.push(m);
  const list=read({action:'list'}),start=read({action:'start',token:'test'});
  assert.equal(messages[1].type,'phoneWork');
  assert.equal(messages[1].command.action,'start');
  child.emit('message',{...messages[1],result:{ok:true}});
  child.emit('message',{...messages[0],result:{tasks:[]}});
  assert.deepEqual(await list,{tasks:[]});
  assert.deepEqual(await start,{ok:true});
  child.emit('exit');assert.ok(stopped);
});

test('real loopback server retains Host, Origin and token checks and no phone routes',{timeout:15000},async t=>{
  const dir=await mkdtemp(path.resolve('.phone-test-'));
  const socket=net.createServer().listen(0,'127.0.0.1');await once(socket,'listening');
  const {port}=socket.address();socket.close();await once(socket,'close');
  const child=spawn(process.execPath,['server.mjs'],{env:{FORGE_PORT:String(port),FORGE_DATA_DIR:dir,USERPROFILE:dir,HOME:dir,TEMP:dir,TMP:dir},stdio:['ignore','pipe','pipe']});
  t.after(async()=>{if(child.kill())await once(child,'exit');await rm(dir,{recursive:true,force:true});});
  await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error('startup failed');})]);
  const origin='http://127.0.0.1:'+port;
  const {token}=await (await fetch(origin+'/api/bootstrap')).json();
  function get(headers,route='/api/state'){
    return new Promise((resolve,reject)=>http.get(origin+route,{headers},r=>{r.resume();resolve(r.statusCode);}).on('error',reject));
  }
  const ok={'X-Forge-Token':token,Origin:origin};
  assert.equal(await get(ok),200);
  for(const headers of [{...ok,Host:'example.invalid'},{...ok,Origin:'https://example.invalid'},{Origin:origin}])assert.equal(await get(headers),403);
  for(const route of ['/v1/tasks','/v1/pair','/phone-settings'])assert.ok(await get(ok,route)>=400);
});
