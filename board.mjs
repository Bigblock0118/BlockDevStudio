// The shared task board, and who is around. Everything is plain files in the studio vault, so whatever syncs the vault shares it.
// Each computer writes only its own file and reads everyone's. Two people can then change the board at once,
// or while offline, without a sync conflict: for every field of a card, the newest change counts.
import {lstat,mkdir,readFile,readdir,realpath,stat,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {goodBranch} from './builds.mjs';
import {EVERYONE,PROJECTS,folder} from './hub.mjs';
import {replaceFile} from './storage.mjs';
const fail=(message,status=400)=>Object.assign(Error(message),{status}),ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const isObj=v=>!!v&&typeof v==='object'&&!Array.isArray(v),MAX_FILE=8e6,AHEAD=366*864e5;
export const COLUMNS=['later','doing','review','playtest','done'],KINDS=['','Code','Art','Sound','Level','Design','Testing','Bug'],LEVELS=['urgent','high','normal','low'],AGENTS=['','claude','codex','gemini','copilot','grok','ollama','goose','opencode','qwen','aider'];
const words=max=>v=>typeof v==='string'&&v.length<=max?v.trim():undefined,one=list=>v=>list.includes(v)?v:undefined;
const many=(max,ok)=>v=>Array.isArray(v)&&v.length<=max&&v.every(ok)?[...new Set(v.map(x=>x.trim()))]:undefined;
const FIELDS={title:v=>words(120)(v)||undefined,about:words(6000),goal:words(3000),column:one(COLUMNS),who:v=>v===''||ID.test(v)?v:undefined,agent:one(AGENTS),kind:one(KINDS),level:one(LEVELS),
  due:v=>v===''||typeof v==='string'&&/^\d{4}-\d\d-\d\d$/.test(v)&&!Number.isNaN(Date.parse(v))?v:undefined,places:many(30,x=>typeof x==='string'&&!!x.trim()&&x.length<=200),after:many(20,x=>typeof x==='string'&&ID.test(x)),stuck:words(300),
  branch:v=>v===''||goodBranch(v)?v:undefined,pr:v=>Number.isInteger(v)&&v>=0&&v<1e8?v:undefined,gone:v=>typeof v==='boolean'?v:undefined,made:v=>typeof v==='string'&&v.length<40&&Date.parse(v)?v:undefined};
const BLANK={about:'',goal:'',column:'later',who:'',agent:'',kind:'',level:'normal',due:'',places:[],after:[],stuck:'',branch:'',pr:0,gone:false,made:''};
const NAMES={title:'title',about:'description',goal:'“done when” list',column:'column',who:'person',agent:'agent',kind:'kind',level:'priority',due:'date',places:'files and systems',after:'cards it waits for',stuck:'blocker',branch:'branch',pr:'pull request'};
export const newId=randomUUID;
// Files from another computer are only data: anything that does not fit is left out.
export function readWriter(text,id,now=Date.now()){
  const raw=JSON.parse(text);if(!isObj(raw)||!isObj(raw.cards))throw Error('Not a board file');const cards={};
  for(const [cid,c] of Object.entries(raw.cards).slice(0,5000)){
    if(!ID.test(cid)||!isObj(c))continue;const f={},log=[];
    for(const [k,test] of Object.entries(FIELDS)){const e=isObj(c.f)&&Object.hasOwn(c.f,k)?c.f[k]:null;if(!Array.isArray(e)||!Number.isSafeInteger(e[0])||e[0]<1||e[0]>now+AHEAD)continue;const v=test(e[1]);if(v!==undefined)f[k]=[e[0],v];}
    for(const l of Array.isArray(c.log)?c.log.slice(-300):[])if(isObj(l)&&typeof l.text==='string'&&typeof l.at==='string'&&Date.parse(l.at))log.push({at:l.at.slice(0,30),text:l.text.slice(0,2000),said:l.said===true});
    cards[cid]={f,log};
  }
  return {id,name:typeof raw.name==='string'?raw.name.slice(0,60):'Someone',cards};
}
export function merge(writers){
  const all=new Map();
  for(const w of [...writers].sort((a,b)=>a.id<b.id?-1:1))for(const [id,c] of Object.entries(w.cards)){
    const m=all.get(id)||{f:{},log:[]};all.set(id,m);
    for(const [k,e] of Object.entries(c.f))if(!m.f[k]||e[0]>=m.f[k][0])m.f[k]=e;
    m.log.push(...c.log.map(l=>({...l,by:w.id,name:w.name})));
  }
  return [...all].filter(([,m])=>m.f.title&&!m.f.gone?.[1]).map(([id,m])=>({id,...BLANK,...Object.fromEntries(Object.entries(m.f).map(([k,e])=>[k,e[1]])),log:m.log.sort((a,b)=>Date.parse(a.at)-Date.parse(b.at)).slice(-300)}));
}
const text=async(dir,name)=>{const file=path.join(dir,name),s=await lstat(file);if(!s.isFile()||s.size>MAX_FILE)throw Error('Not a board file');return readFile(file,'utf8');};
async function put(dir,name,data){const tmp=path.join(dir,'.'+name+'.tmp');await writeFile(tmp,data,{mode:0o600});await replaceFile(tmp,path.join(dir,name));}
const there=async d=>{try{return (await stat(d)).isDirectory();}catch{return false;}};
// Only a folder that really is inside the vault is read, and reading never makes one.
async function inside(root,rel){const dir=path.join(root,rel);if(!await there(dir))return null;const r=path.relative(await realpath(root),await realpath(dir));if(!r||r.startsWith('..')||path.isAbsolute(r))throw fail('The board folder leads outside the studio vault.',409);return dir;}
const files=async dir=>dir?(await readdir(dir)).filter(n=>n.endsWith('.json')&&ID.test(n.slice(0,-5))).slice(0,50):[];

// place: {root,rel} for a shared project, or {dir} for one that stays on this computer. copy keeps this computer's own part safe.
async function writersOf(place,me,copy){
  if(place.root&&!await there(place.root))throw fail('The studio vault was not found. Is its drive connected?',409);
  const dir=place.root?await inside(place.root,place.rel):await there(place.dir)?place.dir:null,names=await files(dir),out=[];let bad=0;
  for(const n of names){const id=n.slice(0,-5);try{out.push(readWriter(await text(dir,n),id));}catch(e){if(id===me)throw fail('This computer’s part of the board could not be read, so nothing was changed. File: '+path.join(dir,n),409);bad++;}}
  // A sync that went wrong can remove a file. This computer's own changes then come back from its copy.
  if(me&&copy&&!names.includes(me+'.json'))try{out.push(readWriter(await text(copy,me+'.json'),me));}catch{}
  return {writers:out,bad};
}
export async function readBoard(place,me,copy){const {writers,bad}=await writersOf(place,me,copy);return {cards:merge(writers),bad};}
const turns=new Map(); // One change at a time per board.
function inTurn(key,fn){const go=(turns.get(key)||Promise.resolve()).catch(()=>{}).then(fn);turns.set(key,go);return go.finally(()=>{if(turns.get(key)===go)turns.delete(key);});}
const keyOf=p=>p.root?path.join(p.root,p.rel):p.dir;
function apply(mine,writers,id,change,notes,now){
  const c=mine.cards[id]||={f:{},log:[]};let stamp=now;for(const w of writers)for(const e of Object.values(w.cards[id]?.f||{}))stamp=Math.max(stamp,e[0]+1); // Later than all that was seen, even when a clock is wrong.
  for(const [k,v] of Object.entries(change))c.f[k]=[stamp,v];
  c.log=[...c.log,...notes.map(n=>({at:new Date(now).toISOString(),...n}))].slice(-300);
}
async function store(place,me,mine,copy){
  const dir=place.root?await folder(place.root,place.rel):(await mkdir(place.dir,{recursive:true}),place.dir),data=JSON.stringify({v:1,name:me.name,cards:mine.cards});if(data.length>MAX_FILE)throw fail('This board is full.',409);
  if(copy){await mkdir(copy,{recursive:true});await put(copy,me.id+'.json',data);}await put(dir,me.id+'.json',data);
}
function checked(change){
  if(!isObj(change))throw fail('That change could not be read.');const out={};
  for(const [k,v] of Object.entries(change)){if(!Object.hasOwn(FIELDS,k)||k==='made')throw fail('That change could not be read.');const x=FIELDS[k](v);if(x===undefined)throw fail(k==='title'?'Give the card a title of up to 120 letters.':'The '+(NAMES[k]||k)+' could not be read.');out[k]=x;}
  return out;
}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
// Makes a card (no id), changes one, or adds a comment. Only fields that differ are written.
export async function saveCard(place,me,{id,change={},say='',note=''},{copy,now=Date.now(),newCardId}={}){
  const next=checked(change);if(typeof say!=='string'||say.length>2000)throw fail('Keep a comment under 2000 letters.');say=say.trim();
  return inTurn(keyOf(place),async()=>{
    const {writers}=await writersOf(place,me.id,copy),cards=merge(writers),old=id&&cards.find(c=>c.id===id);if(id&&!old)throw fail('That card is no longer on the board.',404);if(!id&&!next.title)throw fail('Give the card a title.');
    if(newCardId&&(!ID.test(newCardId)||id))throw fail('That new card ID could not be read.');
    if(newCardId){
      const writer=writers.find(w=>w.cards[newCardId]?.f.title);
      if(writer){
        if(copy&&writer.id===me.id){
          const dir=await inside(place.root,place.rel);
          if(!dir||!await lstat(path.join(dir,me.id+'.json')).catch(e=>{if(e.code!=='ENOENT')throw e;}))await store(place,me,writer,copy);
        }
        return {id:newCardId};
      }
    }
    if(next.after?.includes(id))throw fail('A card cannot wait for itself.');
    const mine=writers.find(w=>w.id===me.id)||{cards:{}},notes=[],diff=Object.fromEntries(Object.entries(next).filter(([k,v])=>!same(v,old?old[k]:BLANK[k])));
    if(!old){id=newCardId||randomUUID();diff.made=new Date(now).toISOString();notes.push({text:'Added this card'});}
    else for(const k of Object.keys(diff))if(k!=='agent')notes.push({text:k==='gone'?'Removed this card':k==='column'?'Moved it to '+COLUMN_NAMES[diff[k]]:'Changed the '+NAMES[k]});
    if(note)notes.push({text:note});if(say)notes.push({text:say,said:true});
    if(notes.length){apply(mine,writers,id,diff,notes,now);await store(place,me,mine,copy);}
    return {id};
  });
}
export const COLUMN_NAMES={later:'Backlog',doing:'Working on it',review:'In review',playtest:'Playtesting',done:'Done'};
// Puts the cards that were only on this computer on the shared board, once.
export function moveBoard(from,to,me,{copy,now=Date.now()}={}){
  return inTurn(keyOf(to),async()=>{
    const was=merge((await writersOf(from,me.id)).writers);if(!was.length)return 0;const {writers}=await writersOf(to,me.id,copy),mine=writers.find(w=>w.id===me.id)||{cards:{}};
    for(const {id,log,...c} of was)apply(mine,writers,id,Object.fromEntries(Object.entries(c).filter(([k,v])=>!same(v,BLANK[k]))),[...log.map(({at,text,said})=>({at,text,said})),{text:'Moved to the shared board'}],now);
    await store(to,me,mine,copy);
    const left=(await writersOf(from,me.id)).writers.find(w=>w.id===me.id)||{cards:{}};for(const {id} of was)apply(left,[left],id,{gone:true},[],now);await store(from,me,left);return was.length;
  });
}
export const boardPlace=(vault,name)=>({root:vault,rel:PROJECTS+'/'+name+'/Board'});

// ---- Who is around. Each computer says so in a small file of its own: when something changed, and otherwise every five minutes,
// because a sync program may keep an old copy each time the file is written.
export const BEAT=60e3,QUIET=5*60e3,AROUND=12*60e3;
const TEAM=EVERYONE+'/Team',short=(v,n)=>typeof v==='string'?v.replace(/\s+/g,' ').trim().slice(0,n):'',names=v=>(Array.isArray(v)?v:[]).filter(x=>typeof x==='string'&&x&&x.length<=400).slice(0,200);
export async function beat(vault,me,{work=[],edits=[],off=false}={},now=Date.now()){
  if(!await there(vault))return;await put(await folder(vault,TEAM),me.id+'.json',JSON.stringify({v:1,name:me.name,at:new Date(now).toISOString(),off,work,edits}));
}
export const teamFile=(vault,id)=>path.join(vault,TEAM,id+'.json');
const seen=new Map(); // When each file last changed by this computer's own clock, since the other clock may be off.
export async function readTeam(vault,now=Date.now()){
  const dir=await there(vault)?await inside(vault,TEAM):null,out=[];
  for(const n of await files(dir))try{
    const r=JSON.parse(await text(dir,n)),id=n.slice(0,-5),at=Date.parse(r.at),key=path.join(dir,n);if(!isObj(r)||!at)continue;
    const was=seen.get(key);if(was?.at!==at)seen.set(key,{at,when:was?now:Math.min(now,at)});const when=seen.get(key).when,online=r.off!==true&&now-when<AROUND;
    out.push({id,name:short(r.name,60)||'Someone',online,seen:new Date(when).toISOString(),
      work:(Array.isArray(r.work)?r.work:[]).filter(isObj).slice(0,20).map(w=>({card:ID.test(w.card)?w.card:'',agent:AGENTS.includes(w.agent)?w.agent:'',title:short(w.title,120),project:short(w.project,120),state:short(w.state,20),files:names(w.files)})),
      edits:(Array.isArray(r.edits)?r.edits:[]).filter(isObj).slice(0,50).map(e=>({project:short(e.project,120),files:names(e.files)}))});
  }catch{}
  return out;
}

// ---- Overlaps. A place on a card is a file, a folder, or the name of a system such as "inventory".
const clean=p=>p.trim().replaceAll('\\','/').replace(/^\.?\/+|\/+$/g,''),isPath=p=>/\/|\.[a-z\d]{1,10}$/i.test(p);
const parts=p=>[...new Set(p.replace(/([a-z\d])([A-Z])/g,'$1 $2').toLowerCase().split(/[^\p{L}\d]+/u).filter(w=>w.length>2).map(w=>w.length>4&&w.endsWith('ies')?w.slice(0,-3)+'y':w.length>3&&w.endsWith('s')&&!w.endsWith('ss')?w.slice(0,-1):w))];
export function meets(a,b){
  a=clean(a);b=clean(b);if(!a||!b)return false;const x=a.toLowerCase(),y=b.toLowerCase();if(x===y)return true;
  if(isPath(a)&&isPath(b)){const holds=(p,q)=>('/'+q+'/').includes('/'+p+'/');return holds(x,y)||holds(y,x);}
  const s=parts(a),t=parts(b),within=(p,q)=>p.length>0&&p.every(w=>q.includes(w));
  return isPath(a)?within(t,s):isPath(b)?within(s,t):within(s,t)||within(t,s);
}
const both=(a,b)=>[...new Set(a.flatMap(x=>b.filter(y=>meets(x,y)).map(y=>isPath(x)&&!isPath(y)?x:y)))];
// others: {type:'agent'|'edits'|'pr', files, owner, card?, number?, branch?, label}. What belongs to the card itself does not count.
const own=(card,o)=>o.type==='agent'?o.card===card.id:o.type==='pr'?!!card.pr&&o.number===card.pr||!!card.branch&&o.branch===card.branch:o.type==='edits'&&!!card.who&&o.owner===card.who;
export function overlaps(card,cards,others){
  if(card.column==='done')return [];const placed=c=>[...c.places,...others.filter(o=>o.type!=='edits'&&own(c,o)).flatMap(o=>o.files)],mine=placed(card),out=[];if(!mine.length)return out;
  for(const c of cards)if(c.id!==card.id&&['doing','review'].includes(c.column)){const hit=both(mine,placed(c));if(hit.length)out.push({type:'card',id:c.id,label:c.title,who:c.who,agent:c.agent,at:hit.slice(0,5),count:hit.length});}
  const active=new Set(cards.filter(c=>['doing','review'].includes(c.column)&&c.id!==card.id).map(c=>c.id));
  for(const o of others)if(!own(card,o)&&!(o.card&&active.has(o.card))){const hit=both(mine,o.files);if(hit.length){const {files,...rest}=o;out.push({...rest,at:hit.slice(0,5),count:hit.length});}}
  return out;
}
// Work without a card can overlap too: what is open on this computer against everyone else's.
export function loose(others,me){
  const mine=others.filter(o=>o.owner===me&&o.type!=='pr'),theirs=others.filter(o=>o.type==='pr'||o.owner!==me),out=[];
  for(const a of mine)for(const b of theirs){if(b.type==='pr'&&a.branch&&a.branch===b.branch)continue;const have=new Set(a.files),hit=b.files.filter(f=>have.has(f));if(hit.length)out.push({mine:a.label,type:b.type,owner:b.owner,label:b.label,number:b.number,url:b.url,at:hit.slice(0,5),count:hit.length});}
  return out;
}
// Open pull requests with the files they change. Only reads.
export async function readPrs(api,repo){
  const list=(await api('repos/'+repo+'/pulls?state=open&sort=updated&direction=desc&per_page=100')),out=[];
  for(const p of list.slice(0,25)){let got=[];for(let page=1;page<=3;page++){const f=await api('repos/'+repo+'/pulls/'+p.number+'/files?per_page=100&page='+page);got.push(...f.map(x=>x.filename));if(f.length<100)break;}
    out.push({type:'pr',number:p.number,label:String(p.title).slice(0,200),owner:'',by:p.user?.login||'',branch:p.head?.ref||'',url:p.html_url,files:got});}
  return {list:out,more:Math.max(0,list.length-25)};
}
