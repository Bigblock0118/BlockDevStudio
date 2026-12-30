import {spawn} from 'node:child_process';
import path from 'node:path';

// On Windows child.kill() ends only the direct child. The npm Codex launcher runs
// the real CLI as a grandchild, which would keep working (and using allowance)
// after a cancel, so end the whole process tree there.
export function killTree(child,{win=process.platform==='win32',run=spawn,env=process.env}={}) {
  if(!child?.pid||child.exitCode!==null||child.signalCode!==null)return;
  if(!win){child.kill();return;}
  const killer=run(path.win32.join(env.SystemRoot||'C:\\Windows','System32','taskkill.exe'),['/PID',String(child.pid),'/T','/F'],{stdio:'ignore',windowsHide:true,shell:false});
  killer.once('error',()=>child.kill());
  killer.once('exit',code=>{if(code!==0)child.kill();});
}
