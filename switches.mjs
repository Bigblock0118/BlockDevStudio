// Turns installed plugins, skills and connectors on or off through each program's own official interface.
// Only names and on/off states come back. Settings files are never edited here, and their values never leave this module.
import {execFile,spawn} from 'node:child_process';
import os from 'node:os';
import {killTree} from './processes.mjs';

const fail=(message,status=409)=>Object.assign(Error(message),{status});
const safe=v=>typeof v==='string'&&/^[^\u0000-\u001f"'\\]{1,200}$/.test(v)&&!v.startsWith('-');
const short=v=>String(v).split('@')[0].slice(0,80);
// Runs in the home folder, so no project's own settings take part.
const run=(exe,args)=>new Promise(done=>execFile(exe,args,{cwd:os.homedir(),timeout:30000,windowsHide:true,maxBuffer:4e6},(e,out)=>done({ok:!e,out:String(out||'')})));

export async function claudeSwitches(exe){
  const r=await run(exe,['plugin','list','--json']);let list;try{list=JSON.parse(r.out);}catch{throw fail('Claude Code did not list its plugins.',502);}
  if(!Array.isArray(list))throw fail('Claude Code did not list its plugins.',502);
  // Plugins that belong to one project are left to that project.
  return list.filter(p=>safe(p?.id)&&['user','synced'].includes(p.scope)&&typeof p.enabled==='boolean').map(p=>({key:'claude|plugin|'+p.id,app:'Claude Code',kind:'plugin',name:short(p.id),on:p.enabled,id:p.id}));
}
// One short conversation with Codex's app server. It starts no AI task.
export function codexTalk(launch,work,{timeout=25000,start=spawn}={}){
  return new Promise((resolve,reject)=>{
    const child=start(launch.command,[...launch.prefix,'app-server'],{windowsHide:true,stdio:['pipe','pipe','ignore'],shell:false}),waiting=new Map();let next=1,buffer='',over=false;
    const end=(fn,v)=>{if(over)return;over=true;clearTimeout(timer);killTree(child);fn(v);};
    const timer=setTimeout(()=>end(reject,fail('Codex did not answer in time.',504)),timeout);
    const ask=(method,params)=>new Promise((yes,no)=>{const id=next++;waiting.set(id,[yes,no]);child.stdin.write(JSON.stringify({id,method,params})+'\n');});
    child.stdin.on('error',()=>{});child.once('error',()=>end(reject,fail('Codex could not start.',502)));child.once('close',()=>end(reject,fail('Codex closed before it answered.',502)));
    child.stdout.setEncoding('utf8');child.stdout.on('data',s=>{
      buffer+=s;if(buffer.length>16e6)return end(reject,fail('Codex sent too much data.',502));
      let i;while((i=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,i);buffer=buffer.slice(i+1);let m;try{m=JSON.parse(line);}catch{continue;}
        const w=waiting.get(m.id);if(!w||m.method)continue;waiting.delete(m.id);if(m.error)w[1](fail('Codex refused the request. Its settings may have just changed, so try again.'));else w[0](m.result);}
    });
    (async()=>{await ask('initialize',{clientInfo:{name:'blockdevstudio',version:'0.1.0'}});child.stdin.write('{"method":"initialized"}\n');return work(ask);})().then(v=>end(resolve,v),e=>end(reject,e));
  });
}
async function codexList(ask,home){
  const soft=p=>p.catch(()=>null),[plugins,skills,config]=await Promise.all([soft(ask('plugin/installed',{cwds:[home]})),soft(ask('skills/list',{cwds:[home]})),soft(ask('config/read',{includeLayers:true,cwd:home}))]);
  if(!plugins&&!skills&&!config)throw fail('Codex did not list its add-ons.',502);
  const out=[],layer=(config?.layers||[]).find(l=>l?.name?.type==='user'&&!l.name.profile);
  for(const m of plugins?.marketplaces||[])for(const p of m.plugins||[])if(p.installed&&safe(p.id)&&typeof p.enabled==='boolean'&&p.availability!=='DISABLED_BY_ADMIN')out.push({key:'codex|plugin|'+p.id,app:'Codex',kind:'plugin',name:short(p.id),on:p.enabled,id:p.id});
  for(const e of skills?.data||[])for(const s of e.skills||[])if(typeof s.name==='string'&&typeof s.path==='string'&&typeof s.enabled==='boolean')out.push({key:'codex|skill|'+s.path,app:'Codex',kind:'skill',name:s.name.split(':').at(-1).slice(0,80),on:s.enabled,path:s.path,plugin:s.pluginId?short(s.pluginId):''});
  // Names come from the person's own settings, the state from what Codex really uses after every other setting.
  const used=config?.config?.mcp_servers||{};
  for(const [n,v] of Object.entries(layer?.config?.mcp_servers||{}))if(safe(n)&&v&&typeof v==='object')out.push({key:'codex|connector|'+n,app:'Codex',kind:'connector',name:n.slice(0,80),on:(used[n]||v).enabled!==false,id:n});
  return {items:[...new Map(out.map(i=>[i.key,i])).values()],version:layer?.version||null};
}
export const codexSwitches=(launch,home,o)=>codexTalk(launch,async ask=>(await codexList(ask,home)).items,o);
// Looks the add-on up again first, so only something that is really installed can be switched, then checks that it worked.
export async function flip({claude,codex,home},key,on,o){
  const gone=()=>fail('That add-on is not installed any more. Reload the page.',404),stuck=()=>fail('It did not change. Your organization or a project setting may decide this one.');
  if(typeof key!=='string'||typeof on!=='boolean')throw fail('Choose an add-on, and on or off.',400);
  if(key.startsWith('claude|')){
    if(!claude)throw fail('Claude Code was not found.');const item=(await claudeSwitches(claude)).find(i=>i.key===key);if(!item)throw gone();
    if(item.on!==on)await run(claude,['plugin',on?'enable':'disable',item.id,'--scope','user','--json']);
    if((await claudeSwitches(claude)).find(i=>i.key===key)?.on!==on)throw stuck();return;
  }
  if(!codex)throw fail('Codex was not found.');
  await codexTalk(codex,async ask=>{
    const {items,version}=await codexList(ask,home),item=items.find(i=>i.key===key);if(!item)throw gone();if(item.on===on)return;
    if(item.kind==='skill')await ask('skills/config/write',{path:item.path,enabled:on});
    else{const w=await ask('config/value/write',{keyPath:(item.kind==='plugin'?'plugins':'mcp_servers')+'."'+item.id+'".enabled',value:on,mergeStrategy:'replace',expectedVersion:version});if(w?.status==='okOverridden')throw stuck();}
    if((await codexList(ask,home)).items.find(i=>i.key===key)?.on!==on)throw stuck();
  },o);
}
