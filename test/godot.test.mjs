import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir,mkdtemp,readdir,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {brief,checkReader,createGodot,errorReader,exportName,gameEnv,hasTemplates,readGame,readGroups,readParts,readPresets,testSteps} from '../godot.mjs';
const temp=async()=>realpath(await mkdtemp(path.join(os.tmpdir(),'forge-godot-')));
// Printed by Godot 4.8 itself.
const BOOM=`SCRIPT ERROR: Invalid call. Nonexistent function 'explode' in base 'Nil'.
          at: boom (res://main.gd:15)
          GDScript backtrace (most recent call first):
              [0] boom (res://main.gd:15)
              [1] _process (res://main.gd:11)`;
const read=text=>{const found=[],r=errorReader(found);for(const l of text.split('\n'))r.add(l);r.settle();return found;};
test('errors are read with their place and how they got there, and repeats are counted',()=>{
  const e=read([BOOM,BOOM,'hello',`ERROR: Resource file not found: res://nope.png (expected type: unknown)
   at: _load (core/io/resource_loader.cpp:325)
   GDScript backtrace (most recent call first):
       [0] _process (res://main.gd:12)`,`WARNING: careful
     at: push_warning (core/variant/variant_utility.cpp:1034)`,`ERROR: Cannot export project with preset "Linux" due to configuration errors:
No export template found at the expected path:
/x/linux_release.x86_64

   at: _fs_changed (editor/editor_node.cpp:1471)`,'ERROR: no place'].join('\n'));
  assert.deepEqual(e.map(x=>[x.kind,x.count,x.at?.file,x.at?.line]),[['script',2,'res://main.gd',15],['error',1,'res://main.gd',12],['warning',1,undefined,undefined],['error',1,undefined,undefined],['error',1,undefined,undefined]]);
  assert.deepEqual(e[0].stack.map(s=>s.in),['boom','_process']);assert.match(e[3].message,/configuration errors:\nNo export template found/);assert.equal(e[1].source.file,'core/io/resource_loader.cpp');
});
test('failed checks are read with their group',()=>{
  const c=checkReader();for(const l of ['  ok    fine','  FAIL  two and two','  [step smoke_bad: 0.1 s]','  CHECK FAILED: the door opens','no file failed to load','== 4 passed, 2 failed ==','  FAILED: two and two'])c.add(l);
  assert.deepEqual(c.fails,[{text:'two and two',group:'smoke_bad'},{text:'the door opens',group:''}]);assert.deepEqual(c.sums,[2]);assert.equal(c.none(),false);c.add('== 0 passed, 0 failed ==');assert.equal(c.none(),true);
});
const SMOKE=`extends SceneTree
const SHARD_STARTS: Array[String] = ["b", "c"]
# begins_with("--only=") begins_with("--shard=")
func a(): pass # "--only=" "--shard="
func _steps() -> Array:
	return [
		["test_hud", func() -> void: _test_hud()],
		# ["old_one", func() -> void: x()],
		["smoke_named", func() -> void: load("res://tests/smoke_named.gd").run(self)],
	]
`;
test('tests, groups, parts and exports come from the project',async()=>{
  const dir=await temp();
  try{
    assert.equal(await readGame(dir),null);await mkdir(path.join(dir,'tests'));const put=(f,t)=>writeFile(path.join(dir,f),t);
    await put('project.godot','[application]\nconfig/name="My \\"Game\\""\n');await put('tests/smoke_test.gd',SMOKE);await put('tests/smoke_named.gd','static func run(t) -> void:\n');await put('tests/smoke_found.gd','extends RefCounted\nstatic func run(t) -> void:\n');await put('tests/smoke_helper.gd','static func other(t):\n');
    await put('tests/ui_test.gd','extends Node\n');await put('tests/ui_test.tscn','');await put('tests/screenshots.tscn','');await put('tests/bad name_test.gd','extends SceneTree\n');
    await put('export_presets.cfg','[preset.0]\n\nname="Windows Desktop"\nplatform="Windows Desktop"\nexport_path="..\\\\..\\\\build/Game.exe"\n\n[preset.0.options]\n\nname="no"\n\n[preset.1]\nname="Demo"\nplatform="Linux"\nexport_path=""\n');
    const g=await readGame(dir);assert.equal(g.name,'My "Game"');assert.deepEqual(g.tests,[{id:'tests/smoke_test.gd',groups:['smoke_found','smoke_named','test_hud'],parts:3},{id:'tests/ui_test.tscn',groups:[],parts:0}]);
    assert.deepEqual(g.presets.map(p=>exportName(p,'A: B?')),['Game.exe','A B.x86_64']);
    assert.deepEqual(testSteps(g,{tests:['tests/smoke_test.gd']}).map(s=>s.args.at(-1)),['--shard=1/3','--shard=2/3','--shard=3/3']);
    assert.deepEqual(testSteps(g,{tests:['tests/smoke_test.gd'],groups:['test_hud','smoke_found']})[0].args,['-s','res://tests/smoke_test.gd','--','--only=test_hud,smoke_found']);assert.deepEqual(testSteps(g,{tests:['tests/ui_test.tscn']})[0].args,['res://tests/ui_test.tscn']);assert.deepEqual(testSteps(g,{tests:['tests/smoke_test.gd','tests/ui_test.tscn'],groups:['test_hud']}).map(s=>s.args.at(-1)),['--only=test_hud','res://tests/ui_test.tscn']);
    // Nothing that was not read from the project can become an argument.
    for(const b of [{tests:[]},{tests:['../x.gd']},{tests:['--script']},{tests:['tests/smoke_test.gd'],groups:['a --x']},{tests:['tests/ui_test.tscn'],groups:['test_hud']}])assert.throws(()=>testSteps(g,b));
    assert.deepEqual(readGroups('extends SceneTree',[]),[]);assert.equal(readParts('x'),0);assert.deepEqual(readPresets(''),[]);
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('keys and app settings stay out of the game, and export files are looked for by version',async()=>{
  assert.deepEqual(gameEnv({PATH:'p',MY_API_KEY:'x',GH_TOKEN:'x',ELECTRON_RUN_AS_NODE:'1',FORGE_PORT:'1',NODE_OPTIONS:'x'}),{PATH:'p'});
  const dir=await temp();
  try{
    const exe=path.join(dir,'Godot_v4.8-stable_win64.exe'),o={env:{APPDATA:path.join(dir,'data')},platform:'win32',home:dir};assert.equal(await hasTemplates(exe,o),false);await mkdir(path.join(dir,'data','Godot','export_templates','4.8.stable'),{recursive:true});assert.equal(await hasTemplates(exe,o),true);
    await writeFile(path.join(dir,'_sc_'),'');assert.equal(await hasTemplates(exe,o),false);assert.equal(await hasTemplates(path.join(dir,'godot'),o),null);
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('playing, testing, exporting and stopping',async()=>{
  const dir=await temp(),home=await temp(),calls=[];
  try{
    const fake=path.join(home,'fake.mjs');await writeFile(fake,`import {writeFileSync} from 'node:fs';const a=process.argv.slice(2),has=x=>a.includes(x);
if(process.env.MY_API_KEY)process.exit(9);
if(has('--import'))console.log('[  16% ] scan | names');
else if(has('--export-release')){if(a.at(-2)==='Broken'){console.error('ERROR: no template');process.exit(1);}if(a.at(-2)!=='Empty')writeFileSync(a.at(-1),'game');}
else if(has('--only=smoke_found'))console.log('== 1 passed, 0 failed ==');
else if(has('res://tests/smoke_test.gd')){console.log('  FAIL  two and two\\n  [step smoke_found: 0.1 s]\\n== 0 passed, 1 failed ==');process.exitCode=1;}
else if(has('res://tests/quiet_test.tscn'))console.error(${JSON.stringify(BOOM)});
else if(has('res://tests/slow_test.tscn'))setInterval(()=>{},1000);
else{console.log('\\x1b[1mhello\\x1b[0m '+process.cwd());for(let i=0;i<50;i++)console.error(${JSON.stringify(BOOM)});if(process.env.PLAY_ON)setInterval(()=>{},1000);}
`);
    await mkdir(path.join(dir,'tests'));await writeFile(path.join(dir,'project.godot'),'config/name="Game"\n');await writeFile(path.join(dir,'tests','smoke_test.gd'),'extends SceneTree\n# "--only="\nfunc x(): "--only="\n');await writeFile(path.join(dir,'tests','smoke_found.gd'),'static func run(t):\n');for(const t of ['quiet','slow'])await writeFile(path.join(dir,'tests',t+'_test.tscn'),'');
    await writeFile(path.join(dir,'export_presets.cfg'),['Windows Desktop','Broken','Empty'].map((n,i)=>'[preset.'+i+']\nname="'+n+'"\nplatform="Windows Desktop"\nexport_path=""\n').join('\n'));
    const make=(more={})=>createGodot({exports:path.join(home,'exports'),env:{...process.env,MY_API_KEY:'x',...more.env},limit:more.limit,start:(exe,args,o)=>{calls.push({exe,args,o});return spawn(process.execPath,[fake,...args],o);}}),g=make(),p={id:'a',name:'Game',path:dir};
    const run=async(b,x=g,cleanup)=>{await x.start(p,'/g/godot',b,{branch:'main',commit:'abc1234',unsaved:2},cleanup);for(let i=0;x.running('a')&&i<400;i++)await new Promise(r=>setTimeout(r,25));return x.view('a');};
    let cleaned=0;
    let r=await run({what:'play'},g,()=>cleaned++);assert.equal(cleaned,1);assert.equal(r.state,'done');assert.deepEqual(calls.map(c=>c.args),[['--headless','--path',dir,'--import'],['--path',dir]]);assert.equal(calls[1].o.windowsHide,false);assert.equal(calls[0].o.windowsHide,true);assert.ok(calls.every(c=>c.o.shell===false));
    assert.equal(r.errors.length,1);assert.equal(r.errors[0].count,50);assert.equal(r.lines.filter(l=>l.kind==='error').length,3);assert.ok(r.lines.some(l=>l.text.startsWith('hello ')));assert.ok(!r.lines.some(l=>/scan/.test(l.text)));assert.equal(g.view('a',r.last).lines.length,0);
    const b=brief(g.run('a'),{error:1,edit:true},p,['abc now']);assert.match(b.title,/^Fix: Invalid call/);assert.match(b.prompt,/came up 50 times\)\n  At res:\/\/main\.gd:15 in boom[\s\S]*res:\/\/main\.gd:11 in _process[\s\S]*- abc now/);assert.match(b.prompt,/Branch main, version abc1234, with 2 unsaved files/);assert.ok(!b.prompt.includes(dir));assert.match(brief(g.run('a'),{error:1,edit:false},p).prompt,/Do not change anything/);assert.throws(()=>brief(g.run('a'),{error:7},p));
    r=await run({what:'test',tests:['tests/smoke_test.gd','tests/quiet_test.tscn']});assert.equal(r.state,'failed');assert.deepEqual(r.steps.map(s=>s.why),['1 check failed.','A script error came up, so this does not count as passed.']);assert.deepEqual(r.steps[0].fails,[{text:'two and two',group:'smoke_found'}]);assert.match(brief(g.run('a'),{edit:true},p).prompt,/--only=smoke_found$/);
    assert.equal((await run({what:'test',tests:['tests/smoke_test.gd'],groups:['smoke_found']})).state,'passed');assert.throws(()=>brief(g.run('a'),{},p),/nothing to fix/);
    r=await run({what:'export',preset:'Windows Desktop'});assert.equal(r.state,'done',JSON.stringify(r));assert.equal(r.made.file,'Game.exe');assert.equal(await readFile(path.join(r.made.folder,'Game.exe'),'utf8'),'game');
    for(const n of ['Broken','Empty']){r=await run({what:'export',preset:n});assert.equal(r.state,'failed');assert.equal(r.made,null);assert.deepEqual(await readdir(path.join(home,'exports','Game',n)),[]);}
    await assert.rejects(run({what:'export',preset:'--script'}));await assert.rejects(run({what:'other'}));
    r=await run({what:'test',tests:['tests/slow_test.tscn']},make({limit:700}));assert.match(r.steps[0].why,/did not finish/);
    const on=make({env:{PLAY_ON:'1'}});await on.start(p,'/g/godot',{what:'play'});await assert.rejects(on.start(p,'/g/godot',{what:'play'}),/already running/);for(let i=0;!on.view('a').errors.length&&i<200;i++)await new Promise(r=>setTimeout(r,25));assert.equal(on.busy(),true);on.stop('a');for(let i=0;on.running('a')&&i<200;i++)await new Promise(r=>setTimeout(r,25));assert.equal(on.view('a').state,'stopped');assert.throws(()=>on.stop('a'));
  }finally{for(const d of [dir,home])await rm(d,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
});
