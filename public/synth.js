// A small sound effect maker. It works out every sample itself, so it is free, needs no account, and the result is yours.
export const RATE=44100;
export const WAVES={square:'Buzzy',saw:'Sharp',triangle:'Soft',sine:'Smooth',noise:'Noise'};
// name, lowest, highest. Every part of a sound is a number in this list.
export const KNOBS={pitch:['Pitch',40,2400],slide:['Pitch slides',-6,6],length:['Length',.03,2],start:['Fades in',0,.5],punch:['Punch',0,1],noise:['Noise',0,1],dull:['Muffled',0,1],wobble:['Wobble',0,1],jump:['Pitch jump',-1,1]};
const flat={wave:'square',pitch:440,slide:0,length:.3,start:0,punch:0,noise:0,dull:0,wobble:0,jump:0};
export const PRESETS={
  pickup:{name:'Pick up',wave:'square',pitch:880,length:.28,jump:.5,punch:.3},jump:{name:'Jump',wave:'square',pitch:280,slide:2.6,length:.26,dull:.2},
  hit:{name:'Hit',wave:'saw',pitch:240,slide:-4,length:.18,noise:.65,punch:.8,dull:.25},laser:{name:'Zap',wave:'saw',pitch:1500,slide:-5,length:.25,dull:.1},
  boom:{name:'Explosion',wave:'noise',pitch:120,slide:-1.5,length:1.1,noise:1,punch:.9,dull:.72},power:{name:'Power up',wave:'triangle',pitch:330,slide:1.4,length:.7,wobble:.5},
  click:{name:'Button',wave:'sine',pitch:1100,length:.05,punch:.4},step:{name:'Footstep',wave:'noise',pitch:90,length:.09,noise:.9,dull:.8,punch:.5},
  sweep:{name:'Broom sweep',wave:'noise',pitch:300,length:.42,start:.14,noise:1,dull:.45},wrong:{name:'Wrong',wave:'saw',pitch:170,length:.4,dull:.35,jump:-.3}};
export const soundOf=p=>({...flat,...Object.fromEntries(Object.entries(p).filter(([k])=>k in flat))});
// The same sound every time for the same numbers.
function dice(seed){let a=seed>>>0;return()=>{a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
const hold=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
export function vary(sound,roll=Math.random){const out={...sound};for(const [k,[,lo,hi]] of Object.entries(KNOBS)){if(!sound[k]&&!['slide','dull'].includes(k))continue;out[k]=k==='pitch'?hold(sound[k]*2**((roll()-.5)*1.1),lo,hi):hold(sound[k]+(roll()-.5)*(hi-lo)*(k==='length'?.08:.16),lo,hi);}return out;}
export function render(input){
  const s=soundOf(input);for(const [k,[,lo,hi]] of Object.entries(KNOBS))s[k]=hold(Number(s[k])||0,lo,hi);if(!WAVES[s.wave])s.wave='square';
  const n=Math.max(1,Math.round((s.start+s.length)*RATE)),out=new Float32Array(n),roll=dice(7),smooth=(1-s.dull)**2*.96+.04;let phase=0,low=0,grain=0,held=0,peak=0;
  for(let i=0;i<n;i++){
    const t=i/RATE,past=Math.max(0,t-s.start),u=past/s.length;let f=s.pitch*2**(s.slide*t);if(s.jump&&u>.3)f*=2**s.jump;if(s.wobble)f*=1+s.wobble*.12*Math.sin(2*Math.PI*9*t);f=hold(f,20,RATE/3);
    phase=(phase+f/RATE)%1;if(--held<=0){grain=roll()*2-1;held=s.wave==='noise'?Math.max(1,Math.round(1200/f)):1;}
    const tone={square:phase<.5?1:-1,saw:phase*2-1,triangle:4*Math.abs(phase-.5)-1,sine:Math.sin(2*Math.PI*phase),noise:grain}[s.wave],raw=tone*(1-s.noise)+grain*s.noise;
    low+=smooth*(raw-low);const env=t<s.start?t/s.start:(1-u)**(1+s.punch*2),v=low*Math.max(0,env)*Math.min(1,(n-i)/90,s.start?1:i/40);out[i]=v;peak=Math.max(peak,Math.abs(v));
  }
  if(peak)for(let i=0;i<n;i++)out[i]*=.84/peak;return out;
}
// Plain 16-bit mono WAV, which every engine opens.
export function wav(samples){
  const b=new DataView(new ArrayBuffer(44+samples.length*2)),word=(at,s)=>{for(let i=0;i<s.length;i++)b.setUint8(at+i,s.charCodeAt(i));};
  word(0,'RIFF');b.setUint32(4,36+samples.length*2,true);word(8,'WAVEfmt ');b.setUint32(16,16,true);b.setUint16(20,1,true);b.setUint16(22,1,true);b.setUint32(24,RATE,true);b.setUint32(28,RATE*2,true);b.setUint16(32,2,true);b.setUint16(34,16,true);word(36,'data');b.setUint32(40,samples.length*2,true);
  samples.forEach((v,i)=>b.setInt16(44+i*2,Math.round(hold(v,-1,1)*32767),true));return new Uint8Array(b.buffer);
}
