import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,readdir,readFile,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const root=new URL('../',import.meta.url),read=f=>readFile(new URL('public/'+f,root),'utf8');

test('every page in the menu can open on top of the building, and the shelf leads only to pages that exist',async()=>{
  const [nav,panel,live]=await Promise.all(['nav.js','panel.js','live.js'].map(read)),named=new Set([...panel.match(/NAMES=\{(.*?)\};/)[1].matchAll(/'(\/\w*)':/g)].map(m=>m[1]));
  for(const [,to] of nav.match(/pages=\[(.*?)\],here/)[1].matchAll(/\['(\/\w*)'/g))if(to!=='/live')assert.ok(named.has(to),'the panel does not know '+to);
  const links=[...panel.match(/GROUPS=\[([\s\S]*?)\]\]\]\];/)[1].matchAll(/'(\/\w*)(?:#[^']*)?','(\w+)','#/g)];assert.ok(links.length>10);
  for(const [,to,icon] of links){assert.ok(named.has(to),to);assert.match(panel,new RegExp('\\b'+icon+":'"));}
  for(const [,to] of live.match(/doors=\{(.*?)\}/)[1].matchAll(/'(\/\w+)/g))assert.ok(named.has(to),to);
  for(const [,rows] of panel.matchAll(/^    \w+:'([.#+o|]+)',?/gm))assert.ok(rows.split('|').length===10&&rows.split('|').every(r=>r.length===10),rows);
});

test('every page follows the one page width, so widescreens are used everywhere',async()=>{
  const files=(await readdir(new URL('public/',root))).filter(f=>f.endsWith('.css')),fixed=[];
  for(const f of files)if(/1400px/.test((await read(f)).replace('--page:1400px','')))fixed.push(f);
  assert.deepEqual(fixed,[]);assert.match(await read('theme.css'),/min-width:1700px\)\{:root\{--page:100%\}\}/);
  assert.match(await read('live.html'),/<div id="side"><div id="people">/);
});

test('only the app itself may frame its pages, and the first page follows the setting',async()=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'forge-panel-')),port=4391,url='http://127.0.0.1:'+port,child=spawn(process.execPath,['server.mjs'],{cwd:root,env:{...process.env,FORGE_PORT:String(port),FORGE_DATA_DIR:dir},stdio:'ignore'});
  try{
    let token='';for(let i=0;i<100&&!token;i++)try{token=(await (await fetch(url+'/api/bootstrap')).json()).token;}catch{await new Promise(r=>setTimeout(r,100));}
    for(const page of ['/','/live','/studio','/research','/settings']){const h=(await fetch(url+page)).headers;assert.equal(h.get('x-frame-options'),'SAMEORIGIN');assert.match(h.get('content-security-policy'),/frame-ancestors 'self'/);}
    for(const other of ['/nav.js','/api/bootstrap']){const h=(await fetch(url+other)).headers;assert.equal(h.get('x-frame-options'),'DENY');assert.match(h.get('content-security-policy'),/frame-ancestors 'none'/);}
    const call=(b)=>fetch(url+'/api/settings',{method:b?'POST':'GET',headers:{'X-Forge-Token':token,'Content-Type':'application/json'},body:b&&JSON.stringify(b)});
    assert.equal((await (await call()).json()).start,'building');assert.equal((await (await call({start:'home'})).json()).start,'home');assert.equal((await call({start:'/evil'})).status,400);
  }finally{child.kill();await new Promise(r=>child.once('exit',r));await rm(dir,{recursive:true,force:true});}
});
