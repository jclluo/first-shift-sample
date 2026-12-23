// Renders the score offline into WAV files and prints its meters. No output device is used.
// Usage: node tools/score40.mjs [folder] [scene,scene]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { open } from './browser.mjs';
const out = process.argv[2] || 'output/score', RATE = 44100, src = ['tracks', 'music'].map(name => readFileSync('src/' + name + '.js', 'utf8')
  .replace(/^import .*$/gm, '').replaceAll('export ', '')).join('\n');
mkdirSync(out, { recursive: true });
// Each scene: length in seconds and the state over time.
const SCENES = {
  title: [64, `({ mode: 'title', claims: 0 })`],
  home: [122, `({ mode: 'home', claims: 1, spring: t > 60 ? 0.67 : 0.33 })`],
  frozen: [92, `({ mode: 'frozen', claims: 0, heat: t > 38 && t < 62 ? (t > 48 ? 1 : 0.5) : 0, air: t > 80 ? 2 : 0 })`],
  claim: [84, `({ mode: t < 6 ? 'frozen' : t < 46 ? 'hold' : 'home', hold: Math.max(0, Math.min(1, (t - 6) / 40)), left: 46 - t, heat: t > 6 && t < 46 ? 0.8 : 0, claims: t < 46 ? 0 : 1, spring: 0.33 })`],
};
const only = (process.argv[3] || Object.keys(SCENES).join()).split(',');
await Promise.all(only.map(async name => {
  const [len, state] = SCENES[name], b = await open('about:blank');
  try {
    const res = await b.js(`(async()=>{${src};tune(true);const ctx=new OfflineAudioContext(2,${RATE * len},${RATE}),out=ctx.createGain();out.gain.value=0.7;out.connect(ctx.destination);const state=t=>${state};
      music(ctx,out,state(0));for(let t=0.1;t<${len}-0.1;t+=0.1)ctx.suspend(t).then(()=>{music(ctx,out,state(t));ctx.resume()});
      const buf=await ctx.startRendering(),pcm=new Int16Array(buf.length*2);let peak=0;for(let j=0;j<2;j++){const a=buf.getChannelData(j);for(let i=0;i<a.length;i++){peak=Math.max(peak,Math.abs(a[i]));pcm[2*i+j]=Math.max(-32768,Math.min(32767,Math.round(a[i]*32767)))}}
      let s='';const u=new Uint8Array(pcm.buffer);for(let k=0;k<u.length;k+=16384)s+=String.fromCharCode(...u.subarray(k,k+16384));return{peak,pcm:btoa(s)}})()`);
    const raw = Buffer.from(res.pcm, 'base64'), h = Buffer.alloc(44); h.write('RIFF'); h.writeUInt32LE(raw.length + 36, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22); h.writeUInt32LE(RATE, 24); h.writeUInt32LE(RATE * 4, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(raw.length, 40);
    writeFileSync(`${out}/${name}.wav`, Buffer.concat([h, raw]));
    const db = []; for (let s = 0; s < len; s += 4) { let e = 0, n = 0; for (let i = s * RATE; i < Math.min(len, s + 4) * RATE; i++) { e += (raw.readInt16LE(4 * i) / 32768) ** 2 + (raw.readInt16LE(4 * i + 2) / 32768) ** 2; n += 2; } db.push(Math.round(10 * Math.log10(e / n + 1e-12))); }
    console.log(name.padEnd(7), 'peak', res.peak.toFixed(3), 'level per 4 s in dB:', db.join(' '), b.errors.length ? b.errors : '');
  } finally { await b.close(); }
}));
