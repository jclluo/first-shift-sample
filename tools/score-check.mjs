// Render the game score through real Web Audio without sending audio to the speakers.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { open } from './browser.mjs';

async function measureScore() {
  const rate = 32000, seconds = 52;
  const ctx = new OfflineAudioContext(2, seconds * rate, rate);
  tune(true);
  function update(t) {
    const mode = t >= 49 || t >= 13 && t < 15 || t >= 4 && t < 6 ? 'frozen'
      : t >= 6 && t < 7 ? 'hold' : 'home';
    const claimed = mode === 'home' && !(t >= 7 && t < 8);
    music(ctx, ctx.destination, {
      mode, claimed, world: 1, claims: t >= 15 ? 1 : 0,
      heat: t < 8 ? 1 : 0, air: t >= 13 && t < 15 ? 3 : 0
    });
  }
  update(0);
  for (let i = 1; i < seconds * 10; i++) {
    ctx.suspend(i / 10).then(() => { update(i / 10); return ctx.resume(); });
  }
  const audio = await ctx.startRendering();
  const peak = (start, end) => {
    let m = 0;
    for (let i = 0; i < audio.numberOfChannels; i++) {
      const data = audio.getChannelData(i);
      for (let j = Math.floor(start * rate); j < end * rate; j++) m = Math.max(m, Math.abs(data[j]));
    }
    return m;
  };
  return {
    wiring: peak(1, 4), frost: peak(4.5, 6), beacon: peak(6, 7), shelter: peak(7, 8),
    wait: peak(8, 11), return: peak(11.1, 13), heartbeat: peak(14, 15),
    takeover: peak(16, 38), thaw: peak(46, 49), frostAgain: peak(49.5, 52),
    maximum: peak(0, seconds)
  };
}

const src = ['tracks', 'music'].map(file => readFileSync(new URL('../src/' + file + '.js', import.meta.url), 'utf8')
  .replace(/^import .*$/gm, '').replace(/^export /gm, '')).join('\n');
const browser = await open('about:blank', { waitForGame: false });
try {
  const peaks = await browser.js(`(async () => { ${src}\nreturn (${measureScore})(); })()`);
  console.log(peaks);
  assert.deepEqual(browser.errors, []);
  for (const [name, value] of Object.entries(peaks)) {
    if (['frost', 'beacon', 'shelter', 'wait', 'frostAgain'].includes(name)) assert.equal(value, 0, name);
    else assert.ok(value > 0.0001 && value <= 1, name);
  }
} finally { await browser.close(); }
