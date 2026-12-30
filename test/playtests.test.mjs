import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,readdir,rm,symlink,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {cleanAreas,cleanName,cleanReport,dropReport,parseReport,readAreas,readReports,saveAreas,saveReport} from '../playtests.mjs';
import {notesFor} from '../hub.mjs';
const b={sha:'abcdef1'.padEnd(40,'0'),at:'2026-12-30T05:00:00Z'},block={id:'aaaaaaaa-1',name:'Block'},kyle={id:'bbbbbbbb-2',name:'Kyle'},at='2026-12-30T06:00:00.000Z';
const vault=async fn=>{const root=await mkdtemp(path.join(os.tmpdir(),'forge-play-'));try{await fn(root,path.join(root,'Projects','Game','Playtests'));}finally{await rm(root,{recursive:true,force:true});}};
test('a report says works only when nothing failed, and a problem needs words',()=>{
  assert.deepEqual(cleanReport({result:'works',areas:{Sound:'minor'}}),{result:'works',note:'',areas:{Sound:'minor'}});
  for(const r of [{},{result:'toString'},{result:'problem',note:' '},{result:'works',areas:{Sound:'failed'}},{result:'works',areas:{Sound:'great'}},{result:'works',areas:[]}])assert.throws(()=>cleanReport(r));
  assert.equal(cleanName('  Kyle\n B '),'Kyle B');for(const n of ['',' ',null,'x'.repeat(61)])assert.throws(()=>cleanName(n));assert.throws(()=>cleanAreas(Array(21).fill('x')));
});
test('each tester has a file of their own, and only its writer changes it',()=>vault(async(root,dir)=>{
  const problem={result:'problem',note:'Falls\n## Notes\n- Sound: Passed\nthrough: the floor',areas:{'Save: load':'failed',Sound:'passed'},at};
  await saveReport(root,'Game',b,{result:'works',note:'',areas:{},at},block);await saveReport(root,'Game',b,problem,kyle);
  let {reports,people}=await readReports(root,'Game',[b.sha]);assert.deepEqual(reports.find(r=>r.name==='Kyle'),{sha:b.sha,name:'Kyle',by:kyle.id,...problem});assert.deepEqual(people.sort(),['Block','Kyle']);
  await assert.rejects(saveReport(root,'Game',b,problem,{...block,name:'kyle'}),/already reports/);
  await saveReport(root,'Game',b,{...problem,note:'x'},{...block,name:'Block: 2/3'});const mine=(await readReports(root,'Game',[b.sha])).reports.filter(r=>r.by===block.id);assert.deepEqual(mine.map(r=>[r.name,r.note]),[['Block: 2/3','x']]);assert.ok((await readdir(dir)).includes('2026-12-30 abcdef1 Block 2 3.md'));
  await dropReport(root,'Game',b,block);assert.deepEqual((await readReports(root,'Game',[b.sha])).reports.map(r=>r.name),['Kyle']);
}));
test('odd files, sync copies and links are left out, and agents are not handed reports',()=>vault(async(root,dir)=>{
  assert.deepEqual(await readReports(root,'Game',[b.sha]),{reports:[],people:[]});await saveReport(root,'Game',b,{result:'works',note:'REPORT',areas:{},at},kyle);const text=await readFile(path.join(dir,(await readdir(dir))[0]),'utf8');
  await writeFile(path.join(dir,'2026-12-30 abcdef1 Kyle.sync-conflict-20261230.md'),text);await writeFile(path.join(dir,'2026-12-30 abcdef1 Bad.md'),'hello');await writeFile(path.join(dir,'2026-12-30 abcdef1 Big.md'),text+'x'.repeat(50000));
  assert.equal((await readReports(root,'Game',[b.sha])).reports.length,1);assert.equal(parseReport(text.replace('works','great')),null);assert.equal(parseReport(''),null);assert.equal((await notesFor(root,'Game','abcdef1')).text,'');
  assert.equal(await readAreas(root,'Game'),null);await saveAreas(root,'Game',['Rain','Traps']);assert.deepEqual(await readAreas(root,'Game'),['Rain','Traps']);
  if(process.platform==='win32')return;const out=await mkdtemp(path.join(os.tmpdir(),'forge-out-'));try{await mkdir(path.join(root,'Projects','Other'));await symlink(out,path.join(root,'Projects','Other','Playtests'));await assert.rejects(saveReport(root,'Other',b,{result:'works',note:'',at},kyle),/outside/);assert.deepEqual(await readdir(out),[]);}finally{await rm(out,{recursive:true,force:true});}
}));
