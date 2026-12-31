import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,fork} from 'node:child_process';
import {once} from 'node:events';
import {mkdir,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import {pathToFileURL} from 'node:url';
import {APP_SERVER} from './codex-app.mjs';
import {claude} from './stand-in-claude.mjs';
import {gitFor,openCopy,record} from '../changes.mjs';
import {findCommand} from '../providers.mjs';
import {listenPhone} from '../desktop/phone.mjs';
import {connectPhones} from '../desktop/phone-settings.mjs';

// The whole way from a phone to a project: the TLS listener, the desktop bridge, the real server and real Git.
// Only the network check and the agent are stand-ins. The requests are written as DesktopConnection.java writes them.
async function send(session,secret,method,route,action){
  const [host,port]=session.address.split(':'),body=action?JSON.stringify(action):'';
  const s=tls.connect({host,port,rejectUnauthorized:false,minVersion:'TLSv1.3'});
  try{
    await once(s,'secureConnect');assert.equal(s.getPeerCertificate().fingerprint256,session.pin);
    s.write(method+' '+route+' HTTP/1.1\r\nHost: '+session.address+'\r\nAuthorization: Bearer '+secret+(action?'\r\nContent-Type: application/json':'')+
      '\r\nContent-Length: '+Buffer.byteLength(body)+'\r\nConnection: close\r\n\r\n'+body);
    let text='';for await(const c of s.setEncoding('utf8'))text+=c;
    const [head,json]=text.split('\r\n\r\n');
    return {status:Number(head.slice(9,12)),...(json?JSON.parse(json):{})};
  }finally{s.destroy();}
}
async function putCodex(bin){
  await mkdir(bin);let entry=path.join(bin,'codex');
  if(process.platform==='win32'){ // The npm layout is the one Windows can start without a real program.
    const pkg=path.join(bin,'node_modules','@openai','codex');await mkdir(path.join(pkg,'bin'),{recursive:true});await writeFile(entry+'.cmd','');
    await writeFile(path.join(pkg,'package.json'),JSON.stringify({name:'@openai/codex',bin:{codex:'bin/codex.js'}}));entry=path.join(pkg,'bin','codex.js');
  }
  await writeFile(entry,`#!${process.execPath}
${APP_SERVER}let p='';process.stdin.on('data',d=>p+=d).on('end',()=>{const check=p.includes('Check it independently');if(!check)require('fs').writeFileSync('lamp.gd','from the phone');
console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:check?'looks good':'Done'}}));});`,{mode:0o755});
}
test('a paired phone starts a job and approves a change, and an unpaired or look-only phone can do neither',{timeout:60000},async t=>{
  const tmp=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-phone-'))),bin=path.join(tmp,'bin'),data=path.join(tmp,'data'),dir=path.join(tmp,'game');
  let child,session;
  t.after(async()=>{
    session?.stop();if(child?.exitCode===null){child.kill();await once(child,'exit');}
    await rm(tmp,{recursive:true,force:true,maxRetries:5,retryDelay:200});
  });
  await mkdir(dir);const g=(...a)=>execFileSync('git',['-C',dir,...a]);
  g('init','-q','-b','main');g('config','user.name','Test');g('config','user.email','test@example.invalid');g('config','core.autocrlf','false');
  await writeFile(path.join(dir,'player.gd'),'speed = 1\n');g('add','.');g('commit','-qm','one');
  // Claude's finished change, so that Codex can be the independent check.
  const git=gitFor(findCommand(['git']),path.join(tmp,'none')),work=await openCopy(git,dir,path.join(data,'work'),'speed-1');
  await writeFile(path.join(work.dir,'player.gd'),'speed = 9\n');await record(git,work);
  await writeFile(path.join(data,'state.json'),JSON.stringify({projects:[{id:'game',name:'Game',path:dir}],settings:{together:3},
    tasks:[{id:'speed-1',projectId:'game',provider:'claude',title:'Speed',prompt:'Change speed',status:'review',edit:true,work}]}));
  await putCodex(bin);
  const reviewer=path.join(bin,process.platform==='win32'?'claude.exe':'claude');
  await writeFile(reviewer,'',{mode:0o755});
  await writeFile(reviewer+'.cjs',claude(process.execPath).replace('First answer.','looks good'));
  await writeFile(path.join(tmp,'desk.mjs'),`import cp from 'node:child_process';import {syncBuiltinESMExports} from 'node:module';
    import {promisify} from 'node:util';
    const mock=real=>(file,args,...rest)=>file===${JSON.stringify(reviewer)}
      ?real(process.execPath,[file+'.cjs',...args],...rest):real(file,args,...rest);
    cp.spawn=mock(cp.spawn);
    const exec=promisify(cp.execFile);
    cp.execFile=mock(cp.execFile);
    cp.execFile[promisify.custom]=mock(exec);
    syncBuiltinESMExports();
    import {EventEmitter} from 'node:events';const p=new EventEmitter();p.postMessage=m=>process.send(m);process.on('message',m=>p.emit('message',{data:m}));process.parentPort=p;`);
  const s=net.createServer().listen(0,'127.0.0.1');await once(s,'listening');const {port}=s.address();s.close();await once(s,'close');
  child=fork(new URL('../server.mjs',import.meta.url),[],{execArgv:['--import',pathToFileURL(path.join(tmp,'desk.mjs')).href],stdio:['ignore','ignore','inherit','ipc'],
    env:{...Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^(CLAUDE|ANTHROPIC|PATH$)/i.test(k))),PATH:bin+path.delimiter+process.env.PATH,LOCALAPPDATA:tmp,USERPROFILE:tmp,HOME:tmp,CODEX_HOME:tmp,FORGE_PORT:String(port),FORGE_DATA_DIR:data}});
  await new Promise((ok,no)=>{child.on('message',m=>m.type==='ready'&&ok());child.once('exit',()=>no(Error('Server stopped')));});
  child.postMessage=m=>child.send(m);
  let snapshot;connectPhones(child,{onBeforeRequest(){}},'',()=>1,null,null,(_,read)=>{snapshot=read;return {restore(){},stop(){}};});
  const home={address:'127.0.0.1',identity:'home',allows:ip=>ip==='127.0.0.1'};
  session=await listenPhone(home,async()=>home,snapshot);

  const pair=async role=>{const {id,code}=session.access.issue(role),r=await send(session,code,'POST','/v1/pair');assert.equal(r.status,201);return {id,key:r.key};};
  const look=key=>send(session,key,'GET','/v1/tasks'),act=(key,action)=>send(session,key,'POST','/v1/action',action);
  const file=name=>readFile(path.join(dir,name),'utf8').catch(()=>null);
  const until=async(what,fn)=>{let seen;for(let i=0;i<80;i++){seen=await fn();if(seen)return seen;await new Promise(r=>setTimeout(r,250));}assert.fail('Timed out: '+what);};
  const origin='http://127.0.0.1:'+port,{token}=await (await fetch(origin+'/api/bootstrap')).json();
  const pc=async(route,b)=>(await fetch(origin+route,{method:b?'POST':'GET',headers:{'X-Forge-Token':token,'Content-Type':'application/json'},body:b&&JSON.stringify(b)})).json();
  const start={action:'start',projectId:'game',agent:'codex',text:'Add a lamp\nBeside the door',edit:true,reviewer:'claude',sequence:1},stranger='A'.repeat(43);

  // Unpaired, and paired to look only: nothing starts.
  assert.equal((await look(stranger)).status,403);assert.equal((await act(stranger,start)).status,403);
  const phone=await pair('look');assert.equal((await act(phone.key,start)).status,403);
  assert.equal((await look(phone.key)).tasks.length,1);

  // It reads the board and the agents too. An unpaired phone does not.
  await pc('/api/settings',{myName:'Block'});
  const {id:card}=await pc('/api/board/game/card',{change:{title:'Lamp',about:'Beside the door'}});assert.ok(card);
  const studio=async key=>{const r=await send(session,key,'GET','/v1/studio');return {...r,card:r.boards?.[0].cards[0]};};
  assert.deepEqual(await studio(stranger),{status:403,card:undefined});
  const seen=await studio(phone.key);
  assert.deepEqual([seen.card.id,seen.card.title,seen.card.about,seen.card.column,seen.card.tasks],[card,'Lamp','Beside the door','later',[]]);
  assert.ok(seen.agents.some(a=>a.agent==='codex'));

  // The same pairing, switched to Can act on the PC, starts the job. It ends in a copy, not in the project.
  session.access.role(phone.id,'act');
  const begun=await act(phone.key,{...start,card});assert.equal(begun.status,200);
  assert.equal((await act(phone.key,start)).status,409);
  await until('the card to move along',async()=>(await pc('/api/board')).cards[0].column==='doing');
  const moved=(await studio(phone.key)).card;assert.deepEqual([moved.agent,moved.who,moved.tasks],['Codex','Block',[begun.taskId]]);
  const task=async id=>{
    const row=(await look(phone.key)).tasks.find(x=>x.id===id);
    assert.equal(row.change,null);
    if(row.status==='review')row.change=(await send(session,phone.key,'GET','/v1/change/'+id)).change;
    return row;
  };
  const lamp=await until('the job',async()=>{const x=await task(begun.taskId);assert.notEqual(x.status,'failed');return x.change&&x;});
  assert.equal(lamp.title,'Add a lamp');assert.deepEqual(lamp.change.files.map(f=>f.path),['lamp.gd']);assert.equal(await file('lamp.gd'),null);
  const next=async()=>(await look(phone.key)).nextSequence;
  assert.equal((await act(phone.key,{action:'add',taskId:lamp.id,fingerprint:'0'.repeat(64),sequence:await next()})).status,409);
  const reviewed=await until('automatic independent review',async()=>{
    const {state}=await pc('/api/state');
    const check=state.tasks.find(t=>t.checkOf===lamp.id);
    assert.notEqual(check?.status,'failed',check?.log);
    if(check?.status!=='completed')return;
    const {change}=await task(lamp.id);
    return change?.checked&&change;
  });
  assert.equal(await file('lamp.gd'),null);
  assert.equal((await act(phone.key,{action:'add',taskId:lamp.id,fingerprint:reviewed.fingerprint,sequence:await next()})).status,200);
  assert.equal(await file('lamp.gd'),'from the phone');

  // Another agent checks Claude's change on the PC. Then only the paired phone can approve it.
  assert.ok((await pc('/api/tasks/speed-1/changes/check',{confirm:true,provider:'codex'})).id);
  const {change}=await until('the check',async()=>{const x=await task('speed-1');return x.change?.checked&&x;});
  const add={action:'add',taskId:'speed-1',fingerprint:change.fingerprint,sequence:await next()};
  assert.equal((await act(stranger,add)).status,403);assert.equal(await file('player.gd'),'speed = 1\n');
  assert.equal((await act(phone.key,add)).status,200);assert.equal(await file('player.gd'),'speed = 9\n');
  assert.equal((await task('speed-1')).status,'completed');

  // Removed on the PC, the phone is a stranger again.
  const sequence=await next();session.access.revoke(phone.id);
  assert.equal((await act(phone.key,{...start,sequence})).status,403);
  const {state}=await pc('/api/state');
  assert.deepEqual(state.phoneAudit.map(x=>[x.action,x.status]),[['add',200],['add',200],['add',409],['start',200]]);
});
