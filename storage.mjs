import {open,readFile,rename,unlink} from 'node:fs/promises';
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
function listening(port) {
  return new Promise(resolve=>{
    const socket=net.connect({port,host:'127.0.0.1'});
    const done=value=>{socket.destroy();resolve(value);};
    socket.setTimeout(1000,()=>done(true)); // Unclear: treat as in use.
    socket.once('connect',()=>done(true));
    // Only a refused connection confirms that nothing is listening.
    socket.once('error',e=>done(e.code!=='ECONNREFUSED'));
  });
}
// An instance listens on its port before it takes the lock. A lock is therefore
// abandoned when its process is gone, or when the process id was reused by an
// unrelated program and nothing is listening on the recorded port.
async function abandoned(file,grace) {
  let owner;
  try{owner=JSON.parse(await readFile(file,'utf8'));}catch(e){if(e.code==='ENOENT')return true;}
  if(!Number.isInteger(owner?.pid)||owner.pid<1||!Number.isInteger(owner.port)||owner.port<1||owner.port>65535){
    // Possibly still being written by another instance; look once more.
    if(grace>0){await wait(grace);return abandoned(file,0);}
    return true;
  }
  if(!processExists(owner.pid))return true;
  if(await listening(owner.port))return false;
  // The owner may be shutting down, which takes up to 2.5 seconds.
  if(grace>0){await wait(grace);return abandoned(file,0);}
  return true;
}
export async function acquireLock(file,port,{grace=3000}={}) {
  for(let attempt=0;;attempt++){
    let handle;
    try{handle=await open(file,'wx',0o600);}
    catch(e){
      if(e.code!=='EEXIST')throw e;
      if(attempt>0||!await abandoned(file,grace))throw Error('Data directory is already locked. Close the other BlockDevStudio instance, then try again. Lock file: '+file);
      await unlink(file).catch(e=>{if(e.code!=='ENOENT')throw e;});
      continue;
    }
    try{await handle.writeFile(JSON.stringify({pid:process.pid,port}));}finally{await handle.close();}
    return;
  }
}
