// Shows where a change is when it is handed on by itself: checked, fixed, checked again, tested.
const Flow=(()=>{
const el=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
const button=(text,fn,cls)=>{const b=el('button',cls,text);b.type='button';b.onclick=fn;return b;};
const moving=t=>['build','check','fix','test'].includes(t?.flow?.state);
function says(t,names){
  const f=t.flow,who=names[f.check];
  if(f.state==='done')return f.why?'Checked by '+who+'. '+f.why:f.tests==='never'?who+' checked it and found it good':who+' checked it and its tests pass';
  return ({build:'Is handed to '+who+' next',check:who+' is checking it',fix:names[t.provider]+' is fixing what was found',test:'Its tests are running',ask:'Checked. Waits for your yes to run its tests'})[f.state]||f.why||'The handoff stopped';
}
const ask=(t,{names,confirm,maker},who)=>confirm((who==='ollama'?'A local model checks each version of this change.':'This sends the change to '+maker[who]+' and uses that plan, once for each version.')+' If '+names[who]+' finds problems, they go back to '+names[t.provider]+'. Nothing is added to your project. Start?');
function show(t,o){
  const f=t.flow,box=el('div','box flow'+(f.state==='done'?' good':f.state==='stopped'?' bad':'')),list=el('ol'),row=el('div','row');
  box.append(el('b','',f.state==='off'?'The handoff is off':says(t,o.names)));if(f.state==='ask'&&f.why)box.append(el('p','note',f.why));
  for(const s of f.steps.filter(s=>s.who)){const li=el('li',s.ok===true?'ok':s.ok===false?'no':'');li.append(el('i','',s.ok===true?'✓':s.ok===false?'!':'·'));const p=el('span','',s.who+': '+s.said+' ');p.append(el('small','',new Date(s.at).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})));li.append(p);list.append(li);}
  if(list.children.length)box.append(list);
  if(f.round)box.append(el('small','','Sent back '+f.round+' of at most '+f.rounds+(f.rounds===1?' time':' times')+'.'));
  if(t.work?.state==='review'){if(moving(t))row.append(button('Stop handing on',()=>o.act('flow',{on:false})));else if(['stopped','off'].includes(f.state))row.append(button('Check and fix again',()=>ask(t,o,f.check)&&o.act('flow',{on:true,confirm:true})));}
  if(row.children.length)box.append(row);return box;
}
// For a change that was made without a handoff.
function offer(row,t,o){const who=t.provider==='codex'?'claude':'codex';row.append(button('Check and fix by itself',()=>ask(t,o,who)&&o.act('flow',{on:true,confirm:true,set:{check:who,rounds:2,tests:'ask'}})));}
return {moving,says,show,offer};
})();
