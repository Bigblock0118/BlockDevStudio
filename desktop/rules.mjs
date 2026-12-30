// Plain checks for the desktop window, kept apart from Electron so they can be tested.
import {copyFileSync,existsSync,mkdirSync,readFileSync} from 'node:fs';
import path from 'node:path';
export function isAppPage(url,origin){try{return !!origin&&new URL(url).origin===origin;}catch{return false;}}
// A page of this app, as a notification may name it.
export const isAppRoute=to=>typeof to==='string'&&/^\/[a-z]*(#[\w%./-]*)?$/.test(to);
// The page in view: also the one that is open on top of the building.
export function shownPages(url){try{const u=new URL(url),on=/^#in(\/[a-z]*)$/.exec(u.hash);return on?[on[1]]:[u.pathname];}catch{return [];}}
export function isWebLink(url){try{const u=new URL(url);return u.protocol==='https:'&&!u.username&&!u.password;}catch{return false;}}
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
