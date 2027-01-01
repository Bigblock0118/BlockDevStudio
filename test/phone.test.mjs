import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {once,EventEmitter} from 'node:events';
import {mkdir,mkdtemp,rm,rmdir,readFile} from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import tls from 'node:tls';
import {announcePhone,bindPhone,homeNetwork,identity,listenPhone,phoneAccess,phoneView,wireGuardNetwork} from '../desktop/phone.mjs';
import {phoneAction} from '../desktop/phone-actions.mjs';
import {phoneSettings,connectPhones,phoneStore,vpnPolicy} from '../desktop/phone-settings.mjs';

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

test('turn off and remove reach live phones while the pairing dialog is open',async()=>{
  for(const action of ['off','remove-1']){
    const dialog=Promise.withResolvers(),grants=[['hash',1,'act']];
    let active=true,saved={grants,resume:home.identity,identity:{}},access;
    const app=phoneSettings(()=>dialog.promise,null,{load:()=>saved,save:s=>{saved=s;}},async()=>[home],
      async(n,probe,snapshot,settings,save)=>{
        access=phoneAccess(snapshot,Date.now,settings.grants,save);
        return {address:'localhost:1234',access,active:()=>active,stop(){active=false;access.clear();}};
      });
    await app.restore();
    const pending=settingsAction(app,'pair');
    await settingsAction(app,action);
    assert.equal(active,action!=='off');
    assert.deepEqual(access.list(),[]);
    dialog.resolve(2);
    await pending;
    assert.ok(!access.pending());
  }
});

test('request budgets are per phone and summaries never ask for patches',async()=>{
  const loaded=[];
  const access=phoneAccess((action,id,guard,taskId)=>{
    if(taskId){loaded.push(taskId);return [200,{change:{}}];}
    return {tasks:Array.from({length:500},()=>({status:'review'}))};
  });
  const send=(key,url='/v1/tasks')=>access.request({method:url==='/v1/pair'?'POST':'GET',url,
    headers:{host:'pc',authorization:'Bearer '+key}},'pc');
  const pair=async()=>(await send(access.issue().code,'/v1/pair'))[1].key;
  const a=await pair(),b=await pair();
  for(let i=0;i<120;i++)assert.equal((await send(a))[0],200);
  assert.deepEqual(await send(a),[429]);
  assert.equal((await send(b))[1].tasks.length,500);
  assert.deepEqual(await send('unknown','/v1/change/job'),[403]);
  assert.deepEqual(loaded,[]);
  assert.equal((await send(b,'/v1/change/job'))[0],200);
  assert.deepEqual(loaded,['job']);
});

test('the board and agents need a paired phone and use its request budget',async()=>{
  let reads=0;
  const access=phoneAccess((action,id,guard,taskId,studio)=>{assert.ok(studio&&!action&&!taskId);reads++;return [200,{agents:[],boards:[]}];});
  const send=(key,method='GET',url='/v1/studio')=>access.request({method,url,headers:{host:'pc',authorization:'Bearer '+key}},'pc');
  assert.deepEqual(await send('unknown'),[403]);
  const {key}=(await send(access.issue('look').code,'POST','/v1/pair'))[1];
  assert.deepEqual(await send(key,'POST'),[404]);assert.deepEqual(await send(key,'GET','/v1/studio/x'),[404]);assert.equal(reads,0);
  for(let i=0;i<120;i++)assert.deepEqual(await send(key),[200,{agents:[],boards:[]}]);
  assert.deepEqual(await send(key),[429]);assert.equal(reads,120);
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
  assert.deepEqual(store.load().grants,[]);assert.ok(store.load().lastId>0);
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
  const create=()=>phoneSettings(async()=>2,()=>({tasks:[]}),store,async()=>networks,async(n,probe,snapshot,saved,save)=>{
    assert.equal(n,home);starts++;
    let active=true;
    session={address:'192.168.1.34:9876',pin:saved.identity.pin,active:()=>active,stop(){active=false;},
      access:phoneAccess(snapshot,Date.now,saved.grants,save,saved.lastId)};
    return session;
  });
  let app=create();
  const action=a=>app.open({url:origin+'/phone-settings?action='+a,frame:{url:origin+'/settings'},method:'POST',webContentsId:4},origin,4);
  await app.restore();assert.equal(starts,0);
  const send=(key,pair=false)=>session.access.request({method:pair?'POST':'GET',url:pair?'/v1/pair':'/v1/tasks',
    headers:{host:session.address,authorization:'Bearer '+key}},session.address);
  assert.ok((await action('on')).resume);
  const {pair}=await action('pair');
  assert.equal(pair.role,'act');
  const uri='blockdevstudio://pair?address=192.168.1.34&port=9876&sha256='+pair.pin.replaceAll(':','')+'&code='+pair.code;
  assert.equal(decodePairing(pair.grid),uri);
  const [,grant]=await send(pair.code,true);
  assert.ok(!records.at(-1).includes(grant.key));assert.ok(!records.at(-1).includes(pair.code));
  assert.equal((await readFile(path.join(dir,'phones.bin'),'utf8')),String(records.length));
  const first=store.load();assert.equal(first.port,9876);assert.equal(first.grants.length,1);
  app.stop();networks=[other];app=create();await app.restore();assert.equal(starts,1);
  networks=[home];app=create();await app.restore();assert.equal(starts,2);
  assert.deepEqual(store.load().identity,first.identity);
  assert.equal((await send(grant.key))[1].role,'act');
  assert.deepEqual((await action('look-1')).phones,[{id:1,role:'look'}]);
  assert.equal((await send(grant.key))[1].role,'look');
  const pending=(await action('pair')).pair;
  assert.equal((await action('remove-1')).pair.code,pending.code);
  assert.equal((await send(grant.key))[0],403);
  assert.equal((await send(pending.code,true))[0],201);
  await action('off');assert.equal(store.load().resume,null);
  assert.equal(store.load().grants.length,1);
  await action('look-'+pending.id);assert.equal(store.load().grants[0][2],'look');
  await action('remove-'+pending.id);assert.deepEqual(store.load().grants,[]);
  app=create();await app.restore();assert.equal(starts,2);
  await action('on');assert.ok((await action('pair')).pair.id>pending.id);
  app.stop();
});

test('exact allowlist including stored first-line titles',()=>{
  const createdAt='2026-12-30T00:00:00.000Z';
  const project={id:1,name:'Game',path:'private',key:'secret'};
  const task={projectId:1,title:'Review',status:'running',createdAt,prompt:'private',answer:'private',log:'private',files:['private'],key:'private'};
  const view=tasks=>phoneView({projects:[project],tasks});
  for(const title of ['Rain: fix','Fix: controls','UI/UX pass','Review','Hotkey: rebind jump','Donkey: add idle','test_player_inventory_crafting_menu']){
    const row=view([{...task,title,log:title,answer:title,prompt:'Please '+title}]).tasks[0];
    assert.equal(row.title,title);
  }
  assert.equal(phoneView({projects:[{name:'Game: Part 2'}],tasks:[]}).projects[0].name,'Game: Part 2');
  const base={id:null,projectId:null,createdAt,startedAt:null,finishedAt:null,question:null,steps:[],answer:null,change:null,checkInProgress:false};
  assert.deepEqual(view([task]),{projects:[{id:null,name:'Game'}],tasks:[{...base,project:'Game',title:'Review',status:'running'}]});
  for(const title of ['private','private…','Check: private','Question from someone','UI/UX pass']){
    const row=view([{...task,title,prompt:title+'\nsecret details',checkOf:'other'}]).tasks[0];
    assert.equal(row.title,title);assert.ok(!JSON.stringify(row).includes('secret details'));
  }
  for(const title of ['C:\\private','Read `/home/me/secret.txt`'])
    assert.equal(view([{...task,title}]).tasks[0].title,title);
  assert.equal(view([{...task,title:'Set API_KEY=abc123secret'}]).tasks[0].title,'Set API_KEY=...');
  for(const title of ['x'.repeat(121),{value:'private'}])
    assert.deepEqual(view([{...task,title,projectId:null,status:'private',startedAt:'private'}]).tasks[0],
      {...base,project:null,title:null,status:null});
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
async function pinned(address,pin,request,body=''){
  const [host,port]=address.split(':');
  const s=tls.connect({host,port,rejectUnauthorized:false,minVersion:'TLSv1.3'});
  try{
    await once(s,'secureConnect');
    assert.equal(s.getPeerCertificate().fingerprint256,pin,'wrong pin');
    s.write(request+'\r\nHost: '+address+'\r\nConnection: close\r\n\r\n'+body);
    let data='';for await(const chunk of s)data+=chunk;
    return data;
  }finally{s.destroy();}
}
const tunnel={adapter:'guid',name:'Studio',service:'WireGuardTunnel$Studio',description:'WireGuard Tunnel',
  address:'10.7.0.1',routes:['10.7.0.2/32','10.7.0.1/32','10.7.0.0/24','0.0.0.0/0','8.8.8.8/32']};
test('Windows discovery keeps one WireGuard peer and rejects weak hosts and unrelated adapters',
  {skip:process.platform!=='win32'},()=>{
  // Exercise the actual Windows PowerShell serializer without querying this PC.
  const script=String.raw`
function Get-Service {
  param($Name)
  if ($Name -ne 'WireGuardTunnel$*') {throw 'service filter'}
  '{"Name":"WireGuardTunnel$Studio","Status":"Running"}' | ConvertFrom-Json
}
function Get-NetIPAddress { '{"InterfaceIndex":3,"IPAddress":"10.7.0.1"}' | ConvertFrom-Json }
function Get-NetIPInterface { $ip }
function Get-NetAdapter { $adapter }
function Get-NetRoute {
  param($InterfaceIndex,$AddressFamily,$NextHop,$Protocol)
  if ($InterfaceIndex -ne 3 -or $AddressFamily -ne 'IPv4' -or $NextHop -ne '0.0.0.0' -or $Protocol -ne 'NetMgmt') {throw 'route filter'}
  '{"DestinationPrefix":"10.7.0.2/32"}' | ConvertFrom-Json
}
function Inspect-Tunnel {
${vpnPolicy}
}
$ip='{"InterfaceIndex":3,"WeakHostReceive":"Disabled","WeakHostSend":"Disabled"}' | ConvertFrom-Json
$adapter='{"Name":"Studio","Status":"Up","HardwareInterface":false,"ifIndex":3,"InterfaceDescription":"WireGuard Tunnel","InterfaceGuid":"guid"}' | ConvertFrom-Json
Inspect-Tunnel
$ip.WeakHostReceive='Enabled'
if (Inspect-Tunnel) {throw 'weak receive'}
$ip.WeakHostReceive='Disabled'
$ip.WeakHostSend='Enabled'
if (Inspect-Tunnel) {throw 'weak send'}
$ip.WeakHostSend='Disabled'
$adapter.HardwareInterface=$true
if (Inspect-Tunnel) {throw 'physical'}
$adapter.HardwareInterface=$false
$adapter.Name='Other'
if (Inspect-Tunnel) {throw 'unrelated'}
`;
  const output=execFileSync(path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile','-NonInteractive','-Command',script],{encoding:'utf8',windowsHide:true,timeout:10000});
  const info=JSON.parse(output);
  assert.deepEqual(info,{...tunnel,routes:['10.7.0.2/32']});
  assert.ok(wireGuardNetwork(info).allows('10.7.0.2'));
});

test('away requires the WireGuard driver, matching service and private individual peer routes',()=>{
  for(const change of [{adapter:''},{service:'WireGuardTunnel$Other'},{description:'Tailscale Tunnel'},
    {description:'Wi-Fi'},{address:'100.64.1.2'},{address:'8.8.8.8'},{address:'::1'},{routes:tunnel.routes.slice(1)}])
    assert.equal(wireGuardNetwork({...tunnel,...change}),null);
  const vpn=wireGuardNetwork(tunnel);
  assert.ok(vpn.allows('10.7.0.2'));
  for(const ip of [tunnel.address,'10.7.0.3','8.8.8.8','::ffff:10.7.0.2',home.address])assert.ok(!vpn.allows(ip));
  for(const change of [{adapter:'another'},{address:'10.7.0.4'},{routes:['10.7.0.3/32']}])
    assert.notEqual(vpn.identity,wireGuardNetwork({...tunnel,...change}).identity);
  announcePhone(vpn,1234,()=>true,assert.fail);
});

test('away is independent, off at startup, cancellable and requires a grant and fresh desktop consent',async()=>{
  let saved={grants:[]},consent=0,probes=0;
  const vpn=wireGuardNetwork(tunnel),pending=Promise.withResolvers();
  const app=phoneSettings(()=>consent,{},{load:()=>saved,save:s=>{saved=s;}},async away=>{
    assert.ok(away);
    return ++probes===2?pending.promise:[home,vpn];
  },assert.fail);
  await app.restore();
  assert.equal((await settingsAction(app,'away-on')).away,null);
  assert.equal(probes,0);
  saved.grants=[['hash',1]];
  assert.equal((await settingsAction(app,'away-on')).away,null);
  assert.equal(probes,1);
  consent=1;
  const starting=settingsAction(app,'away-on');
  await settingsAction(app,'away-off');
  pending.resolve([vpn]);
  await starting;
  assert.equal((await settingsAction(app,'status')).away,null);
  app.stop();
});

for(const mode of ['away-on','tailscale-on'])
test('home and '+mode+' share TLS identity, roles, revocation and replay state, never pairing',async t=>{
  const lan={address:'127.0.0.1',identity:'lan',allows:ip=>ip==='127.0.0.1'};
  let vpn={...lan,vpn:true,tailscale:mode==='tailscale-on',identity:mode},saved={grants:[]},stops=0;
  const state={tasks:[{id:'job'}]},ops={save(){},stop(){stops++;}};
  const snapshot=(action,id,guard)=>action?phoneAction(state,ops,id,action,guard):state;
  const app=phoneSettings(async()=>1,snapshot,{load:()=>saved,save:s=>{saved=s;}},async away=>away?[vpn]:[lan]);
  t.after(app.stop);
  const click=action=>settingsAction(app,action);
  const {address}=await click('on');
  const {pair:{pin,code}}=await click('pair');
  const pairRequest=c=>'POST /v1/pair HTTP/1.1\r\nAuthorization: Bearer '+c;
  const {key}=JSON.parse((await pinned(address,pin,pairRequest(code))).split('\r\n\r\n')[1]);
  const {away}=await click(mode);
  assert.ok(away);
  const second=(await click('pair')).pair.code;
  assert.match(await pinned(away,pin,pairRequest(second)),/^HTTP\/1.1 403/);
  assert.equal((await click('status')).pair.code,second);
  const get='GET /v1/tasks HTTP/1.1\r\nAuthorization: Bearer ';
  await assert.rejects(pinned(away,'wrong',get+key),/wrong pin/);
  assert.match(await pinned(away,pin,get+'wrong'),/^HTTP\/1.1 403/);
  assert.match(await pinned(away,pin,get+key),/"role":"look"/);
  const post=(where,action='stop')=>{
    const body=JSON.stringify({sequence:1,action,taskId:'job'});
    return pinned(where,pin,'POST /v1/action HTTP/1.1\r\nAuthorization: Bearer '+key+
      '\r\nContent-Type: application/json\r\nContent-Length: '+body.length,body);
  };
  assert.match(await post(away),/^HTTP\/1.1 403/);
  await click('act-1');
  for(const action of ['merge','publish','github','settings']){
    assert.match(await post(away,action),/^HTTP\/1.1 400/);
    assert.match(await pinned(away,pin,get.replace('tasks',action)+key),/^HTTP\/1.1 404/);
  }
  assert.match(await post(away),/^HTTP\/1.1 200/);
  assert.match(await post(address),/^HTTP\/1.1 409/);
  assert.equal(stops,1);
  assert.equal((await click('away-off')).on,true);
  assert.match(await pinned(address,pin,get+key),/"nextSequence":2/);
  await click('off');
  const remote=(await click(mode)).away;
  assert.equal((await click('pair')).pair,null);
  assert.match(await pinned(remote,pin,get+key),/"role":"act"/);
  await click('look-1');
  assert.match(await post(remote),/^HTTP\/1.1 403/);
  // Another adapter, address or phone is refused for as long as it lasts, also after three checks. The chosen one gets back in.
  const chosen=vpn;vpn={...vpn,identity:'different'};
  for(let i=0;i<4;i++)assert.match(await pinned(remote,pin,get+key),/^HTTP\/1.1 503/);
  assert.match((await click('status')).awayError,/^Paused until (Tailscale|WireGuard) and the phone are connected/);
  vpn=chosen;
  assert.match(await pinned(remote,pin,get+key),/"role":"look"/);
  const status=await click('status');
  assert.deepEqual([status.away,status.awayError],[remote,'']);
  assert.equal((await click('remove-1')).away,null);
  assert.deepEqual(saved.grants,[]);
});

test('a lost VPN pauses, and the listener comes back on its port with the VPN',async t=>{
  t.mock.timers.enable({apis:['setInterval']});
  const vpn={address:'127.0.0.1',identity:'vpn',vpn:true,tailscale:true,allows:ip=>ip==='127.0.0.1'};
  let found=null,probes=0;
  const {access,address,pin,stop,active,reason}=await listenPhone(vpn,async()=>{probes++;return found;},async()=>({tasks:[]}),{grants:[['a'.repeat(64),1,'look']]});
  t.after(stop);
  const minute=async()=>{t.mock.timers.tick(60000);await new Promise(r=>setTimeout(r,60));};
  for(let i=0;i<4;i++)await minute();
  assert.ok(active());assert.match(reason(),/^Paused/);assert.equal(probes,4);
  found=vpn;await minute();
  assert.equal(reason(),'');assert.ok(active());assert.equal(access.list().length,1);
  assert.match(await pinned(address,pin,'GET /v1/tasks HTTP/1.1\r\nAuthorization: Bearer x'),/^HTTP\/1.1 403/);
});

test('authenticated response can outlast the ten second idle timeout',{timeout:20000},async t=>{
  const local={address:'127.0.0.1',identity:'home',allows:ip=>ip==='127.0.0.1'};
  const {access,address,pin,stop}=await listenPhone(local,async()=>local,async()=>{
    await new Promise(resolve=>setTimeout(resolve,11000));
    return [200,{change:{checked:true}}];
  });
  t.after(stop);
  const pair=await pinned(address,pin,'POST /v1/pair HTTP/1.1\r\nAuthorization: Bearer '+access.issue().code);
  const {key}=JSON.parse(pair.split('\r\n\r\n')[1]);
  const reply=await pinned(address,pin,'GET /v1/change/job HTTP/1.1\r\nAuthorization: Bearer '+key);
  assert.match(reply,/^HTTP\/1.1 200/);
  assert.ok(JSON.parse(reply.split('\r\n\r\n')[1]).change.checked);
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

test('desktop intercept cancels navigation, requests only phoneView and stops on exit',async()=>{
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
  for(const route of ['/v1/tasks','/v1/action','/v1/pair','/phone-settings'])assert.ok(await get(ok,route)>=400);
});

test('authorization, rate, body size, media type, strict UTF-8 and request framing',async()=>{
  let now=0,done=0;
  const access=phoneAccess((action,id,guard)=>{
    if(!action)return {phoneSequences:{1:4,2:15}};
    assert.equal(id,1);assert.ok(guard());done++;return [200];
  },()=>now);
  const {code}=access.issue();
  const [,grant]=await access.request({method:'POST',url:'/v1/pair',headers:{host:'pc',authorization:'Bearer '+code}},'pc');
  const headers={host:'pc',authorization:'Bearer '+grant.key};
  const read=()=>access.request({method:'GET',url:'/v1/tasks',headers},'pc');
  const post=(data='{}',extra={},check)=>access.request({
    method:'POST',url:'/v1/action',
    headers:{...headers,'content-type':'application/json','content-length':String(Buffer.byteLength(data)),...extra},
    async *[Symbol.asyncIterator](){yield Buffer.from(data);}
  },'pc',check);
  assert.deepEqual(await read(),[200,{phoneId:1,role:'look',nextSequence:5}]);
  assert.deepEqual(await post(),[403]);
  access.role(1,'act');
  for(const change of [{origin:'null'},{host:'other'},{authorization:'Bearer wrong'},{'transfer-encoding':'chunked'}])
    assert.deepEqual(await post('{}',change),[403]);
  assert.deepEqual(await post('{}',{'content-type':'text/plain'}),[415]);
  assert.deepEqual(await post('{}',{'content-encoding':'gzip'}),[415]);
  for(const data of ['', 'invalid','[]','null','5',Buffer.from([123,34,255,34,58,49,125])])
    assert.deepEqual(await post(data),[400]);
  for(const size of [1,3])assert.deepEqual(await post('{}',{'content-length':String(size)}),[400]);
  assert.deepEqual(await post('{}'+' '.repeat(16383)),[413]);
  assert.equal(done,0);
  assert.deepEqual(await post('{}'+' '.repeat(16382)),[200]);
  now=60000;
  for(let i=0;i<30;i++)assert.deepEqual(await post(),[200]);
  assert.deepEqual(await post(),[429]);assert.equal(done,31);
  for(let i=0;i<89;i++)assert.equal((await read())[0],200);
  assert.deepEqual(await read(),[429]);now+=60000;
  assert.deepEqual(await post('{}',{},()=>false),[503]);
  assert.deepEqual(await post('{}',{},()=>{access.role(1,'look');return true;}),[403]);
  assert.deepEqual(await post(),[403]);access.role(1,'act');
  assert.deepEqual(await post('{}',{},()=>{access.revoke(1);return true;}),[403]);
  assert.deepEqual(await post(),[403]);assert.equal(done,31);
});

test('IPC authorizes each action against its original grant and correlates concurrent replies',async()=>{
  const child=new EventEmitter(),sent=[];
  let send;
  child.postMessage=m=>sent.push(m);
  connectPhones(child,{onBeforeRequest(){}},'',()=>1,null,null,(_,snapshot)=>{
    send=snapshot;return {restore(){},stop(){}};
  });
  let ok=true;
  const one=send({sequence:1},1,()=>ok),two=send({sequence:2},2,()=>true);
  ok=false;
  assert.deepEqual(sent[0],{type:'phoneAction',action:{sequence:1},id:1,phoneId:1});
  for(const id of [2,1]){
    child.emit('message',{type:'phoneAuthorize',id});
    assert.deepEqual(sent.at(-1),{type:'phoneAuthorized',id,ok:id===2});
    child.emit('message',{type:'phoneResult',id,result:[id===2?200:403]});
  }
  assert.deepEqual(await Promise.all([one,two]),[[403],[200]]);
});

test('discovery advertises just the TLS port from the chosen address to its directed broadcast',()=>{
  const sent=[];
  const open=()=>{
    const s=new EventEmitter();
    s.bind=(port,address,ready)=>{assert.equal(port,0);assert.equal(address,home.address);ready();};
    s.setBroadcast=enabled=>assert.ok(enabled);
    s.send=(text,port,address,done)=>{sent.push({text,port,address});done();};
    s.close=()=>{};
    return s;
  };
  announcePhone(home,9876,()=>false,open);
  announcePhone(home,9876,()=>true,open);
  assert.deepEqual(sent,[{text:'BlockDevStudio/1 9876',port:45435,address:'192.168.1.127'}]);
});

test('a changed address on the same subnet retains the pin and key for TLS actions',async t=>{
  const local={address:'127.0.0.1',identity:'home',allows:ip=>ip.startsWith('127.')};
  let current=local,calls=0;
  const session=await listenPhone(local,async()=>current,(action,id,authorized)=>{
    assert.equal(id,1);assert.ok(authorized());assert.deepEqual(action,{sequence:1});calls++;return [200,{ok:true}];
  });
  t.after(session.stop);
  const {access,address,pin}=session;
  const response=await pinned(address,pin,'POST /v1/pair HTTP/1.1\r\nAuthorization: Bearer '+access.issue('act').code);
  const {key}=JSON.parse(response.split('\r\n\r\n')[1]);
  const body='{"sequence":1}',req='POST /v1/action HTTP/1.1\r\nAuthorization: Bearer '+key+'\r\nContent-Type: application/json\r\nContent-Length: '+body.length;
  current={...local,address:'127.0.0.2'};
  await pinned(address,pin,req,body).catch(()=>{});
  assert.equal(calls,0);assert.equal(session.address,address.replace('127.0.0.1','127.0.0.2'));
  await assert.rejects(pinned(session.address,'wrong',req,body),/wrong pin/);
  assert.match(await pinned(session.address,pin,req,body),/^HTTP\/1.1 200/);
  assert.equal(calls,1);
  access.role(1,'look');
  assert.match(await pinned(session.address,pin,req,body),/^HTTP\/1.1 403/);
  access.revoke(1);
  assert.match(await pinned(session.address,pin,req,body),/^HTTP\/1.1 403/);
  assert.equal(calls,1);
});
