// QR Model 2, version 8-L, byte mode. Fixed size for the ASCII pairing URI.
function multiply(a,b){
  let out=0;
  while(b){
    if(b&1)out^=a;
    b>>=1;a=(a<<1)^((a&128)?0x11d:0);
  }
  return out;
}
function parity(data){
  // Two 97-byte blocks, each with 24 Reed-Solomon check bytes.
  let generator=[1],root=1;
  for(let i=0;i<24;i++){
    generator=[...generator,0].map((x,j)=>x^multiply(generator[j-1]||0,root));
    root=multiply(root,2);
  }
  const work=data.concat(Array(24).fill(0));
  for(let i=0;i<data.length;i++){
    const factor=work[i];
    generator.forEach((v,j)=>work[i+j]^=multiply(v,factor));
  }
  return work.slice(data.length);
}
export function pairingQR(uri){
  if(uri.length>192||/[^ -~]/.test(uri))throw Error('Invalid pairing link');
  const bytes=[0x40|(uri.length>>4),uri.length<<4&255];
  for(const c of uri){
    const n=c.charCodeAt(0);
    bytes[bytes.length-1]|=n>>4;
    bytes.push(n<<4&255);
  }
  for(let i=0;bytes.length<194;i++)bytes.push(i%2?17:236);
  const a=bytes.slice(0,97),b=bytes.slice(97);
  a.push(...parity(a));b.push(...parity(b));
  const stream=a.flatMap((v,i)=>[v,b[i]]);
  const grid=Array.from({length:49},()=>Array(49).fill(null));
  function square(x,y,r){
    for(let dy=-r;dy<=r;dy++)for(let dx=-r;dx<=r;dx++){
      const d=Math.max(Math.abs(dx),Math.abs(dy));
      if(grid[y+dy]?.[x+dx]!==undefined)grid[y+dy][x+dx]=+(r===4?d!==2&&d!==4:d!==1);
    }
  }
  for(let i=0;i<49;i++)grid[6][i]=grid[i][6]=1-i%2;
  square(3,3,4);square(45,3,4);square(3,45,4);
  for(const x of [6,24,42])for(const y of [6,24,42])
    if(x===24||y===24||x===42&&y===42)square(x,y,2);
  // BCH encoded version 8 and format L, mask 0.
  for(let i=0;i<18;i++){
    const x=38+i%3,y=Math.floor(i/3);
    grid[y][x]=grid[x][y]=(0x085bc>>i)&1;
  }
  for(let i=0;i<15;i++){
    const bit=(0x77c4>>i)&1;
    if(i<8)grid[i<6?i:i+1][8]=grid[8][48-i]=bit;
    else grid[8][i===8?7:14-i]=grid[34+i][8]=bit;
  }
  grid[41][8]=1;
  let index=0,up=true;
  for(let right=48;right>0;right-=2){
    if(right===6)right--;
    for(let row=0;row<49;row++){
      const y=up?48-row:row;
      for(const x of [right,right-1])if(grid[y][x]===null){
        grid[y][x]=((stream[index>>3]>>(7-index%8))&1)^((x+y+1)&1);
        index++;
      }
    }
    up=!up;
  }
  if(index!==stream.length*8)throw Error('QR size mismatch');
  return grid;
}
