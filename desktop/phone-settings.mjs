import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {identity,homeNetwork,listenPhone} from './phone.mjs';

import {readFileSync,writeFileSync,renameSync} from 'node:fs';
import {join} from 'node:path';
import {pairingQR} from './pairing-qr.mjs';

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
class Problem extends Error {}
class Unreadable extends Problem {}
async function probe(){
  if(process.platform!=='win32')throw new Problem('Android pairing requires Windows.');
  const {stdout}=await promisify(execFile)(process.env.SystemRoot+'\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    ['-NoProfile','-NonInteractive','-Command',policy],{windowsHide:true,timeout:8000});
  return stdout.trim().split(/\r?\n/).filter(Boolean).map(line=>homeNetwork(JSON.parse(line))).filter(Boolean);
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
        if(!Array.isArray(state.grants)||!state.grants.every(g=>Array.isArray(g)&&/^[a-f0-9]{64}$/.test(g[0])&&Number.isInteger(g[1]))||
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
  let session,busy=false,closed=false,saved,error='',pair,cancelled=false,recover=false;
  function save(change){
    const next={...saved,...change};
    store.save(next);saved=next;
  }
  function failure(e){
    session?.stop();
    recover=e instanceof Unreadable;
    error=e instanceof Problem?e.message:e.killed?'The Windows network check timed out. Try again.':
      e.code==='EACCES'?'Windows blocked the listener. Check private network permissions.':'Could not verify the network or open the listener. Check your connection.';
  }
  async function enable(network,resume){
    const verify=async()=>(await inspect()).find(n=>n.identity===network.identity&&n.address===network.address);
    const current=await verify();
    if(closed||cancelled)return;
    if(!current)throw new Problem('The selected network changed. Select your home connection again.');
    if(!saved.identity)save({identity:identity()});
    session=await start(network,verify,snapshot,{...saved,resume:resume?network.identity:null},grants=>{
      try{save({grants});}catch(e){failure(e);throw e;}
    });
    if(closed||cancelled){session.stop();return;}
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
        const network=(await inspect()).find(n=>n.identity===saved.resume);
        if(cancelled||closed)return;
        if(!network)throw new Problem('Saved home network unavailable. Choose your home connection to turn on access.');
        await enable(network,true);
      }
    }catch(e){if(!cancelled)failure(e);}finally{busy.resolve();busy=false;}
  }
  function status(){
    const on=!!session?.active();
    if(!on||!session.access.pending())pair=null;
    return {on,controls:on?session.access.controls():[],address:on?session.address:null,resume:!!saved?.resume,ids:saved?.grants.map(([,id])=>id)||[],
      error:error||session?.reason?.()||'',pair,recover,retry:!saved&&!!error,stopping:!!busy&&cancelled,starting:!!busy&&!cancelled&&!on};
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
      if(saved&&(action==='off'||/^remove-\d+$/.test(action))){
        cancelled=true;
        try{
          if(action==='off'){session?.stop();save({resume:null});error='';}
          else if(session?.active())session.access.revoke(Number(action.slice(7)));
          else save({grants:saved.grants.filter(([,id])=>id!==Number(action.slice(7)))});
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
          const fresh={grants:[]};
          store.save(fresh);saved=fresh;recover=false;error='';session=null;
        }
        return {...status(),starting:false};
      }
      saved??=store.load();
      if(action==='on'&&!session?.active()){
        const networks=await inspect();
        if(cancelled||closed)return {...status(),stopping:false};
        if(!networks.length)throw new Problem('Connect to a physical home network marked Private in Windows with a private IPv4 address.');
        const index=networks.length===1?0:await choose('Choose your trusted home network','Only this connection will accept phones.',['Cancel',...networks.map(n=>n.name+' ('+n.address+')')])-1;
        const network=networks[index];
        if(network&&!cancelled&&!closed){
          const yes=await choose('Enable Android access on '+network.name+' ('+network.address+')?',
            'Phones can read project names, task titles (often the first line of a prompt), statuses and times. Only enable on a trusted home network.',
            ['Cancel','Enable once','Enable and resume on this network']);
          if(!cancelled&&!closed&&(yes===1||yes===2))await enable(network,yes===2);
        }
      }else if(action==='off'){
        session?.stop();session=null;save({resume:null});error='';
      }else if(action==='pair'&&session?.active()){
        const {code,id}=session.access.issue(),{pin,address}=session;
        const [host,port]=address.split(':');
        const uri='blockdevstudio://pair?address='+host+'&port='+port+'&sha256='+pin.replaceAll(':','')+'&code='+code;
        pair={code,id,pin,grid:pairingQR(uri)};
      }else if(session?.active()&&/^(allow|restrict)-\d+$/.test(action)){
        const n=Number(action.split('-')[1]);
        if(action.startsWith('restrict'))session.access.allow(n,false);
        else if(session.access.list().includes(n)){
          const yes=await choose('Allow phone '+n+' to start and approve work?',
            'Until access stops, this phone can run saved jobs with desktop permissions, send context to providers and add reviewed changes locally without another desktop confirmation.',['Cancel','Allow']);
          if(yes===1&&session.active()&&!closed&&!cancelled)session.access.allow(n,true);
        }
      }else if(/^remove-\d+$/.test(action)){
        const n=Number(action.slice(7));
        if(session?.active())session.access.revoke(n);
        else save({grants:saved.grants.filter(([,id])=>id!==n)});
      }
    }catch(e){if(!cancelled)failure(e);}finally{busy.resolve();busy=false;}
    return status();
  }
  return {open,restore,stop(){closed=true;session?.stop();}};
}

export function connectPhones(child,webRequest,origin,getId,choose,store,create=phoneSettings){
  // Correlate concurrent work requests separately from the shared read-only snapshot.
  let sequence=0;
  function work(command){
    const id=++sequence;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>finish(),9000);
      function finish(result){
        clearTimeout(timer);child.off('message',receive);
        if(result)resolve(result);else reject(Error('No work reply'));
      }
      function receive(m){if(m?.type==='phoneWork'&&m.id===id)finish(m.result);}
      child.on('message',receive);child.postMessage({type:'phoneWork',id,command});
    });
  }
  let reading=null;
  function phoneSnapshot(command){
    if(command)return work(command);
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
