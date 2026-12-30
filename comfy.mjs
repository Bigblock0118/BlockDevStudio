// ComfyUI makes pictures, sound and video on this computer, for free, with models the person installed there.
// The app talks only to this computer, and only runs workflows the person added. Nodes that cost money are refused.
import {randomInt,randomUUID} from 'node:crypto';
import {Readable} from 'node:stream';

export const PORTS=Object.freeze([8188,8000]);
const fail=(message,status=409)=>Object.assign(Error(message),{status}),isId=v=>typeof v==='string'&&/^[\w-]{1,80}$/.test(v),tidy=(s,max)=>String(s??'').replace(/\s+/g,' ').trim().slice(0,max);
const isNode=n=>n&&typeof n==='object'&&!Array.isArray(n)&&typeof n.class_type==='string'&&n.inputs&&typeof n.inputs==='object'&&!Array.isArray(n.inputs);
export const TYPES=Object.freeze({picture:['png','jpg','jpeg','webp','gif'],sound:['wav','mp3','flac','ogg','opus','m4a'],video:['mp4','webm','mov','mkv']});
const typeOf=name=>String(name).split('.').pop().toLowerCase(),kindOf=name=>Object.keys(TYPES).find(k=>TYPES[k].includes(typeOf(name)));

// Reads a workflow file and lists the boxes in it that hold words, so the person can say which one is the description.
export function readWorkflow(text){
  let flow;try{flow=JSON.parse(text);}catch{throw fail('This is not a ComfyUI workflow file.',400);}
  if(Array.isArray(flow?.nodes))throw fail('This is ComfyUI’s normal save. In ComfyUI choose File, then Export Workflow (API), and add that file.',400);
  if(!flow||typeof flow!=='object'||Array.isArray(flow))throw fail('This is not a ComfyUI workflow file.',400);
  const nodes=Object.entries(flow);if(!nodes.length||nodes.length>2000||!nodes.every(([id,n])=>isId(id.replaceAll(':','-'))&&isNode(n)))throw fail('This is not a ComfyUI workflow file. In ComfyUI choose File, then Export Workflow (API).',400);
  const boxes=nodes.flatMap(([id,n])=>Object.entries(n.inputs).filter(([k,v])=>typeof v==='string'&&(v.includes('{prompt}')||/^(text|prompt|tags|lyrics|caption|description|string|value)(_[a-z\d]+)?$/i.test(k)||/_(text|prompt)$/i.test(k))).map(([k,v])=>({id:JSON.stringify([id,k]),name:tidy(n._meta?.title||n.class_type,80)+', '+tidy(k,40),now:tidy(v,120)})));
  if(!boxes.length)throw fail('No box for words was found in this workflow, so the app cannot give it your description.',400);
  // The box marked {prompt} wins. Then the one a sampler uses as "positive", then the first.
  const marked=boxes.find(b=>b.now.includes('{prompt}'));let guess=marked?.id;
  if(!guess)for(const [,n] of nodes){let at=n.inputs.positive,steps=0;while(!guess&&Array.isArray(at)&&steps++<20){const up=String(at[0]);guess=boxes.find(b=>JSON.parse(b.id)[0]===up)?.id;at=Object.values(flow[up]?.inputs||{}).find(Array.isArray);}if(guess)break;}
  const saves=nodes.map(([,n])=>n.class_type).filter(c=>/save|combine|preview/i.test(c)),kind=saves.some(c=>/video|webm|combine|animated/i.test(c))?'video':saves.some(c=>/audio/i.test(c))?'sound':'picture';
  return {flow,boxes,box:guess||boxes[0].id,kind};
}
// Puts the words in, and new numbers where it rolls the dice, so each run gives something else.
export function fillWorkflow(flow,box,words,dice=()=>randomInt(2**47)){
  const out=structuredClone(flow),[id,key]=JSON.parse(box),was=out[id]?.inputs?.[key];if(typeof was!=='string')throw fail('This workflow no longer has the box for your words. Add it again.');
  out[id].inputs[key]=was.includes('{prompt}')?was.replaceAll('{prompt}',()=>words):words;
  for(const n of Object.values(out))for(const k of Object.keys(n.inputs))if(/^(noise_)?seed$/.test(k)&&typeof n.inputs[k]==='number')n.inputs[k]=dice();
  return out;
}
export function createComfy({ports=PORTS,get=fetch,pause=2000}={}){
  let base='';
  const call=async(at,o={},ms=15000)=>{const r=await get(at,{redirect:'error',...o,signal:o.signal?AbortSignal.any([o.signal,AbortSignal.timeout(ms)]):AbortSignal.timeout(ms)});return r;};
  const post=(route,data,signal)=>call(base+route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal},30000);
  // Looks at the two addresses ComfyUI uses by itself.
  async function state(){
    for(const p of ports){const at='http://127.0.0.1:'+p;try{const r=await call(at+'/system_stats',{},1500),d=await r.json();if(!r.ok||!d?.system||!Array.isArray(d.devices))continue;base=at;const g=d.devices[0];return {state:'ready',version:tidy(d.system.comfyui_version,20),card:tidy(g?.name,80).replace(/^cuda:\d+\s*/,'').replace(/\s*:.*$/,''),memory:Number.isFinite(g?.vram_total)?Math.round(g.vram_total/1024**3):null};}catch{}}
    base='';return {state:'missing'};
  }
  const ready=async()=>{if((await state()).state!=='ready')throw fail('ComfyUI is not running. Start it, then try again.');};
  async function start(flow,signal){
    await ready();
    for(const type of new Set(Object.values(flow).map(n=>n.class_type))){
      const r=await call(base+'/object_info/'+encodeURIComponent(type),{signal}),d=r.ok?await r.json().catch(()=>null):null,about=d?.[type];
      if(!about)throw fail('ComfyUI does not have the part “'+tidy(type,60)+'” this workflow needs. Open the workflow in ComfyUI to install it.');
      if(about.api_node)throw fail('This workflow uses “'+tidy(about.display_name||type,60)+'”, which costs credits at an online service. The app only runs workflows that are free on this computer.');
    }
    const r=await post('/prompt',{prompt:flow,client_id:randomUUID()},signal),d=await r.json().catch(()=>({}));
    if(!r.ok||!isId(d.prompt_id)){const e=Object.values(d.node_errors||{})[0]?.errors?.[0];throw fail('ComfyUI could not run this workflow'+(e?.message?': '+tidy(e.message+(e.details?' ('+e.details+')':''),200):d.error?.message?': '+tidy(d.error.message,200):'')+'. Try it in ComfyUI first.');}
    return d.prompt_id;
  }
  // Waits for the result, and gives back what was made. After a restart of the app it can wait again.
  async function wait(id,signal,most=4*3600e3){
    const end=Date.now()+most;let lost=0;
    while(Date.now()<end){
      if(signal.aborted)throw fail('');let d=null;
      try{if(!base)await ready();const r=await call(base+'/history/'+id,{signal});d=await r.json();lost=0;}catch(e){if(signal.aborted)throw e;if(++lost>=10)throw fail('ComfyUI was closed before this was ready.');}
      const h=d?.[id];
      if(h){
        if(h.status?.status_str==='error'){const m=(h.status.messages||[]).find(m=>m?.[0]==='execution_error')?.[1];throw fail('ComfyUI stopped with an error'+(m?.exception_message?': '+tidy(m.exception_message,240):'')+'.');}
        const all=Object.values(h.outputs||{}).flatMap(o=>Object.values(o||{}).filter(Array.isArray).flat()).filter(f=>f&&typeof f.filename==='string'&&kindOf(f.filename)),saved=all.filter(f=>f.type==='output');
        return (saved.length?saved:all).slice(0,8);
      }
      if(d&&!h&&lost===0){const q=await call(base+'/queue',{signal}).then(r=>r.json()).catch(()=>null);if(q&&![...(q.queue_running||[]),...(q.queue_pending||[])].some(x=>x?.[1]===id)){const again=await call(base+'/history/'+id,{signal}).then(r=>r.json()).catch(()=>null);if(again&&!again[id])throw fail('ComfyUI does not know this one any more. It may have been restarted.');if(again)continue;}}
      await new Promise(r=>{const t=setTimeout(r,pause);signal.addEventListener('abort',()=>{clearTimeout(t);r();},{once:true});});
    }
    throw fail('This took longer than four hours, so the app stopped waiting. Look in ComfyUI.');
  }
  async function fetchFile(f,signal){
    const r=await get(base+'/view?'+new URLSearchParams({filename:f.filename,subfolder:String(f.subfolder||''),type:f.type==='temp'?'temp':'output'}),{redirect:'error',signal});if(!r.ok||!r.body)throw fail('ComfyUI made it, but the file could not be read. Look in its output folder.');
    return {type:typeOf(f.filename),from:Readable.fromWeb(r.body)};
  }
  // Takes only this one out of ComfyUI's line, and never stops something else it is doing.
  async function stop(id){try{if(!base)await ready();await post('/queue',{delete:[id]});await post('/interrupt',{prompt_id:id});}catch{}}
  return {state,start,wait,fetchFile,stop};
}
