import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {mkdir,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {runLive} from '../acp.mjs';
import {abilitiesFor} from '../abilities.mjs';
import {isSession} from '../asks.mjs';
import {canPost,choices,may} from '../controls.mjs';
import {chosenModel,aiderAnswer,aiderArgs,aiderSaid,findLocal,isLocal,localEnv,localHooks,localKit,localModels,LOCALS,localSteps,onlyLooks,openCodeConfig,PACKAGES,roomy,runAider,sameStep} from '../locals.mjs';
import {getModels,providers} from '../providers.mjs';
import {terminalArgs} from '../setup.mjs';

const ask={commands:'ask',web:'ask'},cwd=path.resolve('/work/copy'),ID='0a1b2c3d-1111-4222-8333-444455556666';
const temp=async fn=>{const dir=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-free-')));try{await fn(dir);}finally{await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});}};
const SECRETS={OPENAI_API_KEY:'sk-real',ANTHROPIC_API_KEY:'sk-ant',OPENROUTER_API_KEY:'r',GOOSE_PROVIDER:'openai',QWEN_HOME:'/x',AIDER_MODEL:'gpt',OPENAI_BASE_URL:'https://paid.example',OLLAMA_HOST:'http://elsewhere:1',AWS_PROFILE:'p',GH_TOKEN:'t',NODE_OPTIONS:'--require x',No_Proxy:'x'};

test('the free agents may take tasks and change files in a copy, and nothing more',async()=>{
  assert.deepEqual(Object.keys(LOCALS),['goose','opencode','qwen','aider']);assert.equal(isLocal('constructor'),false);
  const offered=await choices(async()=>[],async()=>[{id:'a:1',name:'a:1'}]);
  for(const id of Object.keys(LOCALS)){
    assert.ok(providers.find(p=>p.id===id)?.local);assert.deepEqual(offered[id].can.sort(),['edit','notes','task']);assert.equal(may({},id,'chat'),false);assert.equal(may({},id,'check'),false);
    assert.deepEqual(offered[id].models.map(m=>m.id),['a:1']);for(const what of ['branch','pr','test','comment','issue'])assert.equal(canPost(id,what),false);
    assert.ok(!Object.values(abilitiesFor({},id,{edit:true})||{}).includes('auto'),id+' does nothing by itself at first');
  }
  assert.equal(abilitiesFor({},'goose',{edit:false}),null,'no commands in a task that only reads');
});
test('only models that can use tools are offered, and the app’s own entries stay out of sight',async()=>{
  const list=async()=>[{name:'big:20b'},{name:'plain:1b'},{name:'qwen3.5:9b'}];assert.deepEqual((await localModels({list,able:async m=>m!=='plain:1b'})).map(m=>m.id),['big:20b','qwen3.5:9b'],'no model comes first');
  assert.deepEqual(await localModels({list:async()=>{throw Error('off');}}),[]);
  let sent;const name=await roomy('maker/m:9b',{fetch:async(url,o)=>{sent=[url,JSON.parse(o.body)];return {ok:true,text:async()=>''};}});
  assert.deepEqual(sent,['http://127.0.0.1:11434/api/create',{model:'blockdevstudio-maker-m:9b',from:'maker/m:9b',parameters:{num_ctx:32768},stream:false}]);assert.equal(name,'blockdevstudio-maker-m:9b');
  await assert.rejects(roomy('m',{fetch:async()=>({ok:false})}),/could not get m ready/);await assert.rejects(roomy('m',{fetch:async()=>{throw Error('x');}}),/did not answer/);
  const was=globalThis.fetch;globalThis.fetch=async()=>({ok:true,json:async()=>({models:[{name:'m:9b'},{name},{name:'m:cloud'}]})});try{assert.deepEqual((await getModels()).map(m=>m.name),['m:9b']);}finally{globalThis.fetch=was;}
});
test('the app never picks among several local models by itself',()=>{
  const two=[{id:'a'},{id:'b'}];assert.equal(chosenModel('goose',two,'',[]),'');assert.equal(chosenModel('goose',two,'b',[]),'b');assert.equal(chosenModel('goose',two.slice(0,1),'',[]),'a');assert.equal(chosenModel('goose',[],'',[]),'');
  const ran=(provider,model,createdAt)=>({provider,ran:{model},createdAt});assert.equal(chosenModel('goose',two,'',[ran('goose','a','1'),ran('goose','b','2'),ran('goose','gone','3'),ran('qwen','a','4')]),'b');
});
test('no key, account or other address reaches a free agent',()=>temp(async dir=>{
  for(const id of ['goose','opencode','qwen']){
    const kit=await localKit(id,dir,'blockdevstudio-m:9b',ask,true),env=localEnv({...SECRETS,PATH:'/bin'},kit.env),all=JSON.stringify([kit.args,env])+(id==='qwen'?await readFile(path.join(dir,'qwen','settings.json'),'utf8'):id==='goose'?await readFile(path.join(dir,'goose','config','config.yaml'),'utf8'):'');
    assert.doesNotMatch(all,/sk-|paid\.example|elsewhere|GH_TOKEN"|NODE_OPTIONS|AWS_/,id);assert.equal(env.PATH,'/bin');assert.equal(env.NO_PROXY,'127.0.0.1,localhost');
    for(const [address] of all.matchAll(/https?:\/\/[^"\\\s]+/g))assert.match(address,/^http:\/\/127\.0\.0\.1:11434/,id);assert.ok(!kit.args.some(a=>/yolo|auto|dangerous|skip/i.test(a)&&a!=='--auth-type'),id);
    await localKit(id,dir,'blockdevstudio-m:9b',ask,true);
  }
  assert.equal((await localKit('goose',dir,'m',ask,true)).env.GOOSE_MODE,'approve');
  const read=openCodeConfig('m',{},false).permission,edit=openCodeConfig('m',ask,true).permission;assert.deepEqual([read['*'],read.edit,read.bash,read.webfetch],['deny','deny','deny','deny']);assert.deepEqual([edit.edit,edit.bash,edit.webfetch,edit.external_directory],['ask','ask','ask','ask']);assert.deepEqual(openCodeConfig('m',ask,true).enabled_providers,['ollama']);
  const off=(await localKit('qwen',dir,'m',{},false)).args;for(const t of ['run_shell_command','web_fetch','edit','write_file','agent'])assert.ok(off.includes(t),t);const on=(await localKit('qwen',dir,'m',ask,true)).args;assert.ok(!on.includes('run_shell_command')&&!on.includes('edit'));
  const a=await aiderArgs(dir,'blockdevstudio-m:9b',false,ID,false);assert.ok(['--dry-run','ask','--no-auto-commits','--no-analytics','--no-suggest-shell-commands'].every(x=>a.includes(x)));for(const f of ['--model','--weak-model','--editor-model'])assert.equal(a[a.indexOf(f)+1],'ollama_chat/blockdevstudio-m:9b');assert.ok(!a.some(x=>/^--yes/.test(x)));
  assert.ok(!(await aiderArgs(dir,'m',true,ID,false)).includes('--dry-run'));assert.ok((await aiderArgs(dir,'m',true,ID,true)).includes('--restore-chat-history'));
}));
test('a plain look needs no card, and anything more does',()=>{
  for(const c of ['cat a.txt','ls -la src','type scripts\\a.gd','Get-Content -Path a.txt','rg -n jump src','cat a.txt | head -20',"sed -n '1,40p' a.txt",'head -n 5 a.txt','cat .env.example'])assert.equal(onlyLooks(c,cwd),true,c);
  for(const c of ['cat ../x','cat /etc/hostname','cat ~/.ssh/id_rsa','cat a.txt; rm b','cat a > b','cat $(x)','cat .env','cat a & b','sed -i s/a/b/ x','rg --pre=evil x','tail -f a','node x.js','cat a.txt | sh','cat key.pem','git push','cat $HOME/x','ls ..','cat a\nrm b','type %USERPROFILE%\\x','find . -delete',''])assert.equal(onlyLooks(c,cwd),false,c);
});
test('each program’s steps are read in its own form, and an unclear one is no step the app knows',()=>{
  const goose=(toolName,rawInput)=>localSteps('goose',{rawInput,_meta:{goose:{toolCall:{toolName}}}},cwd);
  assert.deepEqual(goose('shell',{command:'npm test'}),[['Bash',{command:'npm test',description:''}]]);assert.deepEqual(goose('shell',{command:'cat a.txt'}),[['Read',{file_path:cwd}]]);assert.deepEqual(goose('write',{path:'a'}),[['Edit',{file_path:'a'}]]);assert.deepEqual(goose('shell',{}),[]);assert.deepEqual(goose('mystery',{path:'a'}),[]);assert.deepEqual(goose('read_image',{source:'https://a.b/c.png'}),[['WebFetch',{url:'https://a.b/c.png'}]]);
  assert.deepEqual(localSteps('opencode',{kind:'execute',rawInput:{command:'cat /x',directories:['/x']}},cwd),[['Own',{}]]);assert.deepEqual(localSteps('opencode',{kind:'edit',rawInput:{filePath:'a'},locations:[{path:'b'}]},cwd).map(s=>s[1].file_path),['a','b']);
  assert.deepEqual(localSteps('qwen',{kind:'fetch',rawInput:{url:'https://a.b'}},cwd),[['WebFetch',{url:'https://a.b'}]]);assert.deepEqual(localSteps('qwen',{kind:'edit',rawInput:{}},cwd),[]);assert.deepEqual(localSteps('qwen',{kind:'other',title:'x'},cwd),[]);
  assert.equal(localSteps('qwen',{kind:'read',rawInput:{file_path:'~/x'}},cwd)[0][1].file_path,path.join(os.homedir(),'x'));
  const step=sameStep({kind:'edit',rawInput:{filePath:'/out'},locations:[{path:'/out'}]},{kind:'other',rawInput:{},locations:[]});assert.equal(step.kind,'edit');assert.deepEqual(localSteps('opencode',step,cwd),[['Edit',{file_path:'/out'}]]);
});

// A stand-in for the three programs that speak the protocol. Each line of the plan is one step.
const ACP=`const out=o=>console.log(JSON.stringify({jsonrpc:'2.0',...o})),fs=require('fs'),plan=JSON.parse(process.env.PLAN);let n=0,wait=null,turn;const see=o=>fs.appendFileSync(process.env.SEEN,JSON.stringify(o)+'\\n');see({args:process.argv.slice(2),env:process.env});
const up=u=>out({method:'session/update',params:{sessionId:process.env.ID,update:u}});
const next=()=>{const s=plan[n++];if(!s||'text' in s){if(s?.text)up({sessionUpdate:'agent_message_chunk',content:{type:'text',text:s.text},...(s.meta?{_meta:s.meta}:{})});return out({id:turn,result:{stopReason:'end_turn'}});}
 const call={toolCallId:'c'+n,...s.call};up({sessionUpdate:'tool_call',status:'pending',...call,...(s.bare?{rawInput:{}}:{})});if(s.quiet){up({sessionUpdate:'tool_call_update',...call,status:'completed'});return setTimeout(next,s.quiet);}
 wait=o=>{const yes=o.optionId==='one';see({step:call.toolCallId,yes});up({sessionUpdate:'tool_call_update',toolCallId:call.toolCallId,status:yes?'completed':'failed'});next();};
 out({id:1,method:'session/request_permission',params:{sessionId:process.env.ID,toolCall:call,options:[{optionId:'always',kind:'allow_always'},{optionId:'one',kind:'allow_once'},{optionId:'no',kind:'reject_once'}]}});};
require('readline').createInterface({input:process.stdin}).on('line',l=>{const m=JSON.parse(l);if(!m.method){const w=wait;wait=null;return w(m.result.outcome);}see({method:m.method,params:m.params});
 if(m.method==='initialize')out({id:m.id,result:{agentCapabilities:{loadSession:true}}});else if(m.method==='session/new')out({id:m.id,result:{sessionId:process.env.ID,modes:{currentModeId:'auto'}}});else if(m.method==='session/prompt'){turn=m.id;next();}else out({id:m.id,result:{}});}).on('close',()=>process.exit(0));`;
async function live(dir,id,plan,{say=()=>({ok:true}),session='20261230_4',...more}={}){
  const file=path.join(dir,'acp.cjs'),seen=path.join(dir,'seen');await writeFile(file,ACP);await writeFile(seen,'');const got={asks:[],log:'',answer:'',usage:[]};
  try{await runLive(id,{command:process.execPath,prefix:[file]},dir,'Do it',new AbortController().signal,{able:ask,edit:true,kit:path.join(dir,'kit'),use:{model:'m:9b'},approve:async s=>{got.asks.push(s.text);return say(s);},progress:m=>got.log+=m,answer:m=>got.answer=m,usage:u=>got.usage.push(u),session:s=>got.session=s,...more},{env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,...SECRETS},...(more.slow?{stop:c=>setTimeout(()=>c.kill(),300)}:{}),ready:async m=>'blockdevstudio-'+m,spawn:(c,a,o)=>spawn(c,a,{...o,env:{...o.env,PLAN:JSON.stringify(plan),SEEN:seen,ID:session}})});}catch(e){got.error=e.message;}
  got.seen=(await readFile(seen,'utf8')).trim().split('\n').filter(Boolean).map(JSON.parse);got.yes=got.seen.filter(s=>s.step).map(s=>s.yes);return got;
}
const goose=(toolName,rawInput,more)=>({call:{title:toolName,rawInput,_meta:{goose:{toolCall:{toolName}}}},...more});

test('Goose is put in its asking mode, and each step goes through this app',()=>temp(async dir=>{
  const r=await live(dir,'goose',[goose('shell',{command:'cat a.txt'}),goose('edit',{path:path.join(dir,'a.txt')}),goose('shell',{command:'npm test'}),goose('write',{path:path.resolve('/etc/x')}),goose('shell',{command:'git push'}),goose('mystery',{path:'a'}),{text:'Done.'}],{say:()=>({ok:true})});
  assert.equal(r.error,undefined);assert.equal(r.answer,'Not done, because it was refused:\n- Change '+path.resolve('/etc/x')+'\n- git push\n- mystery\n\nDone.');assert.deepEqual(r.yes,[true,true,true,false,false,false]);assert.deepEqual(r.asks,['npm test']);assert.equal(r.session,'20261230_4');
  assert.deepEqual(r.seen.find(s=>s.method==='session/set_mode').params.modeId,'approve');assert.equal(r.seen[0].env.GOOSE_PROVIDER,'ollama');assert.equal(r.seen[0].env.GOOSE_MODEL,'blockdevstudio-m:9b');assert.ok(!r.seen[0].env.ANTHROPIC_API_KEY&&!r.seen[0].env.GH_TOKEN);
  const reads=await live(dir,'goose',[goose('shell',{command:'npm test'}),goose('edit',{path:'a.txt'}),{text:'Done.'}],{able:null,edit:false});assert.deepEqual(reads.yes,[false,false],reads.error);assert.deepEqual(reads.asks,[]);
}));
test('an agent that keeps trying refused steps is stopped',()=>temp(async dir=>{
  const r=await live(dir,'goose',[...Array(9)].map((_,i)=>goose('shell',{command:'node x'+i+'.js'})),{say:()=>({ok:false}),slow:true});assert.match(r.error,/kept trying steps that were refused/);assert.equal(r.asks.length,6);
}));
test('a step taken without a question stops a free agent',()=>temp(async dir=>{
  assert.match((await live(dir,'goose',[goose('shell',{command:'cat a.txt'},{quiet:3000}),{text:'Done.'}])).error,/without asking first/);
  assert.match((await live(dir,'qwen',[{call:{kind:'execute',rawInput:{command:'npm test'}},quiet:3000},{text:'Done.'}],{session:ID})).error,/without asking first/);
  const look=await live(dir,'opencode',[{call:{kind:'read',rawInput:{filePath:path.join(dir,'a')}},quiet:1},{text:'Read it.'}],{session:'ses_d39cbda88ffeKO8jy0ZiO52DHP'});assert.equal(look.error,undefined);assert.equal(look.answer,'Read it.');
}));
test('a step is named once it is known, a silent end is asked about once, and Qwen Code’s counts are kept',()=>temp(async dir=>{
  const r=await live(dir,'opencode',[{call:{kind:'edit',rawInput:{filePath:path.join(dir,'a')}},bare:true},{text:''},{text:'Now with words.'}],{session:'ses_d39cbda88ffeKO8jy0ZiO52DHP'});assert.equal(r.answer,'Now with words.',r.error);assert.equal(r.seen.filter(s=>s.method==='session/prompt').length,2);assert.doesNotMatch(r.log,/a step/);
  const q=await live(dir,'qwen',[{text:'Hi.',meta:{usage:{inputTokens:7,outputTokens:2}}}],{session:ID});assert.deepEqual(q.usage,[{input:7,cached:0,output:2}]);
}));
test('conversation names of these programs are kept, and odd ones are not',()=>{for(const s of ['20261230_12','ses_d39cbda88ffeKO8jy0ZiO52DHP',ID])assert.ok(isSession(s),s);for(const s of ['../x','ses_','20261230_','--resume','ses_a b'])assert.ok(!isSession(s),s);});

test('Aider’s questions get a yes only for files inside the project',()=>{
  const q=(file,what)=>aiderAnswer('Some words\n'+file+'\n'+what+' (Y)es/(N)o/(D)on\'t ask again [Yes]: ',cwd)?.yes;
  for(const f of ['a.txt','src/new.gd'])for(const w of ['Add file to the chat?','Create new file?','Allow edits to file that has not been added to the chat?'])assert.equal(q(f,w),true,f+w);
  for(const f of ['../a.txt','/etc/passwd','.git/config','.env','keys/id_rsa','.','C:\\x\\..\\..\\y/../../../z'].slice(0,6))assert.equal(q(f,'Create new file?'),false,f);
  assert.equal(q('https://a.b','Add URL to the chat?'),false);assert.equal(q('npm test','Run shell command?'),false);assert.equal(aiderAnswer('still writing',cwd),null);assert.equal(aiderAnswer('a.txt\nAdd file to the chat? (Y)es/(N)o [Yes]: y\nmore',cwd),null);
});
test('Aider’s answer is only what the model said',()=>{
  const F='```';assert.equal(aiderSaid('\n# aider chat started at 2026-12-30\n\n#### Please  \n> Add file? y  \n\nI change it.\n\na.txt\n'+F+'\n<<<<<<< SEARCH\ntwo\n=======\nTWO\n>>>>>>> REPLACE\n'+F+'\n\nAll done.\n\n> Tokens: 10 sent, 5 received.  \n'),'I change it.\n\nAll done.');
});
const AIDER=`const fs=require('fs'),a=process.argv.slice(2),at=f=>a[a.indexOf(f)+1];fs.writeFileSync(process.env.SEEN,JSON.stringify({a,env:process.env,said:fs.readFileSync(at('--message-file'),'utf8')}));fs.mkdirSync('.aider.tags.cache.v4',{recursive:true});
if(process.env.FAIL)process.exit(2);const asks=[['a.txt','Add file to the chat?'],['../out.txt','Create new file?']],got=[];const next=()=>{const q=asks.shift();if(q)return process.stdout.write(q[0]+'\\n'+q[1]+" (Y)es/(N)o/(D)on't ask again [Yes]: ");console.log('Tokens: 1.2k sent, 34 received.');fs.appendFileSync(at('--chat-history-file'),'\\n#### x\\n\\nAnswers: '+got.join('')+'\\n');process.exit(0);};
process.stdin.on('data',d=>{got.push(String(d).trim());next();});next();`;
test('Aider runs with its own home, answers its questions, continues, and leaves nothing behind',()=>temp(async dir=>{
  const file=path.join(dir,'aider.cjs'),seen=path.join(dir,'seen'),work=path.join(dir,'work');await writeFile(file,AIDER);await mkdir(work);
  const go=async(more={},env={})=>{const got={log:'',usage:[]};try{await runAider({command:process.execPath,prefix:['--',file]},work,'Do it',new AbortController().signal,{edit:true,use:{model:'m:9b'},kit:path.join(dir,'kit'),progress:m=>got.log+=m,answer:m=>got.answer=m,usage:u=>got.usage.push(u),session:s=>got.session=s,...more},{env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,...SECRETS},ready:async m=>'blockdevstudio-'+m,quiet:20,spawn:(c,a,o)=>spawn(c,a,{...o,env:{...o.env,SEEN:seen,...env}})});}catch(e){got.error=e.message;}got.seen=JSON.parse(await readFile(seen,'utf8').catch(()=>'null'));return got;};
  const r=await go();assert.equal(r.error,undefined);assert.equal(r.answer,'Answers: yn');assert.match(r.log,/Allowed: Add file to the chat\? a\.txt\nRefused: Create new file\? \.\.\/out\.txt/);assert.deepEqual(r.usage,[{input:1200,output:34}]);
  assert.equal(r.seen.said,'Do it');assert.equal(r.seen.env.OLLAMA_API_BASE,'http://127.0.0.1:11434');assert.ok(!r.seen.env.OPENAI_API_KEY&&!r.seen.env.AIDER_MODEL);assert.ok(r.seen.env.HOME.startsWith(path.join(dir,'kit')));assert.ok(!existsSync(path.join(work,'.aider.tags.cache.v4')));
  assert.ok(isSession(r.session));const again=await go({resume:r.session});assert.equal(again.answer,'Answers: yn','only the new words');assert.ok(again.seen.a.includes('--restore-chat-history'));
  assert.match((await go({resume:ID})).error,/cannot be continued/);assert.match((await go({resume:'../x'})).error,/cannot be continued/);assert.match((await go({},{FAIL:'1'})).error,/code 2/);
}));

test('files that a program would obey before this app is asked are found',()=>temp(async dir=>{
  const sub=path.join(dir,'game');await mkdir(sub);for(const id of Object.keys(LOCALS))assert.deepEqual(await localHooks(id,dir,sub),[]);
  await mkdir(path.join(dir,'.opencode'));await writeFile(path.join(sub,'.aider.conf.yml'),'x');await writeFile(path.join(dir,'.env'),'GAME=1\n');
  assert.deepEqual(await localHooks('opencode',dir,sub),['.opencode']);assert.deepEqual(await localHooks('aider',dir,sub),['game/.aider.conf.yml']);await writeFile(path.join(dir,'.env'),'AIDER_YES=1\n');assert.deepEqual(await localHooks('aider',dir,sub),['.env','game/.aider.conf.yml']);
}));
test('on Windows each program is found where its installer puts it, never by a shared name',()=>temp(async dir=>{
  const env={APPDATA:path.join(dir,'roaming'),USERPROFILE:path.join(dir,'me'),PATH:path.join(dir,'bin')},at=(...p)=>path.join(env.APPDATA,'npm','node_modules',...p),find=id=>findLocal(id,{env,win:true}),put=async(f,text='')=>{await mkdir(path.dirname(f),{recursive:true});await writeFile(f,text,{mode:0o755});};
  await put(path.join(env.PATH,'goose.exe'));for(const id of Object.keys(LOCALS))assert.equal(find(id),null,id);
  const g=at('@aaif','goose-acp','node_modules','@aaif','goose-binary-win32-x64','bin','goose.exe'),o=at('opencode-ai','bin','opencode.exe'),a=path.join(env.USERPROFILE,'.local','bin','aider.exe'),q=at('@qwen-code','qwen-code','cli-entry.js');for(const f of [g,o,a,q])await put(f);
  assert.equal(find('goose').command,g);assert.equal(find('opencode').command,o);assert.equal(find('aider').command,a);assert.equal(find('qwen'),null,'not without its package file');
  await put(at('@qwen-code','qwen-code','package.json'),'{"name":"@qwen-code/qwen-code"}');assert.deepEqual(find('qwen'),{command:process.execPath,prefix:[q]});assert.equal(findLocal('claude',{env,win:true}),null);
}));
test('installing uses the versions that were tried, from the official places',()=>{
  for(const [id,pkg] of Object.entries(PACKAGES)){assert.match(pkg,/@\d+\.\d+\.\d+$/);assert.deepEqual(terminalArgs(id,'install').slice(-4),['npm.cmd','install','-g',pkg]);}assert.ok(terminalArgs('aider','install').at(-1).includes('https://aider.chat/install.ps1'));for(const id of Object.keys(LOCALS))assert.equal(terminalArgs(id,'signin',{launch:()=>({command:'C:\\x.exe',prefix:[]})}),null);
});
