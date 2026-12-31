import {execFile} from 'node:child_process';
import {isIPv4} from 'node:net';
import {win32} from 'node:path';
import {promisify} from 'node:util';

const adapterPolicy=String.raw`
$ErrorActionPreference='Stop'
$service=Get-Service -Name Tailscale -ErrorAction SilentlyContinue
if (!$service -or $service.Status -ne 'Running') {return}
$n=Get-NetAdapter -Name Tailscale -ErrorAction SilentlyContinue
if (!$n -or $n.Status -ne 'Up' -or $n.HardwareInterface -ne $false -or $n.InterfaceDescription -notmatch '^Tailscale Tunnel( #\d+)?$') {return}
$interfaces=Get-NetIPInterface -AddressFamily IPv4 -ConnectionState Connected
if ($interfaces | Where-Object WeakHostReceive -ne 'Disabled') {return}
$ip=$interfaces | Where-Object InterfaceIndex -eq $n.ifIndex
if (!$ip -or $ip.WeakHostSend -ne 'Disabled') {return}
$addresses=Get-NetIPAddress -AddressFamily IPv4 -AddressState Preferred
foreach ($a in $addresses | Where-Object InterfaceIndex -eq $n.ifIndex) {
  if (@($addresses | Where-Object IPAddress -eq $a.IPAddress).Count -ne 1) {continue}
  [ordered]@{adapter=[string]$n.InterfaceGuid;address=$a.IPAddress} | ConvertTo-Json -Compress
}`;

function tailIP(ip){
  if(!isIPv4(ip))return false;
  const [a,b]=ip.split('.').map(Number);
  return a===100&&b>=64&&b<=127;
}
function deviceIP(device){
  if(typeof device?.ID!=='string'||!device.ID||device.Online!==true||device.Expired||!Array.isArray(device.TailscaleIPs))return;
  const addresses=device.TailscaleIPs.filter(tailIP);
  if(addresses.length===1)return addresses[0];
}

// Use only device addresses. AllowedIPs and advertised subnet routes are never candidates.
export async function tailscalePhones(run=promisify(execFile),env=process.env){
  const root=env.ProgramW6432||env.ProgramFiles;
  if(!/^[a-z]:\\/i.test(root)||!/^[a-z]:\\/i.test(env.SystemRoot))return [];
  const options={windowsHide:true,timeout:8000};
  const adapter=await run(win32.join(env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile','-NonInteractive','-Command',adapterPolicy],options);
  if(!adapter.stdout.trim())return [];
  const local=JSON.parse(adapter.stdout);
  if(!local?.adapter||!tailIP(local.address))return [];
  const {stdout}=await run(win32.join(root,'Tailscale/tailscale.exe'),['status','--json'],options);
  const status=JSON.parse(stdout);
  if(status?.BackendState!=='Running'||status.ExitNodeStatus||deviceIP(status.Self)!==local.address||
    !status.Peer||typeof status.Peer!=='object'||Array.isArray(status.Peer))return [];
  const peers=Object.values(status.Peer);
  if(peers.some(p=>p?.ExitNode))return [];
  const phones=[];
  for(const peer of peers){
    const ip=deviceIP(peer);
    if(!ip||ip===local.address||peer.ID===status.Self.ID||!/^android$/i.test(peer.OS))continue;
    if(peers.some(p=>p!==peer&&Array.isArray(p?.TailscaleIPs)&&p.TailscaleIPs.includes(ip)))continue;
    const label=String(peer.HostName||'Android').replace(/[^a-z0-9._-]/gi,' ').slice(0,60);
    phones.push({vpn:true,tailscale:true,name:label+' ('+ip+')',address:local.address,allows:source=>source===ip,
      identity:JSON.stringify(['Tailscale',local.adapter,local.address,status.Self.ID,peer.ID,ip])});
  }
  return phones;
}
