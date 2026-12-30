// Stands in for Steam, YouTube and TikTok, so tests never reach them. Loaded with node --import.
const game={type:'game',name:'Stardew Valley',is_free:false,short_description:'You&#39;ve inherited your grandfather&#x27;s old farm &amp; more.',header_image:'https://shared.akamai.steamstatic.com/header.jpg',developers:['ConcernedApe'],genres:[{description:'Indie'},{description:'RPG'}],price_overview:{final_formatted:'$14.99',discount_percent:0},release_date:{coming_soon:false,date:'Feb 26, 2016'}};
const entry=(id,name,views)=>'<entry><yt:videoId>'+id+'</yt:videoId><title>'+name+'</title><published>2026-12-20T10:00:00+00:00</published><media:group><media:community><media:statistics views="'+views+'"/></media:community></media:group></entry>';
export const asked=[];
export const answer=address=>{
  const u=new URL(address),q=u.searchParams,at=u.hostname+u.pathname;asked.push(address);
  if(at==='store.steampowered.com/api/storesearch/')return q.get('term')==='nothing'?{total:0,items:[]}:{items:[{id:413150,name:'Stardew Valley',price:{currency:'USD',final:1499},tiny_image:'https://shared.akamai.steamstatic.com/s.jpg'},{id:2,name:'Free one',tiny_image:'https://evil.example/x.jpg'},{id:'x',name:'Bad'}]};
  if(at==='store.steampowered.com/api/appdetails')return {[q.get('appids')]:q.get('appids')==='404'?{success:false}:{success:true,data:game}};
  if(at==='api.steampowered.com/IUserReviewsService/GetAppReviews/v1/')return {response:{query_summary:{review_score_desc:'Overwhelmingly Positive',total_positive:985,total_reviews:1000}}};
  if(at==='api.steampowered.com/ISteamUserStats/GetNumberOfCurrentPlayers/v1/')return {response:{player_count:51234,result:1}};
  if(at==='www.youtube.com/feeds/videos.xml')return q.get('channel_id').endsWith('0')?404:'<?xml version="1.0"?><feed xmlns="x"><title>Dev &amp; Log</title>'+entry('jNQXAC9IVRw','Making a &lt;trap&gt;',1200)+entry('bad','No','1')+entry('aaaaaaaaaa1','Second',1)+entry('aaaaaaaaaa2','Third',30)+entry('aaaaaaaaaa3','Fourth',44)+'</feed>';
  if(at==='www.youtube.com/oembed')return q.get('url').endsWith('gone_video_')?404:{title:'Me at the zoo',author_name:'jawed'};
  if(at==='www.tiktok.com/oembed')return q.get('url').endsWith('00000')?500:{title:'Cozy dev day',author_name:'x'};
  throw Error('Unexpected address '+address);
};
const real=globalThis.fetch;
export const get=async address=>{const a=answer(address);return typeof a==='number'?new Response('',{status:a}):new Response(typeof a==='string'?a:JSON.stringify(a));};
globalThis.fetch=(address,o)=>/^http:\/\/127\.0\.0\.1[:/]/.test(String(address))?real(address,o):get(String(address));
