import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {outOfUsage} from '../limits.mjs';
import {createPresence} from '../presence.mjs';
const tick=()=>new Promise(r=>setTimeout(r,20));
function fake(){const c=new EventEmitter();c.stdout=new PassThrough();c.pid=0;return c;}
test('presence reports only at the PC or away, from one fixed process',async()=>{
  const calls=[],c=fake(),p=createPresence({win:true,env:{SystemRoot:'C:\\Windows'},run:(...a)=>{calls.push(a);return c;}});
  assert.deepEqual(p.read(),{known:false,active:null});
  c.stdout.write('12\r\n');await tick();assert.deepEqual(p.read(),{known:true,active:true});
  c.stdout.write('4');c.stdout.write('00\r\n');await tick();assert.deepEqual(p.read(),{known:true,active:false});
  assert.equal(calls.length,1);assert.equal(calls[0][0],'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');assert.equal(calls[0][2].shell,false);
  c.emit('close',1);assert.deepEqual(p.read(),{known:false,active:null});assert.equal(calls.length,1);p.stop();
});
test('presence stops when nobody is looking and stays off elsewhere',async()=>{
  let runs=0;const p=createPresence({win:true,linger:10,run:()=>{runs++;return fake();}});p.read();await tick();await tick();p.read();assert.equal(runs,2);p.stop();
  assert.deepEqual(createPresence({win:false,run:()=>assert.fail()}).read(),{known:false,active:null});
});
test('presence reads real idle time on Windows',{skip:process.platform!=='win32'},async()=>{
  const p=createPresence();try{let v=p.read();for(let i=0;i<80&&!v.known;i++){await new Promise(r=>setTimeout(r,250));v=p.read();}assert.equal(v.known,true);assert.equal(typeof v.active,'boolean');}finally{p.stop();}
});
test('an agent is out of usage until its last used-up limit resets',()=>{
  const now=1e12,w=(used,resetsAt,state=null)=>({used,resetsAt,state});
  assert.deepEqual(outOfUsage([w(100,now+5),w(100,now+9),w(20,now+50)],now),{out:true,until:now+9});
  assert.deepEqual(outOfUsage([w(null,now+5,'rejected')],now),{out:true,until:now+5});
  assert.deepEqual(outOfUsage([w(100,null)],now),{out:true,until:null});
  assert.deepEqual(outOfUsage([w(100,now-1),w(99,now+5),w(null,now+5,'allowed_warning')],now),{out:false,until:null});
});
