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
    uri.replace('192.168.1.34','127.0.0.1'),
    uri.replace('port=9876','port=09876'),
    uri.replace(code,code.toUpperCase()),
    uri+'&extra=1',
    uri.replace('blockdevstudio','https'),
    'blockdevstudio://pair?address=192.168.1.34&port=9876&sha256='+pin,
    'x'.repeat(193)
  ])assert.throws(()=>parsePairing(bad));
});

test('Android companion pins TLS 1.3 before pairing or reading tasks',async()=>{
  const manifest=await read('AndroidManifest.xml');
  const client=await read('java/com/bigblock/blockdevstudio/companion/PinnedClient.java');
  const store=await read('java/com/bigblock/blockdevstudio/companion/PhoneStore.java');
  const link=await read('java/com/bigblock/blockdevstudio/companion/PairingLink.java');
  const feed=await read('java/com/bigblock/blockdevstudio/companion/TaskFeed.java');
  const activity=await read('java/com/bigblock/blockdevstudio/companion/TaskListActivity.java');
  assert.match(manifest,/android.permission.INTERNET/);
  assert.match(manifest,/usesCleartextTraffic="false"/);
  assert.match(manifest,/android:scheme="blockdevstudio"/);
  assert.match(manifest,/android:host="pair"/);
  assert.doesNotMatch(manifest,/CAMERA|ACCESS_FINE_LOCATION|READ_EXTERNAL_STORAGE/);
  assert.match(client,/TLSv1\.3/);
  assert.match(client,/checkServerTrusted/);
  assert.match(client,/pinLeaf/);
  assert.match(client,/getEncoded\(\)/);
  assert.match(client,/SHA-256/);
  assert.match(client,/\/v1\/pair/);
  assert.match(client,/\/v1\/tasks/);
  assert.match(client,/Content-Length: 0/);
  assert.match(client,/X-Phone-Controls: 1/);
  assert.match(client,/"POST",\s*"\/v1\/" \+ control.action/);
  assert.match(feed,/"start".equals\(action\).*"approve".equals\(action\)/);
  assert.match(feed,/\[a-f0-9\]\{48\}/);
  assert.match(activity,/setPositiveButton\(action,[\s\S]*?alive\(ticket\).*refresh\(task.control\)/);
  assert.match(activity,/PinnedClient.submit[\s\S]*?PinnedClient.tasks/);
  assert.match(client,/403 ".*throw new Refused/);
  assert.match(client,/409 "[\s\S]*?"stale".*throw new Refused/);
  assert.match(activity,/instanceof PinnedClient.Refused\s*\? message\(e\) : getString\(R.string.work_unknown\)/);
  assert.ok(client.indexOf('pinLeaf')<client.indexOf('getOutputStream()'));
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
  assert.match(feed,/"projects"/);
  assert.match(feed,/"tasks"/);
  assert.match(feed,/createdAt/);
  assert.match(feed,/startedAt/);
  assert.match(feed,/finishedAt/);
  assert.match(activity,/PairingLink\.parse/);
  assert.match(activity,/AlertDialog/);
  assert.match(activity,/link\.pin/);
  assert.match(activity,/PhoneStore\.save/);
  assert.match(activity,/isFinishing\(\)/);
  assert.match(activity,/isDestroyed\(\)/);
  assert.match(activity,/pair_save_failed/);
  assert.match(activity,/createdAt/);
  assert.match(activity,/setData\(null\)/);
  assert.match(activity,/confirming/);
  assert.match(activity,/pair_busy/);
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
    try { PairingLink.parse(raw); throw new AssertionError(raw); }
    catch (IllegalArgumentException expected) {}
  }
  public static void main(String[] args) {
    PairingLink parsed = PairingLink.parse(${JSON.stringify(uri)});
    if (!parsed.address.equals("192.168.1.34") || parsed.port != 9876 || !parsed.pin.equals(${JSON.stringify(pin)}) || !parsed.code.equals(${JSON.stringify(code)}))
      throw new AssertionError("desktop uri");
    PairingLink fields = PairingLink.fields("10.0.0.8","443",${JSON.stringify(pin.match(/../g).join(':'))},${JSON.stringify(code)});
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
