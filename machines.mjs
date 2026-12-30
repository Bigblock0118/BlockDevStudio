// Ollama on the person's other computers. Such a model is written "qwen3.5:9b@old-server".
// Only the model runs over there. Its steps, such as reading a file, are still carried out on this PC.
// Ollama has no sign-in and does not encrypt, so only addresses inside a home or private network are ever used.
import dns from 'node:dns';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import {getModels,OLLAMA} from './providers.mjs';

const bad=(message,status=400)=>{throw Object.assign(Error(message),{status});};
export const MOST=12;
const near=new net.BlockList();
for(const [a,n] of [['10.0.0.0',8],['172.16.0.0',12],['192.168.0.0',16],['100.64.0.0',10],['127.0.0.0',8]])near.addSubnet(a,n,'ipv4'); // 100.64 is what Tailscale uses.
near.addSubnet('fc00::',7,'ipv6');near.addAddress('::1','ipv6');
export const isNear=ip=>{const v=net.isIP(ip);return !!v&&near.check(ip,v===6?'ipv6':'ipv4');};
const FAR='Only computers on your own network can be used, such as 192.168.1.20. Ollama has no sign-in, so it should never be reachable from the internet.';

// "old-server", "192.168.1.20:11434" and "http://old-server:11434/" all become one form.
export function readAddress(v){
  const typed=typeof v==='string'?v.trim():'';if(!typed||typed.length>200)bad('Type the other computer’s address, such as 192.168.1.20.');
  if(/^https:/i.test(typed))bad('Use an address that starts with http, or leave that part out. Ollama does not use https itself.');
  let u;try{u=new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(typed)?typed:'http://'+typed);}catch{bad('That is not an address. Use something like 192.168.1.20 or old-server.');}
  if(u.protocol!=='http:'||u.username||u.password||!/^\/?$/.test(u.pathname)||u.search||u.hash||!u.hostname)bad('Use only the computer’s name or address, such as 192.168.1.20 or old-server:11434.');
  const given=/:(\d+)\/?$/.exec(typed)?.[1],port=u.port||(given?'80':'11434'),host=u.hostname.replace(/^\[|\]$/g,'');
  if(net.isIP(host)&&!isNear(host))bad(host==='0.0.0.0'||host==='::'?'0.0.0.0 is what you set on the other computer. Here, use its own address, such as 192.168.1.20.':FAR);
  if(port==='11434'&&(host==='localhost'||host==='::1'||host.startsWith('127.')))bad('That is this PC. Its models are already in your lists.');
  return (net.isIPv6(host)?'['+host+']':host)+':'+port;
}
const slug=name=>name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,30).replace(/-$/,'')||'computer';
export function newMachine(list,{name,address}){
  const at=readAddress(address),called=typeof name==='string'?name.replace(/[\s\p{Cc}]+/gu,' ').trim().slice(0,40):'';if(!called)bad('Give the computer a name.');
  if(list.length>=MOST)bad('That is as many computers as fit here. Remove one first.',409);
  if(list.some(m=>m.address===at))bad('That computer is already in the list.',409);if(list.some(m=>m.name.toLowerCase()===called.toLowerCase()))bad('Another computer already has that name.',409);
  let id=slug(called);for(let n=2;list.some(m=>m.id===id);n++)id=slug(called)+'-'+n;return {id,name:called,address:at};
}
// Splits "model@computer". Without a computer the model is on this PC.
export function splitModel(model){const i=String(model).lastIndexOf('@');return i<0?{model:String(model),id:''}:{model:model.slice(0,i),id:model.slice(i+1)};}

const why=(e,name)=>{
  const c=e?.code;if(e?.plain)return e.message;
  if(['ENOTFOUND','EAI_AGAIN','ENODATA'].includes(c))return 'No computer named that was found on your network. Use its address instead, such as 192.168.1.20.';
  if(c==='ECONNREFUSED')return name+' is on, but its Ollama does not take calls from the network. Start Ollama there and check the setup steps.';
  if(['ETIMEDOUT','EHOSTUNREACH','ENETUNREACH','EHOSTDOWN'].includes(c))return name+' did not answer. It may be off or asleep, or its firewall blocks Ollama.';
  if(['ECONNRESET','EPIPE'].includes(c))return 'The connection to '+name+' broke. Check that it and its Ollama are still running, then try again.';
  return name+' could not be reached'+(c?' ('+c+')':'')+'.';
};
const plain=(e,name,signal)=>signal?.aborted?e:Object.assign(Error(why(e,name)),{code:e?.code,plain:true});
// Works like fetch for what this app asks of Ollama. The address is checked when the connection is made, so a name
// that later points outside the network is refused. It also waits as long as a slow computer needs for its first word.
export function caller(name,{lookup=dns.lookup,patience=8000}={}){
  const find=(host,o,done)=>lookup(host,{all:true},(e,list)=>{
    if(e)return done(e);const ok=list.filter(a=>isNear(a.address)).sort((a,b)=>a.family-b.family);
    if(!ok.length)return done(Object.assign(Error(FAR),{plain:true}));if(o.all)done(null,ok);else done(null,ok[0].address,ok[0].family);
  });
  return (url,{method='GET',headers={},body,signal}={})=>new Promise((resolve,reject)=>{
    const u=new URL(url),host=u.hostname.replace(/^\[|\]$/g,''),data=body===undefined?null:Buffer.from(body);if(u.protocol!=='http:'||net.isIP(host)&&!isNear(host))return reject(Object.assign(Error(FAR),{plain:true}));
    let slow;const fail=e=>{clearTimeout(slow);reject(plain(e,name,signal));};
    let req;try{req=http.request({host,port:u.port||80,path:u.pathname,method,headers:{...headers,...(data?{'Content-Length':data.length}:{})},lookup:find,agent:false,signal});}catch(e){return fail(e);}
    slow=setTimeout(()=>req.destroy(Object.assign(Error('Too slow'),{code:'ETIMEDOUT'})),patience);
    req.on('socket',s=>s.once('connect',()=>{clearTimeout(slow);s.setKeepAlive(true,30000);})); // Notices when the other computer goes away in the middle.
    req.on('error',fail);
    req.on('response',res=>{
      const ok=res.statusCode>=200&&res.statusCode<300;res.on('error',()=>{});if(!ok)res.destroy(); // A redirect is not followed.
      const parts=async function*(){try{for await(const c of res)yield c;}catch(e){throw plain(e,name,signal);}};
      resolve({ok,status:res.statusCode,body:parts(),json:async()=>{let all=[],size=0;for await(const c of parts()){size+=c.length;if(size>8e6){res.destroy();throw Error(name+' sent too much.');}all.push(c);}return JSON.parse(Buffer.concat(all).toString('utf8'));}});
    });
    req.end(data);
  });
}
const callers=new Map();
// Where a model runs and how to talk to it. Throws when its computer is no longer in the list.
export function modelPlace(model,list=[]){
  const {model:name,id}=splitModel(model);if(!id)return {model:name,url:OLLAMA,fetch,machine:null};
  const machine=list.find(m=>m.id===id);if(!machine)bad('The computer this model was on is no longer in your list. Add it again in Settings, Agents, or pick another model.',409);
  return {model:name,...reach(machine),machine};
}
export function reach(machine){if(!callers.has(machine.name))callers.set(machine.name,caller(machine.name));return {url:'http://'+machine.address,fetch:callers.get(machine.name)};}
// The models on one computer. Models that would send text on to a cloud service are left out, as on this PC.
export async function machineModels(machine,{timeout=2500}={}){
  let list;try{list=await getModels({...reach(machine),timeout});}catch(e){
    if(e.name==='AbortError'||e.name==='TimeoutError')e=Object.assign(Error(),{code:'ETIMEDOUT'});throw Object.assign(Error(e.plain?e.message:e.code?why(e,machine.name):machine.name+' answered, but not like Ollama does. Check the address.'),{status:502});
  }
  // The app’s own entries in Ollama, made for other agents, are not models to pick.
  return list.filter(m=>m.name.length<=150&&!m.name.startsWith('blockdevstudio-')&&/^\w[\w.:/-]*$/.test(m.name)).slice(0,200);
}
// Every computer with what it has right now. One that does not answer says why.
export const look=(list=[])=>Promise.all(list.map(async m=>{try{return {...m,models:await machineModels(m),problem:''};}catch(e){return {...m,models:null,problem:e.message};}}));
// This PC's own addresses, so a firewall on the other computer can be told to let only this one in.
export const myAddresses=(all=os.networkInterfaces())=>[...new Set(Object.values(all).flat().filter(a=>a&&!a.internal&&a.family==='IPv4'&&isNear(a.address)).map(a=>a.address))].slice(0,6);
