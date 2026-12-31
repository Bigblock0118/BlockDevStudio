import {execFile} from 'node:child_process';
import {randomInt} from 'node:crypto';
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
    const verify=async()=>{
      const matches=(await inspect()).filter(n=>n.identity===network.identity);
      return matches.find(n=>n.address===network.address)??matches[0];
    };
    const current=await verify();
    if(closed||cancelled)return;
    if(current?.address!==network.address)throw new Problem('The selected network changed. Select your home connection again.');
    if(!saved.identity)save({identity:identity()});
    session=await start(network,verify,snapshot,{...saved,resume:resume?network.identity:null},(grants,lastId)=>{
      try{save({grants,lastId});}catch(e){failure(e);throw e;}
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
    return {on,address:on?session.address:null,resume:!!saved?.resume,phones:saved?.grants.map(([,id,role='look'])=>({id,role}))||[],
      error:error||session?.reason?.()||'',pair,recover,retry:!saved&&!!error,stopping:!!busy&&cancelled,starting:!!busy&&!cancelled&&!on};
  }
  function updateGrant(action){
    const [op,value]=action.split('-'),id=Number(value);
    if(session?.active()){
      if(op==='remove')session.access.revoke(id);
      else session.access.role(id,op);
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
      if(saved&&(action==='off'||/^(remove|look|act)-\d+$/.test(action))){
        cancelled=true;
        try{
          if(action==='off'){session?.stop();save({resume:null});error='';}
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
      if(action==='on'&&!session?.active()){
        const networks=await inspect();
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
    }catch(e){if(!cancelled)failure(e);}finally{busy.resolve();busy=false;}
    return status();
  }
  return {open,restore,stop(){closed=true;session?.stop();}};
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
