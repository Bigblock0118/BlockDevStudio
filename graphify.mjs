// Graphify keeps a map of a repository's code online: what is where, what calls what, and which tests cover it.
// Each agent connects to it through its own program and signs in there. This only says who is connected.
// The answers can hold addresses and keys: they are read in memory, and only one word per agent is kept.
export const GRAPHIFY='https://api.graphify.com/mcp';
export const graphifySteps=Object.freeze({
  claude:{add:['mcp','add','--transport','http','--scope','user','graphify',GRAPHIFY],login:['mcp','login','graphify']},
  codex:{add:['mcp','add','graphify','--url',GRAPHIFY],login:['mcp','login','graphify']},
  copilot:{add:['mcp','add','--transport','http','graphify',GRAPHIFY],login:[]},
  gemini:{add:['mcp','add','--type','http','graphify',GRAPHIFY],login:[]}
});
const parsed=t=>{try{return JSON.parse(t);}catch{return null;}};
// ready: works. signin: added, waiting for the sign-in. added: the program does not say if it is signed in.
export function graphifyState(id,out){
  if(id==='claude'){const l=String(out).split('\n').filter(l=>/graphify/i.test(l));return !l.length?'none':l.some(l=>/connected/i.test(l)&&!/not connected|fail|needs/i.test(l))?'ready':'signin';}
  if(id==='codex'){const s=(Array.isArray(parsed(out))?parsed(out):[]).find(s=>/graphify/i.test(s?.name||''));return !s||s.enabled===false?'none':s.auth_status==='not_logged_in'?'signin':s.auth_status==='o_auth'?'ready':'added';}
  if(id==='copilot')return Object.entries(parsed(out)?.mcpServers||{}).some(([n,s])=>/graphify/i.test(n)&&s?.enabled!==false)?'added':'none';
  return /graphify/i.test(String(out))?'added':'none';
}
export async function graphifyStates(launch,run){
  return Promise.all(Object.keys(graphifySteps).map(async id=>{const go=launch(id);if(!go)return {id,state:'missing'};
    const r=await run(go.command,[...go.prefix,'mcp','list',...(['codex','copilot'].includes(id)?['--json']:[])]);return {id,state:graphifyState(id,r.out)};}));
}
