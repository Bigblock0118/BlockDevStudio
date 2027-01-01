// Adding pictures and files to a task or a message: a button, paste, or drop them on the text box.
const Attach=(()=>{
const el=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
let token='';
async function upload(file){
  for(let again=0;;again++){
    if(!token)token=(await (await fetch('/api/bootstrap')).json()).token;
    const r=await fetch('/api/files',{method:'POST',headers:{'X-Forge-Token':token,'Content-Type':'application/octet-stream','X-File-Name':encodeURIComponent(file.name||'picture.png')},body:file});
    if(r.status===403&&!again){token='';continue;}const d=await r.json();if(!r.ok)throw Error(d.error);return d;
  }
}
// A small picture that grows when it is clicked. Files that are not pictures show only their name.
function thumb(owner,f,grow=()=>{}){
  if(!/\.(png|jpe?g|webp|gif)$/i.test(f.name))return [];const b=el('button','thumb'),i=el('img');b.type='button';b.setAttribute('aria-label','Show '+f.name+' larger');b.setAttribute('aria-expanded','false');
  i.alt='';i.onload=()=>grow();i.onerror=()=>b.remove();i.src='/added/'+owner+'?name='+encodeURIComponent(f.name);b.append(i);b.onclick=()=>{b.setAttribute('aria-expanded',String(b.classList.toggle('big')));grow();};return [b];
}
// What was sent with a message.
function show(owner,files,grow){const row=el('div','sent');for(const f of files||[]){const c=el('span','one');c.append(...thumb(owner,f,grow),el('small','',f.name));row.append(c);}return row;}
function create(box,{area,fail=()=>{},changed=()=>{},store={list:[]}}){
  const pick=el('input'),row=el('div','attach'),add=el('button','quiet','+ Add pictures or files');pick.type='file';pick.multiple=true;pick.hidden=true;pick.setAttribute('aria-label','Pictures or files');add.type='button';add.onclick=()=>pick.click();
  function draw(){row.replaceChildren(add,pick,...store.list.map(f=>{const c=el('span','chip');if(f.id)c.append(...thumb('new-'+f.id,f));c.append(f.id?f.name:'Adding '+f.name);if(f.id){const x=el('button','','×');x.type='button';x.setAttribute('aria-label','Remove '+f.name);x.onclick=()=>{store.list=store.list.filter(g=>g!==f);draw();};c.append(x);}return c;}));changed();}
  async function take(files){
    fail('');for(const file of [...files]){
      if(store.list.length>=10){fail('Up to 10 files at a time.');break;}if(file.size>25*1024*1024){fail(file.name+' is over 25 MB.');continue;}
      const f={name:file.name||'picture.png'};store.list.push(f);draw();
      try{Object.assign(f,await upload(file));}catch(e){store.list=store.list.filter(g=>g!==f);fail(e.message||'That file could not be added.');}draw();
    }
  }
  pick.onchange=()=>{void take(pick.files);pick.value='';};
  area.addEventListener('paste',e=>{if(e.clipboardData?.files.length&&!e.clipboardData.getData('text/plain')){e.preventDefault();void take(e.clipboardData.files);}});
  area.addEventListener('dragover',e=>{if([...e.dataTransfer.types].includes('Files')){e.preventDefault();area.classList.add('drop');}});area.addEventListener('dragleave',()=>area.classList.remove('drop'));
  area.addEventListener('drop',e=>{area.classList.remove('drop');if(e.dataTransfer.files.length){e.preventDefault();void take(e.dataTransfer.files);}});
  draw();box.replaceChildren(row);
  return {
    get files(){return store.list.filter(f=>f.id).map(({id,name})=>({id,name}));},
    get ids(){return store.list.filter(f=>f.id).map(f=>f.id);},
    get busy(){return store.list.some(f=>!f.id);},
    restore(files){store.list=Array.isArray(files)?files:[];draw();},
    clear(){store.list=[];draw();}
  };
}
return {create,show};
})();
