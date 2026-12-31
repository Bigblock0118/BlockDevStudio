// Lets an agent stop and ask the person one question. The question is a small
// block at the end of its reply, so it works the same for every provider.
// When to ask is the person's to change. How to ask is not, because the app reads the block.
export const ASK_WHEN='If you cannot finish well without a decision or a fact that only the person can give, ask one question instead of guessing.';
export const ASK_HOW='To ask, end your reply with one block like this and write nothing after it:\n```ask\n{"question":"Keep old save files?","options":[{"label":"Keep them","detail":"Old saves load, with slower startup."},{"label":"Drop them","detail":"Players start over."}]}\n```\nGive two to four short options, or an empty list for an open question. Do not ask for anything you can find yourself. Never ask for passwords, keys or other secrets.';
export const askRules=(when=ASK_WHEN)=>when+' '+ASK_HOW,ASK_RULES=askRules();
const line=(v,max)=>typeof v==='string'?v.replace(/\s+/g,' ').trim().slice(0,max):'';
export function parseAsk(reply){
  const m=String(reply||'').match(/(?:^|\n)```ask[ \t]*\r?\n((?:(?!```)[\s\S])*)```\s*$/);if(!m)return null;
  let v;try{v=JSON.parse(m[1]);}catch{return null;}
  const question=line(v?.question,1000);if(!question)return null;
  const options=(Array.isArray(v.options)?v.options:[]).map(o=>typeof o==='string'?{label:line(o,120),detail:''}:{label:line(o?.label,120),detail:line(o?.detail,300)}).filter(o=>o.label).slice(0,4);
  const to=line(v.to,60);return {question,options,...(to?{to}:{}),context:reply.slice(0,m.index).trim().slice(-6000)};
}
// OpenCode and Goose name their conversations in their own way.
export const isSession=id=>typeof id==='string'&&/^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|ses_[0-9a-z]{10,40}|\d{8}_\d{1,6})$/i.test(id);
export function replyPrompt(question,answer,when){return 'The person answered your question.\nQuestion: '+question+'\nAnswer: '+answer+'\n\nContinue the task with this answer. All earlier rules still apply.\n\n'+askRules(when);}
