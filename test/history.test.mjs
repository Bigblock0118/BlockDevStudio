import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {listHistory,readHistory} from '../history.mjs';
test('saved chats are listed and read without tool notes, helpers or this app’s own reviews',async()=>{
  const home=await mkdtemp(path.join(os.tmpdir(),'forge-history-'));
  try{
    const put=async(f,...v)=>{const p=path.join(home,f);await mkdir(path.dirname(p),{recursive:true});await writeFile(p,v.map(x=>JSON.stringify(x)).join('\n')+'\n{broken');};
    const c=(type,content,more)=>({type,cwd:'/g/dust',timestamp:'2026-01-01T00:00:00Z',message:{content},...more}),x=(role,text)=>({type:'response_item',payload:{type:'message',role,content:[{type:role==='user'?'input_text':'output_text',text}]}});
    await put('.claude/projects/g/one.jsonl',c('user','<system-reminder>SECRET</system-reminder>',{}),c('user','Make a broom'),c('assistant',[{type:'thinking',thinking:'SECRET'},{type:'text',text:'Done'}]),c('assistant',[{type:'tool_use',input:'SECRET'},{type:'text',text:'And tested'}]),c('user',[{type:'tool_result',content:'SECRET'}]),c('user','helper',{isSidechain:true}));
    await put('.claude/projects/g/two.jsonl',c('user','Repository review only. Read files'));
    await put('.codex/sessions/2026/01/01/rollout-a.jsonl',{type:'session_meta',payload:{id:'x',cwd:'/g/dust',source:'cli'}},x('user','<environment_context>SECRET</environment_context>'),x('user','Fix the dust'),x('assistant','Fixed'));
    await put('.codex/sessions/2026/01/01/rollout-b.jsonl',{type:'session_meta',payload:{id:'y',cwd:'/g',source:{subagent:'review'}}},x('user','Helper'));
    await put('.claude/projects/g/three.jsonl',c('user','<wake reason="x"><message from="human" id="1">Add a mop</message><system-note>SECRET</system-note></wake>'),c('assistant',[{type:'text',text:'Ok'}]));await put('.claude/projects/g/four.jsonl',c('user','<wake reason="timer">SECRET</wake>'));await put('.codex/sessions/2026/01/02/rollout-c.jsonl',{type:'session_meta',payload:{id:'z',cwd:'/g/dust',source:'cli'}},x('user','Fix the dust'));
    const list=await listHistory({home});assert.deepEqual(list.map(h=>[h.provider,h.title,h.cwd]).sort(),[['claude','Add a mop','/g/dust'],['claude','Make a broom','/g/dust'],['codex','Fix the dust','/g/dust']]);
    const h=await readHistory('claude:one',{home});assert.deepEqual(h.messages.map(m=>[m.from,m.text]),[['you','Make a broom'],['agent','Done\n\nAnd tested']]);assert.deepEqual((await readHistory('codex:rollout-a',{home})).messages.map(m=>m.text),['Fix the dust','Fixed']);
    assert.equal(await readHistory('claude:../../../etc/passwd',{home}),null);
  }finally{await rm(home,{recursive:true,force:true});}
});
