import {createReadStream} from 'node:fs';
import {readFile,readdir,stat} from 'node:fs/promises';
import {createInterface} from 'node:readline';
import os from 'node:os';
import path from 'node:path';

// Lists installed add-ons and counts where they are used. Only names, counts,
// folders and times leave this module: never tool inputs, results, commands,
// server addresses, environment values or conversation text.
const DAYS=30;
const text=async file=>{try{return await readFile(file,'utf8');}catch{return '';}};
const data=async file=>{try{const v=JSON.parse(await text(file));return v&&typeof v==='object'?v:{};}catch{return {};}};
const dirs=async dir=>{try{return (await readdir(dir,{withFileTypes:true})).filter(e=>e.isDirectory()||e.isSymbolicLink()).map(e=>e.name);}catch{return [];}};
const keys=v=>v&&typeof v==='object'&&!Array.isArray(v)?Object.keys(v):[];
const clean=v=>String(v).replace(/\s+/g,' ').slice(0,80);
// Runs work on many files without opening them all at once.
async function each(list,fn,size=8){const queue=[...list];await Promise.all(Array.from({length:size},async()=>{while(queue.length)await fn(queue.shift());}));}

async function skillsIn(dir,depth=1){
  const out=[];
  for(const name of await dirs(dir)){
    if(await text(path.join(dir,name,'SKILL.md')))out.push(name);
    else if(depth>1)out.push(...await skillsIn(path.join(dir,name),depth-1));
  }
  return out;
}
function hookScripts(settings){
  const found=new Map();
  for(const [event,groups] of Object.entries(settings.hooks||{}))for(const g of Array.isArray(groups)?groups:[])for(const h of Array.isArray(g?.hooks)?g.hooks:[]){
    // Show the script's file name only; the full command can hold private values.
    const name=String(h?.command||'').match(/([\w.-]+\.(?:m?js|cjs|ts|sh|py|ps1|cmd|bat|exe))\b/i)?.[1]||'Command';
    if(!found.has(name))found.set(name,new Set());found.get(name).add(event);
  }
  return [...found].map(([name,events])=>({name,note:events.size+(events.size===1?' event':' events')}));
}
// Reads table names and on/off flags only. Not a full TOML parser.
export function codexConfig(source){
  const servers=new Map(),plugins=new Map();let table=null;
  for(const line of source.split(/\r?\n/)){
    const head=line.match(/^\s*\[\s*(mcp_servers|plugins)\s*\.\s*(?:"([^"]+)"|'([^']+)'|([\w-]+))\s*(\.[^\]]*)?\]/);
    if(head){const map=head[1]==='plugins'?plugins:servers,name=head[2]||head[3]||head[4];if(!map.has(name))map.set(name,true);table=head[5]?null:[map,name];continue;}
    if(/^\s*\[/.test(line)){table=null;continue;}
    if(table&&/^\s*enabled\s*=\s*false\b/.test(line))table[0].set(table[1],false);
  }
  return {servers:[...servers],plugins:[...plugins].map(([n,on])=>[n.split('@')[0],on])};
}

async function installed(home,projects){
  const items=new Map();
  const add=(kind,app,name,{plugin='',project='',note='',off=false}={})=>{
    name=clean(name);const id=[kind,app,name.toLowerCase()].join('|'),old=items.get(id)||{kind,app,name,plugin:'',projects:[],everywhere:false,note:'',off:true};
    if(project){if(!old.projects.includes(project))old.projects.push(project);}else old.everywhere=true;
    old.plugin||=clean(plugin);old.note||=note;old.off&&=off;items.set(id,old);
  };
  const claude=path.join(home,'.claude'),codex=path.join(home,'.codex');
  const signIn=new Set(keys(await data(path.join(claude,'mcp-needs-auth-cache.json'))).map(k=>k.toLowerCase().split(':').at(-1)));
  const claudePlugin=async(dir,fallback)=>{
    let info=await data(path.join(dir,'.claude-plugin','plugin.json'));if(!info.name)info=await data(path.join(dir,'plugin.json'));
    const plugin=info.name||fallback;if(!plugin)return;add('plugin','Claude Code',plugin);
    for(const s of await skillsIn(path.join(dir,'skills')))add('skill','Claude Code',s,{plugin});
    const mcp=await data(path.join(dir,'.mcp.json'));
    for(const s of keys(mcp.mcpServers||mcp))add('connector','Claude Code',s,{plugin,note:signIn.has(s.toLowerCase())?'Needs sign-in':''});
  };
  const synced=path.join(claude,'plugins','synced');
  for(const account of await dirs(synced))for(const p of await dirs(path.join(synced,account))){
    const dir=path.join(synced,account,p);if((await data(path.join(dir,'.claude-plugin','plugin.json'))).name||(await data(path.join(dir,'plugin.json'))).name)await claudePlugin(dir);
  }
  for(const [name,copies] of Object.entries((await data(path.join(claude,'plugins','installed_plugins.json'))).plugins||{}))
    for(const c of Array.isArray(copies)?copies:[copies])if(typeof c?.installPath==='string')await claudePlugin(c.installPath,name.split('@')[0]);
  for(const s of await skillsIn(path.join(claude,'skills'),3))add('skill','Claude Code',s);
  const settings=await data(path.join(home,'.claude.json'));
  for(const s of keys(settings.mcpServers))add('connector','Claude Code',s);
  for(const h of hookScripts(await data(path.join(claude,'settings.json'))))add('hook','Claude Code',h.name,h);
  const agents=async(dir,project)=>{try{for(const f of await readdir(dir))if(f.endsWith('.md'))add('agent','Claude Code',f.slice(0,-3),{project});}catch{}};
  await agents(path.join(claude,'agents'));
  const codexFile=async(file,project)=>{const c=codexConfig(await text(file));for(const [n,on] of c.servers)add('connector','Codex',n,{project,off:!on});for(const [n,on] of c.plugins)add('plugin','Codex',n,{project,off:!on});};
  await codexFile(path.join(codex,'config.toml'));
  for(const s of await skillsIn(path.join(codex,'skills'),2))add('skill','Codex',s);
  for(const h of hookScripts(await data(path.join(codex,'hooks.json'))))add('hook','Codex',h.name,h);
  for(const p of projects){
    const at=(...x)=>path.join(p.path,...x),project=p.name;
    for(const s of await skillsIn(at('.claude','skills')))add('skill','Claude Code',s,{project});
    for(const s of await skillsIn(at('.agents','skills')))add('skill','Codex',s,{project});
    for(const s of keys((await data(at('.mcp.json'))).mcpServers))add('connector','Claude Code',s,{project});
    for(const [dir,v] of Object.entries(settings.projects||{}))if(inside(dir,p.path)&&inside(p.path,dir))for(const s of keys(v?.mcpServers))add('connector','Claude Code',s,{project});
    for(const h of hookScripts(await data(at('.claude','settings.json'))))add('hook','Claude Code',h.name,{...h,project});
    await agents(at('.claude','agents'),project);await codexFile(at('.codex','config.toml'),project);
  }
  return [...items.values()];
}

function norm(p){const v=String(p).replaceAll('\\','/').replace(/\/+$/,'');return /^[a-z]:/i.test(v)?v.toLowerCase():v;}
function inside(child,parent){const a=norm(child),b=norm(parent);return a===b||a.startsWith(b+'/');}
function placeName(cwd,projects,app){
  const own=projects.filter(p=>inside(cwd,p.path)).sort((a,b)=>b.path.length-a.path.length)[0];
  // Codex gives each chat without a project its own dated folder.
  if(!own&&app==='Codex'&&/[\\/]\d{4}-\d\d-\d\d[\\/][^\\/]+[\\/]*$/.test(cwd))return {name:'Codex chats',project:false};
  return own?{name:own.name,project:true}:{name:String(cwd).split(/[\\/]/).filter(Boolean).slice(-2).join('/')||'Unknown folder',project:false};
}
const appTools=/^(hearthbot|claude-code-remote|remote-devices|computer-use|claude_browser|claude-artifacts|terminal|memory|mcp-registry|ccd_\w+)$/i;
const isId=n=>/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(n);
async function recentFiles(dir,since,depth=5){
  const out=[];let list=[];try{list=await readdir(dir,{withFileTypes:true});}catch{return out;}
  for(const e of list){const f=path.join(dir,e.name);
    if(e.isDirectory()){if(depth)out.push(...await recentFiles(f,since,depth-1));}
    else if(e.name.endsWith('.jsonl'))try{if((await stat(f)).mtimeMs>=since)out.push(f);}catch{}}
  return out;
}
async function lines(file,wanted,fn){
  const input=createReadStream(file,'utf8'),reader=createInterface({input,crlfDelay:Infinity});
  try{for await(const line of reader){if(line.length>4e6||!wanted.test(line))continue;let v;try{v=JSON.parse(line);}catch{continue;}if(v&&typeof v==='object')fn(v);}}catch{}finally{reader.close();input.destroy();}
}
async function used(home,projects,since){
  const uses=new Map(),connectors=new Set(),titles=new Map(),seen=new Set();
  const count=(app,kind,name,cwd,time,estimated=false)=>{
    const at=Date.parse(time);if(!name||!cwd||!(at>=since))return;
    const where=placeName(cwd,projects,app),id=[app,kind,name.toLowerCase(),where.name].join('|');
    const u=uses.get(id)||{app,kind,name:clean(name),place:clean(where.name),project:where.project,count:0,last:0,estimated,builtin:kind==='connector'&&appTools.test(name)};
    u.count++;u.last=Math.max(u.last,at);uses.set(id,u);
  };
  await each(await recentFiles(path.join(home,'.claude','projects'),since),file=>lines(file,/"tool_use"|mcp_instructions_delta/,v=>{
    if(v.type==='attachment'&&v.attachment?.type==='mcp_instructions_delta'){
      const {addedNames:names,addedBlocks:blocks}=v.attachment;
      if(Array.isArray(names))names.forEach((n,i)=>{if(typeof n!=='string')return;connectors.add(clean(n));
        // Account connectors are listed by id. Take only the name out of their instructions.
        const own=isId(n)&&Array.isArray(blocks)?[blocks[i],...blocks].find(b=>typeof b==='string'&&b.includes(n))||(names.length===blocks.length?blocks[i]:''):'';
        const title=typeof own==='string'&&own.match(/This connector is named ["“]([^"”\n]{1,80})["”]/)?.[1];if(title)titles.set(n.toLowerCase(),clean(title));});
    }
    if(v.type!=='assistant'||!Array.isArray(v.message?.content))return;
    for(const b of v.message.content){
      if(b?.type!=='tool_use'||typeof b.name!=='string'||seen.has(b.id))continue;if(b.id)seen.add(b.id); // Resumed sessions repeat records.
      if(b.name==='Skill'&&typeof b.input?.skill==='string')count('Claude Code','skill',b.input.skill.split(':').at(-1),v.cwd,v.timestamp);
      const server=b.name.match(/^mcp__(.+?)__/)?.[1];
      if(server)count('Claude Code','connector',isId(server)?server.toLowerCase():server.replace(/^plugin_[^_]+_/,'').replace(/^claude_ai_/,'').replaceAll('_',server.startsWith('claude_ai_')?' ':'_'),v.cwd,v.timestamp);
    }
  }));
  await each(await recentFiles(path.join(home,'.codex','sessions'),since),async file=>{
    let cwd='';await lines(file,/"session_meta"|"turn_context"|McpToolCall|SKILL\.md/,v=>{
      const p=v.payload;if(!p)return;
      if(['session_meta','turn_context'].includes(v.type)){if(typeof p.cwd==='string')cwd=p.cwd;return;}
      if(v.type==='event_msg'&&p.type==='item_completed'&&p.item?.type==='McpToolCall')count('Codex','connector',p.item.appName||p.item.server,cwd,v.timestamp);
      // Codex keeps no record of skill use, so count commands that open a skill's file.
      if(v.type==='response_item'&&/^(function_call|custom_tool_call|local_shell_call)$/.test(p.type))
        for(const n of new Set([...JSON.stringify(p).matchAll(/skills[\\/]+(?:[\w.-]+[\\/]+)*?([\w.-]+)[\\/]+SKILL\.md/g)].map(m=>m[1])))count('Codex','skill',n,cwd,v.timestamp,true);
    });
  });
  // Names can turn up in a later file than the use, so swap ids for names at the end.
  const title=n=>isId(n)?titles.get(n.toLowerCase())||'Unnamed connector':n,named=new Map();
  for(const u of uses.values()){const name=title(u.name),id=[u.app,u.kind,name.toLowerCase(),u.place].join('|'),old=named.get(id);if(old){old.count+=u.count;old.last=Math.max(old.last,u.last);}else named.set(id,{...u,name});}
  return {uses:[...named.values()],connectors:[...new Set([...connectors].map(title))]};
}
export async function readToolbox(projects,{home=os.homedir(),now=Date.now()}={}){
  const [items,activity]=await Promise.all([installed(home,projects),used(home,projects,now-DAYS*864e5)]);
  const has=(kind,app,name)=>items.some(i=>i.kind===kind&&i.app===app&&i.name.toLowerCase()===name.toLowerCase());
  for(const full of activity.connectors){
    const [,plugin='',name=full]=full.match(/^plugin:([^:]+):(.+)$/)||[];if(appTools.test(name))continue; // Tools built into the app are not add-ons.
    const own=items.find(i=>i.kind==='connector'&&i.app==='Claude Code'&&i.name.toLowerCase()===name.toLowerCase());
    if(own){if(!plugin&&own.plugin&&own.note)own.note='Works through your Claude account. The plugin copy is not signed in';continue;}
    items.push({kind:'connector',app:'Claude Code',name,plugin,projects:[],everywhere:true,note:plugin?'From a plugin':name==='claude-in-chrome'?'Comes with Claude':'From your Claude account',off:false});
  }
  for(const u of activity.uses)if(!u.builtin&&!has(u.kind,u.app,u.name))items.push({kind:u.kind,app:u.app,name:u.name,plugin:'',projects:[],everywhere:false,note:'Used, but not found in the installed lists',off:false});
  return {items,uses:activity.uses,days:DAYS,checkedAt:new Date(now).toISOString()};
}
