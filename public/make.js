// Makes images, sound and video into the open library. What a tool uses is written above the button, before anything starts.
import {KNOBS,PRESETS,RATE,WAVES,render,soundOf,vary,wav} from './synth.js';
const $=id=>document.getElementById(id),el=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
const button=(text,fn,type='button')=>{const b=el('button','',text);b.type=type;if(fn)b.onclick=()=>fn(b);return b;},field=(name,input)=>{const l=el('label','',name);l.append(input);return l;};
const choose=(list,value)=>{const s=el('select');s.append(...list.map(([v,t])=>new Option(t,v)));if(list.some(([v])=>v===value))s.value=value;return s;};
const tick=(text,on=false)=>{const l=el('label','tick'),i=el('input');i.type='checkbox';i.checked=on;l.append(i,text);return [l,i];};
const KINDS=[['picture','Image'],['sound','Sound'],['video','Video']],SHAPES=[['square','Square'],['wide','Wide'],['tall','Tall']];
const LICENSE=[['','Not sure, choose later'],['ai','Its license lets us use the results as ours'],['nc','Not for commercial use'],['ccby','Results need credit'],['other','Other']];
const STATE={making:'Being made. You can leave this page.',done:'Saved. It needs your look.',failed:'Not made',stopped:'Stopped'};

// link: from() is the open library, picture() the picture that is open, show(path) opens a finished file.
export function maker({api,say,from,picture,show}){
  const post=(url,b={})=>api(url,'POST',JSON.stringify(b)),root=$('create'),box=$('create-body');
  let kind='picture',pick={picture:'codex',sound:'synth',video:'grok'},data=null,timer=0,done=null,draft={name:'',prompt:''},player=null,sound=soundOf(PRESETS.pickup),preset='pickup';
  const used=w=>w.filter(x=>x.used!=null).map(x=>x.used+'% of the '+x.label+' limit').join(' and ');
  // Every tool for a kind: its name, if it can be used now, and what it uses.
  function tools(){
    const {codex:c,grok:g,comfy:f}=data.tools,flows=data.recipes.filter(r=>r.kind===kind).map(r=>({id:'flow:'+r.id,name:r.name+' (ComfyUI, free)',tool:'comfy',recipe:r.id,ready:f.found,cost:'Free. It runs on this computer, so it needs a good graphics card and can take minutes.',why:'ComfyUI is not running. Start it, then choose Check again.'}));
    const codex={id:'codex',name:'Codex, on your ChatGPT plan',tool:'codex',ready:c.found&&!c.off&&!c.out,cost:'Uses your ChatGPT plan, not money per image. An image counts toward your Codex limit, and OpenAI does not say how much.'+(c.windows.length&&used(c.windows)?' You have used '+used(c.windows)+'.':'')+' A free ChatGPT plan may not include it. Nothing starts once your limit is used up.',why:!c.found?'Codex is not installed yet. Set it up under Settings, Agents.':c.off||'Your Codex limit is used up right now.'};
    const grok={id:'grok',name:'Grok, on your SuperGrok plan',tool:'grok',ready:g.found&&!g.off,cost:'Needs a SuperGrok plan or higher. '+(kind==='video'?'A video uses much more of your weekly Grok allowance than an image.':'It uses your weekly Grok allowance.')+' Grok does not tell the app how much is left. If you bought Extra Usage Credits, or switched on Auto Top Up at grok.com, Grok can use them after that.',mark:'Grok puts its watermark on the result, and its rules do not allow removing it. Good for ideas and trailers, less so for art inside the game.',why:!g.found?'Grok Build is not installed yet. Set it up under Settings, Agents.':g.off};
    return kind==='picture'?[codex,grok,...flows]:kind==='sound'?[{id:'synth',name:'Sound effect maker, free',tool:'synth',ready:true},...flows]:[grok,...flows];
  }
  const hush=()=>{try{player?.stop();}catch{}player=null;};let audio=null;
  function play(){hush();audio||=new AudioContext();void audio.resume();const s=render(sound),b=audio.createBuffer(1,s.length,RATE);b.copyToChannel(s,0);player=audio.createBufferSource();player.buffer=b;player.connect(audio.destination);player.start();}
  function synth(){
    const form=el('form'),row=el('div','row-chips'),wave=choose(Object.entries(WAVES),sound.wave),more=el('details'),knobs=el('div','knobs'),name=el('input'),note=el('p','note');note.setAttribute('role','status');
    row.setAttribute('role','group');row.setAttribute('aria-label','Kind of sound');
    row.append(...Object.entries(PRESETS).map(([id,p])=>{const b=button(p.name,()=>{const fresh=!name.value||name.value===PRESETS[preset].name;sound=soundOf(p);preset=id;if(fresh)name.value=p.name;marks();fill();play();});b.dataset.id=id;return b;}));const marks=()=>{for(const b of row.children)b.setAttribute('aria-pressed',String(b.dataset.id===preset));};marks();
    const slides=Object.entries(KNOBS).map(([k,[label,lo,hi]])=>{const i=el('input');i.type='range';i.min=lo;i.max=hi;i.step=(hi-lo)/200;i.oninput=()=>{sound[k]=Number(i.value);};i.onchange=play;return [k,i,field(label,i)];}),fill=()=>{for(const [k,i] of slides)i.value=sound[k];wave.value=sound.wave;};
    wave.onchange=()=>{sound.wave=wave.value;play();};knobs.append(field('Tone',wave),...slides.map(s=>s[2]));more.append(el('summary','','Change the sound'),knobs);more.open=!!synth.open;more.ontoggle=()=>synth.open=more.open;fill();
    name.required=true;name.maxLength=80;name.value=draft.name||PRESETS[preset].name;name.oninput=()=>draft.name=name.value;
    const acts=el('div','row-chips');acts.append(button('Play',play),button('Another like this',()=>{sound=vary(sound);fill();play();}),button('Save to the library',null,'submit'));
    form.append(el('p','note','Free and made right here. No account, no internet, and the sound is yours. For music or voices, add a ComfyUI workflow below.'),row,more,field('Name',name),acts,note);
    form.onsubmit=async e=>{e.preventDefault();const to=from(),b=acts.lastChild;b.disabled=true;try{const r=await api('/api/library/'+to.slice(8)+'?'+new URLSearchParams({name:name.value+'.wav',with:'BlockDevStudio sound effect maker',about:'Sound effect: '+PRESETS[preset].name.toLowerCase()+'. Settings: '+Object.entries(sound).map(([k,v])=>k+' '+(typeof v==='number'?Math.round(v*100)/100:v)).join(', '),license:'own',source:'Made here with the sound effect maker'}),'PUT',new Blob([wav(render(sound))]));note.textContent='Saved as '+r.path+'.';draft.name='';if(from()===to)await show(r.path,'sound');}catch(x){note.textContent=x.message;}b.disabled=false;};
    return form;
  }
  function words(t){
    const form=el('form'),prompt=el('textarea'),name=el('input'),note=el('p','note'),parts=[];note.setAttribute('role','status');prompt.required=name.required=true;prompt.maxLength=2000;prompt.rows=3;name.maxLength=80;prompt.value=draft.prompt;name.value=draft.name;prompt.oninput=()=>draft.prompt=prompt.value;name.oninput=()=>draft.name=name.value;
    prompt.placeholder={picture:'For example: an oak barrel icon, thick outlines, plain background',sound:'For example: slow tavern music, lute and drum',video:'For example: slow walk through a foggy forest at dawn'}[kind];name.placeholder='For example: '+{picture:'Barrel icon',sound:'Tavern music',video:'Forest trailer'}[kind];
    const shape=choose(SHAPES,kind==='video'?'wide':'square'),long=choose([['6','6 seconds'],['10','10 seconds, uses more']],'6');let clear=null,first=null;
    if(t.tool!=='comfy')parts.push(field('Shape',shape));if(t.tool==='codex'){const [l,i]=tick('See-through background');clear=i;parts.push(l);}
    if(kind==='video'&&t.tool==='grok'){parts.push(field('Length',long));const p=picture();if(p){const [l,i]=tick('Start from '+p.title,true);first=[i,p];i.onchange=()=>shape.disabled=i.checked;shape.disabled=true;parts.push(l);}else parts.push(el('p','note','To start from an image you have, open it in the Studio first. Without one, Grok makes the first image too.'));}
    const go=button({codex:'Make it with my ChatGPT plan',grok:'Make it with my Grok plan',comfy:'Make it, free'}[t.tool],null,'submit');go.className='go';go.disabled=!t.ready;
    form.append(field(kind==='video'&&first?'What should move':'Describe it',prompt),field('Name',name),...parts,el('p','cost',t.cost),...(t.mark?[el('p','cost',t.mark)]:[]),...(t.ready?[]:[el('p','cost stop',t.why),button('Check again',()=>load())]),go,note);
    form.onsubmit=async e=>{e.preventDefault();go.disabled=true;note.textContent='Starting.';try{await post('/api/media/make',{tool:t.tool,recipe:t.recipe,kind,prompt:prompt.value,name:name.value,to:from().slice(8),shape:shape.value,seconds:Number(long.value),clear:!!clear?.checked,...(first?.[0].checked?{first:{from:first[1].from,path:first[1].path}}:{}),confirm:true});draft={name:'',prompt:''};prompt.value=name.value='';note.textContent='Started. It is in the list below.';}catch(x){note.textContent=x.message;}go.disabled=!t.ready;void jobs();};
    return form;
  }
  function flows(){
    const d=el('details'),f=data.tools.comfy,input=el('input'),out=el('div');input.type='file';input.accept='.json,application/json';input.hidden=true;d.append(el('summary','','Free tools on this computer (ComfyUI)'));
    d.append(el('p','note',f.found?'ComfyUI is running'+(f.card?' on '+f.card+(f.memory?' with '+f.memory+' GB':''):'')+'.':'ComfyUI is a free program that makes images, music and video on your own graphics card. No account is needed. It is not running now.'));
    if(!f.found){const a=el('a','','Get ComfyUI');a.href='https://www.comfy.org/download';a.target='_blank';a.rel='noreferrer';const p=el('p');p.append(a);d.append(p);}
    const list=el('ol','note');list.append(...['In ComfyUI, open a template for what you want, such as a music one, and run it once.','Choose File, then Export Workflow (API).','Add that file here. It then shows up in the list of tools.'].map(t=>el('li','',t)));
    input.onchange=async()=>{
      const file=input.files[0];input.value='';if(!file)return;out.replaceChildren(el('p','note','Reading it.'));
      try{
        if(file.size>1.5e6)throw Error('This file is too large to be a workflow.');const text=await file.text(),r=await post('/api/media/workflow',{text}),form=el('form'),name=el('input'),which=choose(r.boxes.map(b=>[b.id,b.name+(b.now?': '+b.now.slice(0,60):'')]),r.box),makes=choose(KINDS.map(([k,n])=>[k,n]),r.kind),lic=choose(LICENSE,'');name.required=true;name.maxLength=60;name.value=file.name.replace(/\.json$/i,'').slice(0,60);
        form.append(field('Name',name),field('It makes',makes),field('Your description goes into',which),field('License of the model it uses',lic),el('p','note','The license is on the page the model came from. Some free models do not allow commercial games.'),button('Add this workflow',null,'submit'));
        form.onsubmit=async e=>{e.preventDefault();try{const {id}=await post('/api/media/workflow',{text,name:name.value,box:which.value,kind:makes.value,license:lic.value});kind=makes.value;pick[kind]='flow:'+id;await load();}catch(x){say(x.message);}};out.replaceChildren(form);name.focus();
      }catch(x){out.replaceChildren(el('p','note',x.message));}
    };
    const have=data.recipes.map(r=>{const row=el('div','row-chips'),s=el('span','',r.name+' · '+KINDS.find(k=>k[0]===r.kind)[1].toLowerCase());row.append(s,button('Remove',async()=>{try{await post('/api/media/'+r.id+'/drop');await load();}catch(x){say(x.message);}}));return row;});
    const add=el('div','row-chips');add.append(button('Add a workflow',()=>input.click()),button('Check again',()=>load()));d.append(list,...have,add,input,out);d.open=!!flows.open;d.ontoggle=()=>flows.open=d.open;return d;
  }
  function draw(){
    hush();const chips=el('div','row-chips'),list=tools(),t=list.find(t=>t.id===pick[kind])||list[0],which=choose(list.map(t=>[t.id,t.name]),t.id);chips.setAttribute('role','group');chips.setAttribute('aria-label','What to make');
    chips.append(...KINDS.map(([k,n])=>{const b=button(n,()=>{kind=k;draw();box.querySelector('[aria-pressed=true]').focus();});b.setAttribute('aria-pressed',String(k===kind));return b;}));which.onchange=()=>{pick[kind]=which.value;draw();};
    const made=el('div');made.id='create-jobs';box.replaceChildren(chips,field('With',which),t.tool==='synth'?synth():words(t),made,flows());showJobs(data.jobs);
  }
  function showJobs(all){
    $('create-jobs').replaceChildren(...all.slice(0,10).map(j=>{
      const c=el('article'),row=el('div','row-chips'),act=(name,what)=>row.append(button(name,async()=>{try{await post('/api/media/'+j.id+'/'+what);}catch(x){say(x.message);}void jobs();}));c.append(el('b','',j.name),el('small','',({codex:'Codex',grok:'Grok',comfy:'ComfyUI'})[j.tool]+' · '+STATE[j.status]),...(j.error?[el('p','note',j.error)]:[]));
      if(j.status==='making')act('Stop','stop');else{if(j.paths?.length&&'library/'+j.to===from())row.append(button('Open it',()=>show(j.paths[0],j.kind)));act('Remove from this list','forget');}c.append(row);return c;}));
  }
  async function jobs(){
    clearTimeout(timer);let d;try{d=await api('/api/media?only=jobs');}catch{timer=setTimeout(jobs,10000);return;}if(!data||!$('create-jobs'))return;data.jobs=d.jobs;showJobs(d.jobs);
    const ready=d.jobs.filter(j=>j.status==='done').map(j=>j.id),fresh=done&&d.jobs.find(j=>j.status==='done'&&!done.includes(j.id)&&'library/'+j.to===from());done=ready;if(fresh)await show(fresh.paths[0],fresh.kind);
    if(root.open&&d.jobs.some(j=>j.status==='making'))timer=setTimeout(jobs,4000);
  }
  async function load(){if(!data)box.replaceChildren(el('p','note','Looking for your tools.'));try{data=await api('/api/media');}catch(x){box.replaceChildren(el('p','note',x.message));return;}draw();void jobs();}
  root.ontoggle=()=>{if(root.open)void load();else{clearTimeout(timer);hush();}};
  return {place(){if(root.open)void load();},opened(){if(root.open&&data&&kind==='video'&&pick.video==='grok'&&!box.contains(document.activeElement))draw();}};
}
