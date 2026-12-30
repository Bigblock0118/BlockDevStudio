// Plain checks for the desktop window, kept apart from Electron so they can be tested.
import {copyFileSync,existsSync,mkdirSync,readFileSync} from 'node:fs';
import path from 'node:path';
export function isAppPage(url,origin){try{return !!origin&&new URL(url).origin===origin;}catch{return false;}}
// A page of this app, as a notification may name it.
export const isAppRoute=to=>typeof to==='string'&&/^\/[a-z]*(#[\w%./-]*)?$/.test(to);
// The page in view: also the one that is open on top of the building.
export function shownPages(url){try{const u=new URL(url),on=/^#in(\/[a-z]*)$/.exec(u.hash);return on?[on[1]]:[u.pathname];}catch{return [];}}
export function isWebLink(url){try{const u=new URL(url);return u.protocol==='https:'&&!u.username&&!u.password;}catch{return false;}}
// What a website tool may load: secure addresses with a public name. Never this app, this computer or the home network.
export function isToolRequest(url){
  try{const u=new URL(url);if(['data:','blob:','about:'].includes(u.protocol))return true;if(!['https:','wss:'].includes(u.protocol))return false;
    const h=u.hostname.toLowerCase().replace(/\.$/,'');return h.includes('.')&&!h.startsWith('[')&&!/^[\d.]+$/.test(h)&&!/\.(?:localhost|local|internal|lan|home|home\.arpa|intranet|corp)$/.test(h);}catch{return false;}
}
// A website tool stays on its own site. Its other links open in the normal browser.
export function sameSite(url,home){try{return new URL(url).origin===new URL(home).origin;}catch{return false;}}
// Where the window opens: where it was last time if that is still on a screen, otherwise most of the main screen, so a widescreen is used from the start.
// areas: the free part of each screen, the main one first.
export const placeKept=(now,came,asked)=>Object.fromEntries(['x','y','width','height'].map(k=>[k,came&&now[k]===came[k]&&Number.isInteger(asked?.[k])?asked[k]:now[k]]));
export function windowPlace(saved,areas){
  const whole=v=>Number.isInteger(v)&&Math.abs(v)<1e5,area=areas[0],fit=(v,min,max)=>Math.max(min,Math.min(v,max));
  if(saved&&['x','y','width','height'].every(k=>whole(saved[k]))){
    // Enough of the title bar has to be in reach to move the window.
    const on=areas.find(a=>Math.min(saved.x+saved.width,a.x+a.width)-Math.max(saved.x,a.x)>=200&&saved.y>=a.y-10&&saved.y<a.y+a.height-60);
    if(on)return {x:saved.x,y:saved.y,width:fit(saved.width,420,on.width),height:fit(saved.height,500,on.height),maximized:saved.maximized===true};
  }
  const size=(all,least)=>Math.min(all,Math.max(least,Math.round(all*.9)));
  return {width:size(area.width,1440),height:size(area.height,940),maximized:saved?.maximized===true};
}
export const hasState=dir=>existsSync(path.join(dir,'state.json'));
// Copies projects and tasks from an older folder. Never changes the old one or replaces newer data.
// Only an installer that the server fetched into its own updates folder may be started.
export function isInstaller(file,dataDir){return typeof file==='string'&&path.dirname(file)===path.join(dataDir,'updates')&&/^BlockDevStudio-Setup-\d+\.\d+\.\d+\.exe$/.test(path.basename(file));}
export function copyState(from,to){
  const file=[path.join(from,'.forge-data','state.json'),path.join(from,'state.json')].find(existsSync);
  if(!file)throw Error('There is no saved BlockDevStudio data in that folder.');
  let state;try{state=JSON.parse(readFileSync(file,'utf8'));}catch{throw Error('The saved data in that folder could not be read.');}
  if(!Array.isArray(state?.projects)||!Array.isArray(state?.tasks))throw Error('The saved data in that folder is not from BlockDevStudio.');
  if(hasState(to))throw Error('This app already has its own projects.');
  mkdirSync(to,{recursive:true});copyFileSync(file,path.join(to,'state.json'));
  return {projects:state.projects.length,tasks:state.tasks.length};
}
