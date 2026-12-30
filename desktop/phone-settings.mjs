import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {homeNetwork,listenPhone} from './phone.mjs';

// Fixed read-only query. Neither the display name nor a request parameter selects the account or network.
const policy=String.raw`
$ErrorActionPreference='Stop'
try {$owner=Get-ItemPropertyValue -LiteralPath 'HKLM:\SOFTWARE\BlockDevStudio' -Name BlockSid} catch {'missing';exit 0}
$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
if ($sid -cne $owner) {'account';exit 0}
$physical=(Get-NetAdapter -Physical | Where-Object Status -eq 'Up').ifIndex
foreach ($p in Get-NetConnectionProfile) {
  if ($p.NetworkCategory -ne 'Private' -or $physical -notcontains $p.InterfaceIndex) {continue}
  foreach ($a in Get-NetIPAddress -InterfaceIndex $p.InterfaceIndex -AddressFamily IPv4 -AddressState Preferred) {
    [ordered]@{owner=$owner;sid=$sid;physical=$true;category=[string]$p.NetworkCategory;name=$p.Name;id=$p.InstanceID;index=$p.InterfaceIndex;address=$a.IPAddress;prefix=$a.PrefixLength} | ConvertTo-Json -Compress
  }
}`;
class PolicyError extends Error {}
async function probe(){
  if(process.platform!=='win32')throw new PolicyError('Android pairing requires Windows.');
  const {stdout}=await promisify(execFile)(process.env.SystemRoot+'\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    ['-NoProfile','-NonInteractive','-Command',policy],{windowsHide:true,timeout:8000});
  const result=stdout.trim();
  if(result==='missing')throw new PolicyError('Ask an administrator to configure BlockSid as described in Phone pairing.');
  if(result==='account')throw new PolicyError('Sign in to Windows using the account configured for Block.');
  if(!result)throw new PolicyError('Connect to a trusted physical home network marked Private in Windows.');
  if(result.includes('\n'))throw new PolicyError('Connect only one Private home network with one IPv4 address.');
  const network=homeNetwork(JSON.parse(result));
  if(!network)throw new PolicyError('The home network needs a private IPv4 address and a valid subnet.');
  return network;
}

export function fromSettings(request,origin,id){
  if(!id||request.webContentsId!==id||request.method!=='POST'||request.url!==origin+'/phone-settings'||!request.frame)return false;
  const page=new URL(request.frame.url);
  return page.origin===origin&&['/settings','/setup'].includes(page.pathname);
}

export function phoneSettings(choose,snapshot,inspect=probe,start=listenPhone){
  let session,busy=false;
  async function open(request,origin,id){
    if(busy||!fromSettings(request,origin,id))return;
    busy=true;
    try{
      if(!session?.active()){
        const network=await inspect();
        if(!network)throw Error();
        const yes=await choose('Enable read-only Android access?',network.name+' ('+network.address+')\nOnly continue on your trusted home network. Paired phones can see project names, task titles, statuses and times until you stop access or close the app.',['Cancel','Enable']);
        if(yes!==1||network.identity!==(await inspect())?.identity)return;
        session=await start(network,async()=>{
          try{return await inspect();}
          catch(error){if(error instanceof PolicyError)return null;throw error;}
        },snapshot);
      }
      const {access,address,pin,stop,active}=session;
      const ids=access.list();
      const answer=await choose('Android access is on','https://'+address+'\n'+(ids.length?'Paired phones: '+ids.join(', '):'No paired phones.'),['Close','Turn off','Pair phone',...ids.map(n=>'Revoke phone '+n)]);
      if(!active())return;
      if(answer===1)stop();
      if(answer===2){
        const {code,id}=access.issue();
        await choose('Pair phone '+id,'https://'+address+'\nSHA-256\n'+pin+'\n\nSingle-use code (2 minutes)\n'+code,['Close']);
      }
      if(answer>=3)access.revoke(ids[answer-3]);
    }catch(error){
      session?.stop();
      const message=error instanceof PolicyError?error.message:error.killed?'The Windows network check timed out. Try again.':'Could not verify the network or open the listener. Try again.';
      await choose('Android access is off',message,['Close']);
    }finally{busy=false;}
  }
  return {open,stop:()=>session?.stop()};
}

export function connectPhones(child,webRequest,origin,getId,choose,create=phoneSettings){
  // Only the filtered snapshot crosses the utility process channel. No management HTTP route.
  let reading=null;
  function phoneSnapshot(){
    if(reading)return reading;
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
  const phones=create(choose,phoneSnapshot);
  child.once('exit',phones.stop);
  webRequest.onBeforeRequest({urls:['http://127.0.0.1/phone-settings']},(request,done)=>{
    void phones.open(request,origin,getId());
    done({cancel:true});
  });
}
