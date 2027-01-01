import {createHash,generateKeyPairSync,randomBytes,sign,X509Certificate} from 'node:crypto';
import {createServer} from 'node:https';
import {isIPv4} from 'node:net';
import {networkInterfaces} from 'node:os';
import {createSocket} from 'node:dgram';
export {phoneView} from './phone-view.mjs';

const privateIP=ip=>isIPv4(ip)&&/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
const number=ip=>ip.split('.').reduce((n,b)=>n*256+Number(b),0);
export function homeNetwork(info){
  if(!info||info.category!=='Private'||info.physical!==true||!info.id||!info.adapter||
    !privateIP(info.address)||!Number.isInteger(info.prefix)||info.prefix<8||info.prefix>30)return null;
  const size=2**(32-info.prefix),base=Math.floor(number(info.address)/size)*size;
  const inside=ip=>privateIP(ip)&&number(ip)>base&&number(ip)<base+size-1;
  if(!inside(info.address))return null;
  const identity=JSON.stringify([info.id,info.adapter,base,info.prefix]);
  const broadcast=[24,16,8,0].map(shift=>((base+size-1)>>>shift)&255).join('.');
  return {address:info.address,name:info.name,identity,broadcast,allows:ip=>ip!==info.address&&inside(ip)};
}

// Require individual on-link peer routes. A default route or a routed LAN
// behind a VPN peer is not a list of phone addresses.
export function wireGuardNetwork(info){
  if(!info?.adapter||!info.name||info.service!=='WireGuardTunnel$'+info.name||
    !/^WireGuard Tunnel( #\d+)?$/.test(info.description)||!privateIP(info.address)||!Array.isArray(info.routes))return null;
  const peers=new Set();
  for(const route of info.routes){
    const ip=/^([\d.]+)\/32$/.exec(route)?.[1];
    if(privateIP(ip)&&ip!==info.address)peers.add(ip);
  }
  if(!peers.size)return null;
  return {vpn:true,name:info.name,address:info.address,allows:ip=>peers.has(ip),
    identity:JSON.stringify(['WireGuard',info.adapter,info.address,[...peers].sort()])};
}

// Encode just the fixed X.509 template. Node generates and signs with an ephemeral P-256 key.
function der(tag,...items){
  const b=Buffer.concat(items),n=b.length;
  return Buffer.concat([Buffer.from([tag,...(n<128?[n]:n<256?[129,n]:[130,n>>8,n&255])]),b]);
}
const sequence=(...items)=>der(48,...items);
export function identity(){
  const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  const algorithm=Buffer.from('300a06082a8648ce3d040302','hex'); // ecdsa-with-SHA256
  const name=sequence(der(49,sequence(Buffer.from('0603550403','hex'),der(12,Buffer.from('BlockDevStudio')))));
  const date=ms=>der(23,Buffer.from(new Date(ms).toISOString().replace(/\D/g,'').slice(2,14)+'Z'));
  const now=Date.now(),valid=sequence(date(now-60000),date(now+3650*86400000));
  const serial=der(2,Buffer.from([1]),randomBytes(15));
  const version=der(0xa0,der(2,Buffer.from([2]))); // Explicit X.509 v3
  const body=sequence(version,serial,algorithm,name,valid,name,publicKey.export({format:'der',type:'spki'}));
  const leaf=new X509Certificate(sequence(body,algorithm,der(3,Buffer.from([0]),sign('sha256',body,privateKey))));
  return {cert:leaf.toString(),key:privateKey.export({type:'pkcs8',format:'pem'}),pin:leaf.fingerprint256};
}

const digest=s=>createHash('sha256').update(s).digest('hex');
async function readAction(req,size){
  const chunks=[];
  let bytes=0;
  for await(const chunk of req){
    bytes+=chunk.length;
    if(bytes>size)throw Error();
    chunks.push(chunk);
  }
  if(bytes!==size)throw Error();
  const action=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
  if(!action||typeof action!=='object'||Array.isArray(action))throw Error();
  return action;
}

export function phoneAccess(snapshot,now=Date.now,grants=[],save=()=>{},lastId=0){
  const phones=new Map(grants.map(([hash,id,role='look'])=>[hash,{id,role}]));
  const persist=()=>save([...phones].map(([hash,{id,role}])=>[hash,id,role]),serial);
  let pending,serial=Math.max(lastId,...grants.map(g=>g[1]));
  return {
    list:()=>[...phones.values()].map(p=>p.id),
    revoke(id){for(const [hash,p] of phones)if(p.id===id)phones.delete(hash);persist();},
    role(id,role){
      for(const [hash,p] of phones)if(p.id===id)phones.set(hash,{id,role});
      persist();
    },
    pending:()=>pending&&now()<pending.expires,
    clear(){pending=null;phones.clear();},
    cancelPair(){pending=null;},
    issue(role='look'){
      const code=randomBytes(10).toString('hex');
      pending={hash:digest(code),expires:now()+120000,left:5,role};
      return {code,id:++serial};
    },
    async request(req,host,check=()=>true,active=()=>true){
      const h=req.headers,size=Number(h['content-length']??0);
      const act=req.method==='POST'&&req.url==='/v1/action';
      if(h.host!==host||h.origin!==undefined||h['transfer-encoding']!==undefined||!act&&size!==0)return [403];
      const hash=digest(/^Bearer ([\w-]+)$/.exec(h.authorization)?.[1]||'');
      if(req.method==='POST'&&req.url==='/v1/pair'){
        if(!pending||now()>=pending.expires)return [403];
        if(hash!==pending.hash){if(!--pending.left)pending=null;return [403];}
        const candidate=pending;
        if(!await check())return [503];
        if(candidate!==pending||now()>=candidate.expires)return [403];
        pending=null;
        const key=randomBytes(32).toString('base64url');
        phones.set(digest(key),{id:serial,role:candidate.role});
        try{persist();}catch{phones.delete(digest(key));return [503];}
        return [201,{key}];
      }
      const detail=/^\/v1\/change\/([\w-]{1,80})$/.exec(req.url);
      const studio=req.url==='/v1/studio';
      if(!act&&(req.method!=='GET'||req.url!=='/v1/tasks'&&!studio&&!detail))return [404];
      const phone=phones.get(hash);
      if(!phone||act&&phone.role!=='act')return [403];
      if(!phone.until||now()>=phone.until){phone.until=now()+60000;phone.requests=phone.actions=0;}
      if(++phone.requests>120)return [429];
      let action;
      if(act){
        if(++phone.actions>30)return [429];
        if(size>16384)return [413];
        if(!Number.isInteger(size)||size<1)return [400];
        if(h['content-type']!=='application/json'||h['content-encoding']!==undefined)return [415];
        try{action=await readAction(req,size);}catch{return [400];}
      }
      if(!await check()||!active())return [503];
      // A downgrade or removal during body upload or the network probe invalidates this grant.
      if(phones.get(hash)!==phone)return [403];
      // The desktop can spend 30 seconds applying an authenticated request.
      req.socket?.setTimeout(35000);
      if(act){
        const result=await snapshot(action,phone.id,()=>active()&&phones.get(hash)===phone);
        return phones.get(hash)===phone?result:[403];
      }
      if(detail||studio){
        const result=await snapshot(null,phone.id,null,detail?.[1],studio);
        return phones.get(hash)!==phone?[403]:result;
      }
      const {phoneSequences,...view}=await snapshot();
      const result=[200,{...view,role:phone.role,phoneId:phone.id,nextSequence:(phoneSequences?.[phone.id]||0)+1}];
      return phones.get(hash)===phone?result:[403];
    }
  };
}

export async function bindPhone(bind,port){
  try{await bind(port||0);}catch(e){
    if(!port||!['EADDRINUSE','EACCES'].includes(e.code))throw e;
    await bind(0);
  }
}

// This is an untrusted address hint. No key, pin, pairing code or device ID goes on UDP.
export function announcePhone(network,port,active,open=createSocket){
  if(!network.broadcast)return;
  const socket=open('udp4');
  const close=()=>{try{socket.close();}catch{}};
  socket.on('error',close);
  socket.bind(0,network.address,()=>{
    if(!active())return close();
    try{
      socket.setBroadcast(true);
      socket.send('BlockDevStudio/1 '+port,45435,network.broadcast,close);
    }catch{close();}
  });
}

export async function listenPhone(network,probe,snapshot,saved={},save,shared){
  const {cert,key,pin}=saved.identity??identity(),access=shared??phoneAccess(snapshot,Date.now,saved.grants,save,saved.lastId),sockets=new Set();
  let checking,stopped=false,address,failures=0,reason='',rebinding=false;
  const server=createServer({cert,key,minVersion:'TLSv1.3',handshakeTimeout:5000,headersTimeout:5000,maxHeaderSize:4096,requestTimeout:10000},async(req,res)=>{
    const socket=req.socket;
    if(!network.allows(socket.remoteAddress)||socket.localAddress!==network.address)return socket.destroy();
    try{
      const [status,body]=network.vpn&&req.url==='/v1/pair'?[403]:
        await access.request(req,address,check,()=>!stopped&&!socket.destroyed);
      const json=JSON.stringify(body)??'';
      res.writeHead(status,{'Content-Type':'application/json','Content-Length':Buffer.byteLength(json),'Cache-Control':'no-store',Connection:'close'});
      res.end(json);
    }catch{if(!res.headersSent)res.writeHead(503,{Connection:'close'});res.end();}
  });
  server.maxConnections=12;
  server.setTimeout(10000,socket=>socket.destroy());
  server.on('connection',s=>{
    if(stopped||!network.allows(s.remoteAddress))return s.destroy();
    sockets.add(s);s.once('close',()=>sockets.delete(s));
  });
  function stop(message=''){
    if(stopped)return;
    reason=message;
    stopped=true;clearInterval(timer);clearTimeout(expiry);
    if(!shared)access.clear();
    else if(!network.vpn)access.cancelPair();
    server.close();for(const s of sockets)s.destroy();
  }
  function missed(){
    // Away from home nobody can turn it on again, and phones sleep. So a lost VPN only pauses access: every request
    // is refused until a check finds the very same adapter, addresses and phone.
    if(++failures>=3&&!network.vpn)stop('Could not verify the home network three times. Reconnect and turn access on again.');
    return false;
  }
  function check(){
    return checking??=probe().then(async n=>{
      if(stopped)return false;
      if(!n)return missed();
      const paused=failures;failures=0;
      if(n.identity!==network.identity)stop('The network changed. Turn access on again.');
      else if(n.address!==network.address){
        const port=server.address().port;
        access.cancelPair();
        for(const s of sockets)s.destroy();
        server.close();
        network=n;
        try{
          await bind(port);
          if(stopped){server.close();return false;}
          address=n.address+':'+port;
          announcePhone(network,port,()=>!stopped);
        }catch{stop('Could not move phone access to the new address. Turn access on again.');}
        return false;
      }
      else if(network.vpn&&paused&&!sockets.size){
        // Windows may have dropped the listener with the adapter.
        rebinding=true;server.close();
        try{await bind(Number(address.split(':')[1]));}catch{return missed();}finally{rebinding=false;}
        if(stopped){server.close();return false;}
      }
      return !stopped;
    }).catch(missed).finally(()=>{checking=null;});
  }
  const bind=port=>new Promise((resolve,reject)=>{
    server.once('error',reject);
    server.listen({host:network.address,port,exclusive:true},()=>{server.off('error',reject);resolve();});
  });
  await bindPhone(bind,saved.port);
  address=network.address+':'+server.address().port;
  let ticks=0;
  const timer=setInterval(()=>{
    try{
      if(++ticks%6===0||failures&&!network.vpn||!Object.values(networkInterfaces()).flat().some(i=>i.address===network.address))
        void check().then(ok=>{if(ok&&!stopped&&access.list().length)announcePhone(network,server.address().port,()=>!stopped);});
    }catch{void check();}
  },10000),expiry=saved.resume?null:setTimeout(()=>stop('The 23-hour session ended. Turn access on again.'),23*3600000);
  server.on('error',()=>rebinding||stop('The phone listener failed. Check your connection and turn access on again.'));
  if(saved.grants?.length)announcePhone(network,server.address().port,()=>!stopped);
  return {access,get address(){return address;},pin,stop,active:()=>!stopped,reason:()=>reason||(!stopped&&failures?network.vpn?'Paused until '+(network.tailscale?'Tailscale':'WireGuard')+' and the phone are connected.':'Access paused while checking the home network.':'')};
}
