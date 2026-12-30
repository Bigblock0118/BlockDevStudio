// A step an agent wants to take while it works. It waits until you answer.
const Steps=(()=>{
const el=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
const notes=new Map();
// send(body) posts the answer.
function show(a,who,send){
  const box=el('div','step'),err=el('p','flag'),row=el('div','row');err.setAttribute('role','alert');err.hidden=true;
  const act=async(what,more)=>{for(const b of box.querySelectorAll('button'))b.disabled=true;try{await send({ask:a.id,do:what,...more});notes.delete(a.id);}catch(e){err.textContent=e.message;err.hidden=false;for(const b of box.querySelectorAll('button'))b.disabled=false;}};
  const button=(text,cls,fn)=>{const b=el('button',cls,text);b.type='button';b.onclick=fn;return b;};
  box.append(el('p','ask',who+' wants to '+a.what+(a.note?': '+a.note:'')));if(a.text){const p=el('pre','plain',a.text);p.tabIndex=0;box.append(p);}
  if(a.always&&/command/.test(a.what))box.append(el('p','note','Look closely: this can reach outside its copy or is hard to undo.'));
  row.append(button('Allow once','go',()=>act('once')));if(a.again)row.append(button(/command/.test(a.what)?'Allow this command for the whole task':'Allow for the whole task','',()=>act('task')));
  const i=el('input');i.placeholder='Say why, or what to do instead';i.setAttribute('aria-label','What to do instead');i.maxLength=1000;i.value=notes.get(a.id)||'';i.oninput=()=>notes.set(a.id,i.value);
  const no=el('form','row');no.onsubmit=e=>{e.preventDefault();act('no',{note:i.value});};const b=el('button','','No');no.append(i,b);box.append(row,no,err);return box;
}
return {show};
})();
