// Shows what an agent changed in its own copy, and what you can do with it.
const Changes=(()=>{
const el=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
const button=(text,fn,cls)=>{const b=el('button',cls,text);b.type='button';b.onclick=fn;return b;};
const MAKER={claude:'Anthropic',codex:'OpenAI',gemini:'Google',copilot:'GitHub',grok:'SpaceXSI (Grok)'},opened=new Map(),drafts=new Map(),trays=new Map();let seen={};
function fileBox(t,f){
  const d=el('details'),s=el('summary');s.append(el('span','',f.path+'  '));if(f.added===null)s.append(el('span','','not text'));else s.append(el('span','plus','+'+f.added+' '),el('span','minus','−'+f.removed));if(f.acts)s.append(el('div','flag','Look closely: this file can run things or steer agents.'));d.append(s);
  const key=t.id+f.path,fill=()=>{if(d.children.length>1)return;const p=el('div','diff');p.tabIndex=0;for(const l of f.diff.replace(/\n$/,'').split('\n'))p.append(el('span',l[0]==='+'?'in':l[0]==='-'?'gone':l[0]==='@'||l[0]==='\\'?'at':'',l||' '));if(!f.diff)p.append(el('span','at',f.added===null?'A picture or other file. Open it in the copy to see it.':f.cut?'Too long to show here.':'Nothing to show, only the file itself or its settings changed.'));else if(f.cut)p.append(el('span','at','The rest is too long to show here.'));d.append(p);};
  d.ontoggle=()=>{opened.set(key,d.open);if(d.open)fill();};if(opened.get(key)){fill();d.open=true;}return d;
}
function show(t,{api,load,say,checks,names,open,md,project,confirm,typed}){
  const box=el('div','changes'),url='/api/tasks/'+t.id+'/changes',w=t.work;if(w.state==='sent'){box.append(el('p','note','Its repair is on GitHub, in pull request '+t.pull?.number+'.'));return box;}
  if(['none','discarded'].includes(w.state)){box.append(el('p','note',w.state==='none'?'It changed no files.':'You threw its changes away. Your project was not touched.'));return box;}
  const testOnly=!!(project?.autoAdd&&project.testOnly),place=(w.inTest||w.state==='review'&&testOnly?'the test version of ':'')+(project?.name||'your project'),err=el('p','flag');err.setAttribute('role','alert');err.hidden=true;box.append(el('h3','',w.state==='added'?'Added to '+place:'What it changed'));
  const act=async(what,body)=>{err.hidden=true;for(const b of box.querySelectorAll('button'))b.disabled=true;try{await api(url+'/'+what,body);if(what==='more'){drafts.delete(t.id);trays.delete(t.id);}seen={};await load();return true;}catch(e){err.textContent=e.message;err.hidden=false;for(const b of box.querySelectorAll('button'))b.disabled=false;return false;}};
  if(t.flow)box.append(Flow.show(t,{names,act,confirm,maker:MAKER}));const busy=Flow.moving(t),body=el('div','changes');body.append(el('p','note','Reading the changes.'));box.append(body,err);
  const draw=d=>{
    const files=el('div','files'),row=el('div','row'),parts=[];files.append(...d.files.map(f=>fileBox(t,f)));if(d.more)files.append(el('p','note',d.more+' more files are not shown.'));
    for(const a of t.autoAdds||[])parts.push(el('p','note','Added automatically on '+new Date(a.at).toLocaleString()+'. Made by '+names[a.maker]+', checked by '+names[a.checker]+'.'));
    if(d.state==='added'&&w.inTest){parts.push(el('p','','Manage this local test change under Projects on Home.'),files);body.replaceChildren(...parts);return;}
    if(d.state==='added'){if(!w.promoted)row.append(button('Take it back out',()=>confirm('Take this change back out of '+place+'? You can add it again later.')&&act('undo',{confirm:true})));parts.push(el('p','','It is in '+place+' on this computer, on '+w.into+'. Nothing was pushed to GitHub.'),files,row);body.replaceChildren(...parts);return;}
    if(d.state!=='review'){body.replaceChildren(el('p','note','It changed no files.'));return;}
    const current=checks.find(c=>c.id===w.autoReview&&c.checked===w.head),reason=!current?w.autoReason||'Ask another agent to check this version.':['failed','cancelled','interrupted'].includes(current.status)?'The check did not finish successfully.':w.autoReason||'';
    parts.push(el('p','note',t.pull?'This is a repair for pull request '+t.pull.number+'. '+(w.clash?'You see how it solved each conflict. ':'')+'It goes there when you send it below. '+place+' on this computer stays as it is.':(t.phone&&project?.autoAdd?'You worked on this from your phone, so it is not added by itself. Look at it here or on the phone, then add it to '+place+'.':project?.autoAdd?'Waiting to add to '+place+'. '+reason:place+' is unchanged until you add this.')+(w.unsaved?' The copy was made without the '+w.unsaved+(w.unsaved===1?' unsaved change':' unsaved changes')+' in your project.':'')));
    const some=(l,n=l.length)=>l.slice(0,3).join(', ')+(n>3?' and '+(n-3)+' more':'');
    for(const o of d.near?.others||[]){const b=el('div','box warn');b.append(el('b','','Another change touches the same '+(o.count===1?'file':'files')),el('p','',some(o.files,o.count)+(o.count===1?' is':' are')+' also changed by “'+o.title+'”. Add one first. If the other then clashes, nothing is added and you can send it back to its agent.'),button('Look at the other change',()=>open(o.id)));parts.push(b);}
    if(d.near?.mine.length){const b=el('div','box warn');b.append(el('b','','You are working on the same '+(d.near.mine.length===1?'file':'files')),el('p','',some(d.near.mine)+(d.near.mine.length===1?' has':' have')+' unsaved changes in your project. Commit them before you add this.'));parts.push(b);}
    parts.push(files);
    for(const c of checks){const fresh=c.checked===w.head,b=el('div','box');b.append(el('b','',names[c.provider]+(c.status==='completed'?(fresh?' checked this':' checked an earlier version'):c.status==='failed'?' could not check this':['cancelled','interrupted'].includes(c.status)?' did not finish checking':c.status==='running'?' is checking this':' will check this when it is its turn')));if(c.status==='completed')b.append(md(c.answer));if(c.status==='failed')b.append(el('div'),button('See what happened',()=>open(c.id)));parts.push(b);}
    if(w.check){const b=el('div','box '+(w.check.ok?'good':'bad'));b.append(el('b','',w.check.why));if(w.check.text){const x=el('details');x.append(el('summary','','What it printed'),el('pre','plain',w.check.text));b.append(x);}parts.push(b);}
    if(busy&&!d.trying)row.append(el('span','note','You can decide when the handoff is done, or stop it now.'));
    else if(d.trying){row.append(el('span','note',d.trial==='godot'?'Running the game without a window. The first time can take several minutes.':'Running its tests.'),button('Stop',()=>act('stop',{})));setTimeout(()=>{if(box.isConnected)get();},2000);}
    else{
      if(d.leftovers)row.append(button('Discard leftover files',()=>confirm('Reset the task copy to its recorded change? This permanently discards all unrecorded edits and untracked files in that copy. Your project stays unchanged.')&&act('clean',{confirm:true,head:d.head}).then(ok=>ok&&get())));
      if(testOnly&&w.testBase&&t.status==='review'&&!t.pull)row.append(button('Reapply edits',()=>confirm('If an earlier change was removed, reapply only this task’s edits to the current test version? Review and tests must be repeated.')&&act('replay',{confirm:true,head:d.head})));
      if(!t.pull)row.append(button('Add to '+place,()=>confirm('Add this change to '+place+' on this computer? Nothing is pushed to GitHub.')&&act('add',{confirm:true,head:d.head,testOnly}),'go'));
      if(d.trial&&d.trialReady)row.append(button(d.trial==='godot'?'Check that the game starts':'Run its tests',()=>confirm('This runs the changed code on your computer, so look through the changes first. Run it now?')&&act('try',{confirm:true}).then(ok=>ok&&get())));
      if(!checks.some(c=>(!project?.autoAdd||c.id===w.autoReview&&c.status!=='completed')&&c.checked===w.head&&!['failed','cancelled','interrupted'].includes(c.status))){const other=t.provider==='codex'?'claude':'codex';row.append(button('Ask '+names[other]+' to check it',()=>confirm('This sends the change to '+(other==='codex'?'OpenAI':'Anthropic')+' and uses your plan. Start?')&&act('check',{confirm:true,provider:other})));}
      if(!t.flow)Flow.offer(row,t,{names,act,confirm,maker:MAKER});
      row.append(button('Throw away',()=>confirm('Throw away everything this agent changed? This cannot be undone.')&&act('discard',{confirm:true}),'quiet'));
    }
    parts.push(row);
    if(d.trial==='godot'&&!d.trialReady){const f=el('form'),l=el('label','note','To check that the game starts, tell BlockDevStudio where Godot is'),i=el('input'),b=el('button','','Save');i.placeholder='C:\\Godot\\Godot_v4_console.exe';i.required=true;l.append(i);f.append(l,b);f.onsubmit=async e=>{e.preventDefault();try{await api('/api/godot',{path:i.value.trim()});await get();}catch(x){err.textContent=x.message;err.hidden=false;}};parts.push(f);}
    if(!d.trying&&!busy&&t.session&&!typed){const f=el('form'),l=el('label','note','Want something different?'),i=el('textarea'),b=el('button','','Send back to '+names[t.provider]);i.rows=2;i.maxLength=8000;i.value=drafts.get(t.id)||'';i.oninput=()=>drafts.set(t.id,i.value);l.append(i);const tray=el('div');f.append(l,tray,b);const fail=m=>{err.textContent=m||'';err.hidden=!m;},add=Attach.create(tray,{area:i,fail,store:trays.get(t.id)||(trays.set(t.id,{list:[]}),trays.get(t.id))});f.onsubmit=e=>{e.preventDefault();if(add.busy)return fail('A file is still being added. Try again in a moment.');if(i.value.trim())act('more',{text:i.value.trim(),files:add.ids});};parts.push(f);}
    body.replaceChildren(...parts);
  };
  const get=async()=>{try{const d=await api(url);seen={key:t.id+w.head+w.state,data:d};draw(d);}catch(e){body.replaceChildren(el('p','note',e.message));}};
  if(seen.key===t.id+w.head+w.state)draw(seen.data);get();return box;
}
return {show};
})();
