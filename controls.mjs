// The person's own settings for each agent: on or off, model, effort, and when to stop starting new work.
// An agent keeps its own standard until something is chosen here, so no flag is added by default.
import {readFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {LEVELS,needsFiles,POSTS} from './posting.mjs';
import {LIMITS,limitLevels} from './guardrails.mjs';
import {ASKED_FIRST,canDo,firstLevel,levelsOf} from './abilities.mjs';

const bad=message=>{throw Object.assign(Error(message),{status:400});};
export const STOPS=Object.freeze([50,60,70,80,90,95]);
const EFFORTS=['low','medium','high','xhigh','max'];
const KINDS={
  claude:{efforts:EFFORTS,stop:true,models:[['fable','Fable','For the hardest and longest work. Uses the most.'],['opus','Opus','For most coding and other work in many steps.'],['sonnet','Sonnet','For smaller, clear tasks. Uses less.'],['haiku','Haiku','For simple tasks. Fastest, and uses the least.']].map(([id,name,about])=>({id,name,about,efforts:EFFORTS}))},
  codex:{efforts:['low','medium','high','xhigh'],stop:true},
  // These name their models in their own programs, so a name can be typed.
  gemini:{efforts:EFFORTS,typed:true},
  copilot:{efforts:EFFORTS,typed:true,effortNeedsModel:true}, // Its automatic choice also picks the effort.
  grok:{efforts:['low','medium','high','xhigh'],typed:true,stop:true},
  goose:{here:true},opencode:{here:true},qwen:{here:true},aider:{here:true}, // They choose from the models on this PC.
  ollama:{reach:true} // It runs on this PC, so the person may open every file on it to these models.
};
// What each agent may do. Everything it is able to do is on until the person switches it off.
// An agent missing from a list cannot be given that here, whatever is saved.
const ALL=['claude','codex','gemini','copilot','grok','ollama'],SAFE_EDIT=['claude','codex','gemini','copilot','grok'],FREE=['goose','opencode','qwen','aider'],WORK=[...ALL,...FREE],EDIT=[...SAFE_EDIT,'ollama',...FREE],CHECK=['claude','codex','copilot','grok','ollama']; // Gemini reads a copy of the saved version, so it would not see the change it checks.
export const PERMISSIONS=Object.freeze({task:WORK,edit:EDIT,check:CHECK,notes:WORK,chat:ALL,secretary:ALL,supervisor:ALL,designer:ALL,janitor:ALL});
export const may=(agents,id,what,projectId=null)=>!!PERMISSIONS[what]?.includes(id)&&!agents?.[id]?.off&&!agents?.[id]?.deny?.includes(what)&&!(projectId&&agents?.[id]?.keepOut?.includes(projectId));
// Agents that cannot change files have no change to post, and a local model gets no GitHub at all.
export const canPost=(id,what)=>id!=='ollama'&&ALL.includes(id)&&(!needsFiles(what)||SAFE_EDIT.includes(id))&&(!['repair','merge'].includes(what)||CHECK.includes(id)); // Looking after pull requests takes an agent that can also check a change.
export const goodName=v=>typeof v==='string'&&/^[a-z0-9][\w.:/ ()[\]-]{0,79}$/i.test(v);
// Codex keeps a list of the models your plan can use. Only names and levels are read from it.
export async function codexModels({home=os.homedir(),env=process.env}={}){
  try{
    const list=JSON.parse(await readFile(path.join(env.CODEX_HOME||path.join(home,'.codex'),'models_cache.json'),'utf8')).models;
    return (Array.isArray(list)?list:[]).filter(m=>m?.visibility==='list'&&goodName(m.slug)).slice(0,40).map(m=>({id:m.slug,name:String(m.display_name||m.slug).slice(0,80),about:String(m.description||'').slice(0,200),
      efforts:(Array.isArray(m.supported_reasoning_levels)?m.supported_reasoning_levels:[]).map(l=>l?.effort).filter(e=>typeof e==='string'&&/^[a-z]{2,20}$/.test(e))}));
  }catch{return [];}
}
// What can be chosen for each agent right now.
export async function choices(read=codexModels,here=async()=>[]){
  const [codex,mine]=await Promise.all([read(),here()]);return Object.fromEntries(Object.entries(KINDS).map(([id,k])=>[id,{models:id==='codex'?codex:k.here?mine:k.models||[],efforts:k.efforts||[],typed:!!k.typed||id==='codex'&&!codex.length,effortNeedsModel:!!k.effortNeedsModel,reach:!!k.reach,stop:!!k.stop,posts:Object.keys(POSTS).filter(p=>canPost(id,p)),able:canDo(id),first:Object.fromEntries(canDo(id).map(w=>[w,firstLevel(id,w)])),levels:Object.fromEntries(canDo(id).map(w=>[w,levelsOf(id,w)])),limits:Object.fromEntries(Object.keys(LIMITS).filter(w=>limitLevels(id,w).length).map(w=>[w,limitLevels(id,w)])),start:Object.keys(ASKED_FIRST[id]||{}),can:Object.keys(PERMISSIONS).filter(p=>PERMISSIONS[p].includes(id))}]));
}
const effortsFor=(k,model)=>k.effortNeedsModel&&!model?[]:k.models.find(m=>m.id===model)?.efforts||k.efforts;
// Checks a model and an effort against what this agent offers. Empty means its own standard.
export function pickUse(k,{model,effort}){
  const use={};if(!k)bad('That agent has no settings here.');
  if(model){if(!goodName(model)||!k.typed&&!k.models.some(m=>m.id===model))bad('That model is not on the list.');use.model=model;}
  if(effort){if(!effortsFor(k,model).includes(effort))bad('That effort level is not offered for this model.');use.effort=effort;}
  return use;
}
export function setControl(all,id,change,offered){
  const k=Object.hasOwn(offered,id)?offered[id]:null;if(!k||!change||typeof change!=='object')bad('That agent has no settings here.');
  const was=all?.[id]||{},next={...was};
  for(const key of Object.keys(change))if(!['off','model','effort','stopAt','allow','project','post','able','limit','reach','standard'].includes(key))bad('Unknown setting');
  // Back to how the agent came. What the person picked for its model, effort and stop point is no restriction, so it stays.
  if(change.standard!==undefined){if(change.standard!==true||Object.keys(change).length>1)bad('Unknown choice');for(const key of ['deny','keepOut','posts','able','limits','reach'])delete next[key];}
  if(change.off!==undefined){if(typeof change.off!=='boolean')bad('Choose on or off.');if(change.off)next.off=true;else delete next.off;}
  const toggle=(key,name,on)=>{if(typeof on!=='boolean')bad('Choose on or off.');const list=(next[key]||[]).filter(x=>x!==name);if(!on)list.push(name);if(list.length)next[key]=list;else delete next[key];};
  if(change.allow!==undefined){const {what,on}=change.allow||{};if(!Object.hasOwn(PERMISSIONS,what)||!PERMISSIONS[what].includes(id))bad('That agent cannot be given this.');toggle('deny',what,on);}
  if(change.project!==undefined){const {id:project,on}=change.project||{};if(typeof project!=='string'||!/^[\w-]{1,60}$/.test(project))bad('Unknown project');toggle('keepOut',project,on);}
  if(change.post!==undefined){const {what,level}=change.post||{};if(!Object.hasOwn(POSTS,what)||!LEVELS.includes(level)||!canPost(id,what))bad('That agent cannot be given this.');const posts={...was.posts,[what]:level};if(level==='ask')delete posts[what];if(Object.keys(posts).length)next.posts=posts;else delete next.posts;}
  if(change.able!==undefined){const {what,level}=change.able||{};if(!levelsOf(id,what).includes(level))bad('That agent cannot be given this.');const able={...was.able,[what]:level};if(level===firstLevel(id,what))delete able[what];if(Object.keys(able).length)next.able=able;else delete next.able;}
  if(change.limit!==undefined){const {what,level}=change.limit||{};if(!limitLevels(id,what).includes(level))bad('That agent cannot be given this.');const limits={...was.limits,[what]:level};if(level==='ask')delete limits[what];if(Object.keys(limits).length)next.limits=limits;else delete next.limits;}
  if(change.reach!==undefined){if(!k.reach||!['project','pc'].includes(change.reach))bad('That agent cannot be given this.');if(change.reach==='pc')next.reach='pc';else delete next.reach;}
  if(change.stopAt!==undefined){if(!change.stopAt)delete next.stopAt;else if(k.stop&&STOPS.includes(change.stopAt))next.stopAt=change.stopAt;else bad('Unknown choice');}
  if(change.model!==undefined||change.effort!==undefined){
    const model=change.model!==undefined?change.model:was.model;let effort=change.effort!==undefined?change.effort:was.effort;
    if(change.effort===undefined&&effort&&!effortsFor(k,model).includes(effort))effort=''; // The new model does not have the old level.
    delete next.model;delete next.effort;Object.assign(next,pickUse(k,{model,effort}));
  }
  const out={...all};if(Object.keys(next).length)out[id]=next;else delete out[id];return out;
}
// A task's own choice wins over the setting. A model chosen for one task does not take the effort set for another model.
export const useFor=(setting,own)=>{const from=own?.model?own:{...(setting||{}),...own},use={};if(goodName(from.model))use.model=from.model;if(/^[a-z]{2,20}$/.test(from.effort||''))use.effort=from.effort;return use;};
export function useArgs(id,use){
  const {model,effort}=use||{};
  return [...(model?['--model',model]:[]),...(effort?[id==='copilot'?'--reasoning-effort':'--effort',effort]:[])];
}
// The first limit that is at or above the person's own stop point and has not reset yet.
export function held(windows,stopAt,now=Date.now()){
  if(!stopAt)return null;return windows.filter(w=>(w.used>=stopAt||w.state==='rejected')&&(!w.resetsAt||w.resetsAt>now)).sort((a,b)=>(b.resetsAt||Infinity)-(a.resetsAt||Infinity))[0]||null;
}
