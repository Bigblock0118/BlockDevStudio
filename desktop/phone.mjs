import {createHash,generateKeyPairSync,randomBytes,sign,X509Certificate} from 'node:crypto';
import {createServer} from 'node:https';
import {isIPv4} from 'node:net';
import {networkInterfaces} from 'node:os';
import {maskCredentials} from '../failures.mjs';

const statuses=new Set(['queued','running','cancelling','cancelled','completed','failed','waiting','answered','review','interrupted']);
const time=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value?value:null;
function label(value){
  if(typeof value!=='string'||value.length>120)return null;
  return maskCredentials(value);
}
export function phoneView({projects,tasks}){
  const names=new Map(projects.map(p=>[p.id,label(p.name)]));
  return {projects:projects.map(p=>({name:names.get(p.id)})),tasks:tasks.map(t=>{
    return {project:names.get(t.projectId)??null,title:label(t.title),status:statuses.has(t.status)?t.status:null,
      createdAt:time(t.createdAt),startedAt:time(t.startedAt),finishedAt:time(t.finishedAt)};
  })};
}

const privateIP=ip=>isIPv4(ip)&&/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
const number=ip=>ip.split('.').reduce((n,b)=>n*256+Number(b),0);
export function homeNetwork(info){
  if(!info||info.category!=='Private'||info.physical!==true||!info.id||!info.adapter||
    !privateIP(info.address)||!Number.isInteger(info.prefix)||info.prefix<8||info.prefix>30)return null;
  const size=2**(32-info.prefix),base=Math.floor(number(info.address)/size)*size;
  const inside=ip=>privateIP(ip)&&number(ip)>base&&number(ip)<base+size-1;
  if(!inside(info.address))return null;
  const identity=JSON.stringify([info.id,info.adapter,base,info.prefix]);
  return {address:info.address,name:info.name,identity,allows:ip=>ip!==info.address&&inside(ip)};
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
export function phoneMode(task,direct=task.direct){
  if(!task.edit&&!task.direct)return 'Read only';
  return direct?'Can edit directly on PC':'Can edit in a copy';
}

// Keep task IDs, prompts, paths and revision checks in the server process.
export function phoneWork(state,start,approve,testOnly,accessMode=phoneMode,now=Date.now){
  const tickets=new WeakMap(),busy=new WeakSet();
  function offer(task,project){
    if(busy.has(task)||task.pull||!label(task.title)||!label(project?.name))return;
    if(task.status==='queued'&&!task.go&&!task.auto){
      const mode=accessMode(task);
      return {action:'start',detail:label(task.provider)+' · '+mode};
    }
    if(task.status==='review'&&task.work?.state==='review'&&task.work.head)
      return {action:'approve',detail:(testOnly(project)?'Test version':'Local project')+' · '+task.work.head.slice(0,12)};
  }
  return async command=>{
    const projects=new Map(state.projects.map(p=>[p.id,p]));
    const view=command?null:phoneView(state);
    for(const [i,task] of state.tasks.entries()){
      const previous=tickets.get(task);
      if(command&&previous?.token!==command.token)continue;
      const project=projects.get(task.projectId),item=offer(task,project);
      if(!item)continue;
      const version=digest(JSON.stringify([task,project.path,project.name,item]));
      const current=previous?.version===version&&previous.until>now();
      if(!command){
        const ticket={version,token:current?previous.token:randomBytes(24).toString('hex'),until:now()+300000};
        tickets.set(task,ticket);
        view.tasks[i].control={...item,token:ticket.token};
      }else if(current&&command.action===item.action){
        tickets.delete(task);
        busy.add(task);
        try{
          if(item.action==='start')await start(task,accessMode(task));
          else await approve(task,{head:task.work.head,testOnly:testOnly(project)});
          return {ok:true};
        }finally{busy.delete(task);}
      }
    }
    return view??{ok:false,reason:'stale'};
  };
}

export function phoneAccess(snapshot,now=Date.now,grants=[],save=()=>{}){
  const phones=new Map(grants),controls=new Set();
  let pending,serial=Math.max(0,...phones.values());
  return {
    list:()=>[...phones.values()],
    controls:()=>[...controls],
    allow:(id,on)=>{if(on&&[...phones.values()].includes(id))controls.add(id);else controls.delete(id);},
    revoke:id=>{controls.delete(id);for(const [hash,n] of phones)if(n===id)phones.delete(hash);save([...phones]);},
    pending:()=>pending&&now()<pending.expires,
    clear(){pending=null;phones.clear();controls.clear();},
    issue(){
      const code=randomBytes(10).toString('hex');
      pending={hash:digest(code),expires:now()+120000,left:5};
      return {code,id:++serial};
    },
    async request(req,host,check=()=>true){
      const h=req.headers;
      if(h.host!==host||h.origin!==undefined||h['transfer-encoding']||Number(h['content-length']??0)!==0)return [403];
      const hash=digest(/^Bearer ([\w-]+)$/.exec(h.authorization)?.[1]||'');
      if(req.method==='POST'&&req.url==='/v1/pair'){
        if(!pending||now()>=pending.expires)return [403];
        if(hash!==pending.hash){if(!--pending.left)pending=null;return [403];}
        const candidate=pending;
        if(!await check())return [503];
        if(candidate!==pending||now()>=candidate.expires)return [403];
        pending=null;
        const key=randomBytes(32).toString('base64url');
        phones.set(digest(key),serial);
        try{save([...phones]);}catch{phones.delete(digest(key));return [503];}
        return [201,{key}];
      }
      const match=req.method==='POST'&&/^\/v1\/(start|approve)\/([a-f0-9]{48})$/.exec(req.url);
      if(!match&&(req.method!=='GET'||req.url!=='/v1/tasks'))return [404];
      if(!phones.has(hash))return [403];
      if(!await check())return [503];
      if(!phones.has(hash))return [403];
      const allowed=()=>controls.has(phones.get(hash));
      if(match){
        if(!allowed())return [403];
        const result=await snapshot({action:match[1],token:match[2]});
        if(result?.ok===true)return [200,{ok:true}];
        return [409,{reason:['stale','busy','limit'].includes(result?.reason)?result.reason:'refused'}];
      }
      const data=await snapshot(allowed()&&h['x-phone-controls']==='1'?{action:'list'}:undefined);
      return phones.has(hash)?[200,data]:[403];
    }
  };
}

export async function bindPhone(bind,port){
  try{await bind(port||0);}catch(e){
    if(!port||!['EADDRINUSE','EACCES'].includes(e.code))throw e;
    await bind(0);
  }
}

export async function listenPhone(network,probe,snapshot,saved={},save){
  const {cert,key,pin}=saved.identity??identity(),access=phoneAccess(snapshot,Date.now,saved.grants,save),sockets=new Set();
  let checking,stopped=false,address,failures=0,reason='';
  const server=createServer({cert,key,minVersion:'TLSv1.3',handshakeTimeout:5000,headersTimeout:5000},async(req,res)=>{
    const socket=req.socket;
    if(!network.allows(socket.remoteAddress)||socket.localAddress!==network.address)return socket.destroy();
    try{
      const [status,body]=await access.request(req,address,check);
      const json=JSON.stringify(body)??'';
      res.writeHead(status,{'Content-Type':'application/json','Content-Length':Buffer.byteLength(json),'Cache-Control':'no-store',Connection:'close'});
      res.end(json);
    }catch{socket.destroy();}
  });
  server.maxConnections=12;
  server.on('connection',s=>{
    if(stopped||!network.allows(s.remoteAddress))return s.destroy();
    sockets.add(s);s.once('close',()=>sockets.delete(s));s.setTimeout(10000,()=>s.destroy());
  });
  function stop(message=''){
    if(stopped)return;
    reason=message;
    stopped=true;clearInterval(timer);clearTimeout(expiry);access.clear();
    server.close();for(const s of sockets)s.destroy();
  }
  function missed(){
    if(++failures>=3)stop('Could not verify the home network three times. Reconnect and turn access on again.');
    return false;
  }
  function check(){
    return checking??=probe().then(n=>{
      if(!n)return missed();
      failures=0;
      if(n.identity!==network.identity||n.address!==network.address)stop('The network or PC address changed. Turn access on again.');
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
      if(++ticks%6===0||failures||!Object.values(networkInterfaces()).flat().some(i=>i.address===network.address))void check();
    }catch{void check();}
  },10000),expiry=saved.resume?null:setTimeout(()=>stop('The 23-hour session ended. Turn access on again.'),23*3600000);
  server.on('error',()=>stop('The phone listener failed. Check your connection and turn access on again.'));
  return {access,address,pin,stop,active:()=>!stopped,reason:()=>reason||(!stopped&&failures?'Access paused while checking the home network.':'')};
}
