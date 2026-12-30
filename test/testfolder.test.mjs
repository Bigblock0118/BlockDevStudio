import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,readdir,realpath,rm,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {crc32} from 'node:zlib';
import {EventEmitter} from 'node:events';
import {Readable} from 'node:stream';
import {createHash} from 'node:crypto';
import {download} from '../downloads.mjs';
import {checkFolder,saveBuild,saved,section} from '../testfolder.mjs';
// A small zip without packing, enough for the unpacker that comes with the system.
function zip(files){
  const parts=[],list=[];let at=0;
  for(const [name,text] of Object.entries(files)){const n=Buffer.from(name),d=Buffer.from(text),h=Buffer.alloc(30),c=Buffer.alloc(46),sum=crc32(d);
    h.writeUInt32LE(0x04034b50,0);h.writeUInt16LE(20,4);h.writeUInt32LE(sum,14);h.writeUInt32LE(d.length,18);h.writeUInt32LE(d.length,22);h.writeUInt16LE(n.length,26);
    c.writeUInt32LE(0x02014b50,0);c.writeUInt16LE(20,4);c.writeUInt16LE(20,6);c.writeUInt32LE(sum,16);c.writeUInt32LE(d.length,20);c.writeUInt32LE(d.length,24);c.writeUInt16LE(n.length,28);c.writeUInt32LE(at,42);
    parts.push(h,n,d);list.push(c,n);at+=h.length+n.length+d.length;}
  const dir=Buffer.concat(list),end=Buffer.alloc(22),n=Object.keys(files).length;end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(n,8);end.writeUInt16LE(n,10);end.writeUInt32LE(dir.length,12);end.writeUInt32LE(at,16);return Buffer.concat([...parts,dir,end]);
}
const b={sha:'abcdef1234'.padEnd(40,'0'),at:'2026-12-30T05:00:00Z',news:[{title:'Bigger broom',by:'kyle'}]},file={id:5,size:100,digest:'sha256:'+'a'.repeat(64)};
const temp=async()=>realpath(await mkdtemp(path.join(os.tmpdir(),'forge-builds-'))),get=data=>async(gh,route,to)=>{assert.equal(route,'repos/o/r/actions/artifacts/5/zip');await writeFile(to,data);};
test('a build is unpacked into its game section, also when it was zipped twice',async()=>{
  const root=await temp();try{
    const dir=await saveBuild('gh','o/r',root,'D.U.S.T.',b,file,{get:get(zip({'game.zip':zip({'Game.exe':'play','data/a.pck':'x'})}))});
    assert.equal(dir,path.join(root,'D.U.S.T','2026-12-30 abcdef1'));assert.equal(await readFile(path.join(dir,'Game.exe'),'utf8'),'play');assert.match(await readFile(path.join(dir,'About this build.txt'),'utf8'),/Bigger broom \(kyle\)/);
    assert.deepEqual(await readdir(path.join(root,'D.U.S.T')),['2026-12-30 abcdef1']);assert.equal(await saved(root,'D.U.S.T.',b),dir);
    assert.equal(await saveBuild('gh','o/r',root,'D.U.S.T.',b,file,{get:()=>assert.fail('downloaded twice')}),dir);
  }finally{await rm(root,{recursive:true,force:true});}
});
test('a file kept by a check is asked for without the header that GitHub refuses',async()=>{
  const root=await temp();try{
    let sent;const start=(exe,args)=>{sent=args;const c=new EventEmitter();c.stdout=Readable.from([Buffer.from('zip')]);c.kill=()=>{};c.stdout.once('end',()=>setImmediate(()=>c.emit('close',0)));return c;};
    await download('gh','repos/o/r/actions/artifacts/5/zip',path.join(root,'a.zip'),{size:3,sum:createHash('sha256').update('zip').digest('hex'),start});assert.deepEqual(sent,['api','repos/o/r/actions/artifacts/5/zip']);
  }finally{await rm(root,{recursive:true,force:true});}
});
test('unsafe or unverifiable builds leave nothing behind',async()=>{
  const root=await temp();try{
    for(const bad of ['../evil.txt','/evil.txt','a/../../evil.txt'])await assert.rejects(saveBuild('gh','o/r',root,'Game',b,file,{get:get(zip({'ok.txt':'1',[bad]:'x'}))}),/unsafe|unpacked/);
    await assert.rejects(saveBuild('gh','o/r',root,'Game',b,file,{get:get('not a zip')}),/unpacked/);await assert.rejects(saveBuild('gh','o/r',root,'Game',b,{...file,digest:''},{get:get('')}),/checksum/);
    assert.deepEqual(await readdir(path.join(root,'Game')),[]);assert.deepEqual(await readdir(root),['Game']);
  }finally{await rm(root,{recursive:true,force:true});}
});
test('the folder must exist and be outside Git projects',async()=>{
  const root=await temp();try{
    assert.equal(await checkFolder(root),root);await mkdir(path.join(root,'game','.git'),{recursive:true});await mkdir(path.join(root,'game','builds'));
    await assert.rejects(checkFolder(path.join(root,'game','builds')),/Git project/);await assert.rejects(checkFolder('builds'),/full path/);await assert.rejects(checkFolder(path.join(root,'none')),/not found/);
    assert.equal(section('../a:b.'),'a b');assert.equal(section('...'),'Game');
  }finally{await rm(root,{recursive:true,force:true});}
});
