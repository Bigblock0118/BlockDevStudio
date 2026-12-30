{
const $=id=>document.getElementById(id),el=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
const button=(text,fn,cls)=>{const b=el('button',cls,text);b.type='button';b.onclick=fn;return b;},out=(text,url,cls)=>{const a=el('a',cls,text);if(/^https:\/\/github\.com\//.test(url||''))a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a;};
let start='',api,projects=[],project=null,data=null,turn=0,writing='',sending=null,shown='';
const say=t=>{$('notice').textContent=t||'';$('notice').hidden=!t;},when=t=>t?new Date(t).toLocaleString([],{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):'',short=s=>s.slice(0,7),count=(n,w)=>n+' '+w+(n===1?'':'s');
const words={passed:'Tests passed',failed:'Tests failed',running:'Testing now',partial:'Not fully tested',none:'Not tested yet',replaced:'Skipped for a newer one'};
function tabs(){$('projects').replaceChildren(...projects.map(p=>{const b=button(p.name,()=>pick(p));b.setAttribute('aria-pressed',String(p===project));return b;}));}
// A build whose updates were partly taken out later is not the one to ship.
const others=(b,result)=>b.reports.filter(r=>!r.mine&&r.result===result);
function steps(){
  const b=data.builds[0]?.total?data.builds[0]:null,p=$('path');p.hidden=!b&&!data.pr;if(p.hidden)return;
  const best=b&&(data.builds.find(x=>x.played?.result==='works'&&x.state==='passed'&&!x.old)||b),played=best?.played?.result,bad=best?others(best,'problem')[0]:null,good=best?others(best,'works')[0]:null;
  const list=[[best&&best!==data.builds[0]?'In build '+short(best.sha):'Updates in',best?count(best.total,'update'):'None waiting','done'],['Tests',best?words[best.state]:'Passed',!best||best.state==='passed'?'done':['failed','partial'].includes(best.state)?'bad':'here'],['Played',played==='problem'?'Has a problem':bad?bad.name+' found a problem':played==='works'||!best?'Works':good?'Works for '+good.name+', not played by you':'Not played yet',played==='problem'||bad?'bad':!best||played==='works'?'done':best.state==='passed'?'here':''],['One pull request',data.pr?'Number '+data.pr.number+' is open':'Not opened',data.pr||(played==='works'&&!bad&&best.state==='passed')?'here':'']];
  p.replaceChildren(...list.map(([a,t,c])=>{const li=el('li',c);li.append(el('b','',a),el('span','',t));return li;}));
}
async function mark(b,report){const r=await api('/api/projects/'+project.id+'/builds/played',{sha:b.sha,...report});writing='';await load();if(r.kept===false)say('Saved here, but the studio vault could not be updated, so your team does not see it yet.');}
const tell=fn=>async()=>{say('');try{await fn();}catch(e){say(e.message);}};
const said={passed:'Passed',minor:'Small issue',failed:'Failed'};
// One column for each tester, so it is clear who saw what.
function reports(b){
  const box=el('div','reports'),wrap=el('div','wide'),t=el('table'),head=el('tr'),by=new Map(b.reports.map(r=>[r.name,r])),people=[...by.keys(),...data.people.filter(n=>!by.has(n))];
  head.append(el('td'),...people.map(n=>{const h=el('th','',n);h.scope='col';return h;}));
  const row=(name,cell)=>{const r=el('tr'),h=el('th','',name);h.scope='row';r.append(h,...people.map(n=>{const [text,cls]=cell(by.get(n));return el('td',cls,text);}));return r;};
  const rated=[...new Set([...data.areas,...b.reports.flatMap(r=>Object.keys(r.areas))])].filter(a=>b.reports.some(r=>r.areas[a]));
  t.append(head,row('The build',r=>!r?['Not played yet','none']:r.result==='works'?['Works','passed']:['Has a problem','failed']),...rated.map(a=>row(a,r=>r?.areas[a]?[said[r.areas[a]],r.areas[a]]:['Not tested','none'])));wrap.append(t);box.append(el('h3','','Playtest reports'),wrap);
  for(const r of b.reports)if(r.note)box.append(el('p','mark '+r.result,r.name+': '+r.note));
  return box;
}
function report(b){
  const f=el('form','report'),r=b.reports.find(r=>r.mine),field=(text,x)=>{const l=el('label','',text);l.append(x);return l;},name=el('input'),note=el('textarea'),err=el('p','mark problem'),d=el('div','do'),s=el('button','go','Save report'),pick=el('fieldset','pick'),grid=el('div','areas');
  name.required=true;name.maxLength=60;name.value=data.me;name.id='r-name';note.id='what';note.rows=3;note.maxLength=2000;note.value=r?.note||'';err.hidden=true;err.setAttribute('role','alert');s.type='submit';
  pick.append(el('legend','','How did it go?'));for(const [v,t] of [['works','It works'],['problem','It has a problem']]){const l=el('label'),i=el('input');i.type='radio';i.name='result';i.value=v;i.required=true;i.checked=(r?.result||start)===v;i.onchange=()=>{note.required=v==='problem';};if(i.checked)note.required=v==='problem';l.append(i,t);pick.append(l);}
  const picks=[...new Set([...data.areas,...Object.keys(r?.areas||{})])].slice(0,20).map(a=>{const x=el('select');for(const [v,t] of [['','Not tested'],...Object.entries(said)]){const o=el('option','',t);o.value=v;x.append(o);}x.value=r?.areas[a]||'';grid.append(field(a,x));return [a,x];});
  d.append(s,button('Cancel',()=>{writing='';render();}));f.append(field('Your name'+(data.shared?', as your team sees it':''),name),pick,grid,field('What did you see? Needed when there is a problem.',note));
  if(!data.shared)f.append(el('p','note','This project does not share notes, so the report stays on this computer. Turn on sharing under Shared notes in Settings to let your team see it.'));
  f.append(err,d);f.onsubmit=async e=>{e.preventDefault();s.disabled=true;err.hidden=true;try{await mark(b,{name:name.value,result:f.elements.result.value,note:note.value,areas:Object.fromEntries(picks.filter(([,x])=>x.value).map(([a,x])=>[a,x.value]))});}catch(x){err.textContent=x.message;err.hidden=false;s.disabled=false;}};
  return f;
}
// Going back and taking out share one dialog, because both add one new version without some updates.
let step=null;
function askUndo(ask,head,go,list,what='These come out'){
  if(list.some(u=>u.back))what='What changes';step={...ask,head:data.head};$('undo-head').textContent=head;$('undo-go').textContent=go;$('undo-error').hidden=true;$('undo-what').textContent=what;$('undo-list').replaceChildren(...list.map(u=>{const li=el('li');li.append(el('b','',u.title),el('span','',u.back?'Comes back':u.by));return li;}));
  $('undo-about').textContent='This adds a new version to “'+data.branch+'” on GitHub, for everyone. Nothing is erased, '+data.main+' stays as it is, and GitHub tests the new build. '+(what!=='These come back'?'To bring something back later, use this page. Merging its branch again does not bring it back.':'');$('undo').showModal();
}
async function build(b,what){say('');try{await api('/api/projects/'+project.id+'/builds/'+what,{sha:b.sha});if(what==='save')watch();}catch(e){say(e.message);}}
let watching=0;function watch(){clearTimeout(watching);watching=setTimeout(async()=>{await load();if(data?.builds.some(b=>b.saving&&!b.saving.error))watch();},1000);}
function folder(){$('folder').hidden=!data;$('f-now').textContent=data?.folder?'Builds you save go to '+data.folder+', in a section for each game.':'Choose a folder to keep playable builds in, with a section for each game. If you sync it with your team, everyone gets the same builds.';$('f-change').textContent=data?.folder?'Change folder':'Choose folder';}
function card(b,newest){
  const c=el('article','build '+b.state),head=el('div','b-head'),t=el('time','',when(b.at));head.append(el('h2','','Build '+short(b.sha)),t,el('span','st',words[b.state]));c.append(head);
  if(b.state==='partial')c.append(el('p','mark problem','These checks did not run for this build: '+b.missing.join(', ')+'. It cannot go into a pull request until they pass.'));
  if(b.runs.length){const k=el('div','checks');for(const r of b.runs)k.append(out(r.name+': '+(r.status!=='completed'?'running':r.conclusion==='success'?'passed':r.conclusion||'done'),r.url,r.conclusion||''));c.append(k);}
  const news=el('ul');for(const u of b.news){
    const li=el('li',u.kind+(u.out?' out':'')),side=el('span','side');li.append(el('b','',u.title),side);side.append(el('span','',u.out?'Taken out later':u.by));news.append(li);
    if(u.kind!=='sync'&&!u.out){const back=u.kind==='undo'&&/^(Take out: |Go back to )/.test(u.title),text=back?'Put back':u.kind==='undo'?'Undo':'Take out',x=button(text,()=>askUndo({out:u.sha},back?'Put this back?':text+' this update?',text,back?data.updates.filter(v=>u.takes.includes(v.sha)&&v.kind==='update'):[u],back?'These come back':'These come out'),'take');x.setAttribute('aria-label',text+': '+u.title);side.append(x);}
  }c.append(el('h3','','New in this build'),news);
  if(b.reports.length)c.append(reports(b));if(b.old)c.append(el('p','note','Some updates in this build were taken out later.'));
  if(b.reports.some(r=>r.result==='problem')&&newest)c.append(el('p','note','Know which update broke it? Take it out above. Everything else stays, and GitHub makes a new build.'));
  const tools=el('div','do');
  if(b.state==='passed'){
    const game=b.game,size=game?' ('+Math.round(game.size/1e6)+' MB)':'',busy=b.saving&&!b.saving.error;
    if(b.saved){c.append(el('p','note','Saved in '+b.saved));if(data.canShow)tools.append(button('Show in folder',()=>build(b,'show'),b.played?'':'go'));}
    else if(busy)c.append(el('p','note','Saving it to the Test builds folder: '+(b.saving.percent<100?b.saving.percent+'%':'unpacking')+'.'));
    else if(game){if(b.saving)c.append(el('p','mark problem',b.saving.error));if(data.folder)tools.append(button('Save to Test builds'+size,()=>build(b,'save'),b.played?'':'go'));tools.append(out('Get the build'+(data.folder?' on GitHub':size),game.url,b.played||data.folder?'':'go'));}
    if(b.played?.result==='works'){if(data.pr)tools.append(out('See pull request '+data.pr.number,data.pr.url,'go'));else tools.append(button('Open one pull request',()=>draft(b),others(b,'problem').length?'':'go'));}
  }
  if(b.state!=='none'&&b.state!=='running'){
    const write=result=>{start=result;writing=b.sha;render();$(data.me?'what':'r-name')?.focus();};
    if(writing!==b.sha){
      if(!b.played&&b.state==='passed')tools.append(button('Played, it works',data.me?tell(()=>mark(b,{result:'works'})):()=>write('works')));
      tools.append(button(b.played?'Change my report':'Write a report',()=>write('')));if(b.played)tools.append(button('Clear my report',tell(()=>mark(b,{result:'clear'}))));
    }
  }
  const later=data.updates.slice(0,data.updates.findIndex(u=>u.sha===b.sha)).filter(u=>u.kind!=='sync');
  if(!newest&&later.length&&['passed','partial'].includes(b.state))tools.append(button('Go back to this build',()=>askUndo({to:b.sha},'Go back to build '+short(b.sha)+'?','Go back',[...later.filter(u=>u.kind==='update'&&!u.out),...data.updates.filter(u=>u.out&&!later.includes(u)&&later.some(v=>v.takes?.includes(u.sha))).map(u=>({...u,back:true}))])));
  if(tools.children.length)c.append(tools);if(writing===b.sha)c.append(report(b));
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
  const mine=++turn,p=project;if(!p)return;try{const d=await api('/api/projects/'+p.id+'/builds'+(fresh?'?fresh':''));if(mine!==turn)return;const now=JSON.stringify({...d,checkedAt:0});data=d;if(now!==shown||fresh){shown=now;if(!writing)render();}}
  catch(e){if(mine!==turn)return;if(!data){$('status').textContent=e.message;$('builds').replaceChildren();$('now').replaceChildren();$('path').hidden=true;}else say(e.message);}
}
async function pick(p){project=p;data=null;writing=shown='';say('');history.replaceState(null,'','#'+p.id);tabs();$('branch').hidden=true;$('edit').hidden=true;$('path').hidden=true;$('builds').replaceChildren();$('now').replaceChildren();$('status').textContent='Checking GitHub.';await load();}
function draft(b){sending=b;$('pr-about').textContent='This makes a frozen copy of build '+short(b.sha)+' in '+data.repo+' and asks to add it to '+data.main+'. Updates that arrive later stay out. Nothing is merged.'+(others(b,'problem').length?' '+others(b,'problem').map(r=>r.name).join(' and ')+' found a problem in this build. Read the report before you go on.':'');$('pr-title').value=b.draft.title;$('pr-body').value=b.draft.body;$('pr-error').hidden=true;$('pr').showModal();}
$('pr-close').onclick=()=>$('pr').close();
$('pr-form').onsubmit=async e=>{e.preventDefault();$('pr-go').disabled=true;$('pr-error').hidden=true;try{await api('/api/projects/'+project.id+'/builds/pr',{sha:sending.sha,title:$('pr-title').value,body:$('pr-body').value,confirm:true,...(others(sending,'problem').length?{despite:true}:{})});$('pr').close();await load(true);}catch(x){$('pr-error').textContent=x.message;$('pr-error').hidden=false;}finally{$('pr-go').disabled=false;}};
$('undo-close').onclick=()=>$('undo').close();
$('undo-form').onsubmit=async e=>{e.preventDefault();$('undo-go').disabled=$('undo-close').disabled=true;$('undo-error').hidden=true;try{await api('/api/projects/'+project.id+'/builds/undo',{...step,confirm:true});$('undo').close();await load(true);}catch(x){$('undo-error').textContent=x.message;$('undo-error').hidden=false;}finally{$('undo-go').disabled=$('undo-close').disabled=false;}};
$('edit').onclick=()=>{$('b-need').replaceChildren(...(data?.usual||[]).map(n=>{const l=el('label'),i=el('input');i.type='checkbox';i.value=n;i.checked=data.needs.includes(n);l.append(i,n);return l;}));$('b-checks').hidden=!data?.usual?.length;$('b-areas').value=(data?.areas||[]).join('\n');$('b-areas-row').hidden=!data?.areas;$('b-test').value=data?.branch||'playtest';$('b-main').value=data?.main||'main';$('branch').hidden=false;$('edit').hidden=true;$('b-test').focus();};
$('branch-form').onsubmit=async e=>{e.preventDefault();try{await api('/api/projects/'+project.id+'/builds/setup',{branch:$('b-test').value.trim(),main:$('b-main').value.trim(),...(data?.usual?.length?{need:[...$('b-need').querySelectorAll('input:checked')].map(i=>i.value)}:{})});const areas=$('b-areas').value.split('\n').map(a=>a.trim()).filter(Boolean);if(data?.areas&&areas.join('\n')!==data.areas.join('\n'))await api('/api/projects/'+project.id+'/builds/areas',{areas});await pick(project);}catch(x){say(x.message);}};
$('f-change').onclick=()=>{$('folder-form').hidden=false;$('f-path').value=data?.folder||'';$('f-path').focus();};$('f-cancel').onclick=()=>{$('folder-form').hidden=true;};
$('f-pick').onclick=async()=>{try{const r=await api('/api/projects/pick',{});if(r.path)$('f-path').value=r.path;}catch(e){say(e.message);}};
$('folder-form').onsubmit=async e=>{e.preventDefault();say('');try{await api('/api/test-folder',{path:$('f-path').value.trim()});$('folder-form').hidden=true;await load(true);}catch(x){say(x.message);}};
$('again').onclick=async()=>{say('');$('again').disabled=true;await load(true);$('again').disabled=false;};
(async()=>{
  if(window.BuildSample){$('sample').hidden=false;$('back').hidden=true;$('sample').textContent=BuildSample.label;api=BuildSample.api;}
  else{let token='';api=async(url,b)=>{if(!token)token=(await (await fetch('/api/bootstrap')).json()).token;const res=await fetch(url,{method:b?'POST':'GET',headers:{'X-Forge-Token':token,...(b?{'Content-Type':'application/json'}:{})},body:b?JSON.stringify(b):undefined}),d=await res.json();if(!res.ok)throw Error(d.error||'That did not work.');return d;};}
  try{projects=(await api('/api/state')).state.projects;}catch{say('BlockDevStudio is not responding. Check that it is still running.');return;}
  if(!projects.length){$('again').hidden=true;$('status').textContent='Add a project in Settings first.';return;}
  await pick(projects.find(p=>p.id===location.hash.slice(1))||projects[0]);addEventListener('hashchange',()=>{const p=projects.find(p=>p.id===location.hash.slice(1));if(p&&p!==project)void pick(p);});if(new URLSearchParams(location.search).has('edit'))$('edit').click();setInterval(()=>{if(!document.hidden&&!$('pr').open&&!$('undo').open)load();},60e3);
})();
}
