// Stands in for Claude Code. It does what the words of the prompt ask for: COMMAND asks for a step, QUESTION asks the person, EDIT writes a file, BREAK stops with an error.
export const claude=node=>`#!${node}
const fs=require('fs'),out=o=>console.log(JSON.stringify(o)),a=process.argv.slice(2),again=a.includes('--resume');
if(a[0]==='auth'){out({loggedIn:true,authMethod:'claude.ai',apiProvider:'firstParty',subscriptionType:'max'});process.exit();}
if(a[0]==='--version'){console.log('2.1.358');process.exit();}
const live=a[a.indexOf('--input-format')+1]==='stream-json';let started=false;
const end=result=>{out({type:'result',subtype:'success',is_error:false,session_id:'0a1b2c3d-1111-4222-8333-444455556666',result});process.exit();};
function work(p){
  const said=again?(p.match(/Answer: ([^]*?)\\n\\n/)||[,p])[1]:p;
  if(/BREAK/.test(said))process.exit(5);
  if(/HOLD/.test(said))return setInterval(()=>{},1000);
  if(/COMMAND/.test(said))return out({type:'control_request',request_id:'r1',request:{subtype:'can_use_tool',tool_name:'Bash',input:{command:'npm test'}}});
  if(/EDIT/.test(said))fs.writeFileSync('oven.gd','# '+said.split('\\n').findLast(l=>l.includes('EDIT'))+'\\n');
  if(/QUESTION/.test(said))return end('Both work.\\n\`\`\`ask\\n{"question":"Red or blue?","options":[{"label":"Red","detail":"Warm"},{"label":"Blue"}]}\\n\`\`\`');
  end(again?'Heard: '+said:'First answer.');
}
if(live)require('readline').createInterface({input:process.stdin}).on('line',l=>{const m=JSON.parse(l);if(m.type==='user'&&!started){started=true;work(m.message.content.map(c=>c.text||'').join(''));}else if(m.type==='control_response')end('Command: '+m.response.response.behavior);}).on('close',()=>process.exit());
else{let p='';process.stdin.on('data',x=>p+=x).on('end',()=>work(p));}`;
