// Slows the processor down until frames come late and reports when the automatic picture quality steps down.
// node tools/pace40.mjs
import { pathToFileURL } from 'node:url'; import { join, dirname } from 'node:path'; import { fileURLToPath } from 'node:url'; import assert from 'node:assert/strict';
import { open, sleep } from './browser.mjs';
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), b = await open(pathToFileURL(join(root, 'dist/index.html')).href);
const q = () => b.js('({mode:FL.quality.mode,now:FL.quality.now,light:FL.quality.light,canvas:[document.getElementById("game").width,document.getElementById("game").height],fps:FL.view.fps|0})');
await sleep(1200); await b.js(`document.querySelector('#modal [data-act=scenario]').click()`); await sleep(600); await b.js('FL.demo(2)'); await sleep(8500); assert.equal(await b.js('FL.modal'), null, 'the game is running');
const fast = await q(); console.log('full speed', JSON.stringify(fast)); assert.equal(fast.now, 'high', 'a fast computer keeps the high grade');
await b.send('Emulation.setCPUThrottlingRate', { rate: 14 }); const seen = [];
for (let i = 0; i < 40 && !seen.includes('low'); i++) { await sleep(1000); const s = await q(); if (s.now !== seen.at(-1)) { seen.push(s.now); console.log(`after ${i + 1} s slow`, JSON.stringify(s)); } }
assert.deepEqual(seen.slice(-2), ['mid', 'low'], 'steps down one grade at a time'); assert.deepEqual(b.errors, []); console.log('pace ok'); await b.close();
