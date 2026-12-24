import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

// sprites.js and sounds.js are virtual modules supplied by the HTML bundler.
const source = readFileSync(new URL('../src/handover.js', import.meta.url), 'utf8')
  .replace(/^import .*$/gm, '').replace(/^export /gm, '');
function screen({muted=false,canPlayType, play=()=>Promise.resolve()}={}) {
  const bus=[], timers=new Set(), document={
    hidden:false, addEventListener(k,f){this[k]=f},removeEventListener(k){delete this[k]}
  };
  let finishes=0, stop;
  const video={currentTime:0,canPlayType,play, pause(){this.paused=true},
    removeAttribute(k){delete this[k]},load(){this.reset=true},remove(){this.removed=true}};
  const start=runInNewContext(source+'\nstartTrailer',{
    document,sound:{muted},cinemaBus:normal=>bus.push(normal),
    setTimeout(fn,ms){assert.ok([45000,15000].includes(ms));const id={fn,ms};timers.add(id);return id},
    clearTimeout(id){timers.delete(id)}
  });
  stop=start(video,()=>{finishes++;stop()});
  return {video,bus,document,timers,stop,finishes:()=>finishes};
}
for(const event of ['onended','onerror']) test('trailer releases media and game audio on '+event,()=>{
  const {video,bus,timers,finishes}=screen({muted:true});
  assert.equal(video.src,'first-shift-pv.mp4');
  assert.ok(video.playsInline && video.muted);
  assert.deepEqual(bus,[false]);
  const stale=video[event];
  if (event==='onerror') video.error={code:4};
  stale();stale();
  if (event==='onerror'){
    assert.equal(finishes(),0);
    assert.equal(video.src,'first-shift-pv-h264.mp4');
    video.onerror();
  }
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
  assert.equal(first.ms,45000);assert.equal(next.ms,15000);
  next.fn();
  assert.equal(finishes(),0);
  assert.equal(video.src,'first-shift-pv-h264.mp4');
  Array.from(timers)[0].fn();
  assert.equal(finishes(),1);
});
test('unsupported AV1 requests H.264 immediately and a mid-film error retains position',()=>{
  const s=screen({canPlayType:()=>''});
  assert.equal(s.video.src,'first-shift-pv-h264.mp4');
  s.video.currentTime=54;s.video.ontimeupdate();
  s.video.error={code:3};s.video.onerror();
  assert.equal(s.video.src,'first-shift-pv.mp4');
  s.video.currentTime=0;s.video.duration=114.3;s.video.onloadedmetadata();
  assert.equal(s.video.currentTime,54);s.stop();
});
test('hidden pages have no deadline and resume when shown',()=>{
  let starts=0;
  const s=screen({play:()=>{starts++;return Promise.resolve()}});
  s.document.hidden=true;s.document.visibilitychange();
  assert.equal(s.timers.size,0);assert.ok(s.video.paused);
  s.document.hidden=false;s.document.visibilitychange();
  assert.equal(s.timers.size,1);assert.equal(starts,2);
  s.video.onpause();assert.equal(starts,3);
  s.stop();assert.ok(!s.document.visibilitychange);
});
test('two unavailable codecs return to the docket',async()=>{
  const s=screen({play:()=>Promise.reject(Error('blocked'))});
  await Promise.resolve();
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
