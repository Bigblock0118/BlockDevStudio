import {createReadStream} from 'node:fs';
import {open,readdir,stat} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createInterface} from 'node:readline';
import {folderOf,otherSessions} from './outside.mjs';

// Conversations that the agents’ own apps saved on this computer. They are only read. Bringing one in copies its words.
const MAX_LINE=2e6,clip=(s,n)=>s.replace(/\s+/g,' ').trim().slice(0,n);
const words=c=>typeof c==='string'?c:Array.isArray(c)?c.filter(b=>['text','input_text','output_text'].includes(b?.type)&&typeof b.text==='string').map(b=>b.text).join('\n'):'';
// The tools add their own notes to a conversation. Those are not the person's words.
// Messages that arrived through an automation keep only what a person wrote in them.
const inner=t=>/^\s*<(wake|coordinator-relay|relay|cross-session-message)\b/.test(t)?[...t.matchAll(/<message\b[^>]*\bfrom="human"[^>]*>([\s\S]*?)<\/message>|<cited author="user"[^>]*>([\s\S]*?)<\/cited>/g)].map(m=>(m[1]??m[2]).trim()).join('\n'):t;
const own=t=>inner(t.replace(/<(system-reminder|environment_context|user_instructions|command-[\w-]+|local-command-[\w-]+|INSTRUCTIONS|permissions[\w -]*|collaboration_mode|skills_instructions|task-notification)\b[^>]*>[\s\S]*?<\/\1>/gi,'').replace(/^# AGENTS\.md instructions[\s\S]*$/,'')).trim();
// Cursor, Grok Build and Antigravity put the person's own words in a wrapper, next to notes of their own.
const wrapped=t=>{const own=[...t.matchAll(/<(user_query|USER_REQUEST)>([\s\S]*?)<\/\1>/g)].map(m=>m[2].trim());return own.length?own.join('\n'):t;};
const line=(who,text,at,glue)=>{const t=glue?text:who==='you'?own(wrapped(text)):text.trim();return t?{from:who,text:t,at,...(glue?{glue}:{})}:null;};
function said(provider,v,form){
  if(provider==='copilot'){const d=v.data||{};return ['user.message','assistant.message'].includes(v.type)&&typeof d.content==='string'&&!d.parentToolCallId?line(v.type==='user.message'?'you':'agent',d.content,v.timestamp):null;}
  if(provider==='gemini')return ['USER_INPUT','PLANNER_RESPONSE'].includes(v.type)&&typeof v.content==='string'?line(v.type==='USER_INPUT'?'you':'agent',v.content,v.created_at):null;
  if(form==='grokOld'){const u=v.params?.update,k=u?.sessionUpdate;return ['user_message_chunk','agent_message_chunk'].includes(k)&&typeof u.content?.text==='string'?line(k==='user_message_chunk'?'you':'agent',u.content.text,Number.isFinite(v.timestamp)?new Date(v.timestamp*1000).toISOString():undefined,true):null;}
  if(['cursor','grok'].includes(provider))return ['user','assistant'].includes(v.role)?line(v.role==='user'?'you':'agent',words(v.message?.content)):null;
  if(provider==='claude'){if(!['user','assistant'].includes(v.type)||v.isSidechain||v.isMeta||v.isCompactSummary)return null;const text=own(words(v.message?.content));return text?{from:v.type==='user'?'you':'agent',text,at:v.timestamp}:null;}
  const p=v.payload;if(v.type!=='response_item'||p?.type!=='message'||!['user','assistant'].includes(p.role))return null;const text=own(words(p.content));return text?{from:p.role==='user'?'you':'agent',text,at:v.timestamp}:null;
}
async function each(file,fn){const input=createReadStream(file,{encoding:'utf8'});input.on('error',()=>{});const rl=createInterface({input,crlfDelay:Infinity});try{for await(const l of rl){if(!l||l.length>MAX_LINE)continue;let v;try{v=JSON.parse(l);}catch{continue;}if(v&&typeof v==='object'&&fn(v)===false)break;}}catch{}finally{rl.close();input.destroy();}}
async function files(home){
  const out=[],add=async(provider,file)=>{try{const s=await stat(file);if(s.size>0)out.push({provider,file,updated:s.mtimeMs});}catch{}};
  const root=path.join(home,'.claude','projects');
  try{for(const d of await readdir(root,{withFileTypes:true}))if(d.isDirectory())for(const f of await readdir(path.join(root,d.name)).catch(()=>[]))if(f.endsWith('.jsonl'))await add('claude',path.join(root,d.name,f));}catch{}
  const walk=async(dir,deep)=>{let list=[];try{list=await readdir(dir,{withFileTypes:true});}catch{return;}for(const e of list){const f=path.join(dir,e.name);if(e.isDirectory()&&deep<4)await walk(f,deep+1);else if(e.name.endsWith('.jsonl'))await add('codex',f);}};
  await walk(path.join(home,'.codex','sessions'),0);
  for(const f of await otherSessions(home))out.push({...f,name:f.id,updated:f.at});return out.sort((a,b)=>b.updated-a.updated);
}
const known=new Map(); // Titles do not change, so files that did not change are not read again.
async function head(f,projects){
  const was=known.get(f.file);if(was?.updated===f.updated)return was;const r={...f,cwd:'',title:'',helper:false};let n=0;
  await each(f.file,v=>{
    if(!r.cwd)r.cwd=typeof v.cwd==='string'?v.cwd:typeof v.payload?.cwd==='string'?v.payload.cwd:'';
    if(v.type==='session_meta'&&v.payload?.source&&typeof v.payload.source==='object')r.helper=true; // Started by another agent.
    if(v.type==='custom-title'&&v.customTitle)r.title=clip(String(v.customTitle),80);
    if(!r.title){const s=said(f.provider,v,f.form);if(s?.from==='you')r.title=clip(s.text,80);}
    return ++n<400&&!(r.title&&(r.cwd||f.name));
  });
  if(f.name)r.cwd=await folderOf(f,projects).catch(()=>'');
  known.set(f.file,r);return r;
}
const idOf=f=>f.provider+':'+(f.name||path.basename(f.file,'.jsonl'));
export async function listHistory({home=os.homedir(),max=150,projects=[]}={}){
  const all=(await files(home)).slice(0,max*2),out=[],todo=[...all];
  await Promise.all(Array.from({length:8},async()=>{while(todo.length){const r=await head(todo.shift(),projects);if(r.title&&!r.helper&&!/^(Repository review only|You are (having a plain|the (secretary|janitor)))|^Review only\. Do not modify/.test(r.title))out.push(r);}}));
  // Repeated runs of the same instructions become one entry, the newest.
  const once=new Map();for(const r of out.sort((a,b)=>b.updated-a.updated)){const k=r.provider+r.title.toLowerCase();if(!once.has(k))once.set(k,r);}
  return [...once.values()].slice(0,max).map(r=>({id:idOf(r),provider:r.provider,title:r.title,cwd:r.cwd,updated:r.updated}));
}
export async function readHistory(id,{home=os.homedir(),last=60,projects=[]}={}){
  const f=(await files(home)).find(f=>idOf(f)===id);if(!f)return null;const h=await head(f,projects),messages=[];
  await each(f.file,v=>{const s=said(f.provider,v,f.form);if(!s)return;const prev=messages.at(-1);if(s.glue){if(prev?.from===s.from)prev.text=(prev.text+s.text).slice(-20000);else messages.push({from:s.from,text:s.text,at:s.at});if(messages.length>last*2)messages.splice(0,last);return;}if(prev&&prev.from===s.from&&prev.text===s.text)return;
    if(prev?.from==='agent'&&s.from==='agent')prev.text=(prev.text+'\n\n'+s.text).slice(-20000);else messages.push({...s,text:s.text.slice(0,20000)});if(messages.length>last*2)messages.splice(0,last);});
  return {provider:f.provider,title:h.title,cwd:h.cwd,messages:messages.slice(-last),cut:messages.length>last};
}
