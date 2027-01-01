// Stand-ins for Claude Code and Codex that answer a brainstorm. They keep what they were asked in a file.
const reply=who=>`const log=x=>require('fs').appendFileSync(LOG,JSON.stringify(x)+'\\n'),answer=p=>p.includes('Suggest an independent')?'${who} says: salvage **old ships**.':p.includes('Critique all')?'${who} would combine the two.':p.includes('in light of the comment')?'${who} agrees with the comment.':'Suggested name: Long Haul\\n\\n## Pitch\\nTake wrecks apart, then build machines that do it for you.\\n\\n## First milestone\\nOne wreck and one machine.\\n\\n## First jobs\\n- Make one wreck\\n- Pull out a fuse\\n\\n## Where the agents disagreed\\nHow many planets to start with.';`;
export const claude=(node,log)=>`#!${node}
const LOG=${JSON.stringify(log)};${reply('Claude')}
const a=process.argv.slice(2),out=o=>console.log(JSON.stringify(o));
if(a[0]==='auth'){out({loggedIn:true,authMethod:'claude.ai',apiProvider:'firstParty',subscriptionType:'max'});process.exit();}
if(a[0]==='--version'){console.log('2.1.358');process.exit();}
const go=p=>{log({args:a,prompt:p});setTimeout(()=>out({type:'result',subtype:'success',is_error:false,session_id:'0a1b2c3d-1111-4222-8333-444455556666',result:answer(p)}),Number(process.env.SLOW)||0);};
if(a[a.indexOf('--input-format')+1]==='stream-json'){let on=false;require('readline').createInterface({input:process.stdin}).on('line',l=>{const m=JSON.parse(l);if(m.type!=='user'||on)return;on=true;go(m.message.content.map(c=>c.text||'').join(''));}).on('close',()=>process.exit());}
else{let p='';process.stdin.on('data',d=>p+=d).on('end',()=>go(p));}`;
export const codex=(node,log)=>`#!${node}
const LOG=${JSON.stringify(log)};${reply('Codex')}
const out=o=>console.log(JSON.stringify(o)),id='0a1b2c3d-1111-4222-8333-444455556667';
if(!process.argv.includes('app-server')){console.log('[]');process.exit();}
let b='';process.stdin.on('end',()=>process.exit()).on('data',d=>{b+=d;let i;while((i=b.indexOf('\\n'))>=0){const m=JSON.parse(b.slice(0,i));b=b.slice(i+1);
  if(m.method==='initialize')out({id:m.id,result:{}});
  else if(m.method==='account/read')out({id:m.id,result:{account:{type:'chatgpt',planType:'plus'}}});
  else if(m.method==='account/rateLimits/read')out({id:m.id,result:{rateLimits:{primary:{usedPercent:10,windowDurationMins:300,resetsAt:null}}}});
  else if(m.method==='thread/start')out({id:m.id,result:{thread:{id}}});
  else if(m.method==='turn/start'){const p=m.params.input.find(x=>x.type==='text').text;log({args:process.argv.slice(2),turn:m.params,prompt:p});out({id:m.id,result:{turn:{id:'t'}}});
    setTimeout(()=>{out({method:'item/completed',params:{threadId:id,item:{type:'agentMessage',id:'m',text:answer(p)}}});out({method:'turn/completed',params:{threadId:id,turn:{status:'completed'}}});},Number(process.env.SLOW)||0);}
  else if(m.id)out({id:m.id,result:{}});}});`;
