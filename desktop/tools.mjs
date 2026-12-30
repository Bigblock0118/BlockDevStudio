// Website tools inside the app's own window. Each one is kept apart from the app: no Electron access, a session of its
// own, no way to reach this computer or the home network, and it covers only the space below the page's toolbar.
import {randomUUID} from 'node:crypto';
import {copyFileSync,constants,existsSync,mkdirSync,rmSync} from 'node:fs';
import path from 'node:path';
import {WebContentsView,session,shell} from 'electron';
import {folderFor} from '../library.mjs';
import {isToolRequest,isWebLink,sameSite} from './rules.mjs';

const MOST=4; // Each open tool takes memory like a browser tab.
export function createTools({win,post,dataDir,downloads}){
  const open=new Map(),made=path.join(dataDir,'made');let shown=null,top=0,keep=false,ses=null;
  const tellOpen=(failed=null)=>post({type:'tools',open:[...open.keys()],failed});
  const alive=t=>t&&!t.view.webContents.isDestroyed();
  function place(){const w=win(),t=open.get(shown);if(!w||!alive(t))return;const [width,height]=w.getContentSize(),y=Math.min(height,Math.round(top*w.webContents.getZoomFactor()));t.view.setBounds({x:0,y,width,height:height-y});}
  function hide(){for(const t of open.values())if(alive(t))t.view.setVisible(false);shown=null;}
  function drop(id,failed){const t=open.get(id);if(!t)return;open.delete(id);if(shown===id)shown=null;try{win()?.contentView.removeChildView(t.view);}catch{}if(!t.view.webContents.isDestroyed())t.view.webContents.close();tellOpen(failed?{id,text:failed}:null);}
  function tools(){
    if(ses)return ses;ses=session.fromPartition('persist:tools');
    // Copying out is fine. Camera, microphone, files, location and the rest stay closed.
    ses.setPermissionRequestHandler((_,what,done)=>done(what==='clipboard-sanitized-write'));ses.setPermissionCheckHandler((_,what)=>what==='clipboard-sanitized-write');
    ses.webRequest.onBeforeRequest((d,done)=>done({cancel:!isToolRequest(d.url)}));
    ses.on('will-download',(e,item,from)=>{
      const t=[...open].find(([,t])=>t.view.webContents===from),name=item.getFilename();if(!t){e.preventDefault();return;}
      if(!keep||folderFor(name)==='Other')return; // Windows asks where to save it.
      const file=path.join(made,randomUUID());mkdirSync(made,{recursive:true});item.setSavePath(file);
      item.once('done',(_,state)=>{if(state==='completed')post({type:'made',file,name,tool:t[0]});else{rmSync(file,{force:true});post({type:'made',error:true,name,tool:t[0]});}});
    });
    return ses;
  }
  function make({id,url}){
    if(open.size>=MOST){tellOpen({id,text:'Four tools are open already. Close one first.'});return null;}
    const view=new WebContentsView({webPreferences:{session:tools(),contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true,webviewTag:false,spellcheck:false,disableBlinkFeatures:'FileSystemAccessLocal'}}),page=view.webContents,t={view,url};
    const out=to=>{if(isWebLink(to))setImmediate(()=>shell.openExternal(to));};
    page.setWindowOpenHandler(({url:to})=>{out(to);return {action:'deny'};});
    const guard=(e,to)=>{if(!sameSite(to,url)){e.preventDefault();out(to);}};page.on('will-navigate',guard);page.on('will-redirect',(e,to,_,main)=>{if(main!==false)guard(e,to);});page.on('will-attach-webview',e=>e.preventDefault());
    page.on('did-fail-load',(_,code,__,___,main)=>{if(main&&code!==-3)drop(id,'It could not be opened. Check your internet connection and try again.');});
    page.on('render-process-gone',()=>drop(id,'It stopped working. Open it again.'));
    view.setBackgroundColor('#ffffff');win().contentView.addChildView(view);open.set(id,t);tellOpen();page.loadURL(url).catch(()=>{});return t;
  }
  return {
    session:()=>ses,hide,place,count:()=>open.size,
    // Asked for by the Tools page through the server, which only passes on tools from its own list.
    ask(m){
      if(m.do==='close')return drop(m.id);if(m.do==='hide')return hide();
      if(m.do==='reload'){const t=open.get(m.id);if(alive(t))t.view.webContents.loadURL(t.url).catch(()=>{});return;}
      if(m.do!=='show'||!isWebLink(m.url)||!isToolRequest(m.url)||!win())return;
      try{if(new URL(win().webContents.getURL()).pathname!=='/tools')return;}catch{return;} // The person went to another page meanwhile.
      keep=m.keep===true;top=Math.max(0,Number(m.top)||0);const t=open.get(m.id)||make(m);if(!t)return;
      for(const [id,o] of open)if(id!==m.id&&alive(o))o.view.setVisible(false);const fresh=shown!==m.id;shown=m.id;place();t.view.setVisible(true);if(fresh)t.view.webContents.focus();
    },
    // A file the library could not take goes to Downloads, so it is never lost.
    rescue(m){
      if(typeof m.file!=='string'||path.dirname(m.file)!==made||!existsSync(m.file))return;const {name,ext}=path.parse(path.basename(String(m.name)).replace(/[<>:"/\\|?*\x00-\x1f]/g,' ').trim()||'File');
      for(let n=1;n<1000;n++)try{const to=path.join(downloads,name+(n>1?' '+n:'')+ext);copyFileSync(m.file,to,constants.COPYFILE_EXCL);rmSync(m.file,{force:true});return;}catch(e){if(e.code!=='EEXIST')return;}
    },
    closeAll(){for(const id of [...open.keys()])drop(id);}
  };
}
