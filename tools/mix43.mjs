// Run once from the project root with the original sounds and the two documented sources.
import {execFileSync} from 'node:child_process';
import {readdirSync} from 'node:fs';
import assert from 'node:assert/strict';
const rate = 44100;
function decode(file) {
  const buf = execFileSync('ffmpeg',['-v','error','-i',file,'-ar','44100','-ac','1','-f','f32le','pipe:1'],{maxBuffer:4e6});
  return new Float32Array(buf.buffer,buf.byteOffset,buf.byteLength/4);
}
const metal = decode('work/babliy/metal-hit-1.mp3'), rail = decode('work/babliy/subway-1.mp3');
const dir = 'assets/sounds/', base = '../first-shift-v042/assets/sounds/';
const pattern = /^(runner|spitter|brute|boss)(Move|Idle|Wind|Strike|Rouse)_([1-4])\.ogg$/;
const frames = path => {
  const info = JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',path])).streams[0];
  assert.equal(info.channels,1);
  assert.equal(+info.sample_rate,rate);
  return info.duration_ts;
};
const peak = a => a.reduce((s,v)=>Math.max(s,Math.abs(v)),0);
const energy = a => Math.sqrt(a.reduce((s,v)=>s+v*v,0)/a.length);
let count = 0;
for(const name of readdirSync(base).filter(n=>pattern.test(n))) {
  const [,k,event,take] = name.match(pattern);
  const n = event === 'Wind' ? 66150 : frames(base+name), src = new Float32Array(n), len = n/rate;
  src.set(decode(base+name).subarray(0,n));
  const layer = new Float32Array(n);
  const pitch = {runner:1.55,spitter:1.18,brute:.71,boss:.51}[k]*(1+(+take-2.5)*.036);
  // Filter the high whine out of heavy movement. Gate individual transient pairs.
  function add(a,time,offset,duration,speed,gain,lo,hi,rise=false) {
    let low=0, high=0;
    const alpha = hz=>1-Math.exp(-2*Math.PI*hz/rate);
    const l=alpha(lo),h=alpha(hi);
    for(let j=0,i=Math.round(time*rate);i<n && j<duration*rate;j++,i++) {
      const t=j/rate, p=offset*rate+j*speed*(rise?.75+.22*t/duration:1), b=Math.floor(p);
      if(b<0 || b+1>=a.length) break;
      const v=a[b]+(a[b+1]-a[b])*(p-b);
      low+=l*(v-low); high+=h*(v-high);
      const env=Math.min(1,t/.004,(duration-t)/.045,(n-i)/(.025*rate));
      layer[i]+=(high-low)*gain*env*(rise?t/duration:Math.exp(-2*t/duration));
    }
  }
  const clang=(t,d,g)=>add(metal,t,(take-1)*.073,d,pitch,g,k==='runner'?750:110,k==='boss'?1350:k==='brute'?2400:4600);
  const hum=(t,d,g,rise=false)=>add(rail,t,.23,d,Math.min(1.4/d,pitch),g,65,k==='spitter'?3400:1100,rise);
  if(event==='Move'){
    if(k==='runner'){clang(.01,.083,1); clang(.11,.065,.48);}
    if(k==='spitter'){hum(0,len,.9,true);clang(.12,.1,.26);}
    if(k==='brute'){hum(0,len,2); for(const t of [.01,.15,.31]) clang(t,.16,1-t);}
    if(k==='boss'){hum(0,len,3);clang(.04,.4,1);clang(.38,.24,.5);}
  } else if(event==='Idle') hum(0,len,1);
  else if(event==='Wind') hum(.03,len-.03,1,true);
  else {clang(.008,len*.64,1);hum(.03,len-.03,event==='Rouse'?4:1.7,event==='Rouse');}
  const weight = {Move:.39,Idle:.21,Wind:.20,Strike:.36,Rouse:.47}[event];
  const mix = Math.min(weight*energy(src)/energy(layer),.55*peak(src)/peak(layer));
  assert.ok(mix>0 && Number.isFinite(mix));
  const data=src.map((v,i)=>v+mix*layer[i]), scale=.83/peak(data);
  execFileSync('ffmpeg',['-v','error','-y','-f','f32le','-ar','44100','-ac','1','-i','pipe:0','-c:a','libvorbis','-q:a','5',dir+name],{input:Buffer.from(data.map(v=>v*scale).buffer)});
  const check=decode(dir+name);
  assert.equal(frames(dir+name),n,name);
  assert.ok(Math.abs(check.length-n)<=128,name);
  if(event==='Wind') assert.equal(n,66150);
  assert.ok(peak(check)<1 && peak(check)>.45,name);
  console.log(name,check.length,peak(check).toFixed(3));
  count++;
}
assert.equal(count,32);
