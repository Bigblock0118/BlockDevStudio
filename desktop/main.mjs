// The desktop window around the local server. The page gets no Electron access.
import {spawn} from 'node:child_process';
import {app,BrowserWindow,nativeTheme,Menu,Notification,dialog,screen,session,shell,utilityProcess} from 'electron';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {copyState,hasState,isAppPage,isAppRoute,isInstaller,isWebLink,placeKept,shownPages,windowPlace} from './rules.mjs';
import {createTools} from './tools.mjs';
import {phoneSettings} from './phone-settings.mjs';
const root=path.join(path.dirname(fileURLToPath(import.meta.url)),'..');
// A copy run from source keeps using its own data folder, like the browser version.
const dataDir=process.env.FORGE_DATA_DIR||(app.isPackaged?path.join(app.getPath('userData'),'data'):path.join(root,'.forge-data'));
let win=null,server=null,origin='',busy=false,closing=false,stderr='',first='/';

// Only the filtered snapshot crosses the utility process channel. No management HTTP route.
let reading=null;
function phoneSnapshot(){
  if(reading)return reading;
  const child=server;
  reading=new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>finish(),5000);
    function finish(data){
      clearTimeout(timer);child.off('message',receive);
      if(data)resolve(data);else reject(Error('No snapshot'));
    }
    function receive(m){if(m?.type==='phoneView')finish(m.view);}
    child.on('message',receive);child.postMessage('phoneView');
  }).finally(()=>{reading=null;});
  return reading;
}
const phones=phoneSettings(async(message,detail,buttons)=>(await dialog.showMessageBox(win,
  {message,detail,buttons,defaultId:0,cancelId:0,noLink:true})).response,phoneSnapshot);

const tools=createTools({win:()=>win,post:m=>server?.postMessage(m),dataDir,downloads:app.getPath('downloads')});
const free=port=>new Promise(resolve=>{const s=net.createServer();s.once('error',()=>resolve(0));s.listen(port,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});});
const paint=()=>nativeTheme.shouldUseDarkColors?'#101214':'#eef0f3'; // Matches theme.css, so the window does not flash.
const go=route=>{if(win&&origin)win.loadURL(origin+route);};
const show=()=>{if(!win)return;if(win.isMinimized())win.restore();win.show();win.focus();};

function startServer(port){
  return new Promise((resolve,reject)=>{
    server=utilityProcess.fork(path.join(root,'server.mjs'),[],{env:{...process.env,FORGE_PORT:String(port),FORGE_DATA_DIR:dataDir,FORGE_INSTALLED:app.isPackaged&&process.platform==='win32'?'1':''},cwd:app.getPath('home'),stdio:['ignore','ignore','pipe'],serviceName:'BlockDevStudio server'});
    server.stderr.on('data',s=>{stderr=(stderr+s).slice(-2000);});
    server.once('exit',phones.stop);
    server.on('message',m=>{
      if(['ready','theme'].includes(m?.type)&&['system','light','dark'].includes(m.theme)){nativeTheme.themeSource=m.theme;win?.setBackgroundColor(paint());}
      if(m?.type==='ready'){if(isAppRoute(m.open))first=m.open;resolve();}
      if(m?.type==='busy')busy=m.busy===true;
      if(m?.type==='notice')tell(m);
      if(m?.type==='update'&&app.isPackaged&&isInstaller(m.file,dataDir))update(m.file);
      if(m?.type==='tool')tools.ask(m);
      if(m?.type==='rescue')tools.rescue(m);
      if(m?.type==='pick')dialog.showOpenDialog(win,m.what==='program'?{title:'Choose the program',properties:['openFile'],filters:process.platform==='win32'?[{name:'Programs',extensions:['exe']}]:[]}:{title:'Choose a project folder',properties:['openDirectory']}).then(r=>r.filePaths[0]||'',()=>'').then(path=>server?.postMessage({type:'picked',path}));
    });
    server.once('exit',()=>{server=null;busy=false;reject(Error(stderr.trim()||'The local server stopped.'));if(!closing&&origin)failed(stderr.trim()||'The local server stopped.');});
  });
}
// Stop the server first, so a running agent ends with it.
function stopServer(){
  return new Promise(resolve=>{
    if(!server)return resolve();
    const child=server,timer=setTimeout(()=>child.kill(),5000);
    child.once('exit',()=>{clearTimeout(timer);resolve();});child.postMessage('stop');
  });
}
// Stops everything first, then starts the installer, which opens the new version when it is done.
let updating=false;
async function update(file){
  if(updating||closing)return;updating=closing=true;await stopServer();
  const child=spawn(file,['--updated','--force-run'],{detached:true,stdio:'ignore',shell:false});
  child.once('error',()=>{dialog.showErrorBox('The update could not start','BlockDevStudio was not changed. Open it again to keep using this version.');app.exit(1);});child.once('spawn',()=>{child.unref();app.quit();});
}
function failed(message){dialog.showErrorBox('BlockDevStudio had to stop',message);app.quit();}
const notices=new Set(); // Kept until they are gone, or a press on one could be lost.
function tell({kind,title,question,to,seen}){
  if(!win||!isAppRoute(to)||win.isFocused()&&shownPages(win.webContents.getURL()).some(p=>seen?.includes(p)))return;
  if(['needs','failed'].includes(kind)&&!win.isFocused())win.flashFrame(true);if(!Notification.isSupported())return;
  const n=new Notification({title:String(title).slice(0,100),body:String(question).slice(0,240)}),gone=()=>notices.delete(n);
  notices.add(n);if(notices.size>50)notices.delete(notices.values().next().value);n.on('close',gone);n.on('failed',()=>{gone();if(kind==='try')dialog.showMessageBox(win,{type:'info',message:'Windows did not show the notification',detail:'Open Windows Settings, System, Notifications. Switch notifications on, and check that BlockDevStudio is on in the list below.'}).catch(()=>{});});n.on('click',()=>{gone();show();visit(to);});n.show();
}
// Already on that very page? Then the page is only told to open the item again, so nothing you typed is lost.
// In the building, another page opens on top of it, so its other open pages stay.
function visit(to){if(!win)return;if(new URL(win.webContents.getURL()).pathname==='/live')win.webContents.executeJavaScript('window.Panel?.open('+JSON.stringify(to)+')===true').catch(()=>false).then(ok=>{if(!ok&&win)win.loadURL(origin+to).catch(()=>{});});else if(win.webContents.getURL()===origin+to)win.webContents.executeJavaScript("dispatchEvent(new Event('hashchange'))").catch(()=>{});else win.loadURL(origin+to).catch(()=>{});}
function menu(){
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {label:'File',submenu:[{label:'Open data folder',click:()=>shell.openPath(dataDir)},{type:'separator'},{role:'quit'}]},
    {label:'Edit',submenu:[{role:'undo'},{role:'redo'},{type:'separator'},{role:'cut'},{role:'copy'},{role:'paste'},{role:'selectAll'}]},
    {label:'Go',submenu:[{label:'Building',accelerator:'CmdOrCtrl+1',click:()=>go('/live')},{label:'Home',accelerator:'CmdOrCtrl+2',click:()=>go('/')},{label:'Toolbox',accelerator:'CmdOrCtrl+3',click:()=>go('/tools')},{label:'Chat room',accelerator:'CmdOrCtrl+4',click:()=>go('/chats')},{label:'Vaults',accelerator:'CmdOrCtrl+5',click:()=>go('/vault')},{label:'Settings',accelerator:'CmdOrCtrl+6',click:()=>go('/settings')}]},
    {label:'View',submenu:[{role:'reload'},{type:'separator'},{role:'resetZoom'},{role:'zoomIn'},{role:'zoomOut'},{type:'separator'},{role:'togglefullscreen'},...(app.isPackaged?[]:[{role:'toggleDevTools'}])]}
  ]));
}
// The first start of the installed app can bring over projects and tasks from the browser version.
async function firstStart(){
  if(!app.isPackaged||process.env.FORGE_DATA_DIR||hasState(dataDir))return;
  for(;;){
    const {response}=await dialog.showMessageBox({type:'question',title:'BlockDevStudio',message:'Bring over your projects and tasks?',detail:'If you used BlockDevStudio in the browser, choose the folder you ran it from. Your old copy stays as it is.',buttons:['Choose folder','Start fresh'],defaultId:0,cancelId:1,noLink:true});
    if(response!==0)return;
    const pick=await dialog.showOpenDialog({title:'Choose the old BlockDevStudio folder',properties:['openDirectory','showHiddenFiles']});
    if(pick.canceled)continue;
    try{const n=copyState(pick.filePaths[0],dataDir);await dialog.showMessageBox({message:'Brought over '+n.projects+' projects and '+n.tasks+' tasks.',buttons:['Open BlockDevStudio']});return;}
    catch(e){await dialog.showMessageBox({type:'warning',message:'That folder did not work',detail:e.message,buttons:['OK']});}
  }
}
// The window opens where and how it was closed. Losing this file only means the standard size.
const placeFile=path.join(dataDir,'window.json');
function placed(){
  let saved=null;try{saved=JSON.parse(readFileSync(placeFile,'utf8'));}catch{}
  const main=screen.getPrimaryDisplay();return windowPlace(saved,[main,...screen.getAllDisplays().filter(d=>d.id!==main.id)].map(d=>d.workArea));
}
// With some Windows scaling a window comes out a little larger than asked. Unless you changed it, what was asked is kept, so it does not grow each time.
let asked=null,came=null;
function keepPlace(){try{writeFileSync(placeFile,JSON.stringify({...placeKept(win.getNormalBounds(),came,asked),maximized:win.isMaximized()}));}catch{}}
async function start(){
  menu();session.defaultSession.setPermissionRequestHandler((_,__,done)=>done(false));session.defaultSession.setPermissionCheckHandler(()=>false);
  await firstStart();mkdirSync(dataDir,{recursive:true});
  const port=await free(app.isPackaged?4317:4318)||await free(0); // What pages remember is kept per port, so a copy run from source leaves the installed app its own.
  await startServer(port);origin='http://127.0.0.1:'+port;
  session.defaultSession.webRequest.onBeforeRequest({urls:['http://127.0.0.1/phone-settings']},(request,done)=>{
    void phones.open(request,origin,win?.webContents.id);
    done({cancel:true});
  });
  const {maximized,...size}=placed();win=new BrowserWindow({...size,minWidth:420,minHeight:500,show:false,backgroundColor:paint(),title:'BlockDevStudio',icon:path.join(root,'desktop','icon.png'),webPreferences:{contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true,webviewTag:false,spellcheck:false}});
  asked=size;came=win.getNormalBounds();win.once('ready-to-show',()=>{if(maximized)win.maximize();win.show();if(!maximized)came=win.getNormalBounds();});win.on('close',keepPlace);win.on('focus',()=>win.flashFrame(false));
  win.on('close',e=>{
    if(closing)return;
    if(tools.count()&&dialog.showMessageBoxSync(win,{type:'question',message:tools.count()>1?'Tools are still open':'A tool is still open',detail:'Work you did not save in it is lost when BlockDevStudio closes.',buttons:['Keep open','Close anyway'],defaultId:0,cancelId:0,noLink:true})===0)return e.preventDefault();
    if(!busy)return;
    if(dialog.showMessageBoxSync(win,{type:'question',message:'An agent is still working',detail:'Closing BlockDevStudio stops its task.',buttons:['Keep open','Stop and close'],defaultId:0,cancelId:0,noLink:true})===0)e.preventDefault();
  });
  // A website tool stays open while you look at other pages, but is only seen on its own.
  win.webContents.on('did-start-navigation',(_,__,same,main)=>{if(main&&!same)tools.hide();});win.webContents.on('did-navigate',()=>tools.hide());
  win.on('resize',()=>tools.place());win.on('closed',()=>{win=null;tools.closeAll();});
  // Going to another page before the first one is done is not a failure.
  await win.loadURL(origin+first).catch(e=>{if(e.code!=='ERR_ABORTED')throw e;});
}
app.on('web-contents-created',(_,page)=>{
  if(page.session===tools.session())return; // Website tools have their own rules in tools.mjs.
  page.setWindowOpenHandler(({url})=>{if(isWebLink(url))setImmediate(()=>shell.openExternal(url));return {action:'deny'};});
  const guard=(e,url)=>{if(!isAppPage(url,origin))e.preventDefault();};
  page.on('will-navigate',guard);page.on('will-redirect',guard);page.on('will-attach-webview',e=>e.preventDefault());
});
if(!app.requestSingleInstanceLock())app.quit();
else{
  app.setAppUserModelId('com.bigblock.blockdevstudio');
  app.on('second-instance',show);app.on('window-all-closed',()=>app.quit());
  app.on('will-quit',e=>{if(closing)return;closing=true;if(server){e.preventDefault();stopServer().then(()=>app.quit());}});
  app.whenReady().then(start).catch(e=>{closing=true;dialog.showErrorBox('BlockDevStudio could not start',e.message);stopServer().then(()=>app.exit(1));});
}
