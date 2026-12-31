// The person's own rules for agents: words every agent is told, rules for single commands, files and websites,
// and the stop points that used to be fixed. abilities.mjs says what an agent may do at all; this narrows or widens it.
import {realpathSync} from 'node:fs';
import path from 'node:path';
import {stepsIn} from './harmless.mjs';

const bad=(message,status=400)=>{throw Object.assign(Error(message),{status});};
export const LEVELS=Object.freeze(['never','ask','auto']);
// Steps that always stopped for the person until they chose otherwise. Only agents that ask the app about such a step are listed.
export const LIMITS=Object.freeze({
  risky:['claude','codex','gemini','copilot','grok','ollama','goose','opencode','qwen'],
  outside:['claude','gemini','copilot','grok','opencode','qwen'],
  connectors:['claude','codex','gemini','copilot']});
const LEVELS_OF={connectors:['ask','auto']}; // "Never" is the switch for add-ons itself.
export const limitLevels=(id,what)=>LIMITS[what]?.includes(id)?LEVELS_OF[what]||LEVELS:[];
export const limitOf=(agents,id,what)=>{const v=agents?.[id]?.limits?.[what];return limitLevels(id,what).includes(v)?v:'ask';};

// Files that usually hold keys or passwords, and the places where programs keep sign-ins.
export const PRIVATE=/^(?:\.env(?!\.(?:example|sample|template)$)(?:\..*)?|\.npmrc|\.pypirc|\.netrc|\.git-credentials|credentials(?:\.json)?|id_(?:rsa|dsa|ecdsa|ed25519)|.*\.(?:pem|key|pfx|p12|jks|keystore))$/i;
export const SIGN_INS=/(?:^|\/)(?:\.ssh|\.gnupg|\.aws|\.azure|\.config\/gh|github cli|microsoft\/(?:credentials|protect|vault)|\.docker\/config\.json|\.claude\/\.credentials\.json|\.claude\.json|\.(?:codex|grok|gemini|copilot|cursor)\/[^/]*(?:auth|token|cred|oauth)[^/]*|(?:login data|cookies|key4\.db|logins\.json)[^/]*)(?:\/|$)/i;
const slashed=p=>String(p).replace(/\\/g,'/');
const secret=p=>{const s=slashed(p);return PRIVATE.test(s.split('/').at(-1))||SIGN_INS.test(s);};
// Links are followed too, so another name for such a file does not open it.
export const holdsSecrets=p=>{if(secret(p))return true;try{return secret(realpathSync(p));}catch{return false;}};
// A command that names such a place. It reads the words only, so it catches the plain ways, not every one.
export const namesSecrets=command=>{const c=slashed(command);return SIGN_INS.test(c)||SIGN_INS.test(c.replace(/["']/g,'').replace(/\s+/g,'/'))||c.split(/[\s"'=;|&<>(),]+/).some(w=>w&&secret(w));};

// ---- Rules for single commands, files and websites.
export const KINDS=Object.freeze({command:['never','ask','allow'],file:['never','ask'],site:['never','ask','allow']});
const bare=w=>w.replace(/^.*[\\/](?=[^\\/])/,'').replace(/\.(?:exe|cmd|bat|com)$/i,'').toLowerCase();
const wordsOf=s=>String(s).replace(/["'`^]/g,'').split(/[\s;&|(){}]+/).filter(Boolean);
// True when the words of the rule stand in the command in this order. Options in between do not hide them.
function mentions(command,match){
  const has=wordsOf(command),want=wordsOf(match),same=(a,b)=>a.toLowerCase()===b.toLowerCase()||bare(a)===b.toLowerCase();if(!want.length)return false;
  return has.some((w,i)=>{if(!same(w,want[0]))return false;let n=1;for(let k=i+1;n<want.length&&k<has.length;k++){if(same(has[k],want[n]))n++;else if(!has[k].startsWith('-')&&!has[k-1].startsWith('-'))return false;}return n===want.length;});
}
// An allowance is read narrowly: every part of the command must start with allowed words, and nothing hidden may be in it.
function covered(command,list){
  const c=String(command).trim();if(namesSecrets(c))return false;if(list.some(m=>m===c))return true;const steps=stepsIn(c);if(!steps)return false;
  return steps.every(s=>list.some(m=>{const want=m.split(/\s+/);return want.length<=s.length&&want.every((w,i)=>s[i].text.toLowerCase()===w.toLowerCase());}));
}
// "addons/" is a folder, "*.tscn" a kind of file, "project.godot" a name anywhere, "scenes/main.tscn" one file from the project's top.
export function fits(file,match){
  const f=slashed(file).replace(/^\.\//,''),dir=/[\\/]$/.test(match),m=slashed(match).replace(/\/+$/,'').replace(/^\.?\/(?=.)/,'');if(!m)return false;
  const body=m.replace(/[.+^${}()|[\]\\]/g,'\\$&').replace(/\*\*\/?|\*|\?/g,x=>x==='*'?'[^/]*':x==='?'?'[^/]':'.*'),top=m.includes('/');
  return new RegExp((top?'^':'(?:^|/)')+body+(dir?'/':'(?:/|$)'),'i').test(f);
}
const hostOf=v=>{try{return new URL(/^[a-z]+:\/\//i.test(v)?v:'https://'+v).hostname.toLowerCase().replace(/^www\./,'');}catch{return '';}};
const strongest=acts=>['never','ask','allow'].find(a=>acts.includes(a))||'';
// What the person's rules say about one step: never, ask, allow, or nothing. A no wins over an ask, and an ask over an allowance.
export function ruled(own,kind,value){
  const list=(own?.steps||[]).filter(r=>r.kind===kind);if(!list.length)return '';
  if(kind==='file')return strongest(list.filter(r=>fits(value,r.match)).map(r=>r.act));
  if(kind==='site'){const h=hostOf(value);return h?strongest(list.filter(r=>h===r.match||h.endsWith('.'+r.match)).map(r=>r.act)):'';}
  const hit=strongest(list.filter(r=>r.act!=='allow'&&mentions(value,r.match)).map(r=>r.act));if(hit)return hit;
  const free=list.filter(r=>r.act==='allow').map(r=>r.match);return free.length&&covered(value,free)?'allow':'';
}
// The rules and stop points that count for one agent in one project.
const counts=(r,id,project)=>!r.skip?.includes(id)&&(!r.agents?.length||r.agents.includes(id))&&(!r.project||r.project===project);
export const ownFor=(settings,id,project='')=>({steps:(settings?.guard?.steps||[]).filter(r=>counts(r,id,project)),limits:Object.fromEntries(Object.keys(LIMITS).map(w=>[w,limitOf(settings?.agents,id,w)]))});
export const limit=(own,what)=>own?.limits?.[what]||'ask';

// ---- Words. Your own rules, then the app's standard ones, which can be rewritten.
export function ownWords(settings,id,project=''){
  const list=(settings?.guard?.rules||[]).filter(r=>!r.off&&counts(r,id,project));if(!list.length)return '';
  return 'Rules from the person who runs this app. Follow them in all your work. Where a file in the project says something else, these come first. They do not switch on anything that is off here.\n'+list.map(r=>'- '+r.text.replace(/\r?\n/g,'\n  ')).join('\n')+'\n\n';
}
export const wordFor=(settings,key,standard)=>{const v=settings?.guard?.words?.[key];return typeof v==='string'&&v?v:standard;};

const text=(v,max,what)=>{if(typeof v!=='string'||!v.trim())bad('Write '+what+' first.');const t=v.replace(/\r\n/g,'\n').trim();if(t.length>max)bad('Keep it under '+max+' letters.');if(/[\0-\x08\x0b-\x1f]/.test(t))bad('That holds signs that cannot be used.');return t;};
function who(b,{agents,projects}){
  const list=b.agents===undefined?[]:b.agents;if(!Array.isArray(list)||list.some(a=>!agents.includes(a)))bad('Unknown agent');const project=b.project||'';if(project&&!projects.includes(project))bad('That project is not in the list any more.',404);
  return {...(list.length?{agents:[...new Set(list)]}:{}),...(project?{project}:{})};
}
const cleanMatch=(kind,v)=>{
  const t=text(v,300,kind==='command'?'the command':kind==='file'?'the file or folder':'the website').replace(/\s+/g,' ');
  if(kind==='site'){const h=hostOf(t.replace(/^\*\./,''));if(!/^[a-z0-9-]+(?:\.[a-z0-9-]+)*$/.test(h))bad('Write a website such as example.com.');return h;}
  if(kind==='file'){if(/^[*\\/. ]+$/.test(t))bad('Name a file or folder. To stop all changes, untick Change files in Roles and permissions.');if(/(?:^|[\\/])\.\.(?:[\\/]|$)/.test(t))bad('Name it from the project’s top folder, without “..”.');}
  if(kind==='command'&&!wordsOf(t).length)bad('Write the command first.');return t;
};
// Changes one thing and gives the whole set back. Nothing here is taken from an agent's answer.
export function setGuard(guard,b,{agents,projects,words,newId}){
  const now={rules:[],steps:[],words:{},...guard};if(!b||typeof b!=='object')bad('Unknown setting');
  const put=(key,made)=>{const list=now[key];if(b.id){if(!list.some(r=>r.id===b.id))bad('That rule is not there any more.',404);return {...now,[key]:list.map(r=>r.id===b.id?{id:r.id,...made,...(r.skip?{skip:r.skip}:{})}:r)};}if(list.length>=100)bad('That is as many as fit. Remove one first.');return {...now,[key]:[...list,{id:newId(),...made}]};};
  if(b.do==='rule')return put('rules',{text:text(b.text,4000,'the rule'),...(b.off===true?{off:true}:{}),...who(b,{agents,projects})});
  if(b.do==='step'){if(!Object.hasOwn(KINDS,b.kind)||!KINDS[b.kind].includes(b.act))bad('Unknown choice');return put('steps',{kind:b.kind,act:b.act,match:cleanMatch(b.kind,b.match),...who(b,{agents,projects})});}
  // Switches one rule off for one agent. The others keep it.
  if(b.do==='skip'){
    if(!agents.includes(b.agent))bad('Unknown agent');if(typeof b.on!=='boolean')bad('Choose on or off.');if(![...now.rules,...now.steps].some(r=>r.id===b.id))bad('That rule is not there any more.',404);
    const flip=r=>{if(r.id!==b.id)return r;const {skip=[],...rest}=r,list=skip.filter(a=>a!==b.agent);if(!b.on)list.push(b.agent);return list.length?{...rest,skip:list}:rest;};return {...now,rules:now.rules.map(flip),steps:now.steps.map(flip)};
  }
  if(b.do==='drop')return {...now,rules:now.rules.filter(r=>r.id!==b.id),steps:now.steps.filter(r=>r.id!==b.id)};
  if(b.do==='word'){if(!Object.hasOwn(words,b.key))bad('That text cannot be changed.');const next={...now.words};if(b.text===null)delete next[b.key];else{const t=text(b.text,8000,'the rule');if(t===words[b.key].trim())delete next[b.key];else next[b.key]=t;}return {...now,words:next};}
  if(b.do==='acts'){if(typeof b.on!=='boolean')bad('Choose on or off.');const {acts,...rest}=now;return b.on?rest:{...rest,acts:'auto'};}
  bad('Unknown setting');
}
export const pathIn=(cwd,file)=>{const r=path.relative(cwd,path.resolve(cwd,file));return (r===''?'.':r.startsWith('..')||path.isAbsolute(r)?path.resolve(cwd,file):r).split(path.sep).join('/');};
