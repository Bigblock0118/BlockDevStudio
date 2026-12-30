// Finds tasks, chats, notes and files on this computer. Nothing is sent anywhere and nothing is written.
import {readFile,readdir,stat} from 'node:fs/promises';
import path from 'node:path';
import {describeNote,kindOf} from './vaults.mjs';

export const KINDS=['task','chat','note','file'];
const MAX_FILES=30000,MAX_NOTE=200000,MAX_TEXT=60e6,FRESH=30e3,WAIT=1200;
const SKIP=/^(node_modules|__pycache__)$/i,NOISE=/\.(import|uid|tmp|pyc|lock)$/i;
export const wordsOf=q=>[...new Set(String(q||'').toLowerCase().split(/\s+/).filter(Boolean))].slice(0,12);

// 0 when a word is missing. Words in the title count most, above all at the start of a word.
export function score(words,title,body=''){
  let sum=0;
  for(const w of words){const at=title.indexOf(w);if(at>=0)sum+=!at||/[^\p{L}\d]/u.test(title[at-1])?5:3;else if(body.includes(w))sum+=1;else return 0;}
  return sum+(words.length>1&&title.includes(words.join(' '))?5:0);
}
// The part of a text where the first word stands, on one line.
const plain=s=>s.replace(/\*\*|`/g,'').replace(/\||(^|\s)#{1,6}(?=\s)|-{3,}/g,' ').replace(/\s+/g,' ').trim(); // Without the signs of Markdown.
export function snippet(words,text){
  const low=text.toLowerCase(),found=words.map(w=>low.indexOf(w)).filter(i=>i>=0);if(!found.length)return plain(text.slice(0,300)).slice(0,160);
  const at=Math.min(...found),from=Math.max(0,at-50),cut=text.slice(from,at+130);
  return ((from?'…':'')+plain(from?cut.replace(/^\S*\s/,''):cut)+(at+130<text.length?'…':''));
}
// Every file of one folder by name, and the words of its notes. Notes that did not change are not read again.
export async function readFolder(root,before,skip){
  const files=[],notes=[],queue=[''];let more=false,first=true;
  while(queue.length&&!more){
    const rel=queue.shift();let list;try{list=await readdir(path.join(root,rel),{withFileTypes:true});}catch(e){if(first)throw e;continue;}first=false;
    const names=new Set(list.map(e=>e.name));
    for(const e of list){
      if(e.name.startsWith('.')||e.isSymbolicLink())continue;const at=rel?rel+'/'+e.name:e.name;
      if(e.isDirectory()){if(!SKIP.test(e.name)&&path.join(root,at)!==skip)queue.push(at);continue;}if(!e.isFile()||NOISE.test(e.name))continue;
      if(files.length+notes.length>=MAX_FILES){more=true;break;}
      // "barrel.glb.md" describes "barrel.glb", so its words belong to that file.
      const about=/\.md$/i.test(e.name)&&names.has(e.name.slice(0,-3));if(about)continue;
      const f={path:at,name:e.name,low:e.name.toLowerCase(),place:rel,kind:kindOf(e.name),about:names.has(e.name+'.md')?at+'.md':''};
      (f.kind==='note'?notes:files).push(f);
    }
  }
  const texts=new Map(),todo=[...notes.map(n=>[n,n.path]),...files.filter(f=>f.about).map(f=>[f,f.about])];let total=0;
  await Promise.all(Array.from({length:8},async()=>{while(todo.length){const [f,at]=todo.shift();try{
    const s=await stat(path.join(root,at)),old=before?.texts.get(at);let t=old&&old.changed===s.mtimeMs&&old.size===s.size?old:null;
    if(!t){if(total>MAX_TEXT)continue;const text=(await readFile(path.join(root,at),'utf8')).slice(0,MAX_NOTE);t={changed:s.mtimeMs,size:s.size,text,lowText:text.toLowerCase(),title:describeNote(text.slice(0,6000),path.basename(at,path.extname(at))).title};}
    total+=t.text.length;texts.set(at,t);f.words=t;}catch{}}}));
  return {files,notes,texts,more};
}
export function createSearch({wait=WAIT,fresh=FRESH,skip='',read=readFolder}={}){
  const seen=new Map(); // What each folder held when it was last looked through. Memory only.
  function look(root){
    let s=seen.get(root);if(!s)seen.set(root,s={at:0,data:null,busy:null,problem:false});
    if(!s.busy&&Date.now()-s.at>fresh)s.busy=read(root,s.data,skip).then(d=>{s.data=d;s.problem=false;},()=>{s.data=null;s.problem=true;}).finally(()=>{s.busy=null;s.at=Date.now();});
    return s;
  }
  // The deepest folder comes first, so a file in a folder that is listed twice is shown once, at its closest place.
  return async function search({q,kind='',tasks=[],chats=[],projects=[],vaults=[],names={}}){
    const words=wordsOf(q),limit=kind?100:6,out=Object.fromEntries(KINDS.map(k=>[k,[]]));if(!words.length)return {groups:[],looking:false,more:[],problems:[]};
    const places=[...vaults.map(v=>({...v,type:'vault'})),...projects.map(p=>({...p,type:'project'}))].sort((a,b)=>b.path.length-a.path.length);
    for(const root of seen.keys())if(!places.some(p=>p.path===root))seen.delete(root);
    const at=places.map(p=>look(p.path)),first=at.filter(s=>s.busy&&!s.data).map(s=>s.busy);
    if(first.length){let timer;await Promise.race([Promise.all(first),new Promise(r=>timer=setTimeout(r,wait))]);clearTimeout(timer);}
    const placeOf=id=>projects.find(p=>p.id===id)?.name||'';
    for(const t of tasks){const body=[t.prompt,t.ask?.question,t.answer].filter(Boolean).join('\n'),n=score(words,t.title.toLowerCase(),body.toLowerCase());if(n)out.task.push({n,when:t.finishedAt||t.createdAt,title:t.title,about:[placeOf(t.projectId),names[t.provider]||'Local model'].filter(Boolean).join(' · '),body,status:t.status,to:'/#'+t.id});}
    for(const c of chats){const body=c.messages.filter(m=>m.from!=='note').map(m=>m.text).join('\n'),n=score(words,c.title.toLowerCase(),body.toLowerCase());if(n)out.chat.push({n,when:c.updatedAt,title:c.title,about:[placeOf(c.place?.project)||vaults.find(v=>v.id===c.place?.vault)?.name,names[c.provider]||'Local model'].filter(Boolean).join(' · '),body,to:'/chats#'+c.id});}
    const had=new Set(),key=f=>process.platform==='win32'?f.toLowerCase():f;
    for(const [i,p] of places.entries())for(const f of [...at[i].data?.notes||[],...at[i].data?.files||[]]){
      const note=f.kind==='note',title=note?f.words?.title||f.name:f.name,n=score(words,note?title.toLowerCase()+' '+f.low:f.low,f.place.toLowerCase()+'\n'+(f.words?.lowText||''));if(!n)continue;
      const full=key(path.join(p.path,f.path));if(had.has(full))continue;had.add(full);
      const from=p.type+'/'+p.id,way=p.type==='vault'&&f.kind&&f.kind!=='model'?{to:'/vault#'+p.id+'/'+encodeURIComponent(f.path)}:note?{read:{from,path:f.path}}:f.kind?{to:'/studio#'+new URLSearchParams({from,kind:f.kind,path:f.path})}:{show:{from,path:f.path}};
      out[note?'note':'file'].push({n,when:f.words?.changed||0,title,about:p.name+(f.place?' · '+f.place:''),body:f.words?.text||'',...way});
    }
    const time=v=>typeof v==='number'?v:Date.parse(v)||0;
    const groups=KINDS.map(k=>{const all=out[k].sort((a,b)=>b.n-a.n||time(b.when)-time(a.when)||a.title.length-b.title.length||a.title.localeCompare(b.title));return {kind:k,total:all.length,items:kind&&kind!==k?[]:all.slice(0,limit).map(({n,body,when,...x})=>({...x,when:time(when)||null,text:body?snippet(words,body):''}))};}).filter(g=>g.total);
    return {groups,looking:at.some(s=>s.busy&&!s.data),more:places.filter((_,i)=>at[i].data?.more).map(p=>p.name),problems:places.filter((_,i)=>at[i].problem).map(p=>p.name)};
  };
}
