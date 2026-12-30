import {open,readFile,statfs} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {OLLAMA} from './providers.mjs';

// Looking for more: plugins your Claude Code already knows about, connectors in the public
// registry, and models for Ollama. Nothing here installs an add-on. It only shows what exists.
const fail=(message,status=400)=>Object.assign(Error(message),{status});
const words=(v,max)=>typeof v==='string'?v.replace(/[\s\p{Cc}]+/gu,' ').trim().slice(0,max):'';
export function webLink(v){try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password?u.href:'';}catch{return '';}}
const plainName=n=>typeof n==='string'&&/^[\w][\w.-]{0,80}$/.test(n);

// have: plugin names the Toolbox found, because some come from your Claude account and are in no install list.
export async function marketPlugins({home=os.homedir(),have:seen=[]}={}){
  const root=path.join(home,'.claude','plugins'),data=async f=>{try{return JSON.parse(await readFile(f,'utf8'));}catch{return {};}};
  const markets=await data(path.join(root,'known_marketplaces.json')),have=new Set(Object.keys((await data(path.join(root,'installed_plugins.json'))).plugins||{})),plugins=[],mine=new Set(seen.map(n=>n.toLowerCase()));let known=0;
  for(const [market,info] of Object.entries(markets)){
    if(!plainName(market)||typeof info?.installLocation!=='string')continue;
    const list=(await data(path.join(info.installLocation,'.claude-plugin','marketplace.json'))).plugins;if(!Array.isArray(list))continue;known++;
    for(const p of list.slice(0,3000))if(plainName(p?.name)){const id=p.name+'@'+market;plugins.push({name:p.name,market,official:market==='claude-plugins-official',about:words(p.description,300),site:webLink(p.homepage),here:have.has(id)||mine.has(p.name.toLowerCase()),add:'claude plugin install '+id});}
  }
  return {markets:known,plugins};
}

// The official MCP registry. Only the words typed in the search box are sent.
const REGISTRY='https://registry.modelcontextprotocol.io/v0/servers';
// These go into a command a person may paste, so anything a terminal could read as more than an address is refused.
const safeAddress=u=>/^https:\/\/[A-Za-z0-9.-]+(:\d+)?(\/[A-Za-z0-9._~\/-]*)?$/.test(u);
export function readServer(s){
  const name=words(s?.name,200);if(!/^[\w.-]+\/[\w.-]+$/.test(name))return null;
  const remote=(Array.isArray(s.remotes)?s.remotes:[]).find(r=>r?.type==='streamable-http'&&safeAddress(r.url)),open=remote&&!(remote.headers||[]).length,short=name.split('/')[1].replace(/[^\w-]/g,'-').replace(/^-+/,'').slice(0,40);
  return {name,title:words(s.title,120)||name.split('/')[1],about:words(s.description,300),site:webLink(s.repository?.url)||webLink(s.websiteUrl),online:!!remote,add:open&&short?{claude:'claude mcp add --transport http '+short+' '+remote.url,codex:'codex mcp add '+short+' --url '+remote.url}:null};
}
export async function findConnectors(q,{get=fetch}={}){
  const text=words(q,80);if(text.length<2)throw fail('Type at least two letters.');let data;
  try{const r=await get(REGISTRY+'?limit=40&version=latest&search='+encodeURIComponent(text),{signal:AbortSignal.timeout(12000),redirect:'error'});if(!r.ok)throw Error();data=await r.json();}catch{throw fail('The connector list could not be reached. Check your internet connection and try again.',502);}
  return (Array.isArray(data?.servers)?data.servers:[]).filter(x=>(x?._meta?.['io.modelcontextprotocol.registry/official']?.status||'active')==='active').map(x=>readServer(x?.server)).filter(Boolean);
}

// ---- Models for Ollama, one download at a time. Models that run on someone else's computers are refused.
export const goodModel=n=>typeof n==='string'&&n.length<=120&&/^[a-z0-9][\w.-]*(\/[a-z0-9][\w.-]*)?(:[\w][\w.-]*)?$/i.test(n)&&!/cloud|remote/i.test(n);
// The folder for models can be set inside Ollama, and then only its own log names it. Nothing else is read from the log.
export function modelFolder(log){const all=[...String(log).matchAll(/OLLAMA_MODELS:(.+?) OLLAMA_[A-Z_]+:/g)].at(-1)?.[1];return all?all.replaceAll('\\\\','\\'):'';}
// Ollama writes its settings each time it starts, so only the end and the beginning of the log are read, and the answer is kept a while.
const PART=1024*1024;let logged=null;
async function loggedFolder(file){
  if(logged?.file===file&&Date.now()-logged.at<60000)return logged.dir;let dir='',f;
  try{f=await open(file,'r');const {size}=await f.stat(),read=async at=>{const b=Buffer.alloc(Math.min(PART,size)),{bytesRead}=await f.read(b,0,b.length,at);return b.toString('utf8',0,bytesRead);};dir=modelFolder(await read(Math.max(0,size-PART)));if(!dir&&size>PART)dir=modelFolder(await read(0));}catch{}finally{await f?.close().catch(()=>{});}
  logged={file,dir,at:Date.now()};return dir;
}
// Free space where Ollama keeps its models, in GB, with the drive it was measured on.
export async function freeSpace({env=process.env,home=os.homedir(),space=statfs}={}){
  let dir=env.OLLAMA_MODELS||'';if(!dir&&env.LOCALAPPDATA)dir=await loggedFolder(path.join(env.LOCALAPPDATA,'Ollama','server.log'));
  dir||=home;try{const s=await space(dir);return {gb:Math.floor(s.bavail*s.bsize/1e9),place:dir.match(/^[a-z]:/i)?.[0].toUpperCase()||''};}catch{return null;}
}
let pull=null;
export const pulling=()=>pull?{model:pull.model,state:pull.state,percent:pull.percent,message:pull.message,...(pull.on?{on:pull.on}:{})}:null;
export function stopPull(){if(pull?.state==='busy')pull.stop.abort();}
export function startPull(model,{get=fetch,url=OLLAMA,on=''}={}){
  if(!goodModel(model))throw fail('That is not a model name from the Ollama library, such as qwen3:8b.');if(pull?.state==='busy')throw fail('Another model is still downloading.',409);
  const me=pull={model,on,state:'busy',percent:0,message:'Starting',stop:new AbortController()},parts=new Map();
  const line=text=>{
    if(!text.trim())return;const e=JSON.parse(text);if(e.error)throw Error(words(String(e.error),300));if(e.status==='success')me.ok=true;
    if(e.digest&&e.total>0)parts.set(e.digest,[e.completed||0,e.total]);let done=0,all=0;for(const [a,b] of parts.values()){done+=a;all+=b;}
    if(all)me.percent=Math.min(99,Math.floor(done/all*100));me.message=/verif/i.test(e.status||'')?'Checking the download':'Downloading';
  };
  me.done=(async()=>{
    try{
      let r;try{r=await get(url+'/api/pull',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model}),signal:me.stop.signal,redirect:'error'});}catch(e){if(me.stop.signal.aborted)throw e;throw Error(on?e.message:'Ollama is not answering. Start Ollama, then try again.');}
      if(!r.ok)throw Error(r.status===404?'Ollama does not know that model.':'Ollama answered with an error ('+r.status+').');
      let rest='';const decoder=new TextDecoder();for await(const chunk of r.body){rest+=decoder.decode(chunk,{stream:true});let i;while((i=rest.indexOf('\n'))>=0){line(rest.slice(0,i));rest=rest.slice(i+1);}}line(rest+decoder.decode());
      if(!me.ok)throw Error('The download stopped before it was complete. Start it again to carry on.');me.state='done';me.percent=100;me.message='Ready to use';
    }catch(e){me.state=me.stop.signal.aborted?'stopped':'failed';me.message=me.stop.signal.aborted?'Stopped. Start it again to carry on.':/file does not exist|not found/i.test(e.message)?'Ollama does not know that model.':e.message;}
  })();return me.done;
}
