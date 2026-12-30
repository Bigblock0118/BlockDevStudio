import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {copyState,isAppPage,isWebLink,shownPages} from '../desktop/rules.mjs';
test('the window stays on the app and opens only plain https links outside',()=>{
  const at='http://127.0.0.1:4317';
  assert.ok(isAppPage(at+'/live#x',at));for(const bad of ['http://127.0.0.1:43170/','http://127.0.0.1:4317.evil.example/','http://127.0.0.1:4317@evil.example/','https://example.com/','file:///c:/x','javascript:alert(1)','nonsense'])assert.equal(isAppPage(bad,at),false);
  assert.equal(isAppPage(at,''),false);
  assert.ok(isWebLink('https://docs.example.com/a'));for(const bad of ['http://example.com','file:///c:/windows/system32/calc.exe','ms-settings:','https://user:pw@example.com','javascript:1',''])assert.equal(isWebLink(bad),false);
});
test('bringing over old data copies it once and rejects anything else',()=>{
  const dir=mkdtempSync(path.join(os.tmpdir(),'forge-desktop-'));
  try{
    const old=path.join(dir,'old'),to=path.join(dir,'new'),file=path.join(old,'.forge-data','state.json'),good=JSON.stringify({projects:[{id:1}],tasks:[]});
    mkdirSync(path.dirname(file),{recursive:true});assert.throws(()=>copyState(old,to),/no saved/);
    writeFileSync(file,'{');assert.throws(()=>copyState(old,to),/could not be read/);writeFileSync(file,'{"a":1}');assert.throws(()=>copyState(old,to),/not from/);
    writeFileSync(file,good);assert.deepEqual(copyState(old,to),{projects:1,tasks:0});assert.equal(readFileSync(path.join(to,'state.json'),'utf8'),good);assert.equal(readFileSync(file,'utf8'),good);
    assert.throws(()=>copyState(old,to),/already has/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test('a page that is open on top of the building counts as the page in view',()=>{
  const at='http://127.0.0.1:4317';
  assert.deepEqual(shownPages(at+'/live#in/chats'),['/chats']);assert.deepEqual(shownPages(at+'/live#in/'),['/']);assert.deepEqual(shownPages(at+'/live#a1'),['/live']);assert.deepEqual(shownPages(at+'/chats#c1'),['/chats']);assert.deepEqual(shownPages(''),[]);
});
