import {spawn} from 'node:child_process';
import path from 'node:path';
import {killTree} from './processes.mjs';

// Asks Windows how long ago the last key press or mouse move was. It reads that one
// number only: never which keys, windows or programs. It runs while the live page
// is open and stops a minute after the page was last seen.
const SCRIPT=`$ErrorActionPreference='Stop'
Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public static class ForgeIdle{[StructLayout(LayoutKind.Sequential)]struct I{public uint s;public uint t;}[DllImport("user32.dll")]static extern bool GetLastInputInfo(ref I i);public static uint Seconds(){I i=new I();i.s=8;if(!GetLastInputInfo(ref i))throw new Exception();return unchecked((uint)Environment.TickCount-i.t)/1000;}}'
while($true){[Console]::Out.WriteLine([ForgeIdle]::Seconds());[Console]::Out.Flush();Start-Sleep -Seconds 5}`;
export const AWAY_AFTER=300;
export function createPresence({win=process.platform==='win32',env=process.env,run=spawn,linger=60000}={}) {
  let child=null,idle=null,timer=null,failed=false;
  const stop=()=>{clearTimeout(timer);const c=child;child=null;idle=null;if(c)killTree(c);};
  const read=()=>{
    if(!win||failed)return {known:false,active:null};
    clearTimeout(timer);timer=setTimeout(stop,linger);timer.unref?.();
    if(!child){
      const exe=path.win32.join(env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
      const c=child=run(exe,['-NoProfile','-NonInteractive','-Command',SCRIPT],{stdio:['ignore','pipe','ignore'],windowsHide:true,shell:false});
      const ended=()=>{if(child===c){failed=true;child=null;idle=null;}}; // Blocked by policy, for example. The page falls back to its own activity.
      c.once('error',ended);c.once('close',ended);let buffer='';c.stdout.setEncoding('utf8');
      c.stdout.on('data',s=>{const rows=(buffer+s).split(/\r?\n/);buffer=rows.pop().slice(-40);for(const r of rows)if(/^\d+$/.test(r.trim())&&child===c)idle=Number(r);});
    }
    return idle===null?{known:false,active:null}:{known:true,active:idle<AWAY_AFTER};
  };
  return {read,stop};
}
