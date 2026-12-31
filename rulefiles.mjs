// The files in a project that tell agents what to do, such as AGENTS.md. The person reads and edits them on the Rules page.
// Agents never reach this: only fixed names, straight in the project's own folder, and only when nobody changed the file in between.
import {createHash,randomUUID} from 'node:crypto';
import {lstat,mkdir,readFile,realpath,rename,rm,writeFile} from 'node:fs/promises';
import path from 'node:path';

const fail=(message,status=409)=>{throw Object.assign(Error(message),{status});},MAX=200000;
export const RULE_FILES=Object.freeze({'AGENTS.md':'Codex, Copilot, Claude and most others','CLAUDE.md':'Claude','GEMINI.md':'Gemini','.github/copilot-instructions.md':'Copilot','QWEN.md':'Qwen Code','.goosehints':'Goose'});
const mark=text=>createHash('sha256').update(text).digest('hex').slice(0,24);
async function read(root,name,names=RULE_FILES){
  if(!Object.hasOwn(names,name))fail('That file cannot be opened here.',400);
  const base=await realpath(root).catch(()=>fail('The project’s folder is not there.',404)),file=path.join(base,...name.split('/')),s=await lstat(file).catch(()=>null);
  // A link could lead somewhere else, so it is left alone. The same goes for a folder on the way.
  if(s&&(!s.isFile()||await realpath(file)!==file))return {file,base,problem:'It is a link or a folder, so it cannot be edited here.'};
  if(!s){const up=path.dirname(file),real=await realpath(up).catch(()=>null);return {file,base,problem:real&&real!==up?'Its folder is a link, so it cannot be made here.':'',missing:true};}
  if(s.size>MAX)return {file,base,problem:'It is too long to edit here.'};const text=await readFile(file,'utf8');return text.includes('\0')||text.includes('\ufffd')?{file,base,problem:'It is not plain text, so it cannot be edited here.'}:{file,base,text};
}
const saved=async(git,root,name)=>{try{return !(await git.at(root,['status','--porcelain','--ignored','--',':(literal)'+name])).out.trim();}catch{return true;}};
export async function readRuleFiles(root,git,names=RULE_FILES){
  return Promise.all(Object.entries(names).map(async([name,readBy])=>{const f=await read(root,name,names);return {name,readBy,there:!f.missing,text:f.text??'',mark:f.text===undefined?'':mark(f.text),problem:f.problem||'',saved:f.missing||!git?true:await saved(git,root,name)};}));
}
export async function saveRuleFile(root,{name,text,was},names=RULE_FILES){
  if(typeof text!=='string'||text.length>MAX||text.includes('\0'))fail('That text cannot be saved.',400);const now=await read(root,name,names);if(now.problem)fail(now.problem);
  if((now.text===undefined?'':mark(now.text))!==was)fail('This file was changed somewhere else since you opened it. Open it again to see the newest version. Your text was not saved.');
  const plain=text.replace(/\r\n/g,'\n'),out=now.text?.includes('\r\n')?plain.replace(/\n/g,'\r\n'):plain,tmp=now.file+'.'+randomUUID().slice(0,8)+'.tmp';
  await mkdir(path.dirname(now.file),{recursive:true});try{await writeFile(tmp,out);await rename(tmp,now.file);}catch(e){await rm(tmp,{force:true});throw e;}
}
// Agents that change files start from the version saved in Git, so a rule counts for them only once it is saved there too. Only this one file goes in.
export async function commitRuleFile(git,root,name){
  if(!Object.hasOwn(RULE_FILES,name))fail('That file cannot be opened here.',400);const top=await git.at(root,['rev-parse','--show-toplevel']).catch(()=>fail('This project does not use Git yet.'));void top;
  for(const ref of ['MERGE_HEAD','CHERRY_PICK_HEAD','REVERT_HEAD'])if((await git.at(root,['rev-parse','-q','--verify',ref],{ok:[0,1,128]})).code===0)fail('Your project is in the middle of another Git step. Finish that first.');
  try{await git.at(root,['add','--',':(literal)'+name]);await git.at(root,['commit','--no-verify','--only','-m','Update '+name,'--',':(literal)'+name]);}
  catch(e){const why=String(e.stderr||'');fail(/tell me who you are|identity/i.test(why)?'Git does not know your name yet. Set user.name and user.email in Git first.':/ignored by/i.test(why)?'This project tells Git to leave this file out, so agents that work in a copy do not get it.':'Git could not save it. '+why.trim().split('\n').at(-1).slice(0,300));}
}
