// Draws Markdown from plain elements, so nothing in a note or a reply can run.
const Markdown=(()=>{
const el=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
function inline(box,text,near){
  const re=/(`+)([^`]+?)\1|!\[\[([^\]|]+)(?:\|[^\]]*)?\]\]|\[\[([^\]|]+)(?:\|([^\]]*))?\]\]|!\[([^\]]*)\]\(<?([^)>]+?)>?(?:\s+"[^"]*")?\)|\[([^\]]+)\]\(<?([^)>]+?)>?(?:\s+"[^"]*")?\)|\*\*(.+?)\*\*|__(.+?)__|~~(.+?)~~|\*([^*\s][^*]*)\*|(?<![\w])_([^_]+)_(?![\w])/g;
  let last=0,m;const put=(tag,t)=>{const x=el(tag);inline(x,t,near);box.append(x);};
  while((m=re.exec(text))){
    box.append(text.slice(last,m.index));last=re.lastIndex;
    if(m[2]!==undefined)box.append(el('code','',m[2]));
    else if(m[3]!==undefined||m[7]!==undefined)near.embed(box,m[3]??m[7],m[6]||'');
    else if(m[4]!==undefined)near.link(box,m[4],m[5]||m[4]);
    else if(m[9]!==undefined)near.link(box,m[9],m[8]);
    else if(m[10]??m[11])put('strong',m[10]??m[11]);else if(m[12])put('s',m[12]);else put('em',m[13]??m[14]);
  }
  box.append(text.slice(last));
}
return function markdown(source,near){
  const out=el('div','md'),lines=source.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/,'').split(/\r?\n/);let i=0;
  const isBlock=l=>/^\s*(#{1,6}\s|```|>|[-*+]\s|\d+[.)]\s|\|)|^\s*([-*_])(\s*\2){2,}\s*$/.test(l);
  while(i<lines.length){
    const l=lines[i];let m;
    if(!l.trim()){i++;continue;}
    if(/^\s*```/.test(l)){const code=[];i++;while(i<lines.length&&!/^\s*```/.test(lines[i]))code.push(lines[i++]);i++;const p=el('pre');p.append(el('code','',code.join('\n')));out.append(p);continue;}
    if((m=l.match(/^\s*(#{1,6})\s+(.*)$/))){const h=el('h'+Math.min(4,m[1].length));inline(h,m[2],near);out.append(h);i++;continue;}
    if(/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)){out.append(el('hr'));i++;continue;}
    if(/^\s*>/.test(l)){const q=[];while(i<lines.length&&/^\s*>/.test(lines[i]))q.push(lines[i++].replace(/^\s*>\s?/,'').replace(/^\[!(\w+)\][+-]?\s*/,(_,k)=>'**'+k[0].toUpperCase()+k.slice(1)+'** '));const b=el('blockquote');b.append(...markdown(q.join('\n'),near).childNodes);out.append(b);continue;}
    if(/^\s*\|/.test(l)&&/^\s*\|?[\s:|-]+$/.test(lines[i+1]||'')&&(lines[i+1]||'').includes('-')){const t=el('table'),cells=x=>x.trim().replace(/^\||\|$/g,'').split('|');let head=true;while(i<lines.length&&/^\s*\|/.test(lines[i])){if(/^\s*\|?[\s:|-]+$/.test(lines[i])){i++;continue;}const r=el('tr');for(const c of cells(lines[i])){const d=el(head?'th':'td');inline(d,c.trim(),near);r.append(d);}head=false;t.append(r);i++;}out.append(t);continue;}
    if((m=l.match(/^(\s*)([-*+]|\d+[.)])\s+/))){
      const stack=[];while(i<lines.length&&(m=lines[i].match(/^(\s*)([-*+]|\d+[.)])\s+(?:\[([ xX])\]\s+)?(.*)$/))){
        const deep=m[1].replaceAll('\t','    ').length;while(stack.length&&stack.at(-1).deep>deep)stack.pop();
        if(!stack.length||stack.at(-1).deep<deep){const box=el(/\d/.test(m[2])?'ol':'ul');(stack.at(-1)?.box.lastElementChild||out).append(box);stack.push({deep,box});}
        const li=el('li');if(m[3]!==undefined)li.append(m[3]===' '?'☐ ':'☑ ');inline(li,m[4],near);stack.at(-1).box.append(li);i++;}
      continue;}
    const p=el('p');let first=true;while(i<lines.length&&lines[i].trim()&&(first||!isBlock(lines[i]))){if(!first)p.append(el('br'));inline(p,lines[i].trim(),near);first=false;i++;}out.append(p);
  }
  return out;
};
})();
