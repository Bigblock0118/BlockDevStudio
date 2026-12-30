import {readFileSync,unlinkSync} from 'node:fs';
import {open,readFile,rename,stat,unlink} from 'node:fs/promises';
import net from 'node:net';
const wait=ms=>new Promise(r=>setTimeout(r,ms));

// Antivirus and indexers on Windows can briefly hold the destination file open.
export async function replaceFile(from,to,{move=rename,attempts=6}={}) {
  for(let i=1;;i++){
    try{return await move(from,to);}
    catch(e){if(i>=attempts||!['EPERM','EACCES','EBUSY'].includes(e.code))throw e;await wait(40*i);}
  }
}
function processExists(pid) {
  try{process.kill(pid,0);return true;}catch(e){return e.code==='EPERM';}
}
// Only a refused connection proves that nothing listens on the port. Any other
// failure, such as a firewall blocking the connection, says nothing about the owner.
function listening(port,connect) {
  return new Promise(resolve=>{
    const socket=connect({port,host:'127.0.0.1'});
    const done=value=>{socket.destroy();resolve(value);};
    socket.setTimeout(1000,()=>done(true));
    socket.once('connect',()=>done(true));socket.once('error',e=>done(e.code!=='ECONNREFUSED'));
  });
}
const read=file=>readFile(file,'utf8').catch(e=>{if(e.code==='ENOENT')return null;throw e;});
// An instance listens on its port before it takes the lock. A lock is therefore
// abandoned when its process is gone, or when the process id was reused by an
// unrelated program and nothing is listening on the recorded port.
// Returns the abandoned lock's content (null if it is gone), or false if it is in use.
async function abandoned(file,grace,connect) {
  const content=await read(file);if(content===null)return null;
  let owner;try{owner=JSON.parse(content);}catch{}
  const valid=Number.isInteger(owner?.pid)&&owner.pid>0&&Number.isInteger(owner.port)&&owner.port>0&&owner.port<65536;
  if(valid&&!processExists(owner.pid))return content;
  if(valid&&await listening(owner.port,connect))return false;
  // Possibly still being written, or the owner is shutting down, which takes up to 2.5 seconds.
  if(grace>0){await wait(grace);return abandoned(file,0,connect);}
  return content;
}
async function create(file,content) {
  let handle;
  try{handle=await open(file,'wx',0o600);}catch(e){if(e.code==='EEXIST')return false;throw e;}
  try{await handle.writeFile(content);}finally{await handle.close();}
  return true;
}
const remove=file=>unlink(file).catch(e=>{if(e.code!=='ENOENT')throw e;});
// Two starting instances can find the same abandoned lock. Only the one holding the
// takeover file may replace it, and only while it is still the lock that was checked.
async function takeOver(file,stale,content) {
  const guard=file+'.takeover';
  if(!await create(guard,'')){
    // Held for milliseconds, so an old one was left by a crash.
    const info=await stat(guard).catch(()=>null);
    if(!info||Date.now()-info.mtimeMs<30000)return false;
    await remove(guard);if(!await create(guard,''))return false;
  }
  try{
    const current=await read(file);
    if(current!==null){if(current!==stale)return false;await remove(file);}
    return await create(file,content);
  }finally{await remove(guard).catch(()=>{});} // A leftover one expires.
}
export async function acquireLock(file,port,{grace=3000,connect=net.connect}={}) {
  const content=JSON.stringify({pid:process.pid,port});
  if(await create(file,content))return;
  const stale=await abandoned(file,grace,connect);
  if(stale===false||!await takeOver(file,stale,content))throw Error('Data directory is already locked. Close the other BlockDevStudio instance, then try again. Lock file: '+file);
}
// Runs while the process exits, so it is synchronous. Never removes another instance's lock.
export function releaseLock(file,port) {
  try{if(readFileSync(file,'utf8')===JSON.stringify({pid:process.pid,port}))unlinkSync(file);}
  catch(e){if(e.code!=='ENOENT')throw e;}
}
