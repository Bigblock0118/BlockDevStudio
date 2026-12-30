// A conversation with an agent's program over its input and output: one JSON message a line, each side may ask the other.
// Both sides number their questions from the start, so only a message without a method is an answer to ours.
export function talk(child,{tell=()=>{},asked=()=>{throw Error('Not supported');},name='The agent',max=16*1024*1024}={}){
  const open=new Map();let count=0,buffer='',over=null;
  const send=o=>{if(!child.stdin.writableEnded&&!child.stdin.destroyed)child.stdin.write(JSON.stringify({jsonrpc:'2.0',...o})+'\n');};
  const end=e=>{over||=e;for(const q of open.values())q.reject(over);open.clear();};
  const answer=async m=>{try{send({id:m.id,result:await asked(m.method,m.params||{})});}catch{send({id:m.id,error:{code:-32601,message:'Not supported'}});}};
  const line=l=>{
    let m;try{m=JSON.parse(l);}catch{return;}if(!m||typeof m!=='object')return;
    if(typeof m.method==='string')return m.id===undefined||m.id===null?tell(m.method,m.params||{}):void answer(m);
    const q=open.get(m.id);if(!q)return;open.delete(m.id);if(m.error)q.reject(Object.assign(Error(String(m.error.message||'')),{code:m.error.code}));else q.resolve(m.result||{});
  };
  child.stdin.on('error',()=>{});child.stdout.setEncoding('utf8');
  child.stdout.on('data',s=>{
    if(over)return;buffer+=s;let i;while((i=buffer.indexOf('\n'))>=0){const l=buffer.slice(0,i);buffer=buffer.slice(i+1);if(l.trim())line(l);}
    if(buffer.length>max)end(Error(name+' sent more in one piece than the app can read.'));
  });
  child.once('error',()=>end(Error(name+' could not start.')));child.once('close',()=>end(Error(name+' stopped before it was done.')));
  return {ask:(method,params)=>new Promise((resolve,reject)=>{if(over)return reject(over);const id=++count;open.set(id,{resolve,reject});send({id,method,params});}),say:(method,params)=>send({method,...(params?{params}:{})}),end};
}
// Lets a program that was told to finish do so, and stops it if it does not.
export async function leave(child,stop,wait=4000){
  if(child.exitCode!==null||child.signalCode!==null)return;
  const gone=new Promise(r=>child.once('close',r));if(!child.stdin.destroyed)child.stdin.end();
  let t;const slow=new Promise(r=>{t=setTimeout(()=>r(true),wait);});if(await Promise.race([gone.then(()=>false),slow]))stop(child);clearTimeout(t);
}
// One step can touch several things. A single no refuses it, and each open question goes to the person.
export async function decide(verdicts,approve){
  if(!verdicts.length)return {ok:false,why:'This step could not be read.'};const no=verdicts.find(v=>v.no);if(no)return {ok:false,why:no.no};
  for(const v of verdicts)if(!v.yes){const a=await approve(v);if(!a.ok)return {ok:false,person:true,why:'',note:a.note||''};}
  return {ok:true};
}
