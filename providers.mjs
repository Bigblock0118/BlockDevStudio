import { accessSync, constants, statSync } from 'node:fs';
import path from 'node:path';

export const OLLAMA = 'http://127.0.0.1:11434';
export const providers = [
  { id:'codex', name:'Codex', command:'codex', mode:'Repository review', description:'Read-only CLI audit using your existing configuration.', runnable:true },
  { id:'claude', name:'Claude Code', command:'claude', mode:'Connection planned', description:'Team account; routing and permissions must be verified first.', runnable:false },
  { id:'gemini', name:'Antigravity', command:'agy', mode:'Connection planned', description:'Gemini Carbon via authenticated Antigravity CLI.', runnable:false },
  { id:'cursor', name:'Cursor Agent', command:'cursor-agent', mode:'Connection planned', description:'Cursor subscription and available models.', runnable:false },
  { id:'grok', name:'Grok Build', command:'grok', mode:'Connection planned', description:'CLI detection only; mobile session sync is not implemented.', runnable:false },
  { id:'ollama', name:'Ollama', mode:'Local chat', description:'Prompt-only chat with locally listed models; no repository tools.', runnable:true }
];
export function findCommand(names, env=process.env, win=process.platform==='win32') {
  const suffixes=win?['.exe','.com','.cmd','.bat']:[''];
  for(const name of names) for(const dir of (env.PATH||env.Path||'').split(path.delimiter)) {
    if(!dir) continue;
    for(const suffix of suffixes) {
      const candidate=path.resolve(dir.replace(/^"|"$/g,''),name+suffix);
      try { if(statSync(candidate).isFile()){accessSync(candidate,constants.X_OK);return candidate;} } catch {}
    }
  }
  return null;
}
export function nativeExecutable(file) {
  return !!file && !/\.(cmd|bat|ps1)$/i.test(file);
}
export async function getModels() {
  const res=await fetch(OLLAMA+'/api/tags',{signal:AbortSignal.timeout(1800),redirect:'error'});
  if(!res.ok) throw Error('Ollama returned '+res.status);
  const data=await res.json();
  return (data.models||[]).filter(m=>typeof m.name==='string'&&!/cloud|remote/i.test(m.name)&&!m.remote_host&&!m.remote_model).map(m=>({name:m.name,size:m.size}));
}
// The generic "agent" executable can belong to Grok Build or another application.
// Do not classify an ambiguous binary as Cursor.
export function findProviderExecutable(provider, env=process.env, win=process.platform==='win32') {
  return provider.command ? findCommand([provider.command,...(provider.aliases||[])],env,win) : null;
}
export async function detect() {
  let models=[], online=false;
  try {models=await getModels();online=true;} catch {}
  return providers.map(p=>{
    const executable=findProviderExecutable(p);
    const detected=p.id==='ollama'?online:!!executable;
    const ready=p.id==='ollama'?online&&models.length>0:p.runnable&&nativeExecutable(executable);
    return {...p,detected,ready,models:p.id==='ollama'?models:undefined,status:ready?'Ready':detected?(p.runnable?'Needs setup':'Detected'):'Not detected',wrapper:!!executable&&!nativeExecutable(executable)};
  });
}
