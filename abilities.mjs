import os from 'node:os';
import path from 'node:path';
import {holdsSecrets,limit,namesSecrets,pathIn,ruled} from './guardrails.mjs';
import {GIT_ACTS,harmless} from './harmless.mjs';

// What an agent may do beyond reading and changing files in its copy. While it works, its program
// asks this app before each such step. The app allows it, refuses it, or shows it to you.
export const ABILITIES=Object.freeze({commands:'Run commands and tests, in its own copy',web:'Look things up on the web',helpers:'Use subagents',addons:'Use your skills, plugins and connectors'});
export const LEVELS=Object.freeze(['never','ask','auto']);
// Codex keeps its commands in a sandbox, so they run by themselves there and it asks to leave it. It reads through commands too, so they are never all off.
// It cannot ask before each search either, so its web access starts switched off. The same goes for Grok.
const FIRST={commands:'ask',web:'ask',helpers:'auto',addons:'ask'},FIRST_OF={codex:{commands:'auto',web:'never'},grok:{web:'never'}},LEVELS_OF={codex:{commands:['ask','auto']}};
const HAVE=Object.freeze({claude:Object.keys(ABILITIES),codex:Object.keys(ABILITIES),gemini:Object.keys(ABILITIES),copilot:Object.keys(ABILITIES),grok:['commands','web','helpers'],ollama:['commands','helpers','addons'],goose:['commands'],opencode:['commands','web'],qwen:['commands','web'],aider:[]});
export const canDo=id=>HAVE[id]||[];
export const firstLevel=(id,what)=>FIRST_OF[id]?.[what]||FIRST[what];
export const levelsOf=(id,what)=>canDo(id).includes(what)?LEVELS_OF[id]?.[what]||LEVELS:[];
export const abilityOf=(agents,id,what)=>{const v=agents?.[id]?.able?.[what];return !canDo(id).includes(what)?'never':levelsOf(id,what).includes(v)?v:firstLevel(id,what);};
// These start without a question of their own, so with "ask me" the person is asked once, before the agent starts.
export const ASKED_FIRST=Object.freeze({codex:{web:'search the web during this task',helpers:'use subagents during this task'},copilot:{helpers:'use subagents during this task'},grok:{web:'search the web during this task'}});
// Commands need the agent's own copy, so a task that only reads never gets them.
export function abilitiesFor(agents,id,{edit=false}={}){const all=Object.fromEntries(canDo(id).map(w=>[w,w==='commands'&&!edit?'never':abilityOf(agents,id,w)]));return id==='codex'||Object.values(all).some(v=>v!=='never')?all:null;} // Codex loads everything it has unless it is told not to.

const on=(able,w)=>!!able?.[w]&&able[w]!=='never';
export function toolsFor(able,edit){return ['Read','Glob','Grep',...(edit?['Edit','Write']:[]),...(on(able,'commands')?['Bash','PowerShell']:[]),...(on(able,'web')?['WebSearch','WebFetch']:[]),...(on(able,'helpers')?['Agent']:[]),...(on(able,'addons')?['Skill']:[])];}
// Rules you saved in Claude Code itself could let a step run without asking. These come first, so every step reaches this app.
const ASK_ALL=JSON.stringify({permissions:{ask:['Bash','PowerShell','Read','Glob','Grep','Edit','Write','WebSearch','WebFetch','Agent','Skill','mcp__*']}});
export function abilityArgs(able,edit){
  const addons=on(able,'addons');
  // With add-ons, your own Claude Code setup loads, including its hooks. Without them, nothing of it does.
  // A project's own settings never load: they can hold hooks, and an agent can write them.
  return [...(addons?[]:['--safe-mode']),'--print','--input-format','stream-json','--output-format','stream-json','--verbose','--permission-mode','manual','--permission-prompt-tool','stdio','--settings',ASK_ALL,'--setting-sources','user','--tools',toolsFor(able,edit).join(','),...(addons?[]:['--disallowedTools','mcp__*','--strict-mcp-config']),'--no-chrome'];
}
const NO_GIT=' Do not commit, push or change Git settings, and do not work in other folders.',RUN='You may run commands in the current folder, for example to run its tests.';
// What an agent is told about each thing it may do. The person can rewrite these. Until then some agents get wording that fits how they work.
export const ABILITY_WORDS=Object.freeze({commands:RUN+' Use your reading and searching tools to look at files, not commands: each command may wait for the person.'+NO_GIT,web:'You may look things up on the web. Do not send any of the project’s contents there.',helpers:'You may use subagents. Do so when parts of the work are independent, or when many files must be read, so that you keep room for the main work. Do small things yourself, because each subagent uses more. Check what they report before you rely on it.',addons:'You may use the skills and connectors that are installed, when the task needs them.'});
const WORDS_OF={codex:{commands:RUN+' They run in a sandbox without the internet. If one cannot work there, ask to run it outside, and the person decides. That can take hours, so do it only when the work needs it. Looking around and deleting inside the current folder do not wait when written plainly, such as Remove-Item -LiteralPath .\\cache -Recurse -Force, without variables, loops or wildcards.'+NO_GIT},
  claude:{commands:RUN+' Use Read, Glob and Grep to look at files, not commands: each command may wait for the person.'+NO_GIT},ollama:{helpers:'You may use use_helper to have a helper read a part of the project and report back. Use it when many files must be read, so that you keep room for the main work. Look up single files yourself, and check what a helper reports before you rely on it.',addons:'You may use the skills listed under use_skill, when the task needs them.'}};
export function abilityRules(able,edit,id='claude',own={}){
  const list=Object.keys(ABILITIES).filter(w=>on(able,w));return list.length?'On top of the rules above, this is allowed:\n'+list.map(w=>'- '+(own?.[w]||WORDS_OF[id]?.[w]||ABILITY_WORDS[w])).join('\n')+'\nSome steps wait for the person’s yes. If they say no, find another way or explain what is missing. Do not try the same step in another form.':'';
}

const READS=/^(?:git|"[^"]*[\\/]git\.exe")\s+(?:--no-pager\s+)?(?:status|diff|log|show|rev-parse|ls-files|blame|grep|describe)\b/i;
// Git also takes these cut short. They write a file or start a program. Quotes are left out first, since a shell drops them too.
const readsOnly=c=>READS.test(c)&&!c.replace(/["']/g,'').split(/\s+/).some(w=>GIT_ACTS.test(w)||/--(?:output|ext-diff|textconv)/i.test(w));
// Commands that reach outside the copy or are hard to undo. This list catches the usual ones. It is not a sandbox.
const RISKY=/(?:^|[\s;&|("'`\\/])(?:git|gh|hub|curl|wget|irm|iwr|invoke-(?:webrequest|restmethod|expression|command)|iex|ssh|scp|sftp|ftp|rm|rmdir|rd|del|erase|remove-item|ri|diskpart|reg|regedit|sc|schtasks|shutdown|taskkill|stop-process|kill|pkill|sudo|runas|start-process|setx|set-executionpolicy|takeown|icacls|chmod|chown|winget|choco|scoop|docker|wsl|mshta|rundll32|claude|codex|copilot|agy|grok|gemini)(?:\.exe|\.cmd)?(?=$|[\s;&|)"'`])|\b(?:npm|pnpm|yarn|bun|pip|pip3|cargo|dotnet|gem)\s+(?:i|install|add|ci|publish|login|adduser|update|upgrade|remove|uninstall|exec|dlx|tool)\b|\bnpx\b|-enc(?:odedcommand)?\b|(?:^|[\s"'=])(?:~|\.\.)(?=[\\/\s"']|$)|\$\{?(?:home|env:)|%\w+%/i;
// Words that are a program only at the start of a command, since "npm start" is ordinary.
const FIRST_WORD=/(?:^|[;&|(\n]\s*)(?:start|format)(?:\.com|\.exe)?\s/i;
const within=(file,cwd)=>{const r=path.relative(cwd,path.resolve(cwd,file));return r===''||!r.startsWith('..')&&!path.isAbsolute(r);};
// Git Bash writes C:\\x as /c/x.
const plain=p=>{const q=p.replace(/^(["'])(.*)\1$/,'$2');return path.sep==='\\'?q.replace(/^\/([a-z])(?=\/|$)/i,'$1:'):q;};
export function risky(command,cwd){
  let c=String(command||'').trim();if(!c)return true;
  // Merging the error output, and cutting a list short, change nothing.
  c=c.replace(/\s+(?:2>&1|2>\s*(?:\/dev\/null|\$null))(?=\s|$)/g,'').replace(/(?:\s*\|\s*(?:head|tail|more|out-string|select-object)(?:\s+-(?:first|last|n|skip)?\s*\d+)*)+$/i,'').replace(/^cd\s+("[^"]+"|[^\s;&|"]+)\s*(?:&&|;)\s*/i,(all,to)=>within(plain(to),cwd)?'':all);
  if(!/[;&|`$<>\n]/.test(c)&&readsOnly(c))return false;if(RISKY.test(c)||FIRST_WORD.test(c)||/\b(?:cd|chdir|pushd|set-location|sl)\s+(?:-\w+\s+|\/d\s+)*["']?(?:[a-z]:|[\\/])/i.test(c))return true;
  // Quoted paths first, since they can hold spaces.
  const quoted=[];const rest=c.replace(/(["'])((?:[a-z]:)?[\\/][^"']*)\1/gi,(all,q,p)=>{quoted.push(p);return ' ';});
  const far=[...quoted,...[...rest.matchAll(/(?:^|[\s"'=(>])((?:[a-z]:)?[\\/][^\s"'|;&)]*)/gi)].map(m=>m[1])].map(plain).filter(p=>p!=='/dev/null'&&!/^\/[a-z?]{1,3}$/i.test(p));return far.some(p=>/^[a-z]:/i.test(p)&&path.sep==='/'||!within(p,cwd));
}
// GitHub stays with this app, which posts only what you chose. Commands also run without your sign-in for it.
const GITHUB=/\bgit(?:\.exe)?["']?\s[^;&|\n]*\bpush\b|(?:^|[\s;&|("'`\\/])(?:gh|hub)(?:\.exe)?["']?\s/i,VIA='GitHub is not reachable from here. End your answer with what you want posted, if you were told how, and the app handles it.';
export function withoutGitHub(env,emptyDir){
  const out=Object.fromEntries(Object.entries(env).filter(([k])=>!/^(?:GH_|GITHUB_|GIT_ASKPASS$|SSH_ASKPASS$|SSH_AUTH_SOCK$|GIT_CONFIG_)/i.test(k)));
  return {...out,GH_CONFIG_DIR:emptyDir,GIT_TERMINAL_PROMPT:'0',GCM_INTERACTIVE:'never',GIT_SSH_COMMAND:'exit 1;',GIT_CONFIG_COUNT:'1',GIT_CONFIG_KEY_0:'credential.helper',GIT_CONFIG_VALUE_0:''};
}
const host=u=>{try{return new URL(u).hostname;}catch{return '';}};
const clip=(v,n)=>String(v??'').slice(0,n);
// A change to one file, by the person's own rules for files.
export function fileRule(own,file){const says=ruled(own,'file',file);return says==='never'?{no:RULED}:says==='ask'?{what:'change a file you want to be asked about',text:clip(file,1000),again:'Edit '+clip(file,1000)}:{yes:true};}
export const RULED='A rule of the person says no to this. Do not try it in another form.';
// Decides one step: yes, no, or a card for the person. "again" names what "for the rest of this task" would cover.
// "own" holds the person's own rules and stop points (guardrails.mjs). GitHub and Git's own files stay closed whatever they say.
// Claude Code saves long command output beside its conversation and reads it back from there. The folder is named after
// the agent's own copy, so this never covers another task or a conversation of the person's.
const ownOutput=(file,cwd,edit,home=os.homedir())=>{const p=path.relative(path.join(home,'.claude','projects',cwd.replace(/[^a-zA-Z0-9]/g,'-')),path.resolve(cwd,file)).split(path.sep);return edit&&p.length>2&&/^[\w-]{8,}$/.test(p[0])&&p[1]==='tool-results'&&!p.includes('..');};
export function weigh(name,input,{able,cwd,edit,roots=[],at=cwd,shell='',own=null}){
  const i=input&&typeof input==='object'?input:{},by=(w,ask)=>!on(able,w)?{no:'This is switched off for this agent.'}:able[w]==='auto'&&!ask.always?{yes:true}:ask;
  if(['Edit','Write','MultiEdit','NotebookEdit'].includes(name)){const f=i.file_path||i.notebook_path;return !edit?{no:'This task only reads.'}:typeof f==='string'&&within(f,cwd)&&!/(^|[\\/])\.git([\\/]|$)/i.test(path.relative(cwd,path.resolve(cwd,f)))?fileRule(own,pathIn(cwd,f)):{no:'Only files inside the current folder may be changed.'};}
  if(['Read','Glob','Grep','LS'].includes(name)){const f=i.file_path||i.path||'';if(!f||[cwd,...roots].some(r=>within(f,r))||name==='Read'&&ownOutput(f,cwd,edit))return {yes:true};const free=limit(own,'outside');return free==='never'?{no:'Files outside the project are switched off for this agent.'}:free==='auto'&&!holdsSecrets(path.resolve(cwd,f))?{yes:true}:{what:'read a file outside the project',text:clip(f,1000),again:null};}
  if(['Bash','PowerShell'].includes(name)&&GITHUB.test(clip(i.command,1e5)))return {no:VIA};
  if(['Bash','PowerShell'].includes(name)){
    const says=ruled(own,'command',clip(i.command,1e5));if(says==='never')return {no:RULED};if(says==='allow'&&on(able,'commands'))return {yes:true};
    const far=(risky(i.command,cwd)||i.dangerouslyDisableSandbox===true||clip(i.command,6001).length>6000)&&(shell==='cmd'||!harmless(i.command,cwd,at)),free=limit(own,'risky');
    if(far&&free==='never'&&on(able,'commands'))return {no:'Commands that reach outside, install or delete are switched off for this agent.'};
    return by('commands',{what:'run a command',text:clip(i.command,6000),note:clip(i.description,200),again:name+' '+clip(i.command,6000),always:says==='ask'||far&&(free!=='auto'||namesSecrets(clip(i.command,1e5)))});
  }
  if(name==='WebSearch')return by('web',{what:'search the web',text:clip(i.query,1000),again:'WebSearch'});
  if(name==='WebFetch'){const says=ruled(own,'site',i.url);if(says==='never')return {no:RULED};if(says==='allow'&&on(able,'web'))return {yes:true};if(says==='ask')return by('web',{what:'open a web page',text:clip(i.url,2000),again:'WebFetch '+host(i.url),always:true});}
  if(name==='WebFetch')return by('web',{what:'open a web page',text:clip(i.url,2000),again:'WebFetch '+host(i.url)});
  if(name==='Agent'||name==='Task')return by('helpers',{what:'start a subagent',text:clip(i.description||i.prompt,1000),again:'Agent'});
  if(name==='Skill')return by('addons',{what:'use a skill',text:clip(i.skill||i.command,200),again:'Skill '+clip(i.skill||i.command,200)});
  // Something from an add-on that the agent's program does not name further. It may be anything, so it is always shown.
  if(name==='AddOn'){const title=clip(i.title,200);return /github/i.test(title+' '+clip(JSON.stringify(i.input),6000))&&!/^\W*(?:get|list|search|read)/i.test(title)?{no:VIA}:by('addons',{what:'use an add-on: '+title,text:clip(JSON.stringify(i.input??{},null,1),6000),again:null,always:limit(own,'connectors')!=='auto'});}
  // A connector can act on accounts, so each kind of step is asked at least once in a task, unless the person chose otherwise.
  if(name.startsWith('mcp__')){const [,server,...tool]=name.split('__');if(/github/i.test(server)&&!/^(?:get|list|search|read)(?:_|$)/i.test(tool.join('__')))return {no:VIA};return by('addons',{what:'use the connector '+clip(server,80).replace(/_/g,' ')+': '+clip(tool.join('__'),80).replace(/_/g,' '),text:clip(JSON.stringify(i,null,1),6000),again:name,always:limit(own,'connectors')!=='auto'});}
  return {no:'This step is not available here.'};
}
