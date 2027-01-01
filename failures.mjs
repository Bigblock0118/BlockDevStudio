// Says in plain words why an agent stopped, and keeps account details and keys out of saved logs.
import os from 'node:os';
const CREDENTIALS=[
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,'[key hidden]'],
  [/\beyJ[\w-]{8,}\.[\w-]{8,}(?:\.[\w-]*)?/g,'[key hidden]'],
  [/\b(?:sk|pk|rk|xox[a-z]|gh[opusr]|github_pat|glpat|AIza|ya29|msy)[-_.]?[\w.-]{16,}/g,'[key hidden]'],
  [/\b(bearer|basic)\s+[\w.~+/=-]{12,}/gi,'$1 [key hidden]'],
  [/((?:api[-_ ]?key|access[-_ ]?token|refresh[-_ ]?token|token|secret|password|authorization)["']?\s*[:=]\s*["']?)(?!\[key hidden\]|bearer\b|basic\b)[^\s"',;&]{8,}/gi,'$1[key hidden]'],
  [/(https?:\/\/)[^\s/@:]+:[^\s/@]+@/gi,'$1[hidden]@'],
];
export function maskCredentials(text){
  return CREDENTIALS.reduce((s,[pattern,replacement])=>s.replace(pattern,replacement.replace(/\[(?:key )?hidden\]/,'...')),text);
}
const HIDE=[...CREDENTIALS,
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}/gi,'[address hidden]']
];
// The home folder is named after the person, so it is written as ~.
const homes=dir=>[dir,dir.replaceAll('\\','/'),dir.replaceAll('\\','\\\\')].filter(d=>d.length>3).map(d=>d.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|');
export function hide(text,home=os.homedir()){
  const t=HIDE.reduce((t,[find,put])=>t.replace(find,put),String(text)),spots=homes(home);
  return spots?t.replace(new RegExp('(?:'+spots+')(?![\\w.-])',/^[a-z]:/i.test(home)?'gi':'g'),'~'):t;
}
const WHY=[
  [/usage limit|rate.?limit|quota|too many requests|\b429\b|out of (?:credits|usage)|limit (?:reached|exceeded)|insufficient (?:credits|balance)|exhausted/i,name=>'Your '+name+' plan has nothing left right now, or it is asking you to slow down. Try again later.'],
  [/not logged in|log ?in\b|sign ?in\b|unauthori[sz]ed|\b401\b|authenticat|invalid api key|credential|expired/i,name=>name+' needs you to sign in again. Open Settings, then Agents.'],
  [/model.{0,60}(?:not (?:found|available|supported|exist)|does not exist|unavailable)|unknown model|requires a newer version|please (?:update|upgrade)/i,name=>name+' could not use its model. Update '+name+', or choose another model in it.'],
  [/unknown (?:option|argument|flag)|unexpected argument|unrecognized (?:option|argument)/i,name=>name+' did not accept one of the settings this app uses. Its version may be too old or too new.'],
  [/\b403\b|forbidden|not allowed by|policy/i,name=>'A rule on your '+name+' account blocked this.'],
  [/overloaded|\b5(?:00|02|03|29)\b|service unavailable|internal server error/i,name=>name+'’s service is busy or down. Try again in a few minutes.'],
  [/ENOTFOUND|ECONN|ETIMEDOUT|network|timed? ?out|could not resolve|connection|offline|dns/i,name=>name+' could not reach the internet, or the connection dropped.']
];
// The sentence an agent stops with when its plan has nothing left. A task that ends with it is paused, not failed.
export const outOfPlan=text=>/plan has nothing left right now/.test(String(text||''));
// Only the reason leaves here, never the text it was read from.
export function reason(name,text){const hit=WHY.find(([find])=>find.test(String(text||'')));return hit?hit[1](name):'';}
