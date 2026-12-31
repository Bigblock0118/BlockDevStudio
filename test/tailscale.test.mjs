import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {tailscalePhones} from '../desktop/tailscale.mjs';
import {homeNetwork,identity,announcePhone} from '../desktop/phone.mjs';
import {phoneSettings} from '../desktop/phone-settings.mjs';

const env={SystemRoot:'C:\\Windows',ProgramFiles:'C:\\Program Files'};
const local={adapter:'guid',address:'100.64.0.1'};
const device=(ID,ip)=>({ID,HostName:ID,Online:true,OS:'android',TailscaleIPs:[ip,'fd00::1']});
const self=device('pc',local.address),one=device('one','100.70.0.2'),two=device('two','100.127.255.254');
const status={BackendState:'Running',Self:self,Peer:{one,two}};
function discover(data=status,adapter=local){
  return tailscalePhones(async(file,args)=>{
    if(file.endsWith('powershell.exe'))return {stdout:adapter?JSON.stringify(adapter):''};
    assert.equal(file,'C:\\Program Files\\Tailscale\\tailscale.exe');
    assert.deepEqual(args,['status','--json']);
    return {stdout:typeof data==='string'?data:JSON.stringify(data)};
  },env);
}

test('Tailscale requires a running Windows service and matching virtual adapter',{skip:process.platform!=='win32'},async()=>{
  await tailscalePhones(async(file,args)=>{
    assert.ok(file.endsWith('\\powershell.exe'));
    const script=`
function Get-Service {param($Name) if ($Name -ne 'Tailscale') {throw 'service'}; $svc}
function Get-NetAdapter {param($Name) if ($Name -ne 'Tailscale') {throw 'adapter'}; $nic}
function Get-NetIPInterface { '{"InterfaceIndex":3,"WeakHostReceive":"Disabled","WeakHostSend":"Disabled"}' | ConvertFrom-Json }
function Get-NetIPAddress { '{"InterfaceIndex":3,"IPAddress":"100.64.0.1"}' | ConvertFrom-Json }
function Inspect-Tailscale {
${args.at(-1)}
}
$nic='{"Status":"Up","HardwareInterface":false,"InterfaceDescription":"Tailscale Tunnel","ifIndex":3,"InterfaceGuid":"guid"}' | ConvertFrom-Json
$svc=$null
if (Inspect-Tailscale) {throw 'missing service'}
$svc='{"Status":"Stopped"}' | ConvertFrom-Json
if (Inspect-Tailscale) {throw 'stopped service'}
$svc.Status='Running'
Inspect-Tailscale
$nic.Status='Down'
if (Inspect-Tailscale) {throw 'down'}
$nic.Status='Up'
$nic.InterfaceDescription='Other'
if (Inspect-Tailscale) {throw 'wrong adapter'}
`;
    const output=execFileSync(file,[...args.slice(0,-1),script],{encoding:'utf8',windowsHide:true,timeout:10000});
    assert.deepEqual(JSON.parse(output),local);
    return {stdout:''};
  },process.env);
});

test('Tailscale uses only exact device IPv4 addresses and rejects unusable status',async()=>{
  const [a,b]=await discover();
  assert.equal(a.address,local.address);
  assert.ok(a.allows('100.70.0.2')&&b.allows('100.127.255.254'));
  for(const ip of [local.address,'100.127.255.254','::ffff:100.70.0.2','192.168.1.4'])assert.ok(!a.allows(ip));
  announcePhone(a,1234,()=>true,assert.fail);
  assert.equal(homeNetwork({...local,category:'Private',physical:true,id:'home',prefix:24}),null);
  for(const change of [{BackendState:'Stopped'},{Self:null},{Self:{...self,Online:false}},{Peer:null},
    {ExitNodeStatus:{}},{Peer:{one:{...one,ExitNode:true}}},{Peer:{one:{...one,Online:false}}},
    {Peer:{one:{...one,Expired:true}}},{Peer:{one:{...one,OS:'linux'}}},
    {Peer:{one:{...one,TailscaleIPs:[],AllowedIPs:['100.70.0.2/32']}}},{Peer:{one,duplicate:one}}])
    assert.deepEqual(await discover({...status,...change}),[]);
  for(const ip of ['100.63.255.255','100.128.0.0','192.168.1.1','8.8.8.8','::1']){
    assert.deepEqual(await discover({...status,Self:device('pc',ip)},{...local,address:ip}),[]);
    assert.deepEqual(await discover({...status,Peer:{bad:device('bad',ip)}}),[]);
  }
  assert.deepEqual(await discover(status,null),[]);
  assert.deepEqual(await discover(status,{...local,address:'100.65.0.3'}),[]);
  await assert.rejects(discover('{broken'),SyntaxError);
  await assert.rejects(tailscalePhones(async()=>{throw Error('missing executable');},env));
});

test('Tailscale selection needs a grant, native choice and consent, and follows only the chosen identity',async t=>{
  const saved={grants:[],identity:identity()};
  let data=status,adapter=local,verify,choices=[],active=false;
  const choose=async(message,detail,buttons)=>{
    if(buttons.length===3)assert.match(buttons[2],/two .*100\.127\.255\.254/);
    else assert.match(detail,/relays cannot decrypt.*pinned TLS/);
    return choices.shift()??assert.fail('unexpected prompt');
  };
  const app=phoneSettings(choose,assert.fail,{load:()=>saved,save:assert.fail},async mode=>{
    assert.equal(mode,'tailscale');
    return discover(data,adapter);
  },async(n,check,snapshot,settings)=>{
    assert.equal(n.address,local.address);
    assert.ok(n.allows(two.TailscaleIPs[0])&&!n.allows(one.TailscaleIPs[0]));
    assert.equal(settings.resume,null);
    verify=check;active=true;
    return {address:n.address+':8765',active:()=>active,stop(){active=false;}};
  });
  t.after(app.stop);
  const click=action=>app.open({url:'http://localhost/phone-settings?action='+action,method:'POST',
    webContentsId:1,frame:{url:'http://localhost/settings'}},'http://localhost',1);
  await app.restore();
  assert.equal((await click('tailscale-on')).away,null);
  saved.grants.push(['hash',1]);
  choices=[0,2,0,2,1];
  assert.equal((await click('tailscale-on')).away,null);
  assert.equal((await click('tailscale-on')).away,null);
  assert.equal((await click('tailscale-on')).away,'100.64.0.1:8765');
  assert.equal((await click('pair')).pair,null);
  data={...status,Peer:{two}};
  assert.ok(await verify());
  for(const peer of [null,{...two,ID:'replacement'},device('two','100.77.0.2'),{...two,Online:false}]){
    data={...status,Peer:{one,peer}};
    assert.equal(await verify(),undefined);
  }
  data=status;
  for(adapter of [{...local,adapter:'other'},null])assert.equal(await verify(),undefined);
  await click('away-off');
  assert.ok(!active);
});
