// Offline audition of the game's Web Audio graph. No output device is used.
import {readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {open} from './browser.mjs';
import {ARRIVAL,BOOT,ARMS} from '../src/data.js';
import assert from 'node:assert/strict';
const bank={};for(const f of readdirSync('assets/sounds'))if(/^(truck|stationDoor|stepSnow|snowBrush|stepHard|shot_|runnerWind)/.test(f))bank[f.split('.')[0]]='data:audio/ogg;base64,'+readFileSync('assets/sounds/'+f).toString('base64');
const module=readFileSync('src/audio.js','utf8').replace(/^import .*$/gm,'').replaceAll('export ','').replaceAll("ctx.state !== 'running'","ctx.state === 'closed'");
const b=await open(new URL('../dist/index.html',import.meta.url).href);
try{
 const res=await b.js(`(async()=>{
 const {SOUNDS,ARRIVAL,BOOT,ARMS}=${JSON.stringify({SOUNDS:bank,ARRIVAL,BOOT,ARMS})};
 ${module}
 ctx=new OfflineAudioContext(2,44100*17,44100);makeBuffers(ctx);setupBuses(ctx);loadSamples();await Promise.all(loading.values());
 if(!arrivalReady())throw Error('cold buffers');
 const events=[[0,'truckDrive'],[2.5,'truckBrake'],[2.85,'truckOff'],[3.5,'truckDoor'],[ARRIVAL.land,'stepHard'],[5.91,'shot'],[6.3,'reload'],[7.77,'dry']];
 for(const [start,gap,tail,sprint] of [[8,.55,.345,false],[10.4,.73,.52,false],[13.5,.34,.22,true]])
 for(let i=0;i<4;i++)events.push([start+i*gap,'stepSnow',{winter:1,pan:i%2?.06:-.06,tail,sprint}]);
 events.push([15.15,'stepHard',{winter:1}],[15.8,'warning'],[15.95,'attack']);
 const play=([t,n,q])=>{if(n==='warning')alarm(3);else if(n==='attack'){cue('stepSnow',{winter:1});cue('runnerWind')}else cue(n,q)};
 play(events.shift());
 for(const e of events)ctx.suspend(e[0]).then(()=>{play(e);ctx.resume()});
 const buf=await ctx.startRendering(),pcm=new Int16Array(buf.length*2);let peak=0;
 for(let j=0;j<2;j++){const a=buf.getChannelData(j);for(let i=0;i<a.length;i++){peak=Math.max(peak,Math.abs(a[i]));pcm[2*i+j]=Math.round(a[i]*32767)}}
 let data='',u=new Uint8Array(pcm.buffer);for(let k=0;k<u.length;k+=16384)data+=String.fromCharCode(...u.subarray(k,k+16384));
 return {peak,pcm:btoa(data)};
 })()`);
 const raw=Buffer.from(res.pcm,'base64'),h=Buffer.alloc(44);h.write('RIFF');h.writeUInt32LE(raw.length+36,4);h.write('WAVEfmt ',8);h.writeUInt32LE(16,16);h.writeUInt16LE(1,20);h.writeUInt16LE(2,22);h.writeUInt32LE(44100,24);h.writeUInt32LE(176400,28);h.writeUInt16LE(4,32);h.writeUInt16LE(16,34);h.write('data',36);h.writeUInt32LE(raw.length,40);
 writeFileSync('output/Audition-v038.wav',Buffer.concat([h,raw]));
 function rms(a,z,ch){let sum=0,n=0;for(let i=Math.round(a*44100);i<Math.round(z*44100);i++){sum+=(raw.readInt16LE(4*i+2*ch)/32768)**2;n++}return +Math.sqrt(sum/n).toFixed(6)}
 console.log('peak',res.peak);assert.ok(res.peak<1);
 for(const [a,z] of [[0,.5],[2.1,2.5],[2.6,3],[3.33,3.49],[3.5,4],[5.45,5.7],[6.3,6.45],[6.88,7],[7.34,7.41],[7.44,7.55],[7.77,7.83],[8,8.34],[8.38,8.53],[10.4,10.92],[13.5,13.72],[15.15,15.35],[15.8,15.95],[15.95,16.4]]){
 const l=rms(a,z,0),r=rms(a,z,1);console.log(a,z,l,r);assert.ok(a===3.33||a===8.38?l+r<.0001:l+r>.0001)}
 assert.deepEqual(b.errors,[]);
}finally{await b.close()}
