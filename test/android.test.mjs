import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import path from 'node:path';

const root=new URL('../android/app/src/main/',import.meta.url);
const read=name=>readFile(new URL(name,root),'utf8');
const pin='A1B2'.repeat(16),code='b'.repeat(20);
const uri=`blockdevstudio://pair?address=192.168.1.34&port=9876&sha256=${pin}&code=${code}`;

function privateIPv4(ip){
  const parts=ip.split('.');
  if(parts.length!==4||parts.some(p=>!/^(0|[1-9]\d{0,2})$/.test(p)||Number(p)>255))return false;
  const [a,b]=parts.map(Number);
  return a===10||a===192&&b===168||a===172&&b>=16&&b<=31;
}
function parsePairing(raw){
  const text=String(raw??'').trim();
  if(!text||text.length>192||/[^\x20-\x7e]/.test(text))throw Error('invalid');
  const parsed=new URL(text);
  if(parsed.protocol!=='blockdevstudio:'||parsed.hostname!=='pair'||parsed.username||parsed.password||parsed.port||parsed.hash||parsed.pathname&&parsed.pathname!=='/')throw Error('invalid');
  const query=[...parsed.searchParams.entries()];
  if(query.length!==4)throw Error('invalid');
  const values=Object.fromEntries(query);
  if(['address','port','sha256','code'].some(k=>!(k in values))||/%/.test(parsed.search))throw Error('invalid');
  return fields(values.address,values.port,values.sha256,values.code);
}
function fields(address,port,pinValue,codeValue){
  const host=String(address??'').trim(),digits=String(port??'').trim();
  const fingerprint=String(pinValue??'').replaceAll(':','').replaceAll(' ','').trim().toUpperCase();
  const once=String(codeValue??'').trim();
  if(!privateIPv4(host))throw Error('address');
  if(!/^[1-9]\d{0,4}$/.test(digits)||Number(digits)>65535)throw Error('port');
  if(!/^[0-9A-F]{64}$/.test(fingerprint))throw Error('pin');
  if(!/^[0-9a-f]{20}$/.test(once))throw Error('code');
  return {address:host,port:Number(digits),pin:fingerprint,code:once};
}

test('pairing link rules accept the desktop URI and reject unsafe values',()=>{
  assert.deepEqual(parsePairing(uri),{address:'192.168.1.34',port:9876,pin,code});
  assert.deepEqual(fields('10.0.0.8','443',pin.match(/../g).join(':'),code),{address:'10.0.0.8',port:443,pin,code});
  for(const bad of [
    uri.replace('192.168.1.34','8.8.8.8'),
    uri.replace('192.168.1.34','100.64.0.1'),
    uri.replace('192.168.1.34','127.0.0.1'),
    uri.replace('port=9876','port=09876'),
    uri.replace(code,code.toUpperCase()),
    uri+'&extra=1',
    uri.replace('blockdevstudio','https'),
    'blockdevstudio://pair?address=192.168.1.34&port=9876&sha256='+pin,
    'x'.repeat(193)
  ])assert.throws(()=>parsePairing(bad));
});

test('Android binds foreground and background requests to the selected network before TLS',async()=>{
  const java='java/com/bigblock/blockdevstudio/companion/';
  const client=await read(java+'DesktopConnection.java');
  const activity=await read(java+'TaskListActivity.java');
  assert.match(await read('AndroidManifest.xml'),/android.permission.ACCESS_NETWORK_STATE/);
  assert.match(client,/request\(app, false, link.address, link.port, link.pin, "POST", "\/v1\/pair"/);
  assert.match(client,/request\(app, pc.vpn, pc.address, pc.port, pc.pin/);
  assert.match(client,/if \(!away\) candidates.add\(manager.getActiveNetwork\(\)\);\s*candidates.addAll\(Arrays.asList\(manager.getAllNetworks\(\)\)\);/);
  assert.match(client,/for \(Network candidate : candidates\)[\s\S]*matchingLink\(manager, candidate, target, away, path\)[\s\S]*if \(match == null\) continue;[\s\S]*network = candidate;/);
  assert.match(client,/TRANSPORT_VPN[\s\S]*route.matches\(target\)[\s\S]*!allowed\([\s\S]*network.bindSocket\(socket\)[\s\S]*socket.connect\(/);
  assert.match(client,/connect\(app, plain, away[\s\S]*socket.startHandshake\(\)/);
  assert.match(await read(java+'PhoneNotifications.java'),/DesktopConnection.send\(this, pc,/);
  assert.match(await read(java+'PhoneStore.java'),/getBoolean\("vpn", false\)/);
  assert.match(activity,/pc.pin, pc.key, vpn.isChecked\(\)/);
});

test('Android companion pins TLS 1.3 before pairing or reading tasks',async()=>{
  const manifest=await read('AndroidManifest.xml');
  const client=await read('java/com/bigblock/blockdevstudio/companion/DesktopConnection.java');
  const store=await read('java/com/bigblock/blockdevstudio/companion/PhoneStore.java');
  const link=await read('java/com/bigblock/blockdevstudio/companion/PairingLink.java');
  const notifications=await read('java/com/bigblock/blockdevstudio/companion/PhoneNotifications.java');
  const activity=await read('java/com/bigblock/blockdevstudio/companion/TaskListActivity.java');
  assert.match(manifest,/android.permission.INTERNET/);
  assert.match(manifest,/usesCleartextTraffic="false"/);
  assert.match(manifest,/android:scheme="blockdevstudio"/);
  assert.match(manifest,/android:host="pair"/);
  assert.doesNotMatch(manifest,/CAMERA|ACCESS_FINE_LOCATION|READ_EXTERNAL_STORAGE/);
  assert.match(client,/TLSv1\.3/);
  assert.match(client,/checkServerTrusted/);
  assert.match(client,/new PinnedDesktop\(pin\)/);
  assert.match(client,/getEncoded\(\)/);
  assert.match(client,/SHA-256/);
  assert.ok(client.indexOf("socket.startHandshake()") < client.indexOf("socket.getOutputStream()"));
  assert.doesNotMatch(client,/checkServerTrusted\(X509Certificate\[\] chain, String authType\) \{\}/);
  assert.match(store,/AndroidKeyStore/);
  assert.match(store,/AES\/GCM\/NoPadding/);
  assert.match(store,/\.commit\(\)/);
  assert.match(store,/\[A-Za-z0-9_-\]\{43\}/);
  assert.match(store,/clear\(context\)/);
  assert.doesNotMatch(store,/\.apply\(\)|MODE_WORLD|plain/);
  assert.match(link,/blockdevstudio/);
  assert.match(link,/\[0-9A-F\]\{64\}/);
  assert.match(link,/\[0-9a-f\]\{20\}/);
  assert.match(activity,/AlertDialog/);
  assert.match(activity,/link\.pin/);
  assert.match(activity,/PhoneStore\.save/);
  assert.match(activity,/isFinishing\(\)/);
  assert.match(activity,/isDestroyed\(\)/);
  assert.match(activity,/setData\(null\)/);
  // A broken pairing is erased. A passing fault of the key store keeps it.
  assert.match(store,/if \(!broken\(e\)\) throw e;\s*clear\(context\);/);
  assert.match(activity,/PhoneStore\.paired\(this\) \? R\.string\.pairing_later : R\.string\.pairing_unreadable/);
  assert.match(activity,/if \(acting\) return;\s*if \(from != pc\)/);
  assert.match(activity,/case 409: return R.string.refused_changed/);
  assert.match(activity,/case 503: return R.string.unconfirmed/);
  assert.match(activity,/UI_MODE_NIGHT_YES/);
  assert.match(activity,/\/v1\/change\//);
  assert.match(activity,/start.put\("reviewer", check\)/);
  assert.match(activity,/isDeviceSecure\(\)/);
  assert.match(activity,/PhoneDecisions.needsUnlock\(name\)[\s\S]*?authenticate\(action, done\)/);
  assert.match(activity,/optBoolean\("acts"\)[\s\S]*?R.string.look_closely/);
  assert.match(activity,/selectable\(value\(step, "target"\)\)/);
  assert.match(activity,/if \(checking\) return;[\s\S]*?R.string.change_unchecked/);
  assert.match(activity,/setDeviceCredentialAllowed\(true\)[\s\S]*?onAuthenticationSucceeded[\s\S]*?secure\(\)\) submit/);
  assert.match(manifest,/POST_NOTIFICATIONS/);
  assert.match(notifications,/VISIBILITY_SECRET/);
  assert.match(notifications,/setPeriodic/);
  assert.match(manifest,/RECEIVE_BOOT_COMPLETED/);
  assert.match(notifications,/setPersisted\(true\)/);
  assert.match(notifications,/setAutoCancel\(true\)/);
  assert.match(notifications,/items.needsAlert\(announced\)/);
  assert.match(notifications,/putStringSet\("announced"/);
  assert.doesNotMatch(notifications,/setContentText|"project"|"title"/);
});

test('every text the app names exists once, and its places are filled',async()=>{
  const xml=await read('res/values/strings.xml'),dir='java/com/bigblock/blockdevstudio/companion/';
  const code=(await Promise.all(['TaskListActivity','PhoneNotifications'].map(f=>read(dir+f+'.java')))).join('\n');
  const texts=new Map([...xml.matchAll(/<string name="(\w+)"[^>]*>([\s\S]*?)<\/string>/g)].map(m=>[m[1],m[2]]));
  const names=[...xml.matchAll(/<string(?:-array)? name="(\w+)"/g)].map(m=>m[1]);
  assert.equal(new Set(names).size,names.length);
  const used=new Set([...code.matchAll(/R\.(?:string|array)\.(\w+)/g)].map(m=>m[1]).concat('app_name'));
  assert.deepEqual([...used].filter(n=>!names.includes(n)),[]);
  assert.deepEqual(names.filter(n=>!used.has(n)),[]);
  for(const [name,text] of texts)assert.ok(!/(^|[^\\])'/.test(text),name+' has a bare apostrophe');
});

test('the board and agents are read from their own route, and a card keeps its project',async()=>{
  const activity=await read('java/com/bigblock/blockdevstudio/companion/TaskListActivity.java');
  assert.match(activity,/if \(more\)[\s\S]*?"\/v1\/studio"/);
  assert.match(activity,/404 \? R\.string\.studio_old_pc/);
  assert.match(activity,/place\.setEnabled\(cardId\.isEmpty\(\)\)/);
  assert.match(activity,/start\.put\("card", cardId\)/);
  assert.match(activity,/limit\.isNull\("left"\) \? getString\(R\.string\.limit_unknown/);
});

test('PairingLink.java accepts the desktop URI and rejects unsafe values',async t=>{
  const javac=spawnSync('javac',['-version'],{encoding:'utf8'});
  const java=spawnSync('java',['-version'],{encoding:'utf8'});
  if(javac.error||java.error||javac.status!==0||java.status!==0){
    t.skip('javac is not available');
    return;
  }
  const dir=await mkdtemp(path.resolve('.pair-link-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const source=await read('java/com/bigblock/blockdevstudio/companion/PairingLink.java');
  await writeFile(path.join(dir,'PairingLink.java'),source.replace(/^package .*?;\r?\n\r?\n/,''));
  await writeFile(path.join(dir,'CheckPairing.java'),`
public class CheckPairing {
  static void bad(String raw) {
    if (PairingLink.read(raw) != null) throw new AssertionError(raw);
  }
  public static void main(String[] args) {
    PairingLink parsed = PairingLink.read(${JSON.stringify(uri)});
    if (!parsed.address.equals("192.168.1.34") || parsed.port != 9876 || !parsed.pin.equals(${JSON.stringify(pin)}) || !parsed.code.equals(${JSON.stringify(code)}))
      throw new AssertionError("desktop uri");
    PairingLink fields = PairingLink.typed("10.0.0.8:443",${JSON.stringify(pin.match(/../g).join(':'))},${JSON.stringify(code)});
    if (!fields.address.equals("10.0.0.8") || fields.port != 443) throw new AssertionError("fields");
    bad(${JSON.stringify(uri.replace('192.168.1.34','8.8.8.8'))});
    bad(${JSON.stringify(uri.replace('192.168.1.34','127.0.0.1'))});
    bad(${JSON.stringify(uri.replace('port=9876','port=09876'))});
    bad(${JSON.stringify(uri.replace(code,code.toUpperCase()))});
    bad(${JSON.stringify(uri+'&extra=1')});
    bad(${JSON.stringify(uri.replace('blockdevstudio','https'))});
    bad(${JSON.stringify('blockdevstudio://pair?address=192.168.1.34&port=9876&sha256='+pin)});
    bad(${JSON.stringify('x'.repeat(193))});
  }
}
`);
  const compiled=spawnSync('javac',['PairingLink.java','CheckPairing.java'],{cwd:dir,encoding:'utf8'});
  assert.equal(compiled.status,0,compiled.stderr);
  const ran=spawnSync('java',['CheckPairing'],{cwd:dir,encoding:'utf8'});
  assert.equal(ran.status,0,ran.stderr||ran.stdout);
});
