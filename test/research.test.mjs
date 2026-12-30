import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {findGames,forgetAnswers,lookUp,pageOf,readChannel,readGame,readLink} from '../research.mjs';
import {asked,get} from './research-web.mjs';
const UC='UC'+'a'.repeat(21)+'1',DOWN='UC'+'a'.repeat(21)+'0',json=v=>new Response(JSON.stringify(v));

test('only links to a game, video, channel or account are read, and only their number or name is used',()=>{
  for(const [link,want] of [['https://store.steampowered.com/app/413150/Stardew_Valley/?x=1',{kind:'steam',ref:'413150'}],['store.steampowered.com/app/0413150',{kind:'steam',ref:'413150'}],['https://www.youtube.com/watch?v=jNQXAC9IVRw&t=3',{kind:'video',ref:'jNQXAC9IVRw'}],['https://youtu.be/jNQXAC9IVRw?si=a',{kind:'video',ref:'jNQXAC9IVRw'}],['https://m.youtube.com/shorts/jNQXAC9IVRw',{kind:'video',ref:'jNQXAC9IVRw'}],['https://www.youtube.com/channel/'+UC+'/videos',{kind:'channel',ref:UC}],[UC,{kind:'channel',ref:UC}],['https://www.youtube.com/@name',{kind:'handle',ref:'@name'}],['https://www.tiktok.com/@a.b_1/video/6718335390845095173?is=1',{kind:'tiktok',ref:'6718335390845095173',by:'a.b_1'}],['https://www.tiktok.com/@Dev',{kind:'account',ref:'dev'}],['https://vm.tiktok.com/abc/',{kind:'short'}]])assert.deepEqual(readLink(link),want,link);
  for(const link of ['','hello world','https://evil.example/app/413150','https://store.steampowered.com.evil.example/app/1','https://store.steampowered.com@evil.example/app/1','https://user:p@store.steampowered.com/app/1','https://store.steampowered.com:444/app/1','javascript:alert(1)','file:///app/1','https://youtu.be/short','https://www.youtube.com/watch?v=<script>12','https://www.tiktok.com/@a/video/x','https://www.tiktok.com/@a/../b'.replace('/../','/x/')])assert.equal(readLink(link),null,link);
});
test('Steam answers are checked, reused for a while, and a gap is shown as unknown',async()=>{
  forgetAnswers();asked.length=0;const games=await findGames('Stardew & x',{get});assert.match(asked[0],/term=Stardew%20%26%20x$/);assert.deepEqual(games.map(g=>[g.id,g.price,g.picture]),[['413150','$14.99','https://shared.akamai.steamstatic.com/s.jpg'],['2','','']]);
  await assert.rejects(findGames('a',{get}),/two letters/);
  const [g]=await Promise.all([readGame('413150',{get}),readGame('413150',{get})]);assert.equal(asked.filter(a=>a.includes('appdetails')).length,1,'asked once');
  assert.equal(g.about,'You\'ve inherited your grandfather\'s old farm & more.');assert.deepEqual(g.reviews,{total:1000,percent:98,says:'Overwhelmingly Positive'});assert.equal(g.players,51234);assert.equal(g.price,'$14.99');
  assert.deepEqual(JSON.parse(new URL(asked.find(a=>a.includes('GetAppReviews'))).searchParams.get('input_json')),{appid:413150,languages:['all'],purchase_type:1,num_per_page:1});
  await assert.rejects(readGame('404',{get}),e=>e.status===404);await assert.rejects(readGame('1/../2',{get}),/not a game/);
  forgetAnswers();const half=await readGame('5',{get:async a=>a.includes('appdetails')?get(a):new Response('',{status:500})});assert.equal(half.reviews,null);assert.equal(half.players,null);
  forgetAnswers();let n=0;const slow=async()=>{n++;return new Response('',{status:429});};await assert.rejects(readGame('6',{get:slow}),e=>e.status===503&&/slow down/.test(e.message));await assert.rejects(readGame('6',{get:slow}));assert.ok(n>=4,'a failure is not remembered');
  forgetAnswers();await assert.rejects(findGames('big',{get:async()=>new Response('x'.repeat(4*1024*1024))}),/could not be read/);await assert.rejects(findGames('odd',{get:async()=>new Response('<html>')}),/could not be read/);await assert.rejects(findGames('off',{get:async()=>{throw Error('secret');}}),e=>e.status===502&&!/secret/.test(e.message));
  let how;await findGames('safe',{get:async(a,o)=>{how=o;return json({items:[]});}});assert.equal(how.redirect,'error');assert.ok(how.signal);
});
test('YouTube and TikTok links become items with names, and gaps say what to do',async()=>{
  forgetAnswers();const c=await readChannel(UC,{get});assert.equal(c.name,'Dev & Log');assert.deepEqual(c.videos.map(v=>[v.id,v.name,v.views]).slice(0,2),[['jNQXAC9IVRw','Making a <trap>',1200],['aaaaaaaaaa1','Second',1]]);
  await assert.rejects(readChannel(DOWN,{get}),/gaps some days/);
  const v=await lookUp('https://youtu.be/jNQXAC9IVRw',{get});assert.equal(v.name,'Me at the zoo');assert.equal(v.by,'jawed');await assert.rejects(lookUp('https://youtu.be/gone_video_',{get}),e=>e.status===404);
  const t=await lookUp('https://www.tiktok.com/@dev/video/12345600000',{get});assert.equal(t.name,'Video by @dev');assert.equal(pageOf(t),'https://www.tiktok.com/@dev/video/12345600000');assert.equal((await lookUp('https://www.tiktok.com/@dev/video/123456',{get})).name,'Cozy dev day');
  await assert.rejects(lookUp('https://www.youtube.com/@name',{get}),/Copy channel ID/);
  let seen='';const page=a=>a==='https://www.youtube.com/@Dev.Log'?(seen=a,new Response('<html><link rel="canonical" href="https://www.youtube.com/channel/'+UC+'"></html>')):get(a),named=await lookUp('youtube.com/@Dev.Log/videos?x=1',{get:page});assert.equal(seen,'https://www.youtube.com/@Dev.Log');assert.deepEqual([named.kind,named.ref,named.name],['channel',UC,'Dev & Log']);
await assert.rejects(lookUp('https://vm.tiktok.com/x',{get}),/full address/);await assert.rejects(lookUp('https://evil.example',{get}),/not one this page knows/);
});
test('the page keeps, notes and removes items, and only it may show outside pictures and players',async()=>{
  const data=await mkdtemp(path.join(os.tmpdir(),'forge-research-')),port=await new Promise(r=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>r(p));});}),url='http://127.0.0.1:'+port,root=fileURLToPath(new URL('..',import.meta.url));
  const child=spawn(process.execPath,['--import',pathToFileURL(path.join(root,'test','research-web.mjs')).href,'server.mjs'],{cwd:root,env:{...process.env,FORGE_DATA_DIR:data,FORGE_PORT:String(port)},stdio:'ignore'});
  try{
    let token;for(let i=0;i<100&&!token;i++){try{token=(await (await fetch(url+'/api/bootstrap')).json()).token;}catch{}if(!token)await new Promise(r=>setTimeout(r,100));}
    const api=async(at,b)=>{const r=await fetch(url+at,{method:b?'POST':'GET',headers:{'X-Forge-Token':token,'Content-Type':'application/json'},body:b&&JSON.stringify(b)});return {status:r.status,...await r.json()};};
    assert.equal((await fetch(url+'/api/research')).status,403);
    assert.equal((await api('/api/research',{link:'https://store.steampowered.com/app/413150/'})).status,201);assert.equal((await api('/api/research',{link:'store.steampowered.com/app/413150'})).status,409);
    assert.equal((await api('/api/research',{link:'https://evil.example/'})).status,400);assert.equal((await api('/api/research',{link:'https://youtu.be/jNQXAC9IVRw',projectId:'nope'})).status,404);
    let {items}=await api('/api/research');assert.equal(items.length,1);assert.equal(items[0].name,'Stardew Valley');assert.equal(items[0].url,'https://store.steampowered.com/app/413150/');
    assert.equal((await api('/api/research/'+items[0].id,{note:'x'.repeat(1001)})).status,400);assert.equal((await api('/api/research/'+items[0].id,{note:' Good fishing '})).status,200);
    items=JSON.parse(await readFile(path.join(data,'state.json'),'utf8')).research;assert.equal(items[0].note,'Good fishing');
    assert.equal((await api('/api/research/game/413150')).players,51234);assert.equal((await api('/api/research/'+items[0].id,{remove:true})).status,200);assert.equal((await api('/api/research')).items.length,0);assert.equal((await api('/api/research/'+items[0].id,{note:''})).status,404);
    const page=(await fetch(url+'/research')).headers.get('content-security-policy');assert.match(page,/frame-src https:\/\/www\.youtube-nocookie\.com https:\/\/www\.tiktok\.com;/);assert.match(page,/script-src 'self';/);assert.doesNotMatch((await fetch(url+'/')).headers.get('content-security-policy'),/youtube|steam|tiktok/);
  }finally{const gone=new Promise(r=>child.once('exit',r));child.kill();await gone;await rm(data,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
});
