import {execFile} from 'node:child_process';
import {randomInt} from 'node:crypto';
import {promisify} from 'node:util';
import {identity,homeNetwork,wireGuardNetwork,phoneAccess,listenPhone} from './phone.mjs';

import {readFileSync,writeFileSync,renameSync} from 'node:fs';
import {join} from 'node:path';
import {pairingQR} from './pairing-qr.mjs';
import {tailscalePhones} from './tailscale.mjs';

const policy=String.raw`
$ErrorActionPreference='Stop'
$physical=Get-NetAdapter -Physical | Where-Object Status -eq 'Up'
foreach ($p in Get-NetConnectionProfile) {
  $adapter=$physical | Where-Object ifIndex -eq $p.InterfaceIndex
  if ($p.NetworkCategory -ne 'Private' -or !$adapter.InterfaceGuid) {continue}
  foreach ($a in Get-NetIPAddress -InterfaceIndex $p.InterfaceIndex -AddressFamily IPv4 -AddressState Preferred -ErrorAction SilentlyContinue) {
    [ordered]@{physical=$true;category=[string]$p.NetworkCategory;name=$p.Name;id=$p.InstanceID;adapter=[string]$adapter.InterfaceGuid;address=$a.IPAddress;prefix=$a.PrefixLength} | ConvertTo-Json -Compress
  }
}`;
export const vpnPolicy=String.raw`
$ErrorActionPreference='Stop'
$services=Get-Service -Name 'WireGuardTunnel$*' -ErrorAction SilentlyContinue | Where-Object Status -eq 'Running'
if (!$services) {return}
$addresses=Get-NetIPAddress -AddressFamily IPv4 -AddressState Preferred
$interfaces=Get-NetIPInterface -AddressFamily IPv4 -ConnectionState Connected
if ($interfaces | Where-Object WeakHostReceive -ne 'Disabled') {return}
foreach ($n in Get-NetAdapter | Where-Object Status -eq 'Up') {
  $service=$services | Where-Object Name -eq ('WireGuardTunnel$'+$n.Name)
  if (!$service -or $n.HardwareInterface -ne $false) {continue}
  $ip=$interfaces | Where-Object InterfaceIndex -eq $n.ifIndex
  if (!$ip -or $ip.WeakHostSend -ne 'Disabled') {continue}
  $routes=@(Get-NetRoute -InterfaceIndex $n.ifIndex -AddressFamily IPv4 -NextHop '0.0.0.0' -Protocol NetMgmt -ErrorAction SilentlyContinue | Select-Object -ExpandProperty DestinationPrefix)
  foreach ($a in $addresses | Where-Object InterfaceIndex -eq $n.ifIndex) {
    if (@($addresses | Where-Object IPAddress -eq $a.IPAddress).Count -ne 1) {continue}
    [ordered]@{name=$n.Name;service=$service.Name;description=$n.InterfaceDescription;adapter=[string]$n.InterfaceGuid;address=$a.IPAddress;routes=$routes} | ConvertTo-Json -Compress
  }
}`;
class Problem extends Error {}
class Unreadable extends Problem {}
async function probe(vpn=false){
  if(process.platform!=='win32')throw new Problem('Android pairing requires Windows.');
  if(vpn==='tailscale')return tailscalePhones();
  const {stdout}=await promisify(execFile)(process.env.SystemRoot+'\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    ['-NoProfile','-NonInteractive','-Command',vpn?vpnPolicy:policy],{windowsHide:true,timeout:8000});
  return stdout.trim().split(/\r?\n/).filter(Boolean).map(line=>(vpn?wireGuardNetwork:homeNetwork)(JSON.parse(line))).filter(Boolean);
}

export function phoneStore(dir,storage){
  const file=join(dir,'phones.bin');
  function ready(){
    if(!storage.isEncryptionAvailable())throw new Problem('Windows encryption is unavailable. Pairing requires encrypted storage.');
  }
  return {
    load(){
      ready();
      let bytes;
      try{bytes=readFileSync(file);}
      catch(e){
        if(e.code==='ENOENT')return {grants:[]};
        throw new Problem('Cannot open saved phones. The file may be locked. Try again.');
      }
      try{
        const state=JSON.parse(storage.decryptString(bytes));
        if(!Array.isArray(state.grants)||!state.grants.every(g=>Array.isArray(g)&&/^[a-f0-9]{64}$/.test(g[0])&&Number.isSafeInteger(g[1])&&[undefined,'look','act'].includes(g[2]))||
          state.lastId!==undefined&&!Number.isSafeInteger(state.lastId)||
          (state.grants.length||state.resume)&&!state.identity?.key)throw Error();
        return state;
      }catch{
        throw new Unreadable('Cannot read saved phones. Try the original Windows profile or forget all phones and pair again.');
      }
    },
    save(state){
      ready();
      try{
        writeFileSync(file+'.tmp',storage.encryptString(JSON.stringify(state)),{mode:0o600});
        renameSync(file+'.tmp',file);
      }catch{throw new Problem('Could not save encrypted phone settings. Check the app data folder and free space.');}
    }
  };
}

export function fromSettings(request,origin,id){
  if(!id||request.webContentsId!==id||request.method!=='POST'||!request.url.startsWith(origin+'/phone-settings?')||!request.frame)return false;
  const page=new URL(request.frame.url);
  return page.origin===origin&&['/settings','/setup'].includes(page.pathname);
}

export function phoneSettings(choose,snapshot,store,inspect=probe,start=listenPhone){
  let session,away,busy=false,closed=false,saved,error='',pair,cancelled=false,recover=false,startingAway=false;
  function save(change){
    const next={...saved,...change};
    store.save(next);saved=next;
  }
  function failure(e,both=false){
    if(both||!startingAway)session?.stop();
    if(both||startingAway)away?.stop();
    recover=e instanceof Unreadable;
    error=e instanceof Problem?e.message:e.killed?'The Windows network check timed out. Try again.':
      e.code==='EACCES'?'Windows blocked the listener. Check private network permissions.':'Could not verify the network or open the listener. Check your connection.';
  }
  async function enable(network,resume){
    const vpn=!!network.vpn;
    const verify=async()=>{
      const matches=(await inspect(network.tailscale?'tailscale':vpn)).filter(n=>!!n.vpn===vpn&&n.identity===network.identity);
      return matches.find(n=>n.address===network.address)??matches[0];
    };
    const current=await verify();
    if(closed||cancelled)return;
    if(current?.address!==network.address)throw new Problem('The selected network changed. Select your connection again.');
    if(vpn&&!saved.identity)throw new Problem('Pair a phone on your home network first.');
    if(!saved.identity)save({identity:identity()});
    const persist=(grants,lastId)=>{
      try{save({grants,lastId});}catch(e){failure(e,true);throw e;}
    };
    const other=vpn?session:away;
    const access=other?.active()?other.access:phoneAccess(snapshot,Date.now,saved.grants,persist,saved.lastId);
    const listener=await start(network,verify,snapshot,{...saved,resume:resume?network.identity:null},persist,access);
    if(closed||cancelled){listener.stop();return;}
    if(vpn){away=listener;away.provider=network.tailscale?'Tailscale':'WireGuard';error='';return;}
    session=listener;
    save({port:Number(session.address.split(':')[1]),resume:resume?network.identity:null});
    error='';
  }
  async function restore(){
    busy=Promise.withResolvers();
    cancelled=false;
    try{
      saved=store.load();
      recover=false;error='';
      if(saved.resume){
        const network=(await inspect()).find(n=>!n.vpn&&n.identity===saved.resume);
        if(cancelled||closed)return;
        if(!network)throw new Problem('Saved home network unavailable. Choose your home connection to turn on access.');
        await enable(network,true);
      }
    }catch(e){if(!cancelled)failure(e);}finally{busy.resolve();busy=false;}
  }
  function status(){
    const on=!!session?.active();
    if(!on||!session.access.pending())pair=null;
    return {on,address:on?session.address:null,away:away?.active()?away.address:null,awayProvider:away?.provider,awayError:away?.reason?.()||'',startingAway,
      resume:!!saved?.resume,phones:saved?.grants.map(([,id,role='look'])=>({id,role}))||[],
      error:error||session?.reason?.()||'',pair,recover,retry:!saved&&!!error,stopping:!!busy&&cancelled,starting:!!busy&&!cancelled&&!on};
  }
  function updateGrant(action){
    const [op,value]=action.split('-'),id=Number(value);
    const live=session?.active()?session:away;
    if(live?.active()){
      if(op==='remove')live.access.revoke(id);
      else live.access.role(id,op);
      if(!saved.grants.length){away?.stop();away=null;}
    }else{
      const grants=saved.grants.filter(g=>op!=='remove'||g[1]!==id).map(g=>g[1]===id?[g[0],id,op]:g);
      save({grants,lastId:Math.max(id,saved.lastId||0)});
    }
  }
  async function open(request,origin,id){
    if(closed||!fromSettings(request,origin,id))return;
    const action=new URL(request.url).searchParams.get('action');
    if(action==='status')return status();
    if(busy){
      if(cancelled&&action==='on'){
        await busy.promise;
        return open(request,origin,id);
      }
      if(saved&&(action==='off'||action==='away-off'||/^(remove|look|act)-\d+$/.test(action))){
        cancelled=true;
        try{
          if(action==='off'){session?.stop();save({resume:null});error='';}
          else if(action==='away-off'){away?.stop();away=null;error='';}
          else updateGrant(action);
        }catch(e){failure(e);}
      }
      return status();
    }
    if(action==='retry'&&!saved){await restore();return status();}
    cancelled=false;
    busy=Promise.withResolvers();
    try{
      if(action==='reset'&&recover){
        const yes=await choose('Forget all phones and start again?','This replaces the unreadable pairing file and desktop identity. Every phone will need to pair again.',['Cancel','Forget all phones']);
        if(yes===1&&!closed&&!cancelled){
          const fresh={grants:[],lastId:randomInt(1_000_000,2**46)};
          store.save(fresh);saved=fresh;recover=false;error='';session=null;
        }
        return {...status(),starting:false};
      }
      saved??=store.load();
      if(action==='tailscale-on'&&!away?.active()&&saved.grants.length){
        startingAway=true;
        const phones=(await inspect('tailscale')).filter(n=>n.vpn&&n.tailscale);
        if(cancelled||closed)return {...status(),startingAway:false};
        if(!phones.length)throw new Problem('Check that Tailscale is running on this PC and the Android phone, with no exit node selected.');
        const choice=await choose('Choose your paired Android phone','Compare the Tailscale address with the one on your phone. Only the selected address will be accepted.',['Cancel',...phones.map(n=>n.name)]);
        const phone=phones[choice-1];
        if(phone&&!cancelled&&!closed){
          const yes=await choose('Allow '+phone.name+' through Tailscale?',
            'For up to 23 hours the phone keeps its paired role. Tailscale may relay encrypted traffic. Its relays cannot decrypt it. The app also uses pinned TLS inside Tailscale. No public tunnel, Serve, Funnel, exit node or subnet route is used. Tailscale settings stay unchanged.',
            ['Cancel','Enable away access']);
          if(yes===1&&!closed&&!cancelled)await enable(phone,false);
        }
      }else if(action==='away-on'&&!away?.active()&&saved.grants.length){
        startingAway=true;
        const networks=(await inspect(true)).filter(n=>n.vpn===true&&!n.tailscale);
        if(cancelled||closed)return {...status(),startingAway:false};
        if(!networks.length)throw new Problem('Start a direct WireGuard tunnel with a private IPv4 /32 route for the phone.');
        const index=networks.length===1?0:await choose('Choose WireGuard connection','Use a direct tunnel only.',['Cancel',...networks.map(n=>n.name+' ('+n.address+')')])-1;
        const network=networks[index];
        if(network&&!cancelled&&!closed){
          const yes=await choose('Allow paired phones on '+network.name+' ('+network.address+')?',
            'For up to 23 hours, paired phones keep their current roles over WireGuard. Use only a direct connection. Never forward the app port or use a relay.',['Cancel','Enable away access']);
          if(yes===1&&!closed&&!cancelled)await enable(network,false);
        }
      }else if(action==='away-off'){
        away?.stop();away=null;error='';
      }else if(action==='on'&&!session?.active()){
        const networks=(await inspect()).filter(n=>!n.vpn);
        if(cancelled||closed)return {...status(),stopping:false};
        if(!networks.length)throw new Problem('Connect to a physical home network marked Private in Windows with a private IPv4 address.');
        const index=networks.length===1?0:await choose('Choose your trusted home network','Only this connection will accept phones.',['Cancel',...networks.map(n=>n.name+' ('+n.address+')')])-1;
        const network=networks[index];
        if(network&&!cancelled&&!closed){
          const yes=await choose('Enable Android access on '+network.name+' ('+network.address+')?',
            'Phones can read project names, task titles, questions, commands, answers, change diffs, board cards with their notes, and the agents with their usage. Can act phones can run tasks, approve steps and add checked changes. Only enable on a trusted home network.',
            ['Cancel','Enable once','Enable and resume on this network']);
          if(!cancelled&&!closed&&(yes===1||yes===2))await enable(network,yes===2);
        }
      }else if(action==='off'){
        session?.stop();session=null;save({resume:null});error='';
      }else if(action==='pair'&&session?.active()){
        const choice=await choose('What can this phone do?','Both see tasks, changes, board cards, and agents with their usage. Can act includes starting tasks, approving commands and adding checked changes.',['Cancel','Look only','Can act']);
        if(cancelled||closed||!session.active()||![1,2].includes(choice))return status();
        const role=choice===2?'act':'look';
        const {code,id}=session.access.issue(role),{pin,address}=session;
        const [host,port]=address.split(':');
        const uri='blockdevstudio://pair?address='+host+'&port='+port+'&sha256='+pin.replaceAll(':','')+'&code='+code;
        pair={code,id,pin,role,grid:pairingQR(uri)};
      }else if(/^(remove|look|act)-\d+$/.test(action)){
        updateGrant(action);
      }
    }catch(e){if(!cancelled)failure(e);}finally{busy.resolve();busy=false;startingAway=false;}
    return status();
  }
  return {open,restore,stop(){closed=true;session?.stop();away?.stop();}};
}

export function connectPhones(child,webRequest,origin,getId,choose,store,create=phoneSettings){
  let reading=null,nextId=0;
  const pending=new Map();
  child.on('message',m=>{
    const job=pending.get(m?.id);
    if(!job)return;
    if(m.type==='phoneAuthorize')child.postMessage({type:'phoneAuthorized',id:m.id,ok:job.authorized()});
    if(m.type==='phoneResult')job.finish(m.result);
  });
  function phoneSnapshot(action,phoneId,authorized,taskId,studio){
    if(action||taskId||studio)return new Promise(resolve=>{
      const id=++nextId;
      const timer=setTimeout(()=>finish([503]),30000);
      function finish(result){clearTimeout(timer);pending.delete(id);resolve(result);}
      pending.set(id,{authorized,finish});
      child.postMessage(studio?{type:'phoneStudio',id}:taskId?{type:'phoneChange',id,taskId}:{type:'phoneAction',id,action,phoneId});
    });
    if(reading)return reading;
    reading=new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>finish(),5000);
      function finish(data){
        clearTimeout(timer);child.off('message',receive);
        if(data)resolve(data);else reject(Error('No snapshot'));
      }
      function receive(m){if(m?.type==='phoneView')finish(m.view);}
      child.on('message',receive);child.postMessage('phoneView');
    }).finally(()=>{reading=null;});
    return reading;
  }
  const phones=create(choose,phoneSnapshot,store);
  void phones.restore();
  child.once('exit',phones.stop);
  webRequest.onBeforeRequest({urls:['http://127.0.0.1/phone-settings*']},(request,done)=>{
    const frame=request.frame;
    void phones.open(request,origin,getId()).then(state=>{
      if(!state||frame.detached)return;
      return frame.executeJavaScript("if(location.origin==="+JSON.stringify(origin)+"&&['/settings','/setup'].includes(location.pathname))dispatchEvent(new CustomEvent('phone-state',{detail:"+JSON.stringify(state)+"}))");
    }).catch(()=>{});
    done({cancel:true});
  });
}
