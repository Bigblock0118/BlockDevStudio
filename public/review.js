// The review part under a library file: checks, where it comes from, and what a person decides about it.
const el=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
export const NAMES={new:'Needs a look',changed:'Changed since approval',approved:'Approved',works:'Works in the game',changes:'Needs changes',refused:'Do not use'};
export const badge=status=>el('span','badge '+status,NAMES[status]||NAMES.new);
const marks={ok:['✓','Fine'],warn:['!','Look at this'],bad:['✕','Problem'],need:['?','Missing']};
// "send" posts to the app, "changed" tells the page that this file has a new state.
export function reviewBox(item,{send,changed}){
  const box=el('section','review'),head=el('div','review-head'),main=el('div'),said=el('p','note'),id=item.from.slice(8);said.setAttribute('role','status');
  head.append(el('h3','','Review'),badge(item.review?.status));box.append(head,main,said);main.append(el('p','note','Checking this file.'));let d=null,busy=false;
  const show=()=>{
    head.lastChild.replaceWith(badge(d.review.status));const list=el('ul','checks');
    list.append(...d.checks.map(c=>{const li=el('li',c.level),m=el('span','mark',marks[c.level][0]);m.setAttribute('role','img');m.setAttribute('aria-label',marks[c.level][1]);li.append(m,el('span','',c.text));return li;}));
    const uses=el('p','note',d.uses.length?'In the game: '+d.uses.map(u=>u.project+', '+u.path+(u.engine==='imported'?' (Godot imported it)':u.engine==='failed'?' (Godot could not import it)':'')).join('; ')+'.':'No project has this exact file yet.'+(d.partial?' A project is very large, so only part of it was searched.':''));
    const form=el('form','review-form'),field=(name,input)=>{const l=el('label','',name);l.append(input);form.append(l);return input;},text=(name,value,hint,max=500)=>{const i=el('input');i.value=value;i.maxLength=max;i.placeholder=hint;return field(name,i);};
    const license=el('select');license.append(new Option('Not chosen yet',''),...Object.entries(d.licenses).map(([k,l])=>new Option(l.name,k)));license.value=d.review.license;field('License',license);
    const source=text('Where it came from',d.review.source,'A tool, a person or a link'),credit=text('Who to credit',d.review.credit,'For example: Rusty Barrel by Jo Smith'),comment=text('Comment','','What is good, or what should change',1000);
    const hint=el('p','note','Meshy: models made on a paid plan are yours. Models made on the free plan are CC BY, and need credit to Meshy.');form.append(hint);
    const row=el('div','row-chips'),status=d.review.status,ok=['approved','works'].includes(status);form.append(row);
    const decide=async(next,anyway)=>{
      if(busy)return;if(next==='changes'&&!comment.value.trim()){said.textContent='Write in the comment what should change.';comment.focus();return;}
      busy=true;for(const b of row.children)b.disabled=true;said.textContent='Saving.';
      try{d=await send('/api/asset/'+id+'/decide',{path:item.path,file:d.file,...(next?{status:next}:{}),license:license.value,source:source.value,credit:credit.value,comment:comment.value,...(anyway?{anyway:true}:{})});item.review=d.review;show();said.textContent='Saved.';changed(item);}
      catch(e){said.textContent=e.message;for(const b of row.children)b.disabled=false;}busy=false;
    };
    const act=(name,next,cls)=>{const b=el('button',cls,name);b.type='button';b.onclick=()=>decide(next,b.dataset.anyway==='yes');row.append(b);return b;};
    const yes=ok?null:act('Approve','approved','yes');if(status==='approved'&&d.uses.length)act('It works in the game','works','yes');
    if(status!=='changes')act('Needs changes','changes');if(status!=='refused')act('Do not use','refused');if(['approved','works','refused'].includes(status))act(ok?'Take back approval':'Look at it again','new');const save=act('Save details',undefined);
    const look=()=>{const l=d.licenses[license.value];credit.parentElement.hidden=!l?.credit&&!credit.value;hint.hidden=!/meshy/i.test(source.value+' '+(item.about||''));
      // A known problem never blocks a person, but the button says so.
      const bad=l?.stop||d.checks.some(c=>c.level==='bad'&&!c.text.startsWith('This license'));if(yes){yes.textContent=bad?'Approve anyway':'Approve';yes.dataset.anyway=bad?'yes':'';}save.dataset.anyway=l?.stop?'yes':'';};
    license.onchange=source.oninput=credit.onchange=look;look();form.onsubmit=e=>{e.preventDefault();void decide();};
    const log=el('details','review-log');log.append(el('summary','','History'),...d.log.map(t=>el('p','note',t)));main.replaceChildren(list,uses,form,...(d.log.length?[log]:[]));
  };
  send('/api/asset/'+id,{path:item.path}).then(x=>{d=x;if(item.review?.status!==d.review.status){item.review=d.review;changed(item);}show();},e=>{main.replaceChildren(el('p','note',e.message));});return box;
}
