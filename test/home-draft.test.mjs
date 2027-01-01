import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

const scripts=await Promise.all(['attach.js','app.js'].map(file=>readFile(new URL('../public/'+file,import.meta.url),'utf8')));
const projects=[{id:'first',name:'First game'},{id:'second',name:'Second game'}];
const incoming={text:'Fix the issue on the board',project:'Second game',projectId:'second',card:'card-id'};
const flush=()=>new Promise(resolve=>setImmediate(resolve));

class Element extends EventTarget {
  children=[];
  value='';
  append(...children){this.children.push(...children);}
  replaceChildren(...children){this.children=children;}
  parts=new Map();
  querySelector(selector){
    if(!this.parts.has(selector))this.parts.set(selector,new Element());
    return this.parts.get(selector);
  }
  setAttribute(){}
  focus(){}
  scrollIntoView(){}
  setSelectionRange(){}
}

async function home(session=new Map(),{local=new Map(),work=[],limits={}}={}){
  const elements=new Map(),selects=new Set(['project','work-project','agent','effort','after','flow-check','flow-rounds','flow-tests']);
  const node=id=>{
    if(!elements.has(id)){
      const e=new Element();
      if(selects.has(id)){
        Object.defineProperty(e,'options',{get:()=>e.children});
        e.replaceChildren=(...children)=>{e.children=children;e.value=children[0]?.value||'';};
      }
      e.parentNode=new Element();
      elements.set(id,e);
    }
    return elements.get(id);
  };
  const events=new EventTarget(),tasks=[];
  let replace=false,upload;
  const page=vm.createContext({
    document:{getElementById:node,createElement:()=>new Element()},
    Option:function(text,value){this.text=text;this.value=value;},
    localStorage:{getItem:k=>local.get(k),setItem:(k,v)=>local.set(k,v)},
    sessionStorage:{getItem:k=>session.get(k),setItem:(k,v)=>session.set(k,v),removeItem:k=>session.delete(k)},
    location:{hash:''},addEventListener:events.addEventListener.bind(events),setTimeout:()=>{},
    Office:{portrait(){}},Flow:{moving:()=>false},Posts:{open:()=>false},
    confirm:()=>replace,
    fetch:async(url,request)=>{
      const routes={
        '/api/bootstrap':{token:'test'},
        '/api/state':{state:{projects,tasks:work}},
        '/api/task-agents':[{provider:'codex',name:'Codex',edit:true}],
        '/api/tools':{tools:[],projects:{}},
        '/api/limits':limits,'/api/update':{}
      };
      if(url==='/api/files')await new Promise(resolve=>{upload=resolve;});
      if(url==='/api/tasks')tasks.push(JSON.parse(request.body));
      return {ok:true,json:async()=>routes[url]||(url==='/api/files'?{id:'file-id',name:'log.txt'}:{})};
    }
  });
  for(const script of scripts)vm.runInContext(script,page);
  await flush();
  return {
    node,tasks,session,
    fill(text){node('prompt').value=text;node('prompt').dispatchEvent(new Event('input'));},
    show(){session.set('draft',JSON.stringify(incoming));events.dispatchEvent(new Event('panelshow'));},
    async pick(){
      const input=node('files').children[0].children[1];
      input.files=[{name:'log.txt',size:10}];
      input.onchange();
      await flush();
    },
    async finishUpload(){upload();await flush();},
    accept(){replace=true;node('incoming-open').onclick();}
  };
}

test('Home keeps the prompt, project and files on return until replacement is confirmed',async()=>{
  const first=await home();
  first.fill('My unfinished prompt');
  first.node('edit').checked=true;
  await first.pick();
  await first.finishUpload();
  first.show();
  const page=await home(first.session);
  assert.equal(page.node('incoming-draft').hidden,false);
  page.node('incoming-open').onclick();
  assert.equal(page.node('prompt').value,'My unfinished prompt');
  assert.equal(page.node('project').value,'first');
  assert.equal(page.node('edit').checked,true);
  assert.match(JSON.stringify(page.session.get('home-draft')),/file-id/);

  page.accept();
  assert.equal(page.node('incoming-draft').hidden,true);
  await page.node('later').onclick();
  assert.deepEqual(page.tasks.map(({prompt,projectId,card,edit,files})=>({prompt,projectId,card,edit,files})),[
    {prompt:incoming.text,projectId:'second',card:'card-id',edit:false,files:[]}
  ]);
  assert.equal(page.session.has('home-draft'),false);
});

test('an attachment-only draft blocks incoming tasks during and after upload',async()=>{
  const page=await home();
  await page.pick();
  page.show();
  page.accept();
  assert.equal(page.node('prompt').value,'');
  assert.match(page.node('notice').textContent,/finish adding/);
  await page.finishUpload();
  page.show();
  page.node('incoming-dismiss').onclick();
  assert.equal(page.node('prompt').value,'');
  assert.equal(page.node('incoming-draft').hidden,true);
  page.fill('Use my attachment');
  await page.node('later').onclick();
  assert.deepEqual(page.tasks[0].files,['file-id']);
});

test('a restored draft waits for a project choice if its original project was removed',async()=>{
  const session=new Map([['home-draft',JSON.stringify({
    text:'Review this log',project:'First game',projectId:'removed-project',files:[{id:'file-id',name:'log.txt'}]
  })]]);
  const page=await home(session);
  assert.equal(page.node('project').value,'');
  await page.node('later').onclick();
  assert.equal(page.tasks.length,0);
  assert.equal(page.node('prompt').value,'Review this log');
});

test('the task filter persists independently of a draft and counts attention across the studio',async()=>{
  const work=[
    {id:'a',projectId:'first',status:'queued',title:'Saved first'},
    {id:'b',projectId:'second',status:'failed',title:'Review second'},
    {id:'c',projectId:null,status:'failed',title:'Review without a project'}
  ];
  const local=new Map(),page=await home(new Map(),{local,work});
  page.fill('Keep working in the first project');
  page.node('work-project').value='second';
  page.node('work-project').onchange();
  assert.equal(page.node('saved').hidden,true);
  assert.equal(page.node('held').querySelector('.cards').children.length,1);assert.equal(page.node('needs').hidden,true);
  assert.match(page.node('all-attention').textContent,/^2 tasks/);
  assert.equal(page.node('project').value,'first');

  const reopened=await home(page.session,{local,work});
  assert.equal(reopened.node('work-project').value,'second');
  assert.equal(reopened.node('prompt').value,'Keep working in the first project');
  reopened.node('all-attention').onclick();
  assert.equal(reopened.node('work-project').value,'');
  assert.equal(reopened.node('held').querySelector('.cards').children.length,2);
  assert.equal(reopened.node('all-attention').hidden,true);
});

test('a reported stop point blocks Start but allows saving the draft',async()=>{
  const window={label:'5 hours',used:85,resetsAt:Date.now()+60_000};
  const limits={codex:{windows:[window],held:true,stopAt:80,checkedAt:new Date().toISOString()}};
  const page=await home(new Map(),{limits});
  assert.match(page.node('agent-status').children[0],/Paused at your 80% stop point.*15% left/);
  assert.equal(page.node('start').disabled,true);
  assert.equal(page.node('later').disabled,false);
  page.fill('Keep this until usage resets');
  page.node('task-form').onsubmit({preventDefault(){}});
  assert.equal(page.tasks.length,0);
  await page.node('later').onclick();
  assert.equal(page.tasks.length,1);
});

test('an expired usage reading shows unknown usage and releases the stop point',async()=>{
  const limits={codex:{windows:[{label:'5 hours',used:85,resetsAt:Date.now()-1000}],held:true,stopAt:80}};
  const page=await home(new Map(),{limits});
  assert.match(page.node('agent-status').children[0],/Usage unavailable.*Stop point needs a usage reading/);
  assert.equal(page.node('start').disabled,false);
});
