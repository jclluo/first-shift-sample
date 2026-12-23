// Renders set scenes for visual review: node tools/look40.mjs <folder> [scene,scene] [width height dpr]
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { open, sleep } from './browser.mjs';
const [dir = 'output/review', only = '', w = 1600, h = 900, dpr = 1, query = ''] = process.argv.slice(2), url = new URL('../dist/index.html', import.meta.url).href; mkdirSync(dir, { recursive: true });
const quiet = "s.cheat.noWaves=s.cheat.god=s.cheat.air=true;s.cheat.freeze=true;s.enemies=[];";
const at = (x, y, z) => `Object.assign(s.player,{x:${x},y:${y},vx:0,vy:0});FL.cam.x=${x};FL.cam.y=${y - 0.4};${z ? `FL.cam.z=${z};` : ''}`;
const SCENES = {
  title: { start: null, wait: 1800 },
  cab: { v: 0, js: '', wait: 3200, ride: true },
  dark: { v: 0, js: "s.skipEntry();FL.waitUntil=0;", wait: 2500, mouse: [1100, 470] },
  yard0: { q: 'state=0', js: '', wait: 1500, mouse: [1200, 420] },
  yard1: { q: 'state=1', js: '', wait: 1500, mouse: [1200, 420] },
  yard2: { q: 'state=2', js: '', wait: 2500, mouse: [1200, 420] },
  depot: { v: 3, js: quiet + at(62, 14), wait: 2000, mouse: [1000, 420] },
  green: { v: 3, js: quiet + at(62, 57), wait: 2500, mouse: [1000, 420] },
  well: { v: 3, js: quiet + at(100, 36), wait: 2500, mouse: [1000, 420] },
  hunt: { v: 3, js: quiet + "const q=s.zones.findIndex((z,i)=>i&&!z.claimed);" + at(92, 36) + "for(const [k,x,y] of [['runner',97,34],['spitter',99,37],['brute',98.5,39]]){const e=s.spawnEnemy(k,x,y,'hunt');e.phase='engage';e.locked=true;e.spot=s.t}", wait: 1200, mouse: [1300, 480] },
  fight: { q: 'state=0', js: "s.enemies=[];s.cheat.god=true;Object.assign(s.player,{x:46.5,y:19.3});for(const [k,x,y] of [['runner',50.5,17.6],['runner',51.4,20.4],['runner',49.6,21.6]]){const e=s.spawnEnemy(k,x,y,'hunt');if(e){e.phase='engage';e.locked=true;e.spot=s.t;e.hp=e.max=30}}", wait: 350, mouse: [1100, 440], hold: 900 },
  brute: { v: 1, js: quiet + "s.cheat.freeze=true;" + at(48, 14) + "for(const [k,x,y] of [['runner',52,12.4],['spitter',53.5,15.4],['brute',52.6,14]]){const e=s.spawnEnemy(k,x,y,'hunt');if(e){e.phase='engage';e.locked=true;e.spot=s.t}}", wait: 1200, mouse: [1150, 440], hold: 260 },
  factory: { v: 1, js: quiet, wait: 2500, mouse: [900, 420] },
};
const names = only ? only.split(',') : Object.keys(SCENES); let bad = 0;
await Promise.all(names.map(async (n, i) => {
  await sleep(i % 4 * 150); const q = SCENES[n], b = await open(url + '?' + [q.q, query].filter(Boolean).join('&'), { w: +w, h: +h, dpr: +dpr });
  try {
    await sleep(500); if (q.v !== undefined) { await b.js(`(document.querySelector('[data-act=scenario][data-v="${q.v}"]')||document.querySelector('[data-act=scenario]')).click()`); for (let k = 0; k < 40 && await b.js('FL.opening.shown&&!FL.opening.diving'); k++) await sleep(30); await b.down('KeyZ'); await b.up('KeyZ'); await sleep(q.ride ? 0 : 800); }
    if (q.js) await b.js(`(()=>{const s=FL.sim;${q.js}})()`); if (q.mouse) await b.mouse('mouseMoved', ...q.mouse); await sleep(q.wait); if (q.hold) { await b.mouse('mousePressed', ...q.mouse); await sleep(q.hold); } await b.shot(join(dir, n + '.png'));
    console.log(n, await b.js('JSON.stringify([Math.round(FL.view.fps),FL.view.lamps,FL.view.gl&&FL.view.gl().ok,FL.view.gl&&FL.view.gl().error])'), b.errors.slice(0, 3).join(' | ')); if (b.errors.length) bad = 1;
  } catch (e) { console.log(n, 'FAILED', e.message, b.errors.slice(0, 3).join(' | ')); bad = 1; } finally { await b.close(); }
})); process.exit(bad);
