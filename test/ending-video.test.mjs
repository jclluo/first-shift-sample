import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

// sprites.js and sounds.js are virtual modules supplied by the HTML bundler.
const source = readFileSync(new URL('../src/handover.js', import.meta.url), 'utf8')
  .replace(/^import .*$/gm, '').replace(/^export /gm, '');
function screen({muted=false, play=()=>Promise.resolve()}={}) {
  const bus=[], timers=new Set();
  let finishes=0, stop;
  const video={currentTime:0,play, pause(){this.paused=true},
    removeAttribute(k){delete this[k]},load(){this.reset=true},remove(){this.removed=true}};
  const start=runInNewContext(source+'\nstartTrailer',{
    sound:{muted},cinemaBus:normal=>bus.push(normal),
    setTimeout(fn,ms){assert.equal(ms,10000);const id={fn};timers.add(id);return id},
    clearTimeout(id){timers.delete(id)}
  });
  stop=start(video,()=>{finishes++;stop()});
  return {video,bus,timers,stop,finishes:()=>finishes};
}
for(const event of ['onended','onerror']) test('trailer releases media and game audio on '+event,()=>{
  const {video,bus,timers,finishes}=screen({muted:true});
  assert.equal(video.src,'first-shift-pv.mp4');
  assert.ok(video.playsInline && video.muted);
  assert.deepEqual(bus,[false]);
  const stale=video[event];
  stale();stale();
  assert.equal(finishes(),1);
  assert.deepEqual(bus,[false,true]);
  assert.ok(video.paused && video.removed && video.reset && !video.src);
  assert.equal(timers.size,0);
});
test('only a moving playhead resets the load and stall timeout',()=>{
  const {video,timers,finishes}=screen();
  const [first]=timers;
  video.currentTime=2; video.ontimeupdate();
  assert.equal(timers.size,1);
  assert.ok(!timers.has(first));
  const [next]=timers;
  video.ontimeupdate();
  assert.ok(timers.has(next));
  next.fn();
  assert.equal(finishes(),1);
});
test('blocked autoplay returns to the docket',async()=>{
  const s=screen({play:()=>Promise.reject(Error('blocked'))});
  await Promise.resolve();
  assert.equal(s.finishes(),1);
});
test('skip cancels pending play and cannot close another screening',async()=>{
  const {promise,reject}=Promise.withResolvers();
  const s=screen({play:()=>promise});
  assert.equal(s.video.muted,false);
  s.stop();
  reject(Error('aborted'));
  await Promise.resolve();
  assert.equal(s.finishes(),0);
  assert.equal(s.timers.size,0);
  assert.deepEqual(s.bus,[false,true]);
});
test('cover and text link point to the trailer used by this build',()=>{
  const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
  const asset='video/first-shift-pv.mp4';
  assert.ok(read('build.mjs').includes("'"+asset+"'"));
  assert.equal(read('README.md').split('](assets/'+asset+')').length,3);
});
