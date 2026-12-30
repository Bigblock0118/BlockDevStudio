import { accessSync, constants, statSync, readFileSync } from 'node:fs';
import path from 'node:path';

export const OLLAMA = 'http://127.0.0.1:11434';
export const providers = [
  { id:'claude', name:'Claude Code', command:'claude', mode:'Plan-mode review adapter', description:'Use your personal subscription or a future Team account; respect managed policies.', runnable:true,
    setup:{install:'winget install Anthropic.ClaudeCode',verify:'claude --version',signIn:'Run claude and use your existing account sign-in. Confirm the account and provider before running tasks.',docs:'https://code.claude.com/docs/en/setup'} },
  { id:'codex', name:'Codex', command:'codex', mode:'Reads, or changes files in its own copy', description:'Uses your existing configuration. Its sandbox stays on.', runnable:true,
    setup:{install:'Install with npm.cmd install -g @openai/codex or the official Windows release.',verify:'codex --version',signIn:'For npm on Windows use codex.cmd instead. Run codex login if needed and choose ChatGPT sign-in. Check the configured provider before use.',docs:'https://github.com/openai/codex/releases'} },
  { id:'gemini', name:'Gemini · Antigravity', command:'agy', mode:'Reads, or changes files in its own copy', description:'Use your existing Antigravity account; available models depend on your plan.', runnable:true,
    setup:{install:'Install the Windows CLI using the official Antigravity CLI setup guide.',verify:'agy --version',signIn:'Run agy and follow its sign-in prompts. Confirm model availability before enabling a dashboard profile.',docs:'https://antigravity.google/docs/getting-started/?app=antigravity&tab=cli'} },
  { id:'copilot', name:'GitHub Copilot', command:'copilot', mode:'Reads, or changes files in its own copy', description:'Use an eligible Copilot account, subject to organization CLI policy.', runnable:true,
    setup:{install:'winget install GitHub.Copilot',verify:'copilot --version',signIn:'Run copilot and enter /login if required. Use your existing GitHub account.',docs:'https://docs.github.com/en/copilot/get-started/cli-quickstart'} },
  { id:'ollama', name:'Ollama', mode:'Runs on this PC', description:'Models with tools read projects and change files, as far as you allow.', runnable:true },
  { id:'grok', name:'Grok Build · Cursor', command:'grok', mode:'Reads, or changes files in its own copy', description:'Cursor’s command line agent is now part of Grok Build. Uses your Grok or Cursor plan.', runnable:true,
    setup:{install:'Use the official Windows installer from the Grok Build guide.',verify:'grok --version',signIn:'Run grok login and use your Grok or Cursor account.',docs:'https://docs.grok.com/build/overview'} },
  ...[
    ['goose','Goose','https://goose-docs.ai/docs/getting-started/installation'],['opencode','OpenCode','https://opencode.ai/docs/'],['qwen','Qwen Code','https://qwenlm.github.io/qwen-code-docs/en/users/quickstart/'],['aider','Aider','https://aider.chat/docs/install.html']
  ].map(([id,name,docs])=>({id,name,command:id,local:true,mode:'Reads, or changes files in its own copy',description:'A free, open agent. Here it only uses models in Ollama on this PC.',runnable:true,setup:{docs}}))
];
export function findCommand(names, env=process.env, win=process.platform==='win32') {
  const suffixes=win?['.exe','.com','.cmd','.bat']:[''];
  for(const name of names) for(const dir of [...(env.PATH||env.Path||'').split(path.delimiter),...(win&&env.LOCALAPPDATA?[path.join(env.LOCALAPPDATA,'Microsoft','WinGet','Links')]:[])]) {
    if(!dir) continue;
    for(const suffix of suffixes) {
      const candidate=path.resolve(dir.replace(/^"|"$/g,''),name+suffix);
      if(executableFile(candidate))return candidate;
    }
  }
  return null;
}
function executableFile(file) {
  try {if(statSync(file).isFile()){accessSync(file,constants.X_OK);return true;}}catch{}
  return false;
}
export function nativeExecutable(file) {
  return !!file && !/\.(cmd|bat|ps1)$/i.test(file);
}
// The app's own entries, made for the agents in locals.mjs. They are the same models with a longer memory.
const OWN='blockdevstudio-';
export const ownModel=name=>OWN+name.replaceAll('/','-');
// Without a url this asks Ollama on this PC. machines.mjs gives the url of another computer.
export async function getModels({url=OLLAMA,fetch:get=fetch,timeout=1800}={}) {
  const res=await get(url+'/api/tags',{signal:AbortSignal.timeout(timeout),redirect:'error'});
  if(!res.ok) throw Error('Ollama returned '+res.status);
  const data=await res.json();
  return (data.models||[]).filter(m=>typeof m.name==='string'&&!m.name.startsWith(OWN)&&!/cloud|remote/i.test(m.name)&&!m.remote_host&&!m.remote_model).map(m=>({name:m.name,size:m.size}));
}
// Grok Build is found only by its own name. The generic "agent" executable can belong to another application.
export function findProviderExecutable(provider, env=process.env, win=process.platform==='win32') {
  if(!provider.command)return null;
  if(win){
    const known={
      claude:[env.USERPROFILE,'.local','bin','claude.exe'],
      gemini:[env.LOCALAPPDATA,'agy','bin','agy.exe'],
      copilot:[env.LOCALAPPDATA,'GitHubCopilotCLI','copilot.exe'],
      codex:[env.LOCALAPPDATA,'Programs','OpenAI','Codex','bin','codex.exe'],
      grok:[env.USERPROFILE,'.grok','bin','grok.exe']
    }[provider.id];
    // Prefer these fixed, per-user installation locations over shims on PATH.
    if(known?.[0]&&path.isAbsolute(known[0])){
      const candidate=path.join(...known);
      if(executableFile(candidate))return candidate;
    }
  }
  const found=findCommand([provider.command,...(provider.aliases||[])],env,win);
  if(found)return found;
  if(win&&provider.id==='codex'&&env.APPDATA&&path.isAbsolute(env.APPDATA)){
    const candidate=path.join(env.APPDATA,'npm','codex.cmd');
    if(executableFile(candidate))return candidate;
  }
  return null;
}
// Resolve only the known official npm entrypoint next to the Codex npm shim.
// Never execute the shim itself, a shell command, or a user-supplied JS file.
export function resolveCodexLaunch(env=process.env, win=process.platform==='win32') {
  const file=findProviderExecutable(providers.find(p=>p.id==='codex'),env,win);
  if(nativeExecutable(file))return {command:file,prefix:[],kind:'native'};
  if(!win||!file||path.basename(file).toLowerCase()!=='codex.cmd')return null;
  const pkg=path.join(path.dirname(file),'node_modules','@openai','codex');
  const entry=path.join(pkg,'bin','codex.js');
  try {
    const manifest=JSON.parse(readFileSync(path.join(pkg,'package.json'),'utf8'));
    if(manifest.name!=='@openai/codex'||!['bin/codex.js','./bin/codex.js'].includes(manifest.bin?.codex)||!statSync(entry).isFile())return null;
    // Inside the desktop app this program is not Node, so use the installed one.
    const node=process.versions.electron?findCommand(['node'],env,win):process.execPath;
    return nativeExecutable(node)?{command:node,prefix:[entry],kind:'npm'}:null;
  } catch {return null;}
}
export async function detect() {
  let models=[], online=false;
  try {models=await getModels();online=true;} catch {}
  return providers.map(p=>{
    const executable=findProviderExecutable(p);
    const detected=p.id==='ollama'?online:!!executable;
    const ready=p.id==='ollama'&&online&&models.length>0;
    const launch=p.id==='codex'?resolveCodexLaunch():null;
    const wrapper=!!executable&&!nativeExecutable(executable)&&!launch;
    const status=ready?'Ready':!detected?'Not detected':p.id==='ollama'?'No models':wrapper?'Wrapper only':'CLI found';
    // CLI discovery does not establish account identity, authentication or billing.
    return {...p,detected,ready,models:p.id==='ollama'?models:undefined,status,wrapper,launcher:launch?.kind,authentication:p.id==='ollama'?'not required':'unverified'};
  });
}
