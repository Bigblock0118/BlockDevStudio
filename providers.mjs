import { accessSync, constants, statSync } from 'node:fs';
import path from 'node:path';

export const OLLAMA = 'http://127.0.0.1:11434';
export const providers = [
  { id:'claude', name:'Claude Code', command:'claude', mode:'Adapter pending', description:'Keep your existing Claude Team account and its managed policies.', runnable:false,
    setup:{install:'winget install Anthropic.ClaudeCode',verify:'claude --version',signIn:'Run claude and use your existing team sign-in. Confirm the account and provider before running tasks.',docs:'https://code.claude.com/docs/en/setup'} },
  { id:'codex', name:'Codex', command:'codex', mode:'Repository review adapter', description:'Read-only CLI audit using your existing configuration.', runnable:true,
    setup:{install:'Use the official Windows release (native codex.exe on PATH).',verify:'codex --version',signIn:'Run codex login if needed and choose ChatGPT sign-in. Check the configured provider before use.',docs:'https://github.com/openai/codex/releases'} },
  { id:'gemini', name:'Gemini · Antigravity', command:'agy', mode:'Adapter pending', description:'Use your existing Antigravity account; available models depend on your plan.', runnable:false,
    setup:{install:'Install the Windows CLI using the official Antigravity CLI setup guide.',verify:'agy --version',signIn:'Run agy and follow its sign-in prompts. Confirm model availability before enabling a dashboard profile.',docs:'https://antigravity.google/docs/getting-started/?app=antigravity&tab=cli'} },
  { id:'copilot', name:'GitHub Copilot', command:'copilot', mode:'Adapter pending', description:'Use an eligible Copilot account, subject to organization CLI policy.', runnable:false,
    setup:{install:'winget install GitHub.Copilot',verify:'copilot --version',signIn:'Run copilot and enter /login if required. Use your existing GitHub account.',docs:'https://docs.github.com/en/copilot/get-started/cli-quickstart'} },
  { id:'ollama', name:'Ollama', mode:'Local chat', description:'Prompt-only chat with locally listed models; no repository tools.', runnable:true },
  { id:'cursor', name:'Cursor Agent', command:'cursor-agent', mode:'Adapter pending', description:'Cursor subscription and available models.', runnable:false },
  { id:'grok', name:'Grok Build', command:'grok', mode:'Adapter pending', description:'CLI detection only; mobile session sync is not implemented.', runnable:false }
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
    const ready=p.id==='ollama'&&online&&models.length>0;
    const wrapper=!!executable&&!nativeExecutable(executable);
    const status=ready?'Ready':!detected?'Not detected':p.id==='ollama'?'No models':wrapper?'Wrapper only':'CLI found';
    // CLI discovery does not establish account identity, authentication or billing.
    return {...p,detected,ready,models:p.id==='ollama'?models:undefined,status,wrapper,authentication:p.id==='ollama'?'not required':'unverified'};
  });
}
