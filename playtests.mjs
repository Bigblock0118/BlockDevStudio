// Playtest reports: each person writes only their own file for a build, so two synced computers never change the same one.
import {readFile,readdir,rm,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {PROJECTS,folder,sameFolder} from './hub.mjs';
import {vaultFile} from './vaults.mjs';
const fail=(message,status=400)=>Object.assign(Error(message),{status});
export const PLAYTESTS='Playtests',AREAS=['Starts and loads','Playing the game','Saving and loading','Multiplayer','Pictures and animation','Sound'];
const LIST='What to test.md',SAID={passed:'Passed',minor:'Small issue',failed:'Failed'},RESULTS={works:'Works',problem:'Has a problem'};
const FILE=/^(?:\d{4}-\d\d-\d\d )?([0-9a-f]{7}) (.+)\.md$/;
export function cleanName(name){
  const n=typeof name==='string'?name.replace(/[\x00-\x1f\x7f]+/g,' ').replace(/\s+/g,' ').trim():'';if(!n||n.length>60)throw fail('Write your name, up to 60 letters.');return n;
}
const inFile=name=>{const n=name.replace(/[<>:"/\\|?*#^[\]]/g,' ').replace(/\s+/g,' ').replace(/^[. ]+|[. ]+$/g,'');return n&&!/sync-conflict/i.test(n)?n:'Tester';};
export function cleanAreas(list){
  if(!Array.isArray(list)||list.length>20||list.some(a=>typeof a!=='string'))throw fail('List up to 20 things to test.');
  const seen=new Map();for(const a of list){const t=a.replace(/[\x00-\x1f]+/g,' ').replace(/\s+/g,' ').trim();if(t.length>60)throw fail('Keep each thing to test under 60 characters.');if(t&&!seen.has(t.toLowerCase()))seen.set(t.toLowerCase(),t);}
  return [...seen.values()];
}
export function cleanReport({result,note,areas}){
  if(!Object.hasOwn(RESULTS,result))throw fail('Say whether the build works.');
  const text=typeof note==='string'?note.trim().slice(0,2000):'',kept={};
  if(areas!==undefined){if(!areas||typeof areas!=='object'||Array.isArray(areas))throw fail('That report could not be read.');for(const [a,v] of Object.entries(areas)){const [name]=cleanAreas([a]);if(!name||!Object.hasOwn(SAID,v))throw fail('That report could not be read.');kept[name]=v;}if(Object.keys(kept).length>20)throw fail('List up to 20 things to test.');}
  if(result==='problem'&&!text)throw fail('Say what went wrong.');
  if(result==='works'&&Object.values(kept).includes('failed'))throw fail('Something failed, so choose “It has a problem”.');
  return {result,note:text,areas:kept};
}
const write=(build,r,me)=>['---','build: '+build.sha,'tester: '+JSON.stringify(me.name),'by: '+me.id,'result: '+r.result,'at: '+r.at,'---','# '+me.name+' played build '+build.sha.slice(0,7),'','**'+RESULTS[r.result]+'**','',...(Object.keys(r.areas||{}).length?['## Tested','',...Object.entries(r.areas).map(([a,v])=>'- '+a+': '+SAID[v]),'']:[]),...(r.note?['## Notes','',r.note,'']:[])].join('\n');
export function parseReport(text){
  const m=String(text).replace(/\r\n/g,'\n').match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);if(!m)return null;
  const head=Object.fromEntries(m[1].split('\n').map(l=>{const i=l.indexOf(': ');return i<0?['','']:[l.slice(0,i),l.slice(i+2).trim()];}));
  let name;try{name=cleanName(/^"/.test(head.tester)?JSON.parse(head.tester):head.tester);}catch{return null;}
  if(!/^[0-9a-f]{40}$/.test(head.build)||!Object.hasOwn(RESULTS,head.result))return null;
  const at=m[2].search(/^## Notes$/m),body=at<0?m[2]:m[2].slice(0,at),areas={};
  for(const l of body.matchAll(/^- (.{1,60}): (Passed|Small issue|Failed)$/gm))if(Object.keys(areas).length<20)areas[l[1]]=Object.keys(SAID).find(k=>SAID[k]===l[2]);
  return {sha:head.build,name,by:/^[\w-]{8,40}$/.test(head.by)?head.by:'',result:head.result,areas,note:at<0?'':m[2].slice(at+8).trim().slice(0,2000),at:Number.isNaN(Date.parse(head.at))?null:head.at};
}
const home=project=>PROJECTS+'/'+project+'/'+PLAYTESTS;
const read=async(root,rel)=>{const f=await vaultFile(root,rel);if(!f||f.size>40000)return null;try{return await readFile(f.file,'utf8');}catch{return null;}};
// Reads the reports for these builds, and who has tested lately.
export async function readReports(root,project,shas){
  const rel=home(project);let names=[];if(!await sameFolder(root,rel))return {reports:[],people:[]};try{names=await readdir(path.join(root,rel));}catch{return {reports:[],people:[]};}
  const files=names.map(n=>({n,m:n.match(FILE)})).filter(f=>f.m&&!/sync-conflict/i.test(f.n)).sort((a,b)=>a.n<b.n?1:-1),want=new Set(shas.map(s=>s.slice(0,7))),recent=new Set(files.slice(0,40));
  const all=(await Promise.all(files.filter(f=>recent.has(f)||want.has(f.m[1])).slice(0,400).map(async f=>{const t=await read(root,rel+'/'+f.n);return t&&parseReport(t);}))).filter(Boolean);
  return {reports:all.filter(r=>shas.includes(r.sha)),people:[...new Set(all.map(r=>r.name))].slice(0,8)};
}
// Only ever replaces or removes a report that this computer wrote.
async function mine(root,project,build,me){
  const rel=home(project),dir=await folder(root,rel),out=[];
  for(const n of await readdir(dir))if(n.match(FILE)?.[1]===build.sha.slice(0,7)){const r=parseReport(await read(root,rel+'/'+n)||'');if(r?.by===me.id&&r.sha===build.sha)out.push(path.join(dir,n));}
  return {dir,out};
}
export async function saveReport(root,project,build,report,me){
  const {dir,out}=await mine(root,project,build,me),day=String(build.at||'').slice(0,10),file=path.join(dir,(/^\d{4}-\d\d-\d\d$/.test(day)?day+' ':'')+build.sha.slice(0,7)+' '+inFile(me.name)+'.md'),same=f=>f.toLowerCase()===file.toLowerCase();
  // Windows sees Kyle and kyle as one file, so names that differ only in that way count as taken.
  if(!out.some(same)&&(await readdir(dir)).some(n=>same(path.join(dir,n))))throw fail('Someone else already reports as '+me.name+'. Use a different name.',409);
  await writeFile(file,write(build,report,me));
  for(const f of out)if(!same(f))await rm(f,{force:true});
}
export async function dropReport(root,project,build,me){for(const f of (await mine(root,project,build,me)).out)await rm(f,{force:true});}
export async function readAreas(root,project){const t=await read(root,home(project)+'/'+LIST);if(t===null)return null;const list=[...t.replace(/\r\n/g,'\n').matchAll(/^[-*] (.+)$/gm)].map(m=>m[1].trim().slice(0,60)).slice(0,20);try{return cleanAreas(list);}catch{return null;}}
export async function saveAreas(root,project,areas){await writeFile(path.join(await folder(root,home(project)),LIST),'# What to test\n\nBlockDevStudio shows this list in each playtest report. Change it here or on the Test builds page.\n\n'+areas.map(a=>'- '+a).join('\n')+'\n');}
