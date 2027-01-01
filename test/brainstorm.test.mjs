import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
import test from 'node:test';
import {approvePreview, createBrainstormRunner, interruptBrainstorms, newBrainstorm} from '../brainstorm.mjs';

const agent=name=>({id:name,name});
async function until(check){
  for(let i=0;i<100;i++){
    if(check())return;
    await tick();
  }
  assert.fail('The brainstorm did not reach the expected state.');
}

function standIn(run,slots=2){
  const calls=[];
  let occupied=0,high=0,snapshot;
  const runner=createBrainstormRunner({
    save:async()=>{snapshot=structuredClone(session);},
    reserve(){
      if(occupied>=slots)return null;
      high=Math.max(high,++occupied);
      return ()=>{occupied--;};
    },
    async run(a,prompt,controller){
      calls.push({agent:a.id,prompt});
      return run(a,prompt,controller.signal);
    }
  });
  const session=newBrainstorm({name:'Studio idea',idea:'Build a garden'},{
    id:'chat',title:'An earlier idea',messages:[{from:'you',text:'Grow herbs'},{from:'agent',text:'Grow them in winter'},{from:'note',text:'Do not import'}]
  });
  return {runner,session,calls,high:()=>high,snapshot:()=>snapshot};
}

test('independent suggestions precede a shared review and the chosen writer; only a click revises',async()=>{
  const h=standIn(async(a,prompt)=>{
    if(prompt.includes('Suggest an independent direction'))return 'Suggestion from '+a.id;
    if(prompt.includes('Critique all the directions'))return 'Review from '+a.id;
    if(prompt.includes('Review the brief in light'))return 'Revision from '+a.id;
    return 'Suggested name: Winter Garden\n\n## First jobs\n- Make a garden bed\n\n## Open decisions\n- Decide the season';
  },1);
  const team=['A','B','C'].map(agent);
  await h.runner.start(h.session,team,'B');
  await until(()=>h.snapshot()?.status==='done');
  assert.equal(h.high(),1);
  assert.equal(h.calls.length,7);
  for(const {prompt} of h.calls.slice(0,3)){
    assert.equal(prompt,h.calls[0].prompt);
    assert.doesNotMatch(prompt,/Suggestion from|Do not import/);
    assert.match(prompt,/Grow herbs.*Grow them in winter/s);
  }
  for(const {prompt} of h.calls.slice(3,6))for(const a of team)assert.ok(prompt.includes('Suggestion from '+a.id));
  assert.equal(h.calls[6].agent,'B');
  for(const a of team)assert.ok(h.calls[6].prompt.includes('Review from '+a.id));
  assert.deepEqual(h.session.firstJobs,['Make a garden bed']);
  assert.equal(h.session.suggestedName,'Winter Garden');
  await tick();
  assert.equal(h.calls.length,7);
  await h.runner.revise(h.session,{brief:h.session.brief+'\nEdited by me',comment:'Make seasons shorter'});
  await until(()=>h.snapshot()?.status==='done');
  assert.equal(h.calls.length,11);
  assert.match(h.calls[7].prompt,/Edited by me.*Make seasons shorter/s);
  assert.match(h.calls[10].prompt,/Revision from A.*Revision from B.*Revision from C/s);
});

test('a failure or an agent blocked by permissions or usage leaves the other runs working',async()=>{
  let allowed=false,usage=100;
  const h=standIn(async(a,prompt)=>{
    if(a.id==='denied'&&!allowed)throw Error('Not allowed to chat');
    if(a.id==='limited'&&usage===100)throw Error('Out of usage');
    if(a.id==='broken')throw Error('Agent quit');
    if(prompt.includes('Suggest an independent direction')){allowed=true;return 'A working suggestion';}
    return 'A working answer';
  },1);
  await h.runner.start(h.session,['denied','limited','broken','writer'].map(agent),'writer');
  await until(()=>h.snapshot()?.status==='done');
  assert.equal(h.session.runs[0].error,'Not allowed to chat');
  assert.equal(h.session.runs[1].error,'Out of usage');
  assert.equal(h.session.runs[2].error,'Agent quit');
  assert.equal(h.session.runs.find(r=>r.phase==='review'&&r.agent==='denied').status,'done');
  assert.equal(h.session.brief,'A working answer');
});

test('stop cancels in-flight and queued work; restart retains answers without starting anything',async()=>{
  const h=standIn(async(a,prompt,signal)=>{
    if(a.id==='first')return 'Already answered';
    await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));
    return 'Cancelled text';
  },1);
  await h.runner.start(h.session,['first','second','third'].map(agent),'first');
  await until(()=>h.calls.some(c=>c.agent==='second'));
  const restored=structuredClone(h.snapshot());
  interruptBrainstorms([restored]);
  assert.equal(restored.status,'interrupted');
  assert.equal(restored.runs[0].answer,'Already answered');
  assert.deepEqual(restored.runs.map(r=>r.status),['done','interrupted','interrupted']);
  await h.runner.stop(h.session);
  await until(()=>h.snapshot()?.status==='stopped');
  assert.deepEqual(h.session.runs.map(r=>r.status),['done','stopped','stopped']);
  assert.equal(h.session.runs[1].answer,'');
  assert.equal(h.calls.length,2);
});

test('only the current approved preview can call creation, and changed inputs need another click',async()=>{
  const s=newBrainstorm({name:'Idea',idea:'Build a garden'});
  s.brief='A brief';
  const old={form:{name:'Garden'},path:'first folder',problems:[]};
  let plan=old,writes=0,created=0;
  const check=async()=>plan,save=async()=>{writes++;};
  const click=async token=>{if(await approvePreview(s,token,check,save))created++;};
  await assert.rejects(click('missing'),/current preview/);
  s.preview={token:'first',plan:old};
  assert.equal(created,0);
  plan={...old,path:'changed folder'};
  await click('first');
  assert.equal(created,0);
  assert.equal(writes,1);
  assert.notEqual(s.preview.token,'first');
  await assert.rejects(click('first'),/current preview/);
  await click(s.preview.token);
  assert.equal(created,1);
});
