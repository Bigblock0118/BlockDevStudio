import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once,EventEmitter} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import tls from 'node:tls';
import {homeNetwork,listenPhone,phoneAccess,phoneView} from '../desktop/phone.mjs';
import {phoneSettings,connectPhones} from '../desktop/phone-settings.mjs';

const info={sid:'owner',owner:'owner',category:'Private',physical:true,id:'home',name:'Home',address:'192.168.1.34',prefix:25};
const home=homeNetwork(info);
test('only the designated account on one private physical subnet',()=>{
  for(const change of [{owner:''},{owner:'someone else',name:'Block'},{category:'Public'},{physical:false},{id:''},{prefix:0},
    ...['0.0.0.0','localhost','127.0.0.1','::','172.32.1.1','169.254.1.2','203.0.113.1'].map(address=>({address}))])
    assert.equal(homeNetwork({...info,...change}),null);
  assert.ok(home.allows('192.168.1.126'));
  for(const ip of ['192.168.1.127','192.168.1.128','192.168.1.0',info.address,'10.0.0.1','::ffff:192.168.1.3','8.8.8.8'])
    assert.equal(home.allows(ip),false);
});

test('off until desktop Settings, account/network check and native consent',async()=>{
  const origin='http://127.0.0.1:4317',request={url:origin+'/phone-settings',frame:{url:origin+'/settings#general'},method:'POST',webContentsId:4};
  let calls=0,starts=0,network=null,yes=0;
  const dialog=phoneSettings(async()=>{calls++;return yes;},null,async()=>network,async n=>{
    starts++;assert.equal(n,home);return {active:()=>true,access:{list:()=>[]},stop(){}};
  });
  for(const change of [{method:'GET'},{webContentsId:5},{frame:null},{frame:{url:origin+'/live'}},{frame:{url:'https://example.invalid/settings'}}])
    await dialog.open({...request,...change},origin,4);
  assert.equal(calls,0);
  await dialog.open(request,origin,4);
  network=home;await dialog.open(request,origin,4);assert.equal(starts,0);
  yes=1;await dialog.open(request,origin,4);assert.equal(starts,1);
});

test('exact allowlist including nulls and first-line title redaction',()=>{
  const createdAt='2026-12-30T00:00:00.000Z';
  const project={id:1,name:'Game',path:'private',key:'secret'};
  const task={projectId:1,title:'Review',status:'running',createdAt,prompt:'private',answer:'private',log:'private',files:['private'],key:'private'};
  const view=tasks=>phoneView({projects:[project],tasks});
  for(const title of ['Rain: fix','Fix: controls','UI/UX pass','Review']){
    const row=view([{...task,title,log:title,answer:title,prompt:'Please '+title}]).tasks[0];
    assert.equal(row.title,title);
  }
  assert.equal(phoneView({projects:[{name:'Game: Part 2'}],tasks:[]}).projects[0].name,'Game: Part 2');
  assert.deepEqual(view([task]),{projects:[{name:'Game'}],tasks:[{project:'Game',title:'Review',status:'running',createdAt,startedAt:null,finishedAt:null}]});
  for(const title of ['private','private…','Check: private','C:\\private','/private','token=abc',{value:'private'}])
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
  assert.match(await pinned(address,pin,read),/"projects":\[\],"tasks":\[\]/);
  assert.match(await pinned(address,pin,'GET /api/bootstrap HTTP/1.1'),/^HTTP\/1.1 404/);
  await assert.rejects(fetch('http://'+address+'/v1/tasks'));
  current={...local,identity:'different'};
  assert.equal(await pinned(address,pin,read).catch(()=>''),'');
  assert.equal(session.active(),false);assert.deepEqual(access.list(),[]);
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
});

test('desktop intercept cancels navigation, requests only phoneView and stops on exit',async()=>{
  const child=new EventEmitter(),origin='http://127.0.0.1:4317';
  let intercept,opened,read,stopped=false;
  const web={onBeforeRequest(filter,fn){assert.deepEqual(filter.urls,['http://127.0.0.1/phone-settings']);intercept=fn;}};
  connectPhones(child,web,origin,()=>4,null,(_,snapshot)=>{
    read=snapshot;
    return {open:(...args)=>{opened=args;},stop:()=>{stopped=true;}};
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
  for(const route of ['/v1/tasks','/v1/pair','/phone-settings'])assert.ok(await get(ok,route)>=400);
});
