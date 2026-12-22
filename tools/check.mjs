// Plays the sample in a real browser with keyboard and mouse input and saves the screenshots.
// Usage: node build.mjs && node tools/check.mjs [output folder, default screenshots/] [--play: play run only]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { open, sleep } from './browser.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), url = pathToFileURL(join(root, 'dist', 'index.html')).href, out = process.argv[2] || join(root, 'screenshots');
mkdirSync(out, { recursive: true });
const click = (b, sel) => b.js(`document.querySelector(${JSON.stringify(sel)}).click()`);

// Start screen -> walk to the relay -> install -> hold for 40 s -> thaw -> crate -> work order.
async function loop() {
  const b = await open(url), t0 = Date.now();
  const st = () => b.js(`(()=>{const s=FL.sim,p=s.player,c=document.getElementById('game'),S=32*FL.cam.z,e=s.enemies.filter(e=>e.mode!=='sleep').sort((a,b)=>Math.hypot(a.x-p.x,a.y-p.y)-Math.hypot(b.x-p.x,b.y-p.y))[0],r=s.at(49,18);return {x:p.x,hp:Math.round(p.hp),ammo:p.ammo,relay:r&&Math.round(r.hp),t:s.zones[1].deploy&&s.zones[1].deploy.t,claimed:s.zones[1].claimed,kills:s.stats.kills,modal:FL.modal,fps:Math.round(FL.view.fps),e:e&&Math.hypot(e.x-p.x,e.y-p.y)<9?(k=>[(p.x+(e.x-p.x)*k-FL.cam.x)*S+c.clientWidth/2,(p.y+(e.y-p.y)*k-FL.cam.y)*S+c.clientHeight/2])(Math.min(1,3/Math.hypot(e.x-p.x,e.y-p.y))):null}})()`);
  let s; await sleep(700); await b.shot(join(out, '01-start.png')); await click(b, '[data-act=begin]'); await sleep(900); await b.shot(join(out, '02-sealed.png'));
  await b.down('KeyD'); for (let i = 0; i < 60 && (await st()).x < 47.4; i++) await sleep(50); await b.up('KeyD');
  await b.down('KeyE'); for (let i = 0; i < 60 && !(await st()).t; i++) await sleep(50); await b.up('KeyE'); s = await st(); assert.ok(s.t, 'relay not installed: ' + JSON.stringify(s) + ' ' + await b.js('JSON.stringify([FL.sim.t, FL.sim.player.use, FL.sim.player.y, FL.sim.useTarget(), [...FL.keys], FL.sim.player.dead])'));
  // Aims in the direction of the closest machine, at most 3 tiles out, so that the pointer stays clear of HUD buttons.
  let held = false, shot = 0;
  while (Date.now() - t0 < 70000) {
    s = await st(); if (s.claimed || !s.t) break;
    if (s.e) { await b.mouse('mouseMoved', ...s.e); if (!held) { await b.mouse('mousePressed', ...s.e, 'left'); held = true; } } else if (held) { await b.mouse('mouseReleased', 800, 400, 'left'); held = false; }
    if (!shot && s.t > 8 && s.e) { shot = 1; await sleep(150); await b.shot(join(out, '03-claiming.png')); } await sleep(40);
  }
  if (held) await b.mouse('mouseReleased', 800, 400, 'left'); assert.ok(s.claimed, 'claimed: ' + JSON.stringify(s)); await sleep(650); await b.shot(join(out, '04-thaw-front.png')); console.log('claimed', JSON.stringify(s));
  await b.js('FL.sim.player.x=46.5;FL.sim.player.y=22.4'); await b.down('KeyE'); await sleep(1500); await b.up('KeyE'); assert.equal((await st()).modal, 'order'); await b.shot(join(out, '06-work-order.png')); await click(b, '#sheet [data-act=close]');
  // Shortcuts: Shift+1 and Shift+0 return to the sealed yard, Shift+2 and Shift+3 jump ahead.
  const state = () => b.js('(z=>z.claimed?2:z.deploy?1:0)(FL.sim.zones[1])'); for (const [k, v] of [['Digit2', 1], ['Digit3', 2], ['Digit1', 0], ['Digit3', 2], ['Digit0', 0]]) { await b.down(k, 8); await b.up(k); await sleep(120); assert.equal(await state(), v, k); }
  assert.deepEqual(b.errors, []); await b.close();
}
async function still(state, name, w, h, dpr, wait) { const b = await open(url + '?state=' + state, { w, h, dpr }); await sleep(wait); await b.shot(join(out, name)); const f = await b.js('Math.round(FL.view.fps)'); assert.deepEqual(b.errors, []); console.log(name, f + ' fps'); await b.close(); }
// Full map: menu entry, one view per zone, save slot, work order and the end screen after a win.
async function campaign() {
  const b = await open(url), go = (x, y) => b.js(`FL.sim.player.x=${x};FL.sim.player.y=${y}`); await sleep(500); await click(b, '[data-act=scenario][data-v="3"]'); await b.js('FL.sim.cheat.god=true');
  await go(62, 14); await sleep(1500); await b.shot(join(out, '09-tram-depot.png')); await go(62, 57); await sleep(1500); await b.shot(join(out, '10-greenhouse.png')); await go(100, 36); await sleep(1500); await b.shot(join(out, '11-heat-well.png'));
  await click(b, '#corner [data-act=menu]'); await sleep(200); assert.equal(await b.js('!!FL.sim.Y'), true); await click(b, '[data-act=continue]'); await sleep(200); assert.equal(await b.js('!FL.sim.Y && FL.sim.zones[2].claimed'), true, 'save restored');
  await b.js('for(let i=0;i<3;i++)FL.sim.openCrate(FL.sim.crates.find(c=>c.z===3))'); for (const id of ['#0417', '#0701']) { await sleep(250); assert.equal(await b.js(`document.querySelector('.slip .no').textContent`), id); await click(b, '#sheet [data-act=close]'); }
  await b.js('FL.sim.claim(3)'); await sleep(7800); assert.equal(await b.js('FL.modal'), 'end'); await b.shot(join(out, '12-ending.png')); assert.deepEqual(b.errors, []); console.log('campaign ok'); await b.close();
}
await loop(); // on its own, so that input timing is not disturbed
if (!process.argv.includes('--play')) await Promise.all([campaign(), still(2, '05-stabilised.png', 1600, 900, 1, 2500), still(0, '07-sealed-1366x768.png', 1366, 768, 1, 1500), still(2, '08-stabilised-1080p-2x.png', 1920, 1080, 2, 3000)]);
console.log('ok');
