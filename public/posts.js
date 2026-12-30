// What an agent asked to post on GitHub. Nothing goes out from here without a press, unless you allowed it in Settings.
const Posts=(()=>{
const el=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
const button=(text,fn,cls)=>{const b=el('button',cls,text);b.type='button';b.onclick=fn;return b;};
const wants={branch:'put its change on a branch of its own',pr:'open a pull request with its change',test:'put its change into the shared test branch',comment:'write a comment on #',issue:'open an issue',repair:'send its repair to pull request ',merge:'merge pull request '};
const drafts=new Map();
const link=(text,url)=>{const a=el('a','',text);if(/^https:\/\/github\.com\//.test(url||'')){a.href=url;a.target='_blank';a.rel='noopener noreferrer';}return a;};
function show(t,{api,load,names,confirm}){
  const box=el('div','changes posts'),err=el('p','flag');err.setAttribute('role','alert');err.hidden=true;box.append(el('h3','','On GitHub'));
  const act=async(p,body)=>{err.hidden=true;for(const b of box.querySelectorAll('button'))b.disabled=true;try{await api('/api/tasks/'+t.id+'/posts/'+p.id,body);drafts.delete(p.id);await load();}catch(e){err.textContent=e.message;err.hidden=false;for(const b of box.querySelectorAll('button'))b.disabled=false;}};
  for(const p of t.posts){
    const b=el('div','box'),what=(wants[p.kind]||'post something')+(p.number||'');
    if(p.state!=='open'){b.append(el('p','note',p.state==='done'?(['repair','merge'].includes(p.kind)?'Done: ':'Posted: '):p.state==='old'?'Not done, because the pull request changed since: ':p.state==='skipped'?'Not posted, you said no: ':'Not posted, '+names[t.provider]+' may not do this or had no change for it: '),p.state==='done'?link(p.said,p.url):el('span','',what));box.append(b);continue;}
    const d=drafts.get(p.id)||{};b.append(el('b','',names[t.provider]+' wants to '+what));if(p.why)b.append(el('p','note',p.why));if(p.problem)b.append(el('p','flag',p.problem));
    const field=(name,key,tag)=>{if(p[key]===undefined)return;const l=el('label','note',name),i=el(tag);if(tag==='textarea')i.rows=Math.min(12,Math.max(3,p[key].split('\n').length+1));i.maxLength=key==='title'?200:20000;i.value=d[key]??p[key];i.oninput=()=>drafts.set(p.id,{...drafts.get(p.id),[key]:i.value});l.append(i);b.append(l);};
    field('Title','title','input');field('Text','body','textarea');
    const row=el('div','row'),mine=()=>drafts.get(p.id)||{};
    const [yes,ask]={merge:['Merge it','Merge pull request '+p.number+' with your GitHub sign-in? It then counts for everyone.'+(p.why?' '+p.why:'')],repair:['Send the repair','Add this repair to pull request '+p.number+' on GitHub with your sign-in? Its checks then run again.']}[p.kind]||['Post it','Post this on GitHub with your sign-in? Everyone who can see the repository can read it.'];
    row.append(button(yes,()=>confirm(ask)&&act(p,{do:'post',confirm:true,head:p.kind==='merge'?p.head:t.work?.head,...mine()}),'go'),button('No thanks',()=>act(p,{do:'skip'}),'quiet'));b.append(row);box.append(b);
  }
  box.append(err,el('p','note',(t.pull?.do==='look'?'':'Look through its changes before you post them. ')+'You choose what each agent may do on GitHub in Settings, Roles and permissions.'));return box;
}
return {show,open:t=>(t.posts||[]).filter(p=>p.state==='open').length};
})();
