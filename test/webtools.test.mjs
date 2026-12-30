import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,realpath,rm,writeFile} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {isToolRequest,isWebLink,sameSite} from '../desktop/rules.mjs';
import {GRAPHIFY,graphifyState,graphifySteps} from '../graphify.mjs';
import {canInstall,codeMap,terminalArgs} from '../setup.mjs';
import {TOOLS,openTool} from '../tools.mjs';
import {fileTypes,makeOwn,MAX_OWN,ownPrograms,WEB,webTools} from '../webtools.mjs';

test('a website tool never reaches this computer or the home network, and stays on its own site',()=>{
  for(const ok of ['https://web.blockbench.net/x.js','wss://a.example.com/','data:text/plain,1','blob:https://a.example.com/1'])assert.ok(isToolRequest(ok),ok);
  for(const bad of ['http://a.example.com/','https://127.0.0.1:4317/','https://2130706433/','https://0x7f.1/','https://[::1]/','https://localhost/','https://localhost./','https://app.localhost/','https://192.168.1.1/','https://nas.local/','https://router.lan/','https://printer/','ws://a.example.com/','file:///c:/x','nonsense'])assert.equal(isToolRequest(bad),false,bad);
  assert.ok(sameSite('https://sfxr.me/a#b','https://sfxr.me/'));for(const bad of ['https://sfxr.me.evil.example/','https://www.sfxr.me/','http://sfxr.me/','javascript:1'])assert.equal(sameSite(bad,'https://sfxr.me/'),false);
  for(const t of WEB)assert.ok(isWebLink(t.url)&&isToolRequest(t.url)&&/^web_\w+$/.test(t.id),t.id);
});
test('a person can add a website or a program, but nothing that runs commands',async()=>{
  const dir=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-own-'))),put=async n=>{const f=path.join(dir,n);await writeFile(f,'x',{mode:0o755});return f;};
  try{
    const site=await makeOwn({kind:'web',name:' Piskel ',url:'www.piskelapp.com'});assert.deepEqual([site.name,site.url],['Piskel','https://www.piskelapp.com/']);assert.match(site.id,/^own_[0-9a-f]{12}$/);
    for(const url of ['http://a.com','https://127.0.0.1/','https://u:p@a.com','javascript:alert(1)','file:///c:/x','localhost',''])await assert.rejects(makeOwn({kind:'web',name:'x',url}),/https/,url);
    await assert.rejects(makeOwn({kind:'web',name:'x',url:'https://www.piskelapp.com'},[site]),/already/);await assert.rejects(makeOwn({kind:'web',name:' ',url:'a.com'}),/name/);await assert.rejects(makeOwn({kind:'web',name:'x',url:'a.com'},Array(MAX_OWN).fill({})),/most/);
    const exe=await put('Material Maker.exe'),t=await makeOwn({kind:'program',name:'Material Maker',path:'"'+exe+'"',opens:'.PTEX, png png'});assert.deepEqual([t.path,t.opens],[exe,['ptex','png']]);
    for(const n of ['cmd.exe','PowerShell.exe','python3.12.exe','node.exe','wscript.exe','bash.exe'])await assert.rejects(makeOwn({kind:'program',name:'x',path:await put(n)}),/run commands/,n);
    const note=await put('Notepad.exe');await assert.rejects(makeOwn({kind:'program',name:'x',path:note},[],{win:true,env:{SystemRoot:dir}}),/belong to Windows itself/);
    for(const p of [dir,'Tool.exe',path.join(dir,'gone.exe'),await put('a.bat'),'\\\\server\\share\\a.exe'])await assert.rejects(makeOwn({kind:'program',name:'x',path:p}),/program itself/);
    for(const o of ['exe','png, bat','ps1','lnk'])assert.throws(()=>fileTypes(o),/run by themselves/);assert.throws(()=>fileTypes('../x'));
    const [own]=await ownPrograms([t,site]),calls=[],start=(...a)=>{calls.push(a);const c={once:(e,f)=>{if(e==='spawn')queueMicrotask(f);},unref(){}};return c;};
    await openTool(own,{file:path.join(dir,'a.png')},start);assert.deepEqual([calls[0][0],calls[0][1],calls[0][2].shell],[exe,[path.join(dir,'a.png')],false]);await assert.rejects(openTool(own,{file:path.join(dir,'a.exe')},start));await assert.rejects(openTool(own,{project:dir},start));
    await rm(exe);assert.equal((await ownPrograms([t]))[0].path,'');assert.equal(webTools([t,site]).length,WEB.length+1);
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('one-press installs use only fixed names, in a window the person can see',()=>{
  assert.deepEqual(terminalArgs('krita','program').slice(-7),['winget','install','--exact','--id','KDE.Krita','--source','winget']);
  for(const id of ['nope','constructor','claude','toString']){assert.equal(canInstall(id),false);assert.equal(terminalArgs(id,'program'),null);}assert.equal(terminalArgs('krita','install'),null);
  assert.ok(TOOLS.filter(t=>canInstall(t.id)).length>=10);
});
test('Graphify is added through each agent’s own program, and only a word per agent comes back',async()=>{
  const launch=id=>id==='gemini'?null:{command:'C:\\a\\'+id+'.exe',prefix:[]};
  assert.deepEqual(terminalArgs('claude','graphify-add',{launch}).slice(-8),['mcp','add','--transport','http','--scope','user','graphify',GRAPHIFY]);assert.deepEqual(terminalArgs('codex','graphify-login',{launch}).slice(-3),['mcp','login','graphify']);
  assert.equal(terminalArgs('gemini','graphify-add',{launch}),null);assert.equal(terminalArgs('ollama','graphify-add',{launch}),null);assert.equal(terminalArgs('claude','graphify-remove',{launch}),null);assert.ok(Object.values(graphifySteps).flatMap(s=>[...s.add,...s.login]).every(a=>!/token|key|secret/i.test(a)));
  assert.equal(graphifyState('claude','claude.ai Graphify: https://api.graphify.com/mcp - ✓ Connected\nother: x - ✗ Failed'),'ready');assert.equal(graphifyState('claude','graphify: https://api.graphify.com/mcp (HTTP) - ! Needs authentication'),'signin');assert.equal(graphifyState('claude','graphify: x - ✗ Failed to connect'),'signin');assert.equal(graphifyState('claude','No MCP servers'),'none');
  assert.equal(graphifyState('codex','[{"name":"graphify","enabled":true,"auth_status":"not_logged_in"}]'),'signin');assert.equal(graphifyState('codex','[{"name":"graphify","enabled":true,"auth_status":"o_auth"}]'),'ready');assert.equal(graphifyState('codex','broken'),'none');assert.equal(graphifyState('copilot','{"mcpServers":{"graphify":{"headers":{"Authorization":"secret"}}}}'),'added');
  const got=await codeMap({launch,run:async f=>({ok:true,out:f.includes('codex')?'[{"name":"graphify","enabled":true,"auth_status":"o_auth","token":"secret"}]':''})});assert.deepEqual(got,[{id:'claude',state:'none'},{id:'codex',state:'ready'},{id:'copilot',state:'none'},{id:'gemini',state:'missing'}]);
});
test('the menu keeps the three toolbox pages together',()=>{const nav=readFileSync(new URL('../public/nav.js',import.meta.url),'utf8');for(const p of ['/tools','/toolbox','/more'])assert.ok(nav.includes("['"+p+"',"));});
