// Game tools that are not in the fixed list of programs: websites that work as a tool, and what a person adds.
// Only the person can add or open one. Agents have no way to.
import {randomBytes} from 'node:crypto';
import {stat} from 'node:fs/promises';
import path from 'node:path';
import {isToolRequest,isWebLink} from './desktop/rules.mjs';
import {nativeExecutable} from './providers.mjs';

const fail=(message,status=400)=>Object.assign(Error(message),{status});
export const WEB=Object.freeze([
  {id:'web_blockbench',name:'Blockbench',about:'Low-poly and blocky 3D models with pixel textures.',url:'https://web.blockbench.net/',tip:'Use File, Export, glTF Model and pick the binary kind, so the game and the Studio can open it.'},
  {id:'web_pixelorama',name:'Pixelorama',about:'Draw pixel art and animate sprites.',url:'https://orama-interactive.github.io/Pixelorama/'},
  {id:'web_jsfxr',name:'jsfxr',about:'Jumps, hits, coins and other small sounds with one click.',url:'https://sfxr.me/'},
  {id:'web_audiomass',name:'AudioMass',about:'Cut, fade and clean up a sound.',url:'https://audiomass.co/'},
  {id:'web_beepbox',name:'BeepBox',about:'Write simple melodies and loops.',url:'https://www.beepbox.co/',tip:'Use File, Export Song to get a WAV file.'}
].map(Object.freeze));
export const MAX_OWN=40;
const words=(v,max)=>typeof v==='string'?v.replace(/[\s\p{Cc}]+/gu,' ').trim().slice(0,max):'';
// A program that runs other programs or scripts would make every file it opens a command.
const RUNNERS=/^(?:cmd|powershell|powershell_ise|pwsh|wt|windowsterminal|conhost|bash|sh|zsh|wsl|git-bash|mintty|node|deno|bun|npm|npx|python[\d.]*|pythonw|py|pyw|ruby|perl|php|java|javaw|wscript|cscript|mshta|rundll32|regsvr32|regedit|reg|msiexec|installutil|msbuild|schtasks|autohotkey\w*|ssh|curl)$/i;
const NOT_FILES=/^(?:exe|com|bat|cmd|ps1|psm1|vbs|vbe|js|jse|mjs|wsf|wsh|hta|msi|msp|scr|pif|lnk|url|reg|dll|cpl|jar|inf|msc|application|appref-ms)$/;
export function fileTypes(v){
  const list=[...new Set((Array.isArray(v)?v.join(' '):String(v||'')).toLowerCase().split(/[\s,;]+/).map(t=>t.replace(/^\*?\./,'')).filter(Boolean))];
  if(list.length>30||list.some(t=>!/^[a-z0-9_]{1,12}$/.test(t)))throw fail('Write file types like this: png, wav, glb.');
  const bad=list.find(t=>NOT_FILES.test(t));if(bad)throw fail('Files of type '+bad+' can run by themselves, so they are not opened from here.');return list;
}
export async function makeOwn(b,list=[],{win=process.platform==='win32',env=process.env}={}){
  if(list.length>=MAX_OWN)throw fail('That is the most tools you can add. Remove one first.',409);
  const name=words(b?.name,40),about=words(b?.about,120),id='own_'+randomBytes(6).toString('hex');if(!name)throw fail('Give the tool a name.');
  if(b.kind==='web'){
    const text=String(b.url||'').trim(),url=/^[a-z][\w+.-]*:/i.test(text)?text:'https://'+text;
    if(url.length>2000||!isWebLink(url)||!isToolRequest(url))throw fail('Use a normal website address that starts with https.');
    if(list.some(t=>t.url===new URL(url).href))throw fail('You added that website already.',409);return {id,kind:'web',name,about,url:new URL(url).href};
  }
  if(b.kind!=='program')throw fail('Choose a program or a website.');
  const file=String(b.path||'').trim().replace(/^"|"$/g,''),base=file.split(/[\\/]/).at(-1),there=await stat(file).then(s=>s.isFile(),()=>false);
  if(!path.isAbsolute(file)||/^[\\/]{2}/.test(file)||!nativeExecutable(file)||win&&!/\.exe$/i.test(file)||!there)throw fail('Choose the program itself, not its folder or a shortcut. It ends in .exe.');
  if(RUNNERS.test(base.replace(/\.exe$/i,'')))throw fail('That program can run commands, so it cannot be added as a game tool.');
  if(win){const r=path.relative(env.SystemRoot||'C:\\Windows',file);if(!r.startsWith('..')&&!path.isAbsolute(r))throw fail('Programs that belong to Windows itself cannot be added here. Choose one you installed.');}
  if(list.some(t=>t.path===file))throw fail('You added that program already.',409);
  return {id,kind:'program',name,about,path:file,opens:fileTypes(b.opens)};
}
export const ownPrograms=async(list=[])=>Promise.all(list.filter(t=>t.kind==='program').map(async t=>({id:t.id,name:t.name,about:t.about,opens:t.opens,projects:false,own:true,path:await stat(t.path).then(s=>s.isFile(),()=>false)?t.path:'',was:t.path})));
export const webTools=(list=[])=>[...WEB,...list.filter(t=>t.kind==='web').map(t=>({...t,own:true}))];
