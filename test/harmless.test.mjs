import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,realpath,rm,symlink,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {harmless} from '../harmless.mjs';
import {weigh} from '../abilities.mjs';

const cwd=path.resolve('/work/copy');
test('chains that only look need no question',()=>{
  for(const c of ['git tag --sort=-creatordate | head -5; echo ---; git log --oneline -5 | grep "0\\.9" | cut -d" " -f1','git status && git diff --stat','git log --format="%h %s" | wc -l','git branch --show-current','git tag -l "v0.*"','Get-Content -LiteralPath a.gd | Select-Object -First 20','rg -n "a|b" src','sed -n "1,20p" a.js; ls -la','git diff HEAD~1 2>&1 | head -3','cat "'+path.join(cwd,'a b.txt')+'"','git log main..HEAD\ngit show HEAD:src/a.js | sort | uniq -c','sort -rn a.txt'])assert.equal(harmless(c,cwd),true,c);
});
test('everything a chain could hide still asks',()=>{
  for(const c of ['','git log; git push','git tag v1','git tag -d v1','git branch x','git branch -D x','git diff --output=x','git diff --outp=x','git log | head "--output=x"; git log "--"output=x','git grep -Ocalc x','git grep --open=calc x','git diff --ext-diff','git -C .. log','git -c core.pager=x log','git log | sh','git log | tee x','echo a > b','echo $(rm x)','echo `x`','echo "$(x)"','echo "a`$(x)"','echo $HOME','cat ~/.ssh/id_rsa','cat ../x','cat /etc/passwd','cat a/../../x','head --lines=1 /etc/passwd','grep -f/etc/passwd x','ls & x','"git" log','rg --pre=x a','rg --pre x a','sort -o a b','sort -no a b','sort --compress-program=x a','uniq a b','sed -n "1p;w x" a','sed -i s/a/b/ x','sed -n 1p -e "w x"','node x.js','npm test','cat env:PATH','gci env:','cat Registry::HKLM\\x','echo "a\\"; rm x; "','echo ’; rm x; ’',"echo a # '\nrm x #'","echo 'a\nb'",'echo "open','rg a *','cat {a,b}','ls | % { rm $_ }','find . -delete'])assert.equal(harmless(c,cwd),false,c);
  // Git's settings could come from another repository in a folder further down.
  assert.equal(harmless('git status',cwd,path.join(cwd,'sub')),false);assert.equal(harmless('ls',cwd,path.join(cwd,'sub')),true);assert.equal(harmless('ls',cwd,path.resolve('/work')),false);
});
test('a delete needs no question only for things inside the copy',async()=>{
  const tmp=await realpath(await mkdtemp(path.join(os.tmpdir(),'forge-harmless-'))),copy=path.join(tmp,'copy'),out=path.join(tmp,'out');
  try{
    await mkdir(path.join(copy,'cache','deep'),{recursive:true});await mkdir(path.join(copy,'.git'));await mkdir(path.join(copy,'linked'));await mkdir(out);for(const f of [path.join(copy,'cache','deep','a'),path.join(copy,'a.txt'),path.join(copy,'.gitignore'),path.join(out,'keep')])await writeFile(f,'x');
    await symlink(out,path.join(copy,'way'),'junction');await symlink(out,path.join(copy,'linked','way'),'junction');
    for(const c of ['Remove-Item -LiteralPath ./cache -Recurse -Force','rm -rf cache a.txt','rm -rf cache; git status --short','Remove-Item cache,a.txt -Recurse -ErrorAction SilentlyContinue','rm -rf "'+path.join(copy,'cache')+'"'])assert.equal(harmless(c,copy),true,c);
    assert.equal(harmless('rm a',copy,path.join(copy,'cache','deep')),true);
    for(const c of ['rm -rf .','rm -rf ./','rm -rf "'+copy+'"','rm -rf ../out','rm -rf "'+out+'"','rm -rf *','rm -rf ca*','rm -rf .git','rm -rf .GIT/x','rm .gitignore','rm -rf way','rm -rf way/keep','rm -rf linked','rm -rf nothing','rm -rf','rm -rf ""','rm -rf cache && npm test','Remove-Item cache -Recurse -Include x','cd cache; rm -rf deep','rm -rf cache ../out','Remove-Item cache,../out','rm -rf ~','rm -rf cache/../../out','rmdir /s /q cache'])assert.equal(harmless(c,copy),false,c);
    const go=(command,commands='auto')=>weigh('Bash',{command},{able:{commands},cwd:copy,edit:true});assert.ok(go('rm -rf cache').yes);assert.equal(go('rm -rf ../out').always,true);assert.equal(go('rm -rf cache','ask').what,'run a command','"ask me" still asks about every command');
  }finally{await rm(tmp,{recursive:true,force:true});}
});
