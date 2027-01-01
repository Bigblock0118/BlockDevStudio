// An agent that is out of usage: its tasks are paused, not failed, and go on once it works again.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {mkdir,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {createRest} from '../rest.mjs';
import {outOfPlan,reason} from '../failures.mjs';

const MIN=60e3;
test('the sentence for a used-up plan is told apart from every other error',()=>{
  for(const t of ['Claude usage limit reached','429 Too Many Requests'])assert.ok(outOfPlan(reason('Claude',t)));
  for(const t of ['Please log in','ECONNRESET','Overloaded',''])assert.ok(!outOfPlan(reason('Claude',t)));
});
test('a break gets longer, ends early when the plan resets, and lets one task try for all',()=>{
  const state={},on=new Set();let now=1e12,until=null;const r=createRest({getState:()=>state,nameFor:()=>'Claude',until:()=>until,busy:id=>on.has(id),now:()=>now});
  assert.ok(r.open('claude'));assert.equal(r.text('claude'),'');
  assert.equal(r.hit('claude',now-5),true);assert.equal(r.left('claude'),15*MIN);assert.ok(!r.open('claude'));
  assert.equal(r.hit('claude',now-3),false);assert.equal(r.left('claude'),15*MIN,'two that ran together count once');
  for(const want of [30,60,60]){now+=r.left('claude')+1;r.hit('claude',now);assert.equal(r.left('claude'),want*MIN);}
  now+=61*MIN;until=now+2*MIN;r.hit('claude',now);assert.equal(r.left('claude'),3*MIN);until=now+99*60*MIN;now+=4*MIN;
  // One tries, the others wait for it. Five minutes of work mean it is back.
  assert.ok(r.open('claude'));r.trying('claude','t');on.add('t');assert.ok(!r.open('claude'));assert.match(r.text('claude'),/trying it again now/);
  now+=5*MIN;assert.ok(r.open('claude'));assert.equal(state.rests.claude,undefined);
  r.hit('claude',now);now+=15*MIN;r.trying('claude','u');r.missed('claude');assert.ok(r.open('claude'),'a try that never started costs no time');
  assert.equal(r.clear('claude'),true);assert.equal(r.clear('claude'),false);
});

// Out of usage for as long as the file "out" is there. It writes before it stops, like an agent that is cut off halfway.
const claude=(node,dir)=>`#!${node}
const fs=require('fs'),out=o=>console.log(JSON.stringify(o)),a=process.argv.slice(2);
if(a[0]==='auth'){out({loggedIn:true,authMethod:'claude.ai',apiProvider:'firstParty',subscriptionType:'max'});process.exit();}
if(a[0]==='--version'){console.log('2.1.358');process.exit();}
const end=(result,bad)=>{out({type:'result',subtype:'success',is_error:!!bad,session_id:'0a1b2c3d-1111-4222-8333-444455556666',result});process.exit(bad?1:0);};
let going=false;const work=p=>{if(going)return;going=true;fs.appendFileSync(${JSON.stringify(dir)}+'/asked',JSON.stringify(p)+'\\n');const no=fs.existsSync(${JSON.stringify(dir)}+'/out');
  if(/EDIT/.test(p))fs.appendFileSync('half.gd',no?'# half\\n':'# whole\\n');
  if(fs.existsSync(${JSON.stringify(dir)}+'/slow'))return setInterval(()=>{},1000);
  if(no)return end('Claude usage limit reached. Your limit will reset at 3pm.',true);
  if(/ASK/.test(p)&&!a.includes('--resume'))return end('Which?\\n\`\`\`ask\\n{"question":"Red or blue?","options":[]}\\n\`\`\`');
  end('Did it.');};
if(a[a.indexOf('--input-format')+1]==='stream-json')require('readline').createInterface({input:process.stdin}).on('line',l=>{const m=JSON.parse(l);if(m.type==='user')work(m.message.content.map(c=>c.text||'').join(''));});
else{let p='';process.stdin.on('data',x=>p+=x).on('end',()=>work(p));}`;
test('tasks pause while Claude is out of usage, one try starts them again, and a restart keeps them',{skip:process.platform==='win32',timeout:60000},async()=>{
  const tmp=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-rest-'))),bin=path.join(tmp,'bin'),dir=path.join(tmp,'game'),data=path.join(tmp,'data');let child,url,call;
  try{
    for(const d of [bin,dir])await mkdir(d);const g=(...a)=>execFileSync('git',['-C',dir,...a],{stdio:'ignore'});g('init','-q','-b','main');g('config','user.name','T');g('config','user.email','t@t.invalid');await writeFile(path.join(dir,'a.gd'),'1\n');g('add','.');g('commit','-qm','one');
    await writeFile(path.join(bin,'claude'),claude(process.execPath,tmp),{mode:0o755});
    const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^(CLAUDE|ANTHROPIC|OPENAI)/.test(k))),stop=async()=>{if(child){const c=child;child=null;c.kill();await new Promise(r=>c.once('close',r));}};
    const start=async()=>{
      const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));url='http://127.0.0.1:'+port;
      child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...env,HOME:tmp,FORGE_PORT:String(port),FORGE_DATA_DIR:data,PATH:bin+path.delimiter+process.env.PATH},stdio:['ignore','pipe','inherit']});
      await new Promise((r,j)=>{child.stdout.once('data',r);child.once('exit',()=>j(Error('Server stopped')));});
      const {token}=await (await fetch(url+'/api/bootstrap')).json();call=async(route,b)=>{const r=await fetch(url+'/api'+route,{method:b?'POST':'GET',headers:{'X-Forge-Token':token,'Content-Type':'application/json'},body:b&&JSON.stringify(b)});return {...await r.json(),code:r.status};};
    };
    const until=async(what,fn)=>{let d;for(let i=0;i<160;i++){d=await call('/state');if(fn(d.state.tasks))return d.state;await new Promise(r=>setTimeout(r,50));}throw Error('Timed out: '+what+' '+JSON.stringify(d.state.tasks.map(t=>[t.title,t.status,t.wait,t.log])));};
    const asked=async()=>(await readFile(path.join(tmp,'asked'),'utf8')).trim().split('\n').map(l=>JSON.parse(l)),out=on=>on?writeFile(path.join(tmp,'out'),''):rm(path.join(tmp,'out'));
    await start();const p=await call('/projects',{name:'Game',path:dir}),make=async(title,more)=>(await call('/tasks',{title,prompt:title,provider:'claude',projectId:p.id,...more})).id,run=id=>call('/tasks/'+id+'/run',{confirm:true}),of=(s,id)=>s.tasks.find(t=>t.id===id);

    const q=await make('ASK me');const r0=await run(q);assert.equal(r0.code,200,r0.error);await until('the question',t=>t[0].status==='waiting');
    await out(true);const a=await make('EDIT it',{edit:true});await run(a);let s=await until('a pause',t=>t[0].rest&&t[0].status==='queued');
    assert.match(of(s,a).wait,/^Paused\. Claude is out of usage\. The next try is around .+ It goes on by itself\.$/);assert.equal(of(s,a).finishedAt,null);assert.equal(s.rests.claude.fails,1);
    // An answer and the next task join the pause. The answer stays, and nothing fails.
    await call('/tasks/'+q+'/answer',{text:'Blue'});const b=await make('Second');await run(b);s=await until('all paused',t=>t.every(t=>t.rest));assert.deepEqual([of(s,q).status,of(s,a).status,of(s,b).status],['answered','queued','queued']);
    assert.equal((await asked()).length,4);await new Promise(r=>setTimeout(r,300));assert.equal((await asked()).length,4,'nothing keeps trying');
    // Taken out of the line by hand, it stays out.
    const c=await make('Third');await run(c);await until('the third',t=>t[0].rest);await call('/tasks/'+c+'/cancel',{});

    // Still paused after a restart, and it goes on by itself when the time comes.
    await stop();const file=path.join(data,(await import('node:fs')).readdirSync(data).find(f=>/^(state|data|forge).*\.json$/.test(f))),saved=JSON.parse(await readFile(file,'utf8'));
    assert.deepEqual(saved.tasks.filter(t=>t.rest).map(t=>t.status).sort(),['answered','queued','queued']);saved.rests.claude.at=0;await writeFile(file,JSON.stringify(saved));await out(false);
    await start();s=await until('all done',t=>t.filter(t=>t.id!==c).every(t=>['completed','review'].includes(t.status)));
    assert.equal(s.rests.claude,undefined);assert.ok(s.tasks.every(t=>!t.rest&&!t.wait));assert.equal(of(s,c).status,'queued');assert.ok(!of(s,c).go);
    assert.equal(of(s,a).status,'review');assert.equal(await readFile(path.join(of(s,a).work.dir,'half.gd'),'utf8'),'# half\n# whole\n','what it had done is kept');
    const heard=await asked();assert.ok(heard.some(p=>/began this task before/.test(p)&&/EDIT it/.test(p)));assert.ok(heard.some(p=>/Blue/.test(p)));

    // Your own press tries at once, and starts the others with it.
    await out(true);const d=await make('Fourth'),e=await make('Fifth');await run(d);await until('paused again',t=>of({tasks:t},d).rest);await run(e);await until('both',t=>of({tasks:t},e).rest);
    await out(false);await run(d);await until('both done',t=>[d,e].every(id=>of({tasks:t},id).status==='completed'));

    // Stop all tasks: the one at work keeps what it did, nothing starts, not even after a restart, and Go on starts them again.
    await writeFile(path.join(tmp,'slow'),'');const f=await make('EDIT slowly',{edit:true}),h=await make('Waiting');await run(f);await until('work',t=>of({tasks:t},f).work?.dir&&t[1].id===f&&of({tasks:t},f).status==='running');
    for(let i=0;i<100&&!(await asked()).some(p=>/slowly/.test(p));i++)await new Promise(r=>setTimeout(r,50));
    assert.equal((await call('/halt',{on:true})).code,400);assert.deepEqual(await call('/halt',{on:true,confirm:true}),{ok:true,left:0,code:200});
    s=(await call('/state')).state;assert.equal(of(s,f).status,'queued');assert.match(of(s,f).wait,/you stopped all tasks/);assert.equal(s.rests?.claude,undefined,'stopping is not running out');
    assert.equal((await run(h)).code,200);s=(await call('/state')).state;assert.equal(of(s,h).status,'queued');assert.match(of(s,h).wait,/you stopped all tasks/);
    const before=(await asked()).length;await stop();await rm(path.join(tmp,'slow'));await start();await new Promise(r=>setTimeout(r,400));assert.equal((await asked()).length,before);assert.ok((await call('/state')).state.halt);
    assert.equal((await call('/halt',{on:false})).code,200);s=await until('both go on',t=>of({tasks:t},f).status==='review'&&of({tasks:t},h).status==='completed');assert.equal(s.halt,undefined);
    assert.equal(await readFile(path.join(of(s,f).work.dir,'half.gd'),'utf8'),'# whole\n# whole\n');
    await stop();
  }finally{if(child){child.kill();await new Promise(r=>child.once('close',r));}await rm(tmp,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
});
