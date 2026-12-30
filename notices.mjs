// What the desktop app tells you while you are elsewhere. Each kind can be switched off in Settings.
export const NOTICES=Object.freeze(['needs','failed','finished','chats']);
export const noticesOn=saved=>Object.fromEntries(NOTICES.map(k=>[k,saved?.[k]!==false]));
// "seen" lists the pages that already show it, so nothing pops up while you look at one of them.
export function taskNotice(task,who,posts=0){
  const say=(kind,title,question,to='/#',seen=['/','/live','/chats'])=>({kind,title,question,to:to+task.id,seen}),needs=(title,question,to)=>say('needs',title,question,to,['/live','/chats']);
  if(task.colleague||task.status==='waiting'&&task.ask?.helper)return null; // Agents asking each other.
  if(task.status==='waiting')return needs(who+' needs your answer',task.ask?.question||task.title,'/live#');
  if(task.status==='review')return needs(who+(task.pull?' repaired a pull request. Look before it is sent':' has a change for you to look at'),task.title);
  if(task.status==='completed'&&posts)return needs(who+(task.pull?.do==='look'?' says a pull request is good to merge':' wants to post on GitHub'),task.title);
  if(task.status==='completed')return say('finished',who+(task.checkOf?' checked a change':' finished a task'),task.title);
  if(task.status==='failed')return say('failed',who+' could not finish a task',task.title);
  return null; // You stopped it yourself.
}
export function stepNotice(task,who,step){return {kind:'needs',title:who+' wants to '+step.what,question:(step.text||task.title).slice(0,200),to:'/#'+task.id,seen:['/live','/chats']};}
export function flowNotice(task,who){return {kind:'needs',title:who+(task.flow.state==='done'?'’s change is checked and ready':'’s change needs you'),question:(task.title+(task.flow.why?': '+task.flow.why:'')).slice(0,240),to:'/#'+task.id,seen:['/live','/chats']};}
export function chatNotice(chat,who){
  const last=chat.messages.at(-1),name={secretary:'Your secretary',janitor:'The janitor',supervisor:'Your supervisor'}[chat.role]||who,steps=last?.cards?.filter(c=>c.status==='open').length||0;
  const seen=['/chats',...(['secretary','janitor'].includes(chat.role)?['/live']:chat.role==='designer'?['/settings']:chat.role==='supervisor'?['/team']:[])],more={kind:'chats',to:chat.role==='supervisor'?'/team':'/chats#'+chat.id,seen};
  if(chat.status==='failed')return {...more,title:name+' could not answer',question:chat.error||chat.title};
  if(chat.status!=='idle'||last?.from!=='agent')return null;
  return {...more,title:name+(steps?' suggests '+(steps===1?'a step':steps+' steps'):' answered you'),question:last.text.replace(/\s+/g,' ').slice(0,200)};
}
