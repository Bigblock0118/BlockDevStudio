// Looks at 3D models, pictures, sound and video from a project, a vault or a file library. Only a library takes new files.
import {maker} from './make.js';
import {badge,NAMES,reviewBox} from './review.js';
const $=id=>document.getElementById(id),el=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
const kinds=[['model','3D models','◆'],['picture','Images','▣'],['sound','Audio','♪'],['video','Video','▶'],['other','Documents and other','▤']],PAGE=80;
const say=t=>{$('notice').textContent=t||'';$('notice').hidden=!t;},size=n=>n>=1e9?(n/1e9).toFixed(1)+' GB':n>=1e6?(n/1e6).toFixed(1)+' MB':Math.max(1,Math.round(n/1e3))+' KB',num=n=>n.toLocaleString();
const button=(text,fn)=>{const b=el('button','',text);b.type='button';b.onclick=()=>fn(b);return b;};
const tick=(text,on,fn)=>{const l=el('label'),i=el('input');i.type='checkbox';i.checked=on;i.onchange=()=>fn(i.checked);l.append(i,text);return l;};
const pick=(name,list,value,fn)=>{const s=el('select');s.setAttribute('aria-label',name);s.append(...list.map(([v,t])=>new Option(t,v)));s.value=value;s.onchange=()=>fn(s.value);return s;};
let seek=null,token='',place='',kind='model',asked='',items=[],shown=PAGE,from='',current=null,kept=null,turn=0;
async function api(url,method='GET',body){if(!token)token=(await (await fetch('/api/bootstrap')).json()).token;const r=await fetch(url,{method,body,headers:{'X-Forge-Token':token}}),d=await r.json();if(!r.ok)throw Error(d.error||'That did not work.');return d;}
const types={model:/\.glb$/i,picture:/\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i,sound:/\.(mp3|wav|ogg|m4a|flac)$/i,video:/\.(mp4|webm|mov|m4v|ogv)$/i},isLibrary=()=>from.startsWith('library/');
const fileUrl=i=>'/studio-files/'+i.from+'?path='+encodeURIComponent(i.path)+'&v='+Math.round(i.changed||0); // A saved edit gets a new address, so an old copy is never shown.
const clock=s=>!Number.isFinite(s)?'':s<10?s.toFixed(2)+' s':Math.floor(s/60)+':'+String((s%60).toFixed(1)).padStart(4,'0');

// Each viewer fills a pane and gives back a function that stops it.
const views={
  async other(item,p){p.view.classList.add('plain');p.view.append(el('p','note','There is no preview for this kind of file. Open it with the program that made it. It is in '+place+' under '+item.path+'.'));p.facts([]);},
  async model(item,p){
    const T=await import('./vendor/three.js');if(p.gone)return;
    const canvas=el('canvas','three');canvas.tabIndex=0;canvas.setAttribute('role','img');canvas.setAttribute('aria-label','3D view of '+item.title+'. Use the arrow keys to turn it, plus and minus to zoom.');
    let renderer;try{renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true});}catch{throw Error('This computer could not start 3D drawing.');}
    p.stop(()=>{renderer.dispose();renderer.forceContextLoss();});p.view.append(canvas);renderer.setPixelRatio(Math.min(devicePixelRatio,2));
    const scene=new T.Scene(),camera=new T.PerspectiveCamera(40,1,.01,1000),orbit=new T.OrbitControls(camera,canvas),sky=new T.HemisphereLight(0xffffff,0x666677,1.3),sun=new T.DirectionalLight(0xffffff,1.7);orbit.enableDamping=!matchMedia('(prefers-reduced-motion: reduce)').matches;scene.add(sky,sun);p.stop(()=>orbit.dispose());
    // Only the file itself and what is packed inside it may load, never an address written in the file.
    const manager=new T.LoadingManager();manager.setURLModifier(u=>/^(blob:|data:)/.test(u)||u===fileUrl(item)?u:'data:,');
    const gltf=await new T.GLTFLoader(manager).loadAsync(fileUrl(item)).catch(()=>{throw Error('This model could not be opened. It may be damaged, or packed in a way the viewer cannot read, such as Draco.');});if(p.gone)return;
    const model=gltf.scene;scene.add(model);const box=new T.Box3().setFromObject(model),dim=box.getSize(new T.Vector3()),mid=box.getCenter(new T.Vector3()),far=Math.max(dim.x,dim.y,dim.z)||1;
    let triangles=0,parts=0;const mats=new Set(),pics=new Set(),geos=new Set();model.traverse(o=>{if(!o.isMesh)return;parts++;const g=o.geometry;geos.add(g);triangles+=(g.index?g.index.count:g.attributes.position?.count||0)/3*(o.isInstancedMesh?o.count:1);for(const m of [o.material].flat()){mats.add(m);for(const v of Object.values(m))if(v?.isTexture)pics.add(v);}});
    p.stop(()=>{for(const x of [...geos,...mats,...pics])x.dispose();});
    const grid=new T.GridHelper(far*2.4,12,0x888888,0x888888);grid.material.transparent=true;grid.material.opacity=.35;grid.position.set(mid.x,box.min.y,mid.z);scene.add(grid);p.stop(()=>{grid.geometry.dispose();grid.material.dispose();});
    const home=()=>{camera.near=far/500;camera.far=far*60;camera.updateProjectionMatrix();orbit.target.copy(mid);camera.position.copy(mid).add(new T.Vector3(.9,.55,1.25).multiplyScalar(far*1.35));orbit.update();draw=true;};
    let draw=true,mixer=null,action=null,playing=false,spin=false;let before=performance.now();const light=v=>{const a=v*Math.PI/180;sun.position.copy(mid).add(new T.Vector3(Math.cos(a),.9,Math.sin(a)).multiplyScalar(far*3));sun.target.position.copy(mid);sun.target.updateMatrixWorld();draw=true;};
    orbit.addEventListener('change',()=>draw=true);home();light(40);
    const fit=new ResizeObserver(()=>{const w=p.view.clientWidth,h=p.view.clientHeight;if(!w||!h)return;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();draw=true;});fit.observe(p.view);p.stop(()=>fit.disconnect());
    canvas.onkeydown=e=>{const by={ArrowLeft:[-.15,0],ArrowRight:[.15,0],ArrowUp:[0,-.12],ArrowDown:[0,.12]}[e.key],zoom={'+':.85,'=':.85,'-':1.18}[e.key];if(!by&&!zoom)return;e.preventDefault();const s=new T.Spherical().setFromVector3(camera.position.clone().sub(orbit.target));if(by){s.theta+=by[0];s.phi=Math.max(.05,Math.min(3.09,s.phi+by[1]));}else s.radius*=zoom;camera.position.setFromSpherical(s).add(orbit.target);orbit.update();draw=true;};
    renderer.setAnimationLoop(()=>{const t=performance.now(),d=Math.min(.1,(t-before)/1000);before=t;if(mixer&&playing){mixer.update(d);draw=true;}orbit.autoRotate=spin;orbit.update(d);if(draw){draw=false;renderer.render(scene,camera);}});p.stop(()=>renderer.setAnimationLoop(null));
    const range=el('label'),r=el('input');r.type='range';r.min=0;r.max=360;r.value=40;r.oninput=()=>light(Number(r.value));range.append('Light',r);
    p.tools.append(button('Reset view',home),range,tick('Grid',true,v=>{grid.visible=v;draw=true;}),tick('Wireframe',false,v=>{for(const m of mats)m.wireframe=v;draw=true;}),tick('Turn by itself',false,v=>spin=v));
    if(gltf.animations.length){mixer=new T.AnimationMixer(model);const play=button('Play',()=>{playing=!playing;play.textContent=playing?'Pause':'Play';}),use=n=>{action?.stop();action=mixer.clipAction(gltf.animations[n]);action.play();mixer.update(0);draw=true;};use(0);p.tools.append(pick('Animation',gltf.animations.map((a,i)=>[i,(a.name||'Animation '+(i+1))+', '+a.duration.toFixed(1)+' s']),'0',use),play);p.stop(()=>mixer.stopAllAction());}
    const m=n=>n<.01?(n*1000).toFixed(1)+' mm':n<1?(n*100).toFixed(1)+' cm':n.toFixed(2)+' m';
    p.facts([['Size',m(dim.x)+' wide, '+m(dim.y)+' high, '+m(dim.z)+' deep'],['Triangles',num(Math.round(triangles))],['Parts',num(parts)],['Materials',num(mats.size)],['Textures',pics.size?num(pics.size)+', largest '+Math.max(...[...pics].map(t=>Math.max(t.image?.width||0,t.image?.height||0)))+' px':'None'],['Animations',num(gltf.animations.length)],...(!pics.size&&![...geos].some(g=>g.attributes.color)&&[...mats].every(m=>{const c=m.color;return !c||Math.max(c.r,c.g,c.b)-Math.min(c.r,c.g,c.b)<.02;})?[['Color','This file has no colors of its own']]:[])]);
  },
  async picture(item,p){
    const img=el('img','fit');img.alt=item.title;p.view.classList.add('pictures','check');p.view.append(img);await new Promise((r,j)=>{img.onload=r;img.onerror=()=>j(Error('This picture could not be opened.'));img.src=fileUrl(item);});if(p.gone)return;
    const w=img.naturalWidth,h=img.naturalHeight;let sharp=Math.max(w,h)<=256;img.classList.toggle('sharp',sharp);
    const zoom=v=>{img.classList.toggle('fit',v==='fit');img.style.width=v==='fit'?'':w*Number(v)+'px';if(v==='fit'&&sharp&&Math.max(w,h)<200)img.style.width=w*Math.max(1,Math.floor(Math.min(p.view.clientWidth/w,p.view.clientHeight/h)))+'px';};zoom('fit');
    p.tools.append(pick('Zoom',[['fit','Fit'],['1','100%'],['2','200%'],['4','400%'],['8','800%']],'fit',zoom),pick('Background',[['check','See-through pattern'],['dark','Dark'],['light','Light']],'check',v=>{p.view.classList.remove('check','dark','light');p.view.classList.add(v);}),tick('Sharp pixels',sharp,v=>{sharp=v;img.classList.toggle('sharp',v);}));
    p.facts([['Size',w&&h?w+' × '+h+' px':'Set by the page'],...(w&&h&&[w,h].every(n=>(n&(n-1))===0)?[['Texture','Sides are powers of two']]:[])]);
  },
  async sound(item,p){
    // Long music is played as it loads. Unpacking all of it to draw the sound would take hundreds of megabytes.
    const probe=el('audio');probe.preload='metadata';const long=await new Promise(r=>{probe.onloadedmetadata=()=>r(probe.duration);probe.onerror=()=>r(0);probe.src=fileUrl(item);});if(p.gone){probe.removeAttribute('src');return;}
    if(long>480||item.size>80e6){probe.controls=true;p.view.classList.add('plain');p.view.append(probe,el('p','note','This one is long, so it is played without drawing it.'));p.hush=()=>probe.pause();p.stop(()=>{probe.pause();probe.removeAttribute('src');probe.load();});p.tools.append(tick('Loop',false,v=>probe.loop=v));p.facts([['Length',clock(probe.duration)]]);return;}probe.removeAttribute('src');
    p.view.classList.add('sound');const res=await fetch(fileUrl(item));if(!res.ok)throw Error('This sound could not be opened.');const ctx=new AudioContext();p.stop(()=>ctx.close().catch(()=>{}));let data;try{data=await ctx.decodeAudioData(await res.arrayBuffer());}catch{throw Error('This sound could not be read.');}if(p.gone)return;
    const canvas=el('canvas'),c=canvas.getContext('2d'),len=data.duration;p.view.append(canvas);canvas.setAttribute('role','img');canvas.setAttribute('aria-label','Waveform of '+item.title);
    let src=null,began=0,at=0,loop=false,peak=0;const tracks=Array.from({length:data.numberOfChannels},(_,i)=>data.getChannelData(i));for(const t of tracks)for(let i=0;i<t.length;i++){const v=Math.abs(t[i]);if(v>peak)peak=v;}
    const pos=()=>src?(loop?(at+ctx.currentTime-began)%len:Math.min(len,at+ctx.currentTime-began)):at;let bars=null;
    const measure=()=>{const n=Math.max(60,Math.floor(p.view.clientWidth/4)),step=data.length/n;bars=Array.from({length:n},(_,k)=>{let m=0;for(const t of tracks)for(let i=Math.floor(k*step),e=Math.floor((k+1)*step),j=Math.max(1,Math.floor(step/300));i<e;i+=j)m=Math.max(m,Math.abs(t[i]));return m;});canvas.width=p.view.clientWidth*devicePixelRatio;canvas.height=p.view.clientHeight*devicePixelRatio;paint();};
    const paint=()=>{const s=getComputedStyle(canvas),on=s.outlineColor,off=s.color,W=canvas.width,H=canvas.height,w=W/bars.length,now=pos()/len;c.clearRect(0,0,W,H);bars.forEach((b,i)=>{const h=Math.max(2,b*H*.9);c.fillStyle=i/bars.length<now?on:off;c.fillRect(i*w,(H-h)/2,Math.max(1,w*.7),h);});label.textContent=clock(pos())+' of '+clock(len);seek.value=pos();};
    const halt=()=>{if(src){src.onended=null;src.stop();src=null;}},start=()=>{halt();void ctx.resume();src=ctx.createBufferSource();src.buffer=data;src.loop=loop;src.connect(ctx.destination);began=ctx.currentTime;src.start(0,at);src.onended=()=>{src=null;at=0;play.textContent='Play';paint();};play.textContent='Pause';},jump=t=>{at=Math.max(0,Math.min(len-.01,t));if(src)start();paint();};
    const play=button('Play',()=>{if(src){at=pos();halt();play.textContent='Play';paint();}else{if(kept)for(const x of panes)if(x!==p)x.hush?.();start();}}),label=el('span'),seekBox=el('label'),seek=el('input');seek.type='range';seek.min=0;seek.max=len;seek.step=.01;seek.setAttribute('aria-label','Place in the sound');seek.oninput=()=>jump(Number(seek.value));seekBox.append(seek);
    p.hush=()=>{if(src)play.click();};canvas.onclick=e=>jump(e.offsetX/canvas.clientWidth*len);
    let frame=0;const tickle=()=>{if(src)paint();frame=requestAnimationFrame(tickle);};tickle();p.stop(()=>{cancelAnimationFrame(frame);halt();});const fit=new ResizeObserver(measure);p.tools.append(play,seekBox,tick('Loop without a gap',false,v=>{at=pos();loop=v;if(src)start();}),label);fit.observe(p.view);p.stop(()=>fit.disconnect());measure();addEventListener('themechange',paint);p.stop(()=>removeEventListener('themechange',paint));
    p.facts([['Length',clock(len)],['Channels',data.numberOfChannels===1?'Mono':data.numberOfChannels===2?'Stereo':String(data.numberOfChannels)],['Loudest point',peak?(20*Math.log10(peak)).toFixed(1)+' dB'+(peak>=.999?', may be clipped':''):'Silent']]);
  },
  async video(item,p){
    const v=el('video');v.controls=true;v.preload='auto';p.view.append(v);p.stop(()=>{v.pause();v.removeAttribute('src');v.load();});p.hush=()=>v.pause();await new Promise((r,j)=>{v.onloadedmetadata=r;v.onerror=()=>j(Error(/\.ogv$/i.test(item.path)?'Godot’s OGV videos cannot be played here. They still work in Godot.':'This video could not be played. It may use a format this app cannot read.'));v.src=fileUrl(item);});if(p.gone)return;v.onerror=null;
    const step=n=>{v.pause();v.currentTime=Math.max(0,Math.min(v.duration,v.currentTime+n/30));};
    p.tools.append(button('Step back',()=>step(-1)),button('Step forward',()=>step(1)),pick('Speed',[['0.25','Quarter speed'],['0.5','Half speed'],['1','Normal speed'],['2','Double speed']],'1',x=>v.playbackRate=Number(x)),tick('Loop',false,x=>v.loop=x),button('Save this picture',()=>{const c=el('canvas');c.width=v.videoWidth;c.height=v.videoHeight;c.getContext('2d').drawImage(v,0,0);c.toBlob(b=>{if(!b)return say('This picture could not be saved.');const a=el('a');a.href=URL.createObjectURL(b);a.download=item.title.replace(/[^\w .-]+/g,'_')+' at '+v.currentTime.toFixed(2)+'s.png';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000);},'image/png');}));
    p.facts([['Size',v.videoWidth+' × '+v.videoHeight+' px'],['Length',clock(v.duration)],['One step','A thirtieth of a second']]);
  }
};
let found=null;const toolList=()=>found||=api('/api/tools').then(d=>({...d,windows:/windows/i.test(navigator.userAgent)}),()=>{found=null;return {tools:[]};});
let panes=[];
function pane(item){
  const box=el('article','pane'),head=el('header'),words=el('div'),view=el('div','view'),tools=el('div','tools'),facts=el('dl','facts'),state=el('p','state','Opening.'),stops=[];words.append(el('h2','',item.title),el('small','',item.path));head.append(words);view.append(state);box.append(head,view,tools,facts);tools.hidden=true;
  const p={item,box,view,tools,gone:false,stop:f=>p.gone?f():stops.push(f),end(){p.gone=true;for(const f of stops.splice(0).reverse())try{f();}catch{}box.remove();},facts(list){facts.replaceChildren(...[...(item.about?[['About',item.about]]:[]),...list,['File',size(item.size)]].map(([k,v])=>{const d=el('div');d.append(el('dt','',k),el('dd','',v));return d;}));}};
  const same=()=>kept===p;p.head=()=>{head.querySelector('button')?.remove();head.append(button(same()?'Stop comparing':'Keep to compare',()=>{if(same()){kept=null;if(current&&current!==p){p.end();panes=[current];}}else{if(kept){kept.end();panes=panes.filter(x=>x!==kept);}kept=p;say('');}for(const x of panes)x.head();}));};p.head();
  const end=item.path.slice(item.path.lastIndexOf('.')+1).toLowerCase(),open=el('div','tools open'),go=(name,url,b)=>button(name,async()=>{say('');try{await post(url,{...b,from:item.from,path:item.path});}catch(e){say(e.message);}});
  void toolList().then(d=>{for(const t of d.tools)if(t.path&&t.opens.includes(end))open.append(go('Open in '+t.name,'/api/tools/'+t.id+'/open'));if(d.windows)open.append(go('Show in folder','/api/show'));if(open.children.length)box.append(open);});
  if(item.from.startsWith('library/'))box.append(reviewBox(item,{send:post,changed:()=>render()}));
  p.facts([]);views[item.kind](item,p).then(()=>{if(!p.gone){state.remove();tools.hidden=false;}},e=>{if(!p.gone){state.textContent=e.message;tools.hidden=true;}});return p;
}
function open(item){
  say('');if(current&&current!==kept)current.end();if(kept&&kept.item.kind!==item.kind){kept.end();kept=null;}
  $('empty').hidden=true;current=pane(item);panes=kept?[kept,current]:[current];$('stage').append(current.box);for(const x of panes)x.head();render();studio.opened();
}
function render(){
  const q=$('find').value.trim().toLowerCase().split(/\s+/).filter(Boolean),hit=items.filter(i=>q.every(w=>(i.path+' '+(i.about||'')).toLowerCase().includes(w))),want=isLibrary()?$('status').value:'',all=want?hit.filter(i=>i.review.status===want):hit,list=all.filter(i=>i.kind===kind),box=$('list'),at=document.activeElement?.dataset?.path;
  $('kinds').replaceChildren(...kinds.filter(k=>k[0]!=='other'||isLibrary()).map(([k,name])=>{const b=button(name+' '+num(all.filter(i=>i.kind===k).length),()=>{kind=k;shown=PAGE;render();$('kinds').querySelector('[aria-pressed=true]').focus();});b.setAttribute('aria-pressed',String(k===kind));return b;}));
  $('status').hidden=!isLibrary();for(const o of $('status').options)o.textContent=(o.value?NAMES[o.value]:'Any review result')+' ('+num(o.value?hit.filter(i=>i.review?.status===o.value).length:hit.length)+')';$('credit-list').hidden=!isLibrary()||!credits().length;
  $('count').textContent=list.length?'':items.length?'Nothing here matches.':isLibrary()?'This library is empty. Add the first file above.':from?'No models, images, audio or video found here.':'Add a project or a vault first.';
  box.replaceChildren(...list.slice(0,shown).map(i=>{const b=button('',()=>open(i)),w=el('span');if(i.kind==='picture'){const m=el('img');m.loading='lazy';m.alt='';m.src=fileUrl(i);b.append(m);}else b.append(el('span','face',kinds.find(k=>k[0]===i.kind)[2]));w.append(el('b','',i.title),el('small','',(i.path.includes('/')?i.path.slice(0,i.path.lastIndexOf('/'))+' · ':'')+size(i.size)));if(i.review)w.append(badge(i.review.status));b.append(w);b.title=i.path;b.dataset.path=i.path;if(current?.item===i)b.setAttribute('aria-current','true');return b;}));$('more').hidden=list.length<=shown;if(at)box.querySelector('[data-path="'+CSS.escape(at)+'"]')?.focus({preventScroll:true});
}
async function load(id){
  from=id;const mine=++turn;items=[];$('list').replaceChildren();$('count').textContent='Looking through the files.';try{sessionStorage.setItem('studio',id);}catch{}
  $('add').hidden=$('make').hidden=$('create').hidden=!isLibrary();if(isLibrary())studio.place();if(isLibrary()&&$('make').open)workshop();$('sent').textContent='';
  try{const d=isLibrary()?await api('/api/library/'+id.slice(8),'POST'):await api('/api/studio/items?from='+encodeURIComponent(id));if(mine!==turn)return;place=$('where').textContent=d.dir||'';items=(d.items||d.files.map(f=>({...f,kind:Object.keys(types).find(k=>types[k].test(f.path))||'other',title:f.path.slice(f.path.lastIndexOf('/')+1)}))).map(i=>({...i,from:id}));if(!isLibrary()&&kind==='other')kind='model';if(d.more)say('This folder is very large, so only part of it is shown.');if(!asked&&!items.some(i=>i.kind===kind))kind=kinds.find(([k])=>items.some(i=>i.kind===k))?.[0]||kind;
    // A room in the building asks for one kind of file, so look on until a place has some.
    if(seek){seek.tried.add(id);const next=items.some(i=>i.kind===kind)?null:[...$('from').options].map(o=>o.value).find(v=>!seek.tried.has(v));if(next){$('from').value=next;return load(next);}const first=seek.first;seek=null;if(!items.some(i=>i.kind===kind)&&id!==first){$('from').value=first;return load(first);}}
    shown=PAGE;render();}catch(e){if(mine===turn){seek=null;$('count').textContent='';say(e.message);}}
}
// One at a time, so a large batch does not crowd out the app.
let sending=false;
async function send(files){
  if(sending||!files.length||!isLibrary())return;sending=true;$('choose').disabled=true;const to=from,saved=[],failed=[];
  for(const [n,f] of files.entries()){$('sent').textContent='Saving '+(n+1)+' of '+files.length+': '+f.name;try{saved.push(await api('/api/library/'+to.slice(8)+'?'+new URLSearchParams({name:f.name,with:$('with').value,about:$('what').value,license:$('license').value,source:$('source').value}),'PUT',f));}catch(e){failed.push(f.name+': '+(e.message==='Failed to fetch'?'It could not be read. Folders cannot be added.':e.message));}}
  sending=false;$('choose').disabled=false;$('pickfiles').value='';if(from===to){await load(to);if(saved.length){$('what').value=$('with').value=$('source').value=$('license').value='';const i=items.find(i=>i.path===saved.at(-1).path);if(i){kind=i.kind;open(i);}}}
  $('sent').textContent=(saved.length?'Saved '+saved.map(s=>s.path).slice(0,6).join(', ')+(saved.length>6?' and '+(saved.length-6)+' more':'')+'. ':'')+(failed.length?'Not saved: '+failed.join(' '):'');
}
$('choose').onclick=()=>$('pickfiles').click();$('pickfiles').onchange=()=>send([...$('pickfiles').files]);$('add').querySelector('form').onsubmit=e=>e.preventDefault();
$('copy').onclick=async()=>{try{await navigator.clipboard.writeText(place);$('copy').textContent='Copied';setTimeout(()=>$('copy').textContent='Copy this location',2000);}catch{say('It could not be copied. Select the text instead.');}};
addEventListener('dragover',e=>{if(e.dataTransfer?.types.includes('Files')){e.preventDefault();e.dataTransfer.dropEffect=isLibrary()?'copy':'none';}});addEventListener('drop',e=>{if(!e.dataTransfer?.files.length)return;e.preventDefault();if(isLibrary()){$('add').open=true;send([...e.dataTransfer.files]);}});
// ---- Making models. The price is shown first, and nothing is spent until the button with the price is pressed.
let quote=null,watch=0,finished=null;const post=(url,b={})=>api(url,'POST',JSON.stringify(b));
const words={starting:'Starting',making:'Being made. This often takes a few minutes, and you can leave this page.',done:'Saved',failed:'Not made',unsure:'Check on Meshy',stuck:'Not here yet'};
function unprice(){quote=null;$('make-go').hidden=true;$('make-form').querySelector('[type=submit]').hidden=false;$('make-note').textContent='';}
async function workshop(){
  clearTimeout(watch);let d;try{d=await api('/api/meshy');}catch(e){$('make-setup').replaceChildren(el('p','note',e.message));return;}
  const ready=d.state==='ready',step=(id,name,text)=>{const p=el('p','note',text),out=[p];if(d.version)out.push(el('p','',id==='install'?d.version:'meshy auth login'));else out.push(button(name,async()=>{try{await post('/api/agents/meshy/'+id,{confirm:true});p.textContent='Finish in the window that opened, then come back here.';clearTimeout(watch);watch=setTimeout(workshop,5000);}catch(e){say(e.message);}}));return out;};
  $('make-form').hidden=!ready;if(ready)$('make-setup').replaceChildren();else if($('make-setup').dataset.state!==d.state)$('make-setup').replaceChildren(...(d.state==='missing'?step('install','Install Meshy’s tool','This uses Meshy’s own tool, which is free to install. It needs Node.js.'):step('signin','Sign in to Meshy','Sign in with your browser. BlockDevStudio never sees your password or a key. Making models uses your Meshy credits, and you see the price first.')),button('Check again',workshop));
  $('make-setup').dataset.state=d.state;$('credits').textContent=d.credits===null||d.credits===undefined?'Meshy did not say how many credits you have.':'You have '+num(d.credits)+' credits.';
  const done=d.jobs.filter(j=>j.status==='done').map(j=>j.id),fresh=finished&&d.jobs.filter(j=>j.status==='done'&&!finished.includes(j.id));finished=done;
  $('made').replaceChildren(...d.jobs.slice(0,12).map(j=>{const c=el('article'),row=el('div','row-chips'),act=(name,what)=>row.append(button(name,async()=>{try{await post('/api/meshy/'+j.id+'/'+what);}catch(e){say(e.message);}workshop();}));c.append(el('b','',j.name),el('small','',words[j.status]+' · '+num(j.credits)+' credits'+(j.path?' · '+j.path:'')),...(j.error?[el('p','note',j.error)]:[]));if(j.status==='stuck')act('Get it again, free','again');if(!['starting','making'].includes(j.status))act('Remove from this list','forget');c.append(row);return c;}));
  if(fresh?.some(j=>'library/'+j.to===from)){const id=from,p=fresh.find(j=>'library/'+j.to===from).path;await load(id);const i=items.find(i=>i.path===p);if(i){kind='model';open(i);}}
  if(d.jobs.some(j=>['starting','making'].includes(j.status))||!ready&&$('make').open)watch=setTimeout(workshop,ready?6000:10000);
}
$('make').ontoggle=()=>{if($('make').open)workshop();else if(!$('make-form').hidden)unprice();};$('make-prompt').oninput=unprice;
$('make-form').onsubmit=async e=>{e.preventDefault();unprice();$('make-note').textContent='Asking for the cost.';const prompt=$('make-prompt').value;try{const q=await post('/api/meshy/price',{prompt});if($('make-prompt').value!==prompt)return;quote=q;$('make-note').textContent='Nothing is spent until you press the button. It will be in '+$('from').selectedOptions[0].text+'.';$('make-go').textContent='Make it for '+num(q.credits)+' credits';$('make-go').hidden=false;$('make-form').querySelector('[type=submit]').hidden=true;$('make-go').focus();}catch(x){$('make-note').textContent=x.message;}};
$('make-go').onclick=async()=>{const q=quote;if(!q||!$('make-form').reportValidity())return;quote=null;$('make-go').disabled=true;try{await post('/api/meshy/make',{quote:q.quote,credits:q.credits,name:$('make-name').value,to:from.slice(8),confirm:true});$('make-prompt').value=$('make-name').value='';unprice();}catch(e){unprice();$('make-note').textContent=e.message;}$('make-go').disabled=false;workshop();};
const studio=maker({api,say,from:()=>from,picture:()=>current?.item.kind==='picture'&&/\.(png|jpe?g|webp)$/i.test(current.item.path)?current.item:null,
  async show(path,what){await load(from);const i=items.find(i=>i.path===path);if(i){kind=what;open(i);}}});
$('status').append(...['','new','changed','changes','approved','works','refused'].map(v=>new Option('',v)));$('status').onchange=()=>{shown=PAGE;render();};
// The names a finished game has to show, from every approved file whose license asks for it.
const credits=()=>items.filter(i=>['approved','works'].includes(i.review?.status)&&i.review.credit).map(i=>i.title+': '+i.review.credit+(i.review.license==='ccbysa'?' (CC BY-SA)':i.review.license==='ccby'?' (CC BY)':'')+(/^https?:/i.test(i.review.source)?', '+i.review.source:'')).sort();
$('credit-list').onclick=async()=>{try{await navigator.clipboard.writeText(credits().join('\n'));$('credit-list').textContent='Copied';setTimeout(()=>$('credit-list').textContent='Copy the credits',2000);}catch{say('The credits could not be copied.');}};
let typing;$('find').oninput=()=>{clearTimeout(typing);typing=setTimeout(()=>{shown=PAGE;render();},150);};$('more').onclick=()=>{shown+=PAGE;render();};$('from').onchange=()=>{asked='';seek=null;load($('from').value);};
try{
  const s=(await api('/api/state')).state,group=(name,list,kind)=>{const g=el('optgroup');g.label=name;g.append(...list.map(x=>new Option(x.name,kind+'/'+x.id)));return list.length?[g]:[];};$('from').append(...(s.hub?group('File libraries',[...s.projects.filter(p=>p.notes).map(p=>({id:p.id,name:p.name+' library'})),{id:'everyone',name:'Library for every shared project'}],'library'):[]),...group('Projects',s.projects,'project'),...group('Vaults',s.vaults||[],'vault'));
  let last='';try{last=sessionStorage.getItem('studio')||'';}catch{}const ask=new URLSearchParams(location.hash.slice(1)),want=ask.get('from')||last;if(kinds.some(k=>k[0]===ask.get('kind')))kind=asked=ask.get('kind');if([...$('from').options].some(o=>o.value===want))$('from').value=want;
  // An address may name one file.
  const file=async()=>{const a=new URLSearchParams(location.hash.slice(1)),id=a.get('from'),path=a.get('path');if(!path||![...$('from').options].some(o=>o.value===id))return false;$('from').value=id;$('find').value='';seek=null;asked=kind=kinds.some(k=>k[0]===a.get('kind'))?a.get('kind'):kind;await load(id);if(from!==id)return true;const i=items.find(i=>i.path===path);if(i)open(i);else if($('notice').hidden)say('That file is not here any more.');return true;};addEventListener('hashchange',async()=>{
    if(await file())return;const a=new URLSearchParams(location.hash.slice(1)),id=a.get('from'),k=a.get('kind');if(!id&&!k)return;
    if(kinds.some(x=>x[0]===k))kind=asked=k;else kind=asked='';if([...$('from').options].some(o=>o.value===id))$('from').value=id;$('find').value='';seek=asked&&!id?{tried:new Set(),first:$('from').value}:null;if($('from').value)void load($('from').value);});
  if(await file());else{if(asked&&!ask.get('from'))seek={tried:new Set(),first:$('from').value};if($('from').value)load($('from').value);else render();}
}catch{say('BlockDevStudio is not responding. Check that it is still running.');}
