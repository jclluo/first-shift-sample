import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { music, tune, tuned } from '../src/music.js';

// A stand-in for Web Audio that records what is started and stopped.
function fakeContext() {
  const log = [], param = () => ({ value: 0, setValueAtTime() { return this; }, linearRampToValueAtTime() { return this; }, setTargetAtTime(v) { assert.ok(Number.isFinite(v)); return this; } });
  const node = o => ({ connect() {}, disconnect() {}, gain: param(), frequency: param(), Q: param(), pan: param(), playbackRate: param(), ...o });
  return { log, currentTime: 0, sampleRate: 48000, createGain: () => node(), createBiquadFilter: () => node(), createConvolver: () => node(), createStereoPanner: () => node(),
    createBuffer: (n, len, rate) => { const d = Array.from({ length: n }, () => new Float32Array(len)); return { getChannelData: i => d[i], data: d, rate }; },
    createBufferSource() { const q = node({ start(t) { assert.ok(t >= 0 && Number.isFinite(t)); q.t = t; log.push(q); }, stop(t) { assert.ok(q.t !== undefined, 'stopped before it was started'); assert.ok(t > q.t); } }); return q; } };
}
test('every instrument is computed, finite and within full scale', () => {
  tune(true); assert.equal(tuned(), true); const c = fakeContext(); music(c, {}, { mode: 'title', claims: 0, world: 1 }); assert.ok(c.log.length > 4);
  for (const q of c.log) for (const d of q.buffer.data) { let m = 0; for (const v of d) { assert.ok(Number.isFinite(v)); m = Math.max(m, Math.abs(v)); } assert.ok(m > 0.2 && m <= 1, 'peak ' + m); }
});
test('all scenes play for two minutes without a stray note, and a claim starts the thaw at once', () => {
  const c = fakeContext(); let claims = 0;
  for (const mode of ['title', 'ride', 'home', 'frozen', 'hold', 'down', 'end']) for (let i = 0; i < 1200; i++) { c.currentTime += 0.1; music(c, {}, { mode, claims, world: 1, heat: (i % 300) / 300, hold: (i % 400) / 400, left: 40 - (i % 400) / 10, spring: 0.5, air: i % 4 }); }
  assert.ok(c.log.length > 1000); music(c, {}, { mode: 'frozen', claims, world: 1 });
  const n = c.log.length; claims++; music(c, {}, { mode: 'home', claims, world: 1, spring: 0.5 }); assert.ok(c.log.length > n + 8); for (const q of c.log.slice(n)) assert.ok(q.t - c.currentTime < 2.2);
});
test('another game does not count as a claim, and a page that slept does not play the missed bars', () => {
  const c = fakeContext(); music(c, {}, { mode: 'home', claims: 0, world: 1 }); c.currentTime = 1; music(c, {}, { mode: 'home', claims: 0, world: 1 }); let n = c.log.length;
  c.currentTime = 1.1; music(c, {}, { mode: 'home', claims: 3, world: 2 }); assert.ok(c.log.length - n < 8); n = c.log.length; c.currentTime = 600; music(c, {}, { mode: 'home', claims: 3, world: 2 }); assert.ok(c.log.length - n < 40);
});
test('the score hears only machines the player can see', () => {
  const ui = readFileSync(new URL('../src/ui.js', import.meta.url), 'utf8'), f = ui.slice(ui.indexOf('function score('), ui.indexOf('// ---------- drawing')); assert.match(f, /s\.grade\(e\) > 0/); assert.equal(f.match(/s\.enemies/g).length, 1);
});

test('field music switches songs after a claim and rests between tracks', () => {
  const c = fakeContext();
  let claims = 0;
  function step(time, mode = 'home', claimed = mode === 'home') {
    const count = c.log.length;
    c.currentTime = time;
    music(c, {}, { mode, claimed, claims, world: 1 });
    return c.log.slice(count).map(q => q.buffer.data[0].length);
  }
  const pluck = Math.ceil(1.25 * 22050), warm = Math.ceil(3.94 * 22050);
  assert.ok(step(0).includes(pluck));
  step(8, 'frozen');
  claims++;
  assert.ok(step(9).length > 8);
  const start = 9 + 32 * 60 / 66 + 0.01;
  assert.ok(step(start).includes(warm));
  const end = start + 80 * 60 / 72 + 0.04;
  assert.deepEqual(step(end), []);
  assert.deepEqual(step(end + 11.99), []);
  assert.ok(step(end + 12).includes(pluck));
});
test('crossing frost leaves note timing intact through a takeover, song change and return', () => {
  function render(cross) {
    const c = fakeContext();
    for (let i = 0; i < 550; i++) {
      const frost = cross && (i >= 10 && i < 64 || i === 65 || i >= 100 && i < 447);
      c.currentTime = i / 10;
      music(c, {}, { mode: frost ? 'frozen' : 'home', claimed: !frost, claims: +(i >= 80), world: 1 });
    }
    // Compare both field songs, excluding the randomized orchestral instruments.
    return c.log.filter(q => q.buffer.rate === 22050).map(q => [q.t, q.buffer.data[0].length]);
  }
  const baseline = render(false);
  assert.ok(baseline.some(([t]) => t > 40));
  assert.deepEqual(render(true), baseline);
});
