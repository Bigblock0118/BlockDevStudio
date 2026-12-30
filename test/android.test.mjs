import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const root=new URL('../android/app/src/main/',import.meta.url);
const read=name=>readFile(new URL(name,root),'utf8');

function privateIPv4(ip){
  const parts=ip.split('.');
  if(parts.length!==4||parts.some(p=>!/^(0|[1-9]\d{0,2})$/.test(p)||Number(p)>255))return false;
  const [a,b]=parts.map(Number);
  return a===10||a===192&&b===168||a===172&&b>=16&&b<=31;
}

function parsePairing(raw){
  const text=String(raw??'').trim();
  if(!text||text.length>192||/[^\x20-\x7e]/.test(text))throw Error('invalid');
  const uri=new URL(text);
  if(uri.protocol!=='blockdevstudio:'||uri.hostname!=='pair'||uri.username||uri.password||uri.port||uri.hash||uri.pathname&&uri.pathname!=='/')throw Error('invalid');
  const query=[...uri.searchParams.entries()];
  if(query.length!==4)throw Error('invalid');
  const values=Object.fromEntries(query);
  if(['address','port','sha256','code'].some(k=>!(k in values))||/%/.test(uri.search))throw Error('invalid');
  return fields(values.address,values.port,values.sha256,values.code);
}

function fields(address,port,pin,code){
  const host=String(address??'').trim(),digits=String(port??'').trim();
  const fingerprint=String(pin??'').replaceAll(':','').replaceAll(' ','').trim().toUpperCase();
  const once=String(code??'').trim();
  if(!privateIPv4(host))throw Error('address');
  if(!/^[1-9]\d{0,4}$/.test(digits)||Number(digits)>65535)throw Error('port');
  if(!/^[0-9A-F]{64}$/.test(fingerprint))throw Error('pin');
  if(!/^[0-9a-f]{20}$/.test(once))throw Error('code');
  return {address:host,port:Number(digits),pin:fingerprint,code:once};
}

const pin='A1B2'.repeat(16),code='b'.repeat(20);
const uri=`blockdevstudio://pair?address=192.168.1.34&port=9876&sha256=${pin}&code=${code}`;

test('pairing links accept the desktop URI and reject unsafe values',()=>{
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
  assert.match(client,/getEncoded\(\)/);
  assert.match(client,/SHA-256/);
  assert.match(client,/\/v1\/pair/);
  assert.match(client,/\/v1\/tasks/);
  assert.match(client,/Content-Length: 0/);
  assert.ok(client.indexOf('getEncoded()')<client.indexOf('getOutputStream()'));
  assert.match(store,/AndroidKeyStore/);
  assert.match(store,/AES\/GCM\/NoPadding/);
  assert.doesNotMatch(store,/MODE_WORLD|plain/);
  assert.match(link,/blockdevstudio/);
  assert.match(link,/\[0-9A-F\]\{64\}/);
  assert.match(link,/\[0-9a-f\]\{20\}/);
  assert.match(feed,/"projects"/);
  assert.match(feed,/"tasks"/);
  assert.match(activity,/PairingLink\.parse/);
  assert.match(activity,/AlertDialog/);
  assert.match(activity,/PhoneStore\.save/);
});
