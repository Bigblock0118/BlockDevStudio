// Finds the commands that need no question: ones that only look, and deletes of things inside the agent's own copy.
// It reads a command the way both Bash and PowerShell do. Whatever the two could read differently is not harmless, so it still asks.
import {lstatSync,readdirSync,realpathSync} from 'node:fs';
import path from 'node:path';

// Splits a command into its steps and their words, or gives null when it does more than run plain steps.
export function stepsIn(command){
  const c=String(command||'').trim().replace(/\s+(?:2>&1|2>\s*(?:\/dev\/null|\$null))(?=[\s;|]|$)/g,'');if(!c||c.length>6000||/[‘’‚‛“”„\0]/.test(c))return null;
  const steps=[[]];let word=null,bare=true,quote='';const end=()=>{if(word!==null)steps.at(-1).push({text:word,bare});word=null;bare=true;};
  for(let i=0;i<c.length;i++){
    const ch=c[i];
    if(quote){if(ch===quote)quote='';else if(ch==='\n'||ch==='\r'||quote==='"'&&/[$`]/.test(ch))return null;else{if(ch==='\\'&&/["']/.test(c[i+1]||''))return null;word+=ch;}continue;}
    if(ch==='"'||ch==="'"){if(word===null){word='';bare=false;}quote=ch;continue;}
    if(/[$`<>(){}]/.test(ch)||ch==='#'&&word===null||ch==='\\'&&/["'\s]/.test(c[i+1]||' '))return null;
    if(ch==='&'){if(c[i+1]!=='&')return null;i++;end();steps.push([]);continue;}
    if(ch==='|'){if(c[i+1]==='|')i++;end();steps.push([]);continue;}
    if(ch===';'||ch==='\n'||ch==='\r'){end();steps.push([]);continue;}
    if(/\s/.test(ch)){end();continue;}
    word=(word??'')+ch;
  }
  if(quote)return null;end();const list=steps.filter(s=>s.length);return list.length?list:null;
}
const under=(file,dir)=>{const r=path.relative(dir,file);return r!==''&&!/^\.\.(?:[\\/]|$)/.test(r)&&!path.isAbsolute(r);};
// Git Bash writes C:\x as /c/x.
const local=p=>path.sep==='\\'?p.replace(/^\/([a-z])(?=\/|$)/i,'$1:'):p;
const reaches=(word,at,cwd)=>[word,word.replace(/^[^=]*=/,''),word.replace(/^-\w/,'')].some(w=>{
  if(w==='/dev/null')return false;if(/^~|(?:^|[\\/:])\.\.(?:[\\/]|$)/.test(w)||/^(?:env|variable|function|alias|cert|wsman|registry|hk\w+|[\w.\\]+::?FileSystem|\w+:):/i.test(w))return true;
  if(!/^(?:[a-z]:|[\\/])/i.test(w))return false;if(path.sep==='/'&&/^[a-z]:|^\\/i.test(w))return true;const full=path.resolve(at,local(w));return full!==cwd&&!under(full,cwd);
});

const GIT=new Set(['status','diff','log','show','rev-parse','rev-list','merge-base','ls-files','ls-tree','blame','grep','describe','shortlog','cat-file']);
// Git takes shortened options too, so "--outp" is "--output". These write a file or start a program.
export const GIT_ACTS=/^(?:--o(?!neline$|thers$|nly-matching$|bjects)|--ext|--textc|--filters|-O)/;
const LISTS=/^(?:-l|--list|-a|-r|-v|-vv|-n\d*|--(?:sort|format|contains|no-contains|merged|no-merged|points-at)(?:=.*)?|--all|--remotes|--show-current)$/;
function gitLooks(args){
  let a=args.map(w=>w.text);if(a[0]==='--no-pager')a=a.slice(1);const [what,...rest]=a;
  if(what==='tag'||what==='branch'){const names=rest.filter(w=>!w.startsWith('-')),flags=rest.filter(w=>w.startsWith('-'));return flags.every(f=>LISTS.test(f))&&(!names.length||flags.some(f=>/^(?:-l|--list|--(?:no-)?contains|--(?:no-)?merged|--points-at)/.test(f)));}
  return GIT.has(what)&&!rest.some(w=>GIT_ACTS.test(w));
}
const LOOKS=/^(?:echo|write-output|write-host|head|tail|wc|cut|tr|cat|type|ls|dir|pwd|grep|egrep|fgrep|findstr|true|get-content|gc|get-childitem|gci|get-item|gi|get-location|test-path|select-string|sls|select-object|select|measure-object|measure|out-string)$/i;
function looks([first,...args],outside){
  const name=first.text.toLowerCase().replace(/\.exe$/,'');
  if(name==='git')return outside&&gitLooks(args);
  if(LOOKS.test(name))return true;
  if(name==='rg')return !args.some(w=>/^--(?:pre|hostname-bin)/.test(w.text));
  if(name==='sort')return !args.some(w=>/^(?:-[a-z]*o|--o|--c|-T|--t)/i.test(w.text));
  if(name==='uniq')return args.every(w=>/^-[a-z]+$/i.test(w.text)); // A second name is a file it writes.
  if(name==='sed')return args.length>=2&&args[0].text==='-n'&&/^\d+(?:,\d+)?p$/.test(args[1].text)&&args.slice(2).every(w=>!w.text.startsWith('-'));
  return false;
}

// True when what is there is a plain file or folder without links in it. A link could lead a delete out of the copy.
function noLinks(file){
  let left=20000;const go=f=>{if(--left<0)return false;const s=lstatSync(f);return !s.isSymbolicLink()&&(!s.isDirectory()||readdirSync(f).every(n=>go(path.join(f,n))));};
  try{return go(file);}catch{return false;}
}
function deletes([first,...args],at,cwd){
  if(!/^(?:rm|remove-item|ri|rmdir|rd|del|erase)$/i.test(first.text))return false;
  const names=[];for(let i=0;i<args.length;i++){const w=args[i].text;if(/^-(?:erroraction|ea)$/i.test(w)){i++;continue;}if(/^(?:-(?:r|f|rf|fr|v|fo|recurse|force|verbose|literalpath|path)|--recursive|--force|--)$/i.test(w))continue;if(w.startsWith('-'))return false;names.push(...w.split(','));}
  return names.length>0&&names.every(n=>{
    if(!n.trim()||n!==n.trim()||/[*?[\]~%]/.test(n)||/:/.test(n.replace(/^[a-z]:(?=[\\/])/i,''))||path.sep==='/'&&/\\/.test(n))return false;
    const full=path.resolve(at,local(n)),inside=path.relative(cwd,full).split(/[\\/]/);if(!under(full,cwd)||inside.some(p=>/^\.git/i.test(p)||/^[. ]+$|[. ]$/.test(p)))return false;
    try{return under(realpathSync(full),realpathSync(cwd))&&path.relative(realpathSync(cwd),realpathSync(path.dirname(full)))===path.relative(cwd,path.dirname(full))&&noLinks(full);}catch{return false;}
  });
}
// "at" is the folder the command starts in, when that is not the copy itself.
export function harmless(command,cwd,at=cwd){
  const steps=stepsIn(command);if(!steps||path.resolve(at)!==path.resolve(cwd)&&!under(path.resolve(at),path.resolve(cwd)))return false;
  // Git reads settings from the folder it starts in, and those can name programs. Only the copy's own are the app's.
  const home=path.resolve(at)===path.resolve(cwd);
  return steps.every(s=>s[0].bare&&(looks(s,home)&&!s.some(w=>w.bare&&/^[*?[]/.test(w.text)||reaches(w.text,at,cwd))||deletes(s,at,cwd)));
}
