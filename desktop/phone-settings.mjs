import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {homeNetwork,listenPhone} from './phone.mjs';

// Fixed read-only query. Neither the display name nor a request parameter selects the account or network.
const policy=String.raw`
$ErrorActionPreference='Stop'
$owner=Get-ItemPropertyValue -LiteralPath 'HKLM:\SOFTWARE\BlockDevStudio' -Name BlockSid
$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
if ($sid -cne $owner) {exit 1}
$physical=(Get-NetAdapter -Physical | Where-Object Status -eq 'Up').ifIndex
foreach ($p in Get-NetConnectionProfile) {
  if ($p.NetworkCategory -ne 'Private' -or $physical -notcontains $p.InterfaceIndex) {continue}
  foreach ($a in Get-NetIPAddress -InterfaceIndex $p.InterfaceIndex -AddressFamily IPv4 -AddressState Preferred) {
    [ordered]@{owner=$owner;sid=$sid;physical=$true;category=[string]$p.NetworkCategory;name=$p.Name;id=$p.InstanceID;index=$p.InterfaceIndex;address=$a.IPAddress;prefix=$a.PrefixLength} | ConvertTo-Json -Compress
  }
}`;
async function probe(){
  if(process.platform!=='win32')return null;
  const {stdout}=await promisify(execFile)(process.env.SystemRoot+'\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    ['-NoProfile','-NonInteractive','-Command',policy],{windowsHide:true,timeout:8000});
  // More than one eligible address also fails closed.
  return homeNetwork(JSON.parse(stdout));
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
        session=await start(network,inspect,snapshot);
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
    }catch{
      session?.stop();
      await choose('Android access is off','Requires Block’s configured Windows account and one physical connection to a Private home network with a private IPv4 address. Check the network and BlockSid policy.',['Close']);
    }finally{busy=false;}
  }
  return {open,stop:()=>session?.stop()};
}
