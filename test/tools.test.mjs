import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {mkdir,mkdtemp,realpath,rm,symlink,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {chooseTool,findTools,godotGap,openTool,readInstalled,shownFile} from '../tools.mjs';
const temp=async()=>realpath(await mkdtemp(path.join(os.tmpdir(),'forge-tools-')));
const spy=()=>{const calls=[];return {calls,start:(exe,args,o)=>{calls.push([exe,args,o]);const c=new EventEmitter();c.unref=()=>{};queueMicrotask(()=>c.emit('spawn'));return c;}};};
test('installed programs are read from the Windows list',()=>{
  const r=readInstalled('\r\nHKEY_CURRENT_USER\\X\r\n    DisplayName    REG_SZ    Blockbench\r\n    DisplayIcon    REG_SZ    B:\\Blockbench\\Blockbench.exe,0\r\n    InstallLocation    REG_SZ    "B:\\My Tools\\Audacity\\"\r\n    UninstallString    REG_SZ    C:\\bad.exe\r\n    DisplayIcon    REG_SZ    \\\\server\\x.exe\r\n');
  assert.deepEqual(r,{files:['B:\\Blockbench\\Blockbench.exe'],dirs:['B:\\My Tools\\Audacity']});
});
test('tools are found, and a chosen place must be that program',async()=>{
  const dir=await temp();
  try{
    const put=async f=>{await mkdir(path.dirname(path.join(dir,f)),{recursive:true});await writeFile(path.join(dir,f),'x',{mode:0o755});return path.join(dir,f);};
    const audacity=await put('Audacity/bin/Audacity4.exe'),bench=await put('Blockbench.exe'),godot=await put('Godot_v4.8-stable_win64.exe');await put('evil.exe');await put('godot.cmd');
    const by=Object.fromEntries((await findTools({godot,krita:path.join(dir,'gone.exe')},{win:false,env:{PATH:''},list:async()=>({files:[bench],dirs:[path.join(dir,'Audacity')]})})).map(t=>[t.id,t.path]));
    assert.equal(by.audacity,audacity);assert.equal(by.blockbench,bench);assert.equal(by.godot,godot);assert.equal(by.krita,'');
    assert.equal(await chooseTool('godot','"'+godot+'"'),godot);for(const [id,f] of [['godot',path.join(dir,'evil.exe')],['godot',path.join(dir,'godot.cmd')],['godot',dir],['godot','Godot.exe'],['nope',godot]])await assert.rejects(chooseTool(id,f));
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('a tool only gets a file it is for, from inside a shown folder, and never a shell',async()=>{
  const dir=await temp(),out=await temp(),s=spy();process.env.ELECTRON_RUN_AS_NODE='1';
  try{
    await writeFile(path.join(dir,'a b.wav'),'x');await writeFile(path.join(dir,'x.exe'),'x');await writeFile(path.join(out,'s.wav'),'x');await mkdir(path.join(dir,'.git'));await writeFile(path.join(dir,'.git','c.wav'),'x');
    const file=await shownFile(dir,'a b.wav');for(const bad of ['../'+path.basename(out)+'/s.wav',path.join(out,'s.wav'),'.git/c.wav','gone.wav','',null])await assert.rejects(shownFile(dir,bad));
    try{await symlink(path.join(out,'s.wav'),path.join(dir,'l.wav'));await assert.rejects(shownFile(dir,'l.wav'));}catch(e){if(e.code!=='EPERM')throw e;}
    const tool={id:'audacity',path:'/a/audacity'};await openTool(tool,{file},s.start);assert.deepEqual(s.calls[0].slice(0,2),['/a/audacity',[file]]);assert.equal(s.calls[0][2].shell,false);assert.equal(s.calls[0][2].env.ELECTRON_RUN_AS_NODE,undefined);
    await assert.rejects(openTool(tool,{file:path.join(dir,'x.exe')},s.start));await assert.rejects(openTool({id:'audacity',path:''},{},s.start));await assert.rejects(openTool({id:'cmd',path:'/bin/sh'},{},s.start));assert.equal(s.calls.length,1);
  }finally{delete process.env.ELECTRON_RUN_AS_NODE;for(const d of [dir,out])await rm(d,{recursive:true,force:true});}
});
test('Godot asks before a newer version opens an older project',async()=>{
  const dir=await temp(),s=spy(),tool={id:'godot',path:'/g/Godot_v4.8-stable_win64.exe'};
  try{
    await assert.rejects(openTool(tool,{project:dir},s.start),/not a Godot project/);await writeFile(path.join(dir,'project.godot'),'[application]\nconfig/features=PackedStringArray("4.5", "GL Compatibility")\n');
    assert.deepEqual(await openTool(tool,{project:dir},s.start),{ok:false,gap:{project:'4.5',program:'4.8'}});assert.equal(s.calls.length,0);await openTool(tool,{project:dir,agreed:true},s.start);assert.deepEqual(s.calls[0][1],['--path',dir,'--editor']);
    assert.equal(await godotGap(dir,'/g/Godot_v4.5.exe'),null);
  }finally{await rm(dir,{recursive:true,force:true});}
});
