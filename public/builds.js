{
const $=id=>document.getElementById(id),el=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
const button=(text,fn,cls)=>{const b=el('button',cls,text);b.type='button';b.onclick=fn;return b;},out=(text,url,cls)=>{const a=el('a',cls,text);if(/^https:\/\/github\.com\//.test(url||''))a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a;};
let api,projects=[],project=null,data=null,turn=0,writing='',sending=null,shown='';
const say=t=>{$('notice').textContent=t||'';$('notice').hidden=!t;},when=t=>t?new Date(t).toLocaleString([],{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):'',short=s=>s.slice(0,7),count=(n,w)=>n+' '+w+(n===1?'':'s');
const words={passed:'Tests passed',failed:'Tests failed',running:'Testing now',partial:'Not fully tested',none:'Not tested yet',replaced:'Skipped for a newer one'};
function tabs(){$('projects').replaceChildren(...projects.map(p=>{const b=button(p.name,()=>pick(p));b.setAttribute('aria-pressed',String(p===project));return b;}));}
function steps(){
  const b=data.builds.find(b=>b.total),p=$('path');p.hidden=!b&&!data.pr;if(p.hidden)return;
  const best=b&&(data.builds.find(x=>x.played?.result==='works'&&x.state==='passed')||b),played=best?.played?.result;
  const list=[[best&&best!==data.builds[0]?'In build '+short(best.sha):'Updates in',best?count(best.total,'update'):'None waiting','done'],['Tests',best?words[best.state]:'Passed',!best||best.state==='passed'?'done':['failed','partial'].includes(best.state)?'bad':'here'],['Played',played==='works'?'Works':played?'Has a problem':best?'Not played yet':'Works',played==='problem'?'bad':!best||played==='works'?'done':best.state==='passed'?'here':''],['One pull request',data.pr?'Number '+data.pr.number+' is open':'Not opened',data.pr||(played==='works'&&best.state==='passed')?'here':'']];
  p.replaceChildren(...list.map(([a,t,c])=>{const li=el('li',c);li.append(el('b','',a),el('span','',t));return li;}));
}
async function mark(b,result,note=''){say('');try{const r=await api('/api/projects/'+project.id+'/builds/played',{sha:b.sha,result,note});writing='';await load();if(r.kept===false)say('Saved here, but the studio vault could not be updated.');}catch(e){say(e.message);}}
async function build(b,what){say('');try{await api('/api/projects/'+project.id+'/builds/'+what,{sha:b.sha});if(what==='save')watch();}catch(e){say(e.message);}}
let watching=0;function watch(){clearTimeout(watching);watching=setTimeout(async()=>{await load();if(data?.builds.some(b=>b.saving&&!b.saving.error))watch();},1000);}
function folder(){$('folder').hidden=!data;$('f-now').textContent=data?.folder?'Builds you save go to '+data.folder+', in a section for each game.':'Choose a folder to keep playable builds in, with a section for each game. If you sync it with your team, everyone gets the same builds.';$('f-change').textContent=data?.folder?'Change folder':'Choose folder';}
function card(b,newest){
  const c=el('article','build '+b.state),head=el('div','b-head'),t=el('time','',when(b.at));head.append(el('h2','','Build '+short(b.sha)),t,el('span','st',words[b.state]));c.append(head);
  if(b.state==='partial')c.append(el('p','mark problem','These checks did not run for this build: '+b.missing.join(', ')+'. It cannot go into a pull request until they pass.'));
  if(b.runs.length){const k=el('div','checks');for(const r of b.runs)k.append(out(r.name+': '+(r.status!=='completed'?'running':r.conclusion==='success'?'passed':r.conclusion||'done'),r.url,r.conclusion||''));c.append(k);}
  const news=el('ul');for(const u of b.news){const li=el('li',u.kind);li.append(el('b','',u.title),el('span','',u.by));news.append(li);}c.append(el('h3','','New in this build'),news);
  if(b.played){const m=el('p','mark '+b.played.result,(b.played.result==='works'?'You played this and it works':'You found a problem')+(b.played.note?': '+b.played.note:'.'));c.append(m);if(b.played.result==='problem')c.append(el('p','note','Ask whoever added the update that broke it to take it back out. The next build then has everything else.'));}
  const tools=el('div','do');
  if(b.state==='passed'){
    const game=b.game,size=game?' ('+Math.round(game.size/1e6)+' MB)':'',busy=b.saving&&!b.saving.error;
    if(b.saved){c.append(el('p','note','Saved in '+b.saved));if(data.canShow)tools.append(button('Show in folder',()=>build(b,'show'),b.played?'':'go'));}
    else if(busy)c.append(el('p','note','Saving it to the Test builds folder: '+(b.saving.percent<100?b.saving.percent+'%':'unpacking')+'.'));
    else if(game){if(b.saving)c.append(el('p','mark problem',b.saving.error));if(data.folder)tools.append(button('Save to Test builds'+size,()=>build(b,'save'),b.played?'':'go'));tools.append(out('Get the build'+(data.folder?' on GitHub':size),game.url,b.played||data.folder?'':'go'));}
    if(b.played?.result==='works'){if(data.pr)tools.append(out('See pull request '+data.pr.number,data.pr.url,'go'));else tools.append(button('Open one pull request',()=>draft(b),'go'));}
  }
  if(b.state!=='none'&&b.state!=='running'){
    if(!b.played&&b.state==='passed')tools.append(button('Played, it works',()=>mark(b,'works')));
    if(!b.played&&writing!==b.sha)tools.append(button('It has a problem',()=>{writing=b.sha;render();$('what')?.focus();}));
    if(b.played)tools.append(button('Clear my mark',()=>mark(b,'clear')));
  }
  if(tools.children.length)c.append(tools);
  if(writing===b.sha&&!b.played){const f=el('form'),l=el('label','','What went wrong?'),i=el('textarea'),d=el('div','do'),s=el('button','go','Save');i.id='what';i.rows=3;i.required=true;i.maxLength=2000;s.type='submit';l.append(i);d.append(s,button('Cancel',()=>{writing='';render();}));f.append(l,d);f.onsubmit=e=>{e.preventDefault();mark(b,'problem',i.value);};c.append(f);}
  return c;
}
function render(){
  if(!data)return;steps();folder();const s=$('status'),n=data.now;$('edit').hidden=!$('branch').hidden;
  s.textContent=!data.exists?'The shared test branch “'+data.branch+'” does not exist in '+data.repo+' yet. Once it does, every update put into it shows up here as a build you can play.':!data.builds.length?'Everything in “'+data.branch+'” is already on '+data.main+'.':'“'+data.branch+'” in '+data.repo+(data.behind?' is missing '+count(data.behind,'newer change')+' from '+data.main+'.':' has everything from '+data.main+'.')+(data.more?' Only the oldest part of this very long list is shown.':'');
  const [first,...rest]=data.builds,list=first?[card(first,true)]:[];
  const good=rest.find(b=>b.state==='passed'),near=rest.filter(b=>b===good||b.played?.result==='works');list.push(...near.map(b=>card(b)));
  const old=rest.filter(b=>!near.includes(b));if(old.length){const d=el('details','older');d.open=!!$('builds').querySelector('details')?.open;d.append(el('summary','',count(old.length,'other build')),...old.map(b=>card(b)));list.push(d);}
  if(!data.exists){const d=el('div','do');d.append(button('Make the test branch',async()=>{say('');try{await api('/api/projects/'+project.id+'/builds/branch',{confirm:true});await load(true);}catch(e){say(e.message);}},'go'));list.push(el('p','note','This makes “'+data.branch+'” on GitHub from the newest version of '+data.main+'. Nothing else changes.'),d);}
  else if(first?.state==='none')list.unshift(el('p','note','GitHub has not tested this version. If it never does, add “'+data.branch+'” to the branches in the project’s GitHub checks, next to '+data.main+'.'));
  $('builds').replaceChildren(...list);
  $('now').replaceChildren(...(n?[el('span','','On '+data.main+' now: '+n.title+' ('+short(n.sha)+'), '+words[n.state].toLowerCase()+'. '),out('See its checks',n.runs[0]?.url)]:[]));
}
async function load(fresh){
  const mine=++turn,p=project;if(!p)return;try{const d=await api('/api/projects/'+p.id+'/builds'+(fresh?'?fresh':''));if(mine!==turn)return;const now=JSON.stringify({...d,checkedAt:0});data=d;if(now!==shown||fresh||!writing){shown=now;if(!writing||!$('what')?.value)render();}}
  catch(e){if(mine!==turn)return;if(!data){$('status').textContent=e.message;$('builds').replaceChildren();$('now').replaceChildren();$('path').hidden=true;}else say(e.message);}
}
async function pick(p){project=p;data=null;writing=shown='';say('');history.replaceState(null,'','#'+p.id);tabs();$('branch').hidden=true;$('edit').hidden=true;$('path').hidden=true;$('builds').replaceChildren();$('now').replaceChildren();$('status').textContent='Checking GitHub.';await load();}
function draft(b){sending=b;$('pr-about').textContent='This makes a frozen copy of build '+short(b.sha)+' in '+data.repo+' and asks to add it to '+data.main+'. Updates that arrive later stay out. Nothing is merged.';$('pr-title').value=b.draft.title;$('pr-body').value=b.draft.body;$('pr-error').hidden=true;$('pr').showModal();}
$('pr-close').onclick=()=>$('pr').close();
$('pr-form').onsubmit=async e=>{e.preventDefault();$('pr-go').disabled=true;$('pr-error').hidden=true;try{await api('/api/projects/'+project.id+'/builds/pr',{sha:sending.sha,title:$('pr-title').value,body:$('pr-body').value,confirm:true});$('pr').close();await load(true);}catch(x){$('pr-error').textContent=x.message;$('pr-error').hidden=false;}finally{$('pr-go').disabled=false;}};
$('edit').onclick=()=>{$('b-need').replaceChildren(...(data?.usual||[]).map(n=>{const l=el('label'),i=el('input');i.type='checkbox';i.value=n;i.checked=data.needs.includes(n);l.append(i,n);return l;}));$('b-checks').hidden=!data?.usual?.length;$('b-test').value=data?.branch||'playtest';$('b-main').value=data?.main||'main';$('branch').hidden=false;$('edit').hidden=true;$('b-test').focus();};
$('branch-form').onsubmit=async e=>{e.preventDefault();try{await api('/api/projects/'+project.id+'/builds/setup',{branch:$('b-test').value.trim(),main:$('b-main').value.trim(),...(data?.usual?.length?{need:[...$('b-need').querySelectorAll('input:checked')].map(i=>i.value)}:{})});await pick(project);}catch(x){say(x.message);}};
$('f-change').onclick=()=>{$('folder-form').hidden=false;$('f-path').value=data?.folder||'';$('f-path').focus();};$('f-cancel').onclick=()=>{$('folder-form').hidden=true;};
$('f-pick').onclick=async()=>{try{const r=await api('/api/projects/pick',{});if(r.path)$('f-path').value=r.path;}catch(e){say(e.message);}};
$('folder-form').onsubmit=async e=>{e.preventDefault();say('');try{await api('/api/test-folder',{path:$('f-path').value.trim()});$('folder-form').hidden=true;await load(true);}catch(x){say(x.message);}};
$('again').onclick=async()=>{say('');$('again').disabled=true;await load(true);$('again').disabled=false;};
(async()=>{
  if(window.BuildSample){$('sample').hidden=false;$('back').hidden=true;$('sample').textContent=BuildSample.label;api=BuildSample.api;}
  else{let token='';api=async(url,b)=>{if(!token)token=(await (await fetch('/api/bootstrap')).json()).token;const res=await fetch(url,{method:b?'POST':'GET',headers:{'X-Forge-Token':token,...(b?{'Content-Type':'application/json'}:{})},body:b?JSON.stringify(b):undefined}),d=await res.json();if(!res.ok)throw Error(d.error||'That did not work.');return d;};}
  try{projects=(await api('/api/state')).state.projects;}catch{say('BlockDevStudio is not responding. Check that it is still running.');return;}
  if(!projects.length){$('again').hidden=true;$('status').textContent='Add a project in Settings first.';return;}
  await pick(projects.find(p=>p.id===location.hash.slice(1))||projects[0]);if(new URLSearchParams(location.search).has('edit'))$('edit').click();setInterval(()=>{if(!document.hidden&&!$('pr').open)load();},60e3);
})();
}
