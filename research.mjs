// Looking at games on Steam, channels and videos on YouTube, and videos on TikTok. Only public pages are read,
// without a key or a sign-in. Nothing is ever posted, bought or changed there.
import {randomUUID} from 'node:crypto';
const fail=(message,status=400)=>Object.assign(Error(message),{status});
const words=(v,max)=>typeof v==='string'?v.replace(/[\s\p{Cc}]+/gu,' ').trim().slice(0,max):'';
const count=v=>Number.isSafeInteger(v)&&v>=0?v:null;
const ENTITIES={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"};
const plain=(v,max)=>words(String(v??'').replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w{2,5}));/gi,(all,d,h,n)=>{if(n)return ENTITIES[n.toLowerCase()]??all;const c=d?Number(d):parseInt(h,16);return c>0&&c<=0x10ffff?String.fromCodePoint(c):'';}),max);
const parts=v=>(Array.isArray(v)?v:[]).map(x=>words(typeof x==='string'?x:x?.description,60)).filter(Boolean).slice(0,6);
export const KEEP=300,NOTE=1000;

// Steam's store allows about 200 looks in five minutes, so an answer is used again for a while.
const kept=new Map(),FRESH=10*60e3,BIG=3*1024*1024;
export const forgetAnswers=()=>kept.clear();
function once(key,read){
  const old=kept.get(key);if(old&&(old.busy||Date.now()-old.at<FRESH))return old.result;
  const me={at:Date.now(),busy:true};me.result=read().finally(()=>{me.busy=false;me.at=Date.now();});me.result.catch(()=>{if(kept.get(key)===me)kept.delete(key);});
  kept.delete(key);kept.set(key,me);if(kept.size>400)kept.delete(kept.keys().next().value);return me.result;
}
async function load(address,site,get){
  let r;try{r=await get(address,{signal:AbortSignal.timeout(12000),redirect:'error',headers:{Accept:'application/json, application/xml, text/xml, text/html'}});}catch{throw fail(site+' could not be reached. Check your internet connection and try again.',502);}
  if(r.status===429||r.status===403&&site==='Steam')throw fail(site+' asks to slow down. Wait a few minutes and try again.',503);
  if(!r.ok)throw Object.assign(fail(site+' did not answer this (error '+r.status+'). Try again later.',502),{code:r.status});
  try{let size=0;const all=[];for await(const chunk of r.body){size+=chunk.length;if(size>BIG)throw Error();all.push(chunk);}return Buffer.concat(all).toString('utf8');}catch{throw fail(site+' sent something that could not be read.',502);}
}
const readJson=(text,site)=>{try{const d=JSON.parse(text);if(d&&typeof d==='object')return d;}catch{}throw fail(site+' sent something that could not be read.',502);};

// ---- Reading a link a person pasted. Only these sites, and only the number or name inside is used.
export function readLink(text){
  const v=words(text,500);if(/^UC[\w-]{22}$/.test(v))return {kind:'channel',ref:v};let u;try{u=new URL(/^https?:\/\//i.test(v)?v:'https://'+v);}catch{return null;}
  if(u.username||u.password||u.port||!['http:','https:'].includes(u.protocol))return null;const host=u.hostname.toLowerCase().replace(/^(www|m)\./,''),at=u.pathname;let m;
  if(host==='store.steampowered.com'&&(m=at.match(/^\/app\/(\d{1,10})(?:\/|$)/)))return {kind:'steam',ref:String(Number(m[1]))};
  if(['youtube.com','youtu.be','youtube-nocookie.com'].includes(host)){
    const id=host==='youtu.be'?at.slice(1).split('/')[0]:at==='/watch'?u.searchParams.get('v'):at.match(/^\/(?:shorts|live|embed)\/([^/]+)/)?.[1];if(/^[\w-]{11}$/.test(id||''))return {kind:'video',ref:id};
    if(m=at.match(/^\/channel\/(UC[\w-]{22})(?:\/|$)/))return {kind:'channel',ref:m[1]};if(m=at.match(/^\/(@[^/?#\s]{1,100}|(?:c|user)\/[^/?#\s]{1,100})(?:\/|$)/))return {kind:'handle',ref:m[1]};return null;
  }
  if(host==='tiktok.com'){if(m=at.match(/^\/@([\w.]{1,40})\/video\/(\d{5,25})\/?$/))return {kind:'tiktok',ref:m[2],by:m[1]};if(m=at.match(/^\/@([\w.]{1,40})\/?$/))return {kind:'account',ref:m[1].toLowerCase()};if(/^\/t\//.test(at))return {kind:'short'};return null;}
  return ['vm.tiktok.com','vt.tiktok.com'].includes(host)?{kind:'short'}:null;
}
export const pageOf=i=>i.kind==='steam'?'https://store.steampowered.com/app/'+i.ref+'/':i.kind==='video'?'https://www.youtube.com/watch?v='+i.ref:i.kind==='channel'?'https://www.youtube.com/channel/'+i.ref:i.kind==='tiktok'?'https://www.tiktok.com/@'+i.by+'/video/'+i.ref:'https://www.tiktok.com/@'+i.ref;

// ---- Steam
const steamPicture=v=>{try{const u=new URL(v);return u.protocol==='https:'&&!u.port&&/^[\w.-]+\.steamstatic\.com$/.test(u.hostname)?u.href:'';}catch{return '';}};
export async function findGames(q,{get=fetch}={}){
  const text=words(q,80);if(text.length<2)throw fail('Type at least two letters.');
  return once('find '+text.toLowerCase(),async()=>{
    const d=readJson(await load('https://store.steampowered.com/api/storesearch/?l=english&cc=us&term='+encodeURIComponent(text),'Steam',get),'Steam');
    return (Array.isArray(d.items)?d.items:[]).filter(i=>count(i?.id)&&words(i.name,200)).slice(0,20).map(i=>({id:String(i.id),name:words(i.name,200),price:count(i.price?.final)!==null?(i.price.final/100).toLocaleString('en-US',{style:'currency',currency:/^[A-Z]{3}$/.test(i.price.currency)?i.price.currency:'USD'}):'',picture:steamPicture(i.tiny_image)}));
  });
}
// The store page is needed. Reviews and players come from two other places, and a gap there is shown as unknown.
export async function readGame(id,{get=fetch}={}){
  if(!/^[1-9]\d{0,9}$/.test(String(id)))throw fail('That is not a game on Steam.');
  return once('game '+id,async()=>{
    const ask=encodeURIComponent(JSON.stringify({appid:Number(id),languages:['all'],purchase_type:1,num_per_page:1})),maybe=(address,pick)=>load(address,'Steam',get).then(t=>pick(readJson(t,'Steam'))).catch(()=>null);
    const [store,reviews,players]=await Promise.all([load('https://store.steampowered.com/api/appdetails?l=english&cc=us&appids='+id,'Steam',get),
      maybe('https://api.steampowered.com/IUserReviewsService/GetAppReviews/v1/?input_json='+ask,d=>{const s=(d.response||d).query_summary,total=count(s?.total_reviews),good=count(s?.total_positive);return total===null||good===null||good>total?null:{total,percent:total?Math.floor(good/total*100):null,says:words(s.review_score_desc,60)};}),
      maybe('https://api.steampowered.com/ISteamUserStats/GetNumberOfCurrentPlayers/v1/?appid='+id,d=>d.response?.result===1?count(d.response.player_count):null)]);
    const found=readJson(store,'Steam')[id],d=found?.data;if(found?.success!==true||!d)throw fail('Steam shows no store page for this game. It may be hidden, removed or not sold in the United States.',404);
    return {id:String(id),name:words(d.name,200)||'Game '+id,about:plain(d.short_description,400),picture:steamPicture(d.header_image),price:d.is_free===true?'Free':words(d.price_overview?.final_formatted,30),off:count(d.price_overview?.discount_percent)||0,soon:d.release_date?.coming_soon===true,released:words(d.release_date?.date,40),by:parts(d.developers).join(', '),kinds:parts(d.genres),reviews,players,at:new Date().toISOString()};
  });
}

// ---- YouTube and TikTok
export async function readChannel(id,{get=fetch}={}){
  if(!/^UC[\w-]{22}$/.test(String(id)))throw fail('That is not a YouTube channel.');
  return once('channel '+id,async()=>{
    let xml;try{xml=await load('https://www.youtube.com/feeds/videos.xml?channel_id='+id,'YouTube',get);}catch(e){throw e.code?fail('YouTube’s list of new videos is not answering for this channel. That list has gaps some days, also for channels that are fine. Try again later, or open the channel.',502):e;}
    if(!/<feed[\s>]/.test(xml))throw fail('YouTube sent something that could not be read.',502);
    const tag=(s,name)=>s.match(new RegExp('<'+name+'>([^<]*)</'+name+'>'))?.[1],[head,...entries]=xml.split('<entry>');
    return {id,name:plain(tag(head,'title'),120)||'YouTube channel',videos:entries.map(e=>({id:tag(e,'yt:videoId'),name:plain(tag(e,'title'),200),at:Number.isFinite(Date.parse(tag(e,'published')))?new Date(tag(e,'published')).toISOString():'',views:count(Number(e.match(/<media:statistics views="(\d{1,15})"/)?.[1]??NaN))})).filter(v=>/^[\w-]{11}$/.test(v.id||'')&&v.name).slice(0,15)};
  });
}
// An address with @ only names a channel. The channel's public page gives its number in one fixed place.
const channelOf=(name,get)=>once('name '+name.toLowerCase(),async()=>{
  const id=(await load('https://www.youtube.com/'+name,'YouTube',get)).match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})">/)?.[1];if(!id)throw fail('no number');return id;
});
async function aboutVideo(address,site,get){const d=readJson(await load(address,site,get),site);return {name:words(d.title,200),by:words(d.author_name,80)};}

// Turns what a person typed into something to keep. An unknown name never blocks a TikTok link, since its number is enough to play it.
export async function lookUp(text,{get=fetch}={}){
  let l=readLink(text);if(!l)throw fail('That link is not one this page knows. Paste the full address of a Steam store page, a YouTube video or channel, or a TikTok video or account.');
  if(l.kind==='handle')try{l={kind:'channel',ref:await channelOf(l.ref,get)};}catch{throw fail('YouTube did not say which channel that address is. Check the address and try again, or open the channel, choose “more” beside its description, then Share channel and Copy channel ID, and paste that ID here.');}
  if(l.kind==='short')throw fail('That is a short TikTok link. Open it in your browser and copy the full address from the top.');
  if(l.kind==='steam'){const g=await readGame(l.ref,{get});return {...l,name:g.name,by:g.by};}
  if(l.kind==='channel')return {...l,name:(await readChannel(l.ref,{get})).name,by:''};
  if(l.kind==='video')try{const v=await aboutVideo('https://www.youtube.com/oembed?format=json&url='+encodeURIComponent(pageOf(l)),'YouTube',get);return {...l,name:v.name||'YouTube video',by:v.by};}catch(e){throw [400,401,403,404].includes(e.code)?fail('YouTube does not show this video to everyone, or it is gone.',404):e;}
  if(l.kind==='tiktok'){const v=await aboutVideo('https://www.tiktok.com/oembed?url='+encodeURIComponent(pageOf(l)),'TikTok',get).catch(()=>({}));return {...l,name:v.name||'Video by @'+l.by};}
  return {...l,name:'@'+l.ref,by:''};
}
export const newItem=(found,{note='',projectId=''}={})=>({id:randomUUID().slice(0,12),kind:found.kind,ref:found.ref,by:found.by||'',name:found.name,note,projectId,at:new Date().toISOString()});
