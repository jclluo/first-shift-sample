// Plays the sample in a real browser with keyboard and mouse input and saves the screenshots.
// Usage: node build.mjs && node tools/check.mjs [output folder, default screenshots/] [--play: play run only] [--works: building tools only] [--only=part,part]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { open, sleep } from './browser.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), url = pathToFileURL(join(root, 'dist', 'index.html')).href, out = process.argv[2] || join(root, 'screenshots');
mkdirSync(out, { recursive: true });
// Wait for the actual handoff to controls.
const click = async (b, sel) => {
  const button = 'document.querySelector('+JSON.stringify(sel)+')';
  await b.waitFor('!!'+button,sel);
  await b.js(button+'.click()');
  await b.waitFor('!FL.opening.diving','dive',500);
  if (await b.js('FL.sim.player.enter?.k==="truck"&&!FL.modal')) {
    await b.waitFor('!FL.sim.player.enter && !FL.zoom','arrival',650);
    await sleep(400);
  }
};

// Start screen -> walk to the relay -> install -> hold for 40 s -> thaw -> crate -> work order.
async function loop() {
  const b = await open(url), t0 = Date.now();
  const st = () => b.js(`(()=>{const s=FL.sim,p=s.player,c=document.getElementById('game'),S=32*FL.cam.z,e=s.enemies.filter(e=>e.mode!=='sleep').sort((a,b)=>Math.hypot(a.x-p.x,a.y-p.y)-Math.hypot(b.x-p.x,b.y-p.y))[0],r=s.at(49,18);return {x:p.x,hp:Math.round(p.hp),ammo:p.ammo,relay:r&&Math.round(r.hp),t:s.zones[1].deploy&&s.zones[1].deploy.t,claimed:s.zones[1].claimed,kills:s.stats.kills,modal:FL.modal,fps:Math.round(FL.view.fps),e:e&&Math.hypot(e.x-p.x,e.y-p.y)<9?(k=>[(p.x+(e.x-p.x)*k-FL.cam.x)*S+c.clientWidth/2,(p.y+(e.y-p.y)*k-FL.cam.y)*S+c.clientHeight/2])(Math.min(1,3/Math.hypot(e.x-p.x,e.y-p.y))):null}})()`);
  let s; await sleep(700); await b.shot(join(out, '01-start.png')); await click(b, '[data-act=begin]'); await sleep(900); await b.shot(join(out, '02-sealed.png'));
  await b.down('KeyD'); for (let i = 0; i < 120 && (await st()).x < 47.4; i++) await sleep(50); await b.up('KeyD');
  await b.down('KeyE'); for (let i = 0; i < 60 && !(await st()).t; i++) await sleep(50); await b.up('KeyE'); s = await st(); assert.ok(s.t, 'relay not installed: ' + JSON.stringify(s) + ' ' + await b.js('JSON.stringify([FL.sim.t, FL.sim.player.use, FL.sim.player.y, FL.sim.useTarget(), [...FL.keys], FL.sim.player.dead])'));
  // Aims in the direction of the closest machine, at most 3 tiles out, so that the pointer stays clear of HUD buttons.
  let held = false, shot = 0;
  while (Date.now() - t0 < 70000) {
    s = await st(); if (s.claimed || !s.t) break;
    if (s.e) { await b.mouse('mouseMoved', ...s.e); if (held) { await b.mouse('mouseReleased', ...s.e, 'left'); held=false; } if (!held) { await b.mouse('mousePressed', ...s.e, 'left'); held = true; } } else if (held) { await b.mouse('mouseReleased', 800, 400, 'left'); held = false; }
    if (!shot && s.t > 8 && s.e) { shot = 1; await sleep(150); await b.shot(join(out, '03-claiming.png')); } await sleep(40);
  }
  if (held) await b.mouse('mouseReleased', 800, 400, 'left'); assert.ok(s.claimed, 'claimed: ' + JSON.stringify(s)); await sleep(650); await b.shot(join(out, '04-thaw-front.png')); console.log('claimed', JSON.stringify(s));
  await b.js('FL.sim.player.x=46.5;FL.sim.player.y=22.4'); await b.down('KeyE'); await sleep(2450); await b.up('KeyE'); assert.equal((await st()).modal, null, 'records are filed without interrupting'); assert.match(await b.js(`document.getElementById('toast').textContent`), /已归档：#0417/); await click(b, '#strip [data-act=order]'); await sleep(200); assert.equal((await st()).modal, 'order'); await b.shot(join(out, '06-work-order.png')); await click(b, '#sheet [data-act=close]');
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
  await b.js('for(let i=0;i<3;i++)FL.sim.openCrate(FL.sim.crates.find(c=>c.z===3))'); await sleep(500); assert.equal(await b.js('FL.modal'), null); await b.down('KeyH'); await b.up('KeyH'); await sleep(200); for (const id of ['#0417', '#0701']) assert.ok(await b.js(`[...document.querySelectorAll('#sheet [data-act=order]')].some(e=>e.textContent==='${id}')`), id); await click(b, '#sheet [data-act=order]'); await sleep(150); assert.equal(await b.js(`document.querySelector('.slip .no').textContent`), '#0417'); await click(b, '#sheet [data-act=close]');
  await b.js('FL.sim.claim(3)'); await sleep(7800); assert.equal(await b.js('FL.modal'), 'end'); await b.shot(join(out, '12-ending.png')); assert.deepEqual(b.errors, []); console.log('campaign ok'); await b.close();
}
// Nothing out of the light may show: awake machines behind the player leave the picture and the minimap untouched, pixel for pixel.
async function dark() {
  const b = await open(url), text = q => b.js(`(document.querySelector('${q}')||{}).textContent||''`), press = async k => { await b.down(k); await b.up(k); await sleep(200); };
  await sleep(500); await click(b, '[data-act=scenario]'); await sleep(700); await click(b, '[data-act=skip]'); assert.equal(await b.js('FL.sim.lamps'), 0, 'the station starts dark'); await b.shot(join(out, '34-dark-station.png'));
  const grab = () => b.js(`(()=>{const g=q=>{const c=document.querySelector(q);return c.getContext('2d').getImageData(0,0,c.width,c.height).data};window.__a=window.__b;window.__b=['#game','#mini'].map(g);return window.__a?__a.map((a,i)=>{let n=0;for(let k=0;k<a.length;k++)if(a[k]!==__b[i][k])n++;return n}):null})()`);
  await b.js(`(()=>{const s=FL.sim;s.cheat.noWaves=s.cheat.god=s.cheat.air=true;s.enemies=[];s.drops=[];Object.assign(s.player,{x:64,y:53});s.wave.next=5})()`); await b.mouse('mouseMoved', 1300, 450); await sleep(1600);
  // Still picture: the game is paused and the clock of the renderer stands still.
  await press('KeyP'); await b.js('performance.now=()=>90000'); await sleep(600); await grab(); await sleep(200); assert.deepEqual(await grab(), [0, 0], 'the picture stands still');
  const put = (x, y) => b.js(`(()=>{const s=FL.sim;for(const [k,i] of [['runner',0],['spitter',1],['brute',2]]){const e=s.spawnEnemy(k,${x}+i,${y}+i,'hunt');e.phase="engage";e.locked=true;e.spot=s.t;e.hp*=.5;e.tg=1}return s.enemies.length})()`);
  await put(60, 52); await put(50, 56); await b.js(`FL.sim.fx.push({k:'boom',x:59,y:52,t:.3});FL.sim.wave.plan={zone:2,units:{runner:9}}`); await b.mouse('mouseMoved', 1300, 450); await sleep(400); assert.deepEqual(await grab(), [0, 0], 'machines in the dark show'); assert.doesNotMatch(await b.js('document.body.innerText'), /波次|第 \d+ 波|警戒/);
  const [mx, my] = await b.js(`(()=>{const c=document.getElementById('game'),S=32*FL.cam.z;return [(62-FL.cam.x)*S+c.clientWidth/2,(54-FL.cam.y)*S+c.clientHeight/2]})()`);
  await b.js('FL.paused=false;FL.sim.cheat.freeze=true'); await b.mouse('mouseMoved', mx, my); await sleep(60); await sleep(500); assert.match(await text('#card'), /重型破拆机/, 'and shows once the light is on it'); await b.shot(join(out, '35-flashlight.png'));
  // Turrets: the fan is previewed, turned with R, and the choice is kept.
  await b.js(`Object.assign(FL.sim.player,{x:30,y:28});Object.assign(FL.sim.stock,{iron:400,copper:300,ammo:80});FL.sim.enemies=[]`); await b.mouse('mouseMoved', 1000, 430); await sleep(900); await press('Digit7'); await sleep(200); assert.equal(await b.js('FL.dir'), await b.js('FL.sim.facing(FL.steps[0].x,FL.steps[0].y)')); const d0 = await b.js('FL.dir');
  await press('KeyR'); assert.equal(await b.js('FL.dir'), (d0 + 1) % 4); await b.mouse('mouseMoved', 1010, 440); await sleep(150); assert.equal(await b.js('FL.dir'), (d0 + 1) % 4, 'R overrides the default'); await b.shot(join(out, '36-turret-fan.png'));
  await press('Escape'); await press('KeyH'); assert.match(await text('#sheet'), /看与听/); assert.equal(await b.js('!!FL.aid'), false, 'sound marks are off by default'); await click(b, '[data-act=aid]'); await sleep(150); assert.equal(await b.js('FL.aid'), true); await b.shot(join(out, '37-sight-help.png')); await click(b, '[data-act=aid]'); assert.equal(await b.js('FL.aid'), false);
  assert.deepEqual(b.errors, []); console.log('dark ok'); await b.close();
}
// Guided start with real keys and mouse: plates, backpack, first belt, then goods by hand, filter warnings and the mute switch.
async function guided() {
  const b = await open(url), look = () => b.js(`(()=>{const s=FL.sim,p=s.player,v=q=>{const e=document.querySelector(q);return !!e&&!e.hidden&&getComputedStyle(e).display!=='none'&&getComputedStyle(e).visibility!=='hidden'};return {x:p.x,y:p.y,iron:p.bag.iron||0,obj:s.obj,picked:!!s.learn.picked,tools:[...document.querySelectorAll('#build .bb span')].map(e=>e.textContent),stage:(document.querySelector('.stage')||{}).textContent||'',bar:v('#bar'),map:v('#map'),pop:v('#pop'),insp:v('#insp'),evac:v('#evac'),res:v('#res'),cls:document.body.className,modal:FL.modal}})()`);
  const at = (x, y) => b.js(`(()=>{const c=document.getElementById('game'),S=32*FL.cam.z;return [(${x}-FL.cam.x)*S+c.clientWidth/2,(${y}-FL.cam.y)*S+c.clientHeight/2]})()`), until = async (f, what, n = 100) => { let s; for (let i = 0; i < n; i++) { s = await look(); if (f(s)) return s; await sleep(60); } assert.fail(what + ' ' + JSON.stringify(s)); };
  const press = async k => { await b.down(k); await b.up(k); await sleep(170); }, tap = async (x, y) => { const q = await at(x, y); await b.mouse('mouseMoved', ...q); await b.mouse('mousePressed', ...q, 'left'); await b.mouse('mouseReleased', ...q, 'left'); await sleep(170); };
  await sleep(500); await click(b, '[data-act=scenario]'); await sleep(900); let s = await look(); assert.equal(s.modal, null); assert.ok(!s.bar && !s.map, 'first stage shows no build bar and no map'); assert.match(s.stage, /1\/6/); await b.shot(join(out, '14-guided-start.png'));
  const go = async (k, f) => { await b.down(k); await until(f, 'walk ' + k); await b.up(k); }; await go('KeyD', s => s.picked); s = await look(); assert.ok(s.iron > 0, 'plates in the backpack');
  await press('Tab'); s = await look(); assert.ok(s.pop); assert.match(s.stage, /2\/6/); assert.deepEqual(s.tools, ['传送带', '拆除']); await b.shot(join(out, '15-backpack.png')); await press('Tab'); assert.equal((await look()).pop, false);
  await press('Digit2'); assert.equal(await b.js('FL.tool'), null, 'miner is still closed'); await press('Digit1'); assert.equal(await b.js('FL.tool'), 'belt'); const from = await at(12.5, 35.5), to = await at(15.5, 35.5);
  await b.mouse('mouseMoved', ...from); await b.mouse('mousePressed', ...from, 'left'); for (let i = 1; i < 6; i++) await b.mouse('mouseMoved', from[0] + (to[0] - from[0]) * i / 5, from[1]); await b.mouse('mouseReleased', ...to, 'left'); await b.js('FL.speed=6'); s = await until(s => s.obj === 1, 'iron arrives', 300); await b.js('FL.speed=1'); await sleep(200);
  s = await look(); assert.match(s.stage, /3\/6/); assert.ok(s.map); assert.ok(s.tools.includes('采矿机') && !s.tools.includes('机枪塔'), s.tools.join());
  // Goods by hand: take a plate off the belt and put it back.
  await press('Escape'); await b.js(`FL.sim.player.x=14;FL.sim.player.y=37;FL.paused=true`); await sleep(400); const tile = await b.js(`(()=>{for(let x=12;x<15;x++){const q=FL.sim.at(x,35);if(q&&q.items&&q.items.length)return x}return 0})()`); assert.ok(tile, 'a plate on the last three tiles');
  await tap(tile + 0.5, 35.5); assert.ok((await look()).insp); const n = (await look()).iron; await b.shot(join(out, '16-belt-goods.png')); await click(b, '#insp [data-act=get]'); await sleep(170); assert.equal((await look()).iron, n + 1); await click(b, '#insp [data-act=put][data-v=iron]'); await sleep(170); assert.equal((await look()).iron, n); await b.js('FL.paused=false'); await press('Escape');
  // Filter warnings in frozen land.
  await b.js(`Object.assign(FL.sim.player,{x:55,y:17,filter:0,air:FL.sim.maxAir()});FL.sim.cheat.god=true;FL.sim.enemies=[]`); await sleep(500); s = await look(); assert.ok(/frozen/.test(s.cls) && !s.res && !s.evac && await b.js(`getComputedStyle(document.getElementById('build')).display==='none'`), 'factory panels fold away: ' + JSON.stringify(s)); assert.match(await b.js(`document.getElementById('crew').textContent`), /待命待命G 送货/); assert.equal(await b.js(`document.querySelector('#air .back')`), null, 'no advice on when to turn back');
  for (const [k, c] of [[0.45, 'air1'], [0.2, 'air2'], [0.09, 'air3']]) { await b.js(`FL.sim.player.air=FL.sim.player.airRef*${k}`); await sleep(400); s = await look(); assert.ok(s.cls.includes(c), c + ' ' + s.cls); assert.equal(s.evac, c !== 'air1'); assert.equal(await b.js(`!!document.querySelector('#air .back')`), c !== 'air1'); assert.ok(!/过半/.test(await b.js('document.body.textContent'))); } await b.shot(join(out, '17-filter-alarm.png'));
  await click(b, '#b-mute'); assert.equal(await b.js(`localStorage.getItem('first-shift-muted')`), '1'); await click(b, '#b-mute'); assert.equal(await b.js(`localStorage.getItem('first-shift-muted')`), '0');
  await b.js('Object.assign(FL.sim.player,{x:20,y:39})'); await sleep(500); s = await look(); assert.ok(!/frozen|air\d/.test(s.cls) && !s.evac, 'all clear at home'); await click(b, '[data-act=skip]'); await sleep(200); s = await look(); assert.equal(s.stage, ''); assert.ok(await b.js(`!document.getElementById('tabs').hidden`));
  assert.deepEqual(b.errors, []); console.log('guided ok'); await b.close();
}
// Building and factory tools with real keys and mouse: rows over belts, one-key pick-up, smelter card, power panel, sound calls.
async function works() {
  const b = await open(url), at = (x, y) => b.js(`(()=>{const c=document.getElementById('game'),S=32*FL.cam.z;return [(${x}-FL.cam.x)*S+c.clientWidth/2,(${y}-FL.cam.y)*S+c.clientHeight/2]})()`), press = async k => { await b.down(k); await b.up(k); await sleep(170); };
  const drag = async (x0, y0, x1, y1, mid) => { const p = await at(x0, y0), q = await at(x1, y1); await b.mouse('mouseMoved', ...p); await b.mouse('mousePressed', ...p, 'left'); for (let i = 1; i < 6; i++) await b.mouse('mouseMoved', p[0] + (q[0] - p[0]) * i / 5, p[1] + (q[1] - p[1]) * i / 5); if (mid) { await sleep(200); await mid(); } await b.mouse('mouseReleased', ...q, 'left'); await sleep(170); };
  const kinds = () => b.js(`(()=>{const n={};for(const q of FL.sim.buildings.values())if(q.x>=24&&q.x<34&&q.y>=29&&q.y<35)n[q.type]=(n[q.type]||0)+1;return n})()`), text = q => b.js(`(document.querySelector('${q}')||{}).textContent||''`);
  const settle = async () => { for (let i = 0; i < 100 && await b.js('FL.sim.plans.length'); i++) await sleep(60); assert.equal(await b.js('FL.sim.plans.length'), 0, 'the crew finishes'); };
  await sleep(500); await click(b, '[data-act=scenario]'); await sleep(300); await click(b, '[data-act=skip]'); await b.js('FL.sim.tune.buildTime=0.2');
  await b.js(`(()=>{const s=FL.sim;s.cheat.noWaves=true;s.enemies=[];Object.assign(s.stock,{iron:400,copper:200,core:5});Object.assign(s.player,{x:28,y:35.5});for(let x=24;x<34;x++)for(let y=29;y<35;y++)s.cmdRemove(x,y);for(let x=24;x<32;x++)s.cmdBuild('belt',x,31,0)})()`); await sleep(900);
  await press('Digit3'); assert.equal(await b.js('FL.tool'), 'smelter'); let iron = await b.js('FL.sim.stock.iron');
  await drag(25, 31, 29.2, 31, () => b.shot(join(out, '18-row-over-belts.png'))); await settle(); let k = await kinds(); assert.equal(k.smelter, 3, JSON.stringify(k)); assert.equal(k.belt, 2, 'belts under the row are gone ' + JSON.stringify(k)); assert.equal(await b.js('FL.sim.stock.iron'), iron - 45 + 6);
  await drag(25, 34, 25, 34); await settle(); k = await kinds(); assert.equal(k.smelter, 4, 'a click still places one'); await press('Escape');
  // A right click during a drag cancels it.
  await press('Digit3'); await drag(29, 34, 31, 34, async () => { const q = await at(31, 34); await b.mouse('mousePressed', ...q, 'right'); await b.mouse('mouseReleased', ...q, 'right'); }); assert.equal((await kinds()).smelter, 4); assert.equal(await b.js('FL.tool'), null);
  // F takes finished goods from the machine under the pointer.
  await b.js(`Object.assign(FL.sim.at(27,31).outs,{iron:5});FL.sim.player.bag={};FL.sim.player.x=28;FL.sim.player.y=33`); await sleep(500); await b.mouse('mouseMoved', ...await at(27.5, 31)); await press('KeyF'); assert.equal(await b.js('FL.sim.player.bag.iron'), 5);
  const c = await at(27.5, 31); await b.mouse('mousePressed', ...c, 'left'); await b.mouse('mouseReleased', ...c, 'left'); await sleep(250); assert.match(await text('#insp'), /能炼什么/); assert.match(await text('#insp'), /冶金学/);
  assert.match(await text('#eco'), /当前.*满载.*供给/); await b.js(`FL.sim.cmdBuild('assembler',30,33);FL.sim.cmdBuild('assembler',32,33);FL.sim.cmdBuild('generator',32,29);FL.sim.at(32,29).coal=8`); await sleep(400);
  const e = await b.js(`(r=>[r.x+r.width/2,r.y+12])(document.querySelector('#eco .pw').getBoundingClientRect())`); await b.mouse('mouseMoved', ...e); await b.mouse('mousePressed', ...e, 'left'); await b.mouse('mouseReleased', ...e, 'left'); await sleep(250); assert.match(await text('#eco'), /装配机.*2 座/); await b.shot(join(out, '19-power-and-recipes.png'));
  // At laptop height, a selected machine hides the breakdown even if it was expanded.
  await b.send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
  await sleep(350);
  const inspectorOpen = () => b.js('!document.querySelector("#insp").hidden');
  const togglePower = async () => {
    const point = await b.js("(r=>[r.x+r.width/2,r.y+12])(document.querySelector('#eco .pw').getBoundingClientRect())");
    await b.mouse('mouseMoved', ...point); await b.mouse('mousePressed', ...point, 'left'); await b.mouse('mouseReleased', ...point, 'left');
    await sleep(250);
  };
  assert.ok(await inspectorOpen()); assert.doesNotMatch(await text('#eco'), /装配机.*2 座/);
  await togglePower(); assert.equal(await inspectorOpen(), false); assert.match(await text('#eco'), /装配机.*2 座/);
  await togglePower(); assert.doesNotMatch(await text('#eco'), /装配机.*2 座/);
  assert.deepEqual(b.errors, []); console.log('works ok'); await b.close();
}
// Construction crew with real keys and mouse: a near row, a far plan, walking there, settings on a plan, cancelling.
async function crew() {
  const b = await open(url), at = (x, y) => b.js(`(()=>{const c=document.getElementById('game'),S=32*FL.cam.z;return [(${x}-FL.cam.x)*S+c.clientWidth/2,(${y}-FL.cam.y)*S+c.clientHeight/2]})()`), press = async k => { await b.down(k); await b.up(k); await sleep(170); }, text = q => b.js(`(document.querySelector('${q}')||{}).textContent||''`);
  const drag = async (x0, y0, x1, y1, mid) => { const p = await at(x0, y0), q = await at(x1, y1); await b.mouse('mouseMoved', ...p); await b.mouse('mousePressed', ...p, 'left'); for (let i = 1; i < 6; i++) await b.mouse('mouseMoved', p[0] + (q[0] - p[0]) * i / 5, p[1] + (q[1] - p[1]) * i / 5); if (mid) { await sleep(250); await mid(); } await b.mouse('mouseReleased', ...q, 'left'); };
  const plans = () => b.js('FL.sim.plans.length'), type = (x, y) => b.js(`(FL.sim.at(${x},${y})||{}).type||''`), until = async (f, what, n = 150) => { for (let i = 0; i < n; i++) { if (await f()) return; await sleep(60); } assert.fail(what + ' ' + await b.js('JSON.stringify([FL.sim.plans,FL.sim.crew,FL.sim.player.x,FL.sim.player.y])')); };
  await sleep(500); await click(b, '[data-act=scenario]'); await sleep(300); await click(b, '[data-act=skip]');
  await b.js(`(()=>{const s=FL.sim;s.cheat.noWaves=true;s.enemies=[];Object.assign(s.stock,{iron:400,copper:200,core:3});Object.assign(s.player,{x:24,y:32})})()`); await sleep(900);
  await press('Digit3'); await drag(21, 29, 25.2, 29); assert.equal(await plans(), 3); await sleep(900); assert.equal(await type(21, 29), '', 'machines take time'); const busy = await text('#crew'); await b.shot(join(out, '20-construction.png')); assert.match(busy, /施工施工规划 3/); await until(async () => !(await plans()), 'row built'); assert.equal(await type(25, 28), 'smelter'); await press('Escape');
  // A belt line reaching out of the range: the near part is laid, the rest waits for the player.
  await press('Digit1'); await drag(22.5, 32.5, 37.5, 32.5, () => b.shot(join(out, '21-range-and-plans.png'))); await sleep(900); assert.equal(await type(24, 32), 'belt'); assert.equal(await type(37, 32), ''); const left = await plans(); assert.ok(left > 0 && left < 8, 'waiting ' + left); await press('Escape');
  await b.down('KeyD'); await until(async () => !(await plans()), 'far belts laid on arrival'); await b.up('KeyD'); assert.equal(await type(37, 32), 'belt'); await sleep(700);
  // Settings on a plan carry over; without materials it waits and can be cancelled.
  await b.js('FL.sim.player.x=24;FL.sim.player.y=34;FL.sim.stock.core=1;FL.sim.player.bag={}'); await sleep(900); await press('Digit5'); await drag(22, 36, 24.2, 36); await sleep(300); assert.equal(await plans(), 2); assert.match(await text('#insp'), /待料|排队|已留下/); assert.match(await text('#insp'), /生产什么/);
  await click(b, '#insp [data-act=recipe][data-v=filter]'); await sleep(1400); assert.match(await text('#insp'), /待料中/); await b.shot(join(out, '22-plan-inspector.png')); await b.js('FL.sim.stock.core=1'); await until(async () => !(await plans()), 'built once the core arrives'); assert.equal(await b.js('[...FL.sim.buildings.values()].filter(q=>q.type==="assembler").pop().recipe'), 'filter'); assert.match(await text('#insp'), /装配机/, 'the selection carries over');
  await press('Escape'); const iron = await b.js('FL.sim.stock.iron'); await press('Digit3'); await drag(26, 36, 28.2, 36); await sleep(900); assert.equal(await plans(), 2); await click(b, '#crew [data-act=unplanAll]'); await sleep(250); assert.equal(await plans(), 0); assert.ok(Math.abs(await b.js('FL.sim.stock.iron') - iron) < 3, 'refunded');
  // Too far to take down.
  await press('Escape'); await b.js('FL.sim.player.x=10'); await sleep(900); await b.js('FL.cam.z=0.6'); await sleep(200); await press('KeyX'); await drag(25.5, 29, 25.5, 29); await sleep(200); assert.equal(await type(25, 28), 'smelter');
  assert.deepEqual(b.errors, []); console.log('crew ok ' + await b.js('Math.round(FL.view.fps)') + ' fps'); await b.close();
}
// Selection, blueprints, repair, delivery and searching with real keys and mouse.
async function tools() {
  const b = await open(url), at = (x, y) => b.js(`(()=>{const c=document.getElementById('game'),S=32*FL.cam.z;return [(${x}-FL.cam.x)*S+c.clientWidth/2,(${y}-FL.cam.y)*S+c.clientHeight/2]})()`), press = async (k, m) => { await b.down(k, m); await b.up(k); await sleep(170); }, text = q => b.js(`(document.querySelector('${q}')||{}).textContent||''`);
  const drag = async (x0, y0, x1, y1, btn, mid) => { const p = await at(x0, y0), q = await at(x1, y1), ev = (type, x, y, buttons) => b.send('Input.dispatchMouseEvent', { type, x, y, button: btn, buttons, clickCount: type === 'mouseMoved' ? 0 : 1 }), held = btn === 'right' ? 2 : 1, mv = (x, y) => ev('mouseMoved', x, y, held); await b.mouse('mouseMoved', ...p); await ev('mousePressed', ...p, held); for (let i = 1; i < 6; i++) await mv(p[0] + (q[0] - p[0]) * i / 5, p[1] + (q[1] - p[1]) * i / 5); if (mid) { await sleep(200); await mid(); } await ev('mouseReleased', ...q, 0); await sleep(170); };
  const click1 = async (x, y, btn = 'left', modifiers = 0) => { const q = await at(x, y); await b.mouse('mouseMoved', ...q); for (const type of ['mousePressed', 'mouseReleased']) await b.send('Input.dispatchMouseEvent', { type, x: q[0], y: q[1], button: btn, buttons: type === 'mousePressed' ? (btn === 'right' ? 2 : 1) : 0, clickCount: 1, modifiers }); await sleep(170); };
  const plans = () => b.js('FL.sim.plans.length'), type = (x, y) => b.js(`(FL.sim.at(${x},${y})||{}).type||''`), until = async (f, what, n = 150) => { for (let i = 0; i < n; i++) { if (await f()) return; await sleep(60); } assert.fail(what); };
  await sleep(500); await click(b, '[data-act=scenario]'); await sleep(300); await click(b, '[data-act=skip]');
  await b.js(`(()=>{const s=FL.sim;s.cheat.noWaves=true;s.enemies=[];Object.assign(s.stock,{iron:900,copper:400,core:9,coal:50});Object.assign(s.player,{x:27,y:32});s.cmdBuild('assembler',21,29,0,{recipe:'ammo'});s.cmdBuild('smelter',24,29);for(let x=21;x<26;x++)s.cmdBuild('belt',x,31,0);s.at(24,29).inv.iron_ore=20;s.cmdBuild('smelter',34,30)})()`); await sleep(900);
  // Right drag selects, Ctrl+C and Ctrl+V copy and paste, R turns, a right click on a plan cancels it.
  await drag(20.6, 28.6, 26.4, 31.8, 'right', () => b.shot(join(out, '23-selection.png'))); assert.equal(await b.js('FL.pick.size'), 7); assert.match(await text('#hint'), /已选 7 座/); await press('KeyC', 2); await press('KeyV', 2); assert.equal(await b.js('FL.tool'), 'paste');
  await b.mouse('mouseMoved', ...await at(29.5, 27)); await sleep(250); await b.shot(join(out, '24-paste.png')); await click1(29.5, 27); assert.ok(await plans() >= 5, 'pasted ' + await plans()); await sleep(500); await b.shot(join(out, '25-building-light.png')); await press('Escape'); await until(async () => !(await plans()), 'blueprint built'); assert.equal(await b.js(`[...FL.sim.buildings.values()].filter(q=>q.type==='assembler'&&q.recipe==='ammo').length`), 2);
  await press('KeyV', 2); await press('KeyR'); assert.deepEqual(await b.js('[FL.clips[0].w,FL.clips[0].h]'), [3, 5]); await b.mouse('mouseMoved', ...await at(38, 26)); await sleep(150); await click1(38, 26); const n = await plans(); assert.ok(n > 3); await press('Escape');
  const q = await b.js('(q=>[q.x+0.5,q.y+0.5])(FL.sim.plans[FL.sim.plans.length-1])'); await click1(...q, 'right'); assert.equal(await plans(), n - 1, 'right click cancels a plan'); await b.js('FL.sim.cmdClearPlans()');
  // Shift picks one by one, X takes the selection down.
  await click1(21.5, 31.5, 'left', 8); await click1(22.5, 31.5, 'left', 8); await click1(22.5, 31.5, 'left', 8); assert.equal(await b.js('FL.pick.size'), 1); await press('KeyX'); assert.equal(await type(21, 31), ''); assert.equal(await type(22, 31), 'belt'); assert.equal(await b.js('FL.tool'), null);
  // Repair, then delivery from frozen land.
  await b.js('FL.sim.at(24,29).hp=60'); await sleep(700); assert.match(await text('#crew'), /维修/); await b.shot(join(out, '26-repair.png')); await until(() => b.js('FL.sim.at(24,29).hp>=150'), 'repaired', 200);
  await b.js(`Object.assign(FL.sim.player,{x:55,y:17,air:45,filter:3});FL.sim.cheat.air=FL.sim.cheat.god=true;FL.sim.enemies=[];for(let i=0;i<4;i++)FL.sim.addBag('core')`); await sleep(900); const core = await b.js('FL.sim.stock.core'); await press('KeyG'); await sleep(700); assert.match(await text('#crew'), /送货 \d+/); assert.equal(await b.js('FL.sim.player.bag.core'), 2); await b.shot(join(out, '27-delivery.png'));
  await b.js(`(()=>{const s=FL.sim,p=s.player;s.crates.push({id:9999,x:p.x+1,y:p.y,z:1});for(const [x,y] of [[62,17],[60,20],[66,16]])s.spawnEnemy('runner',x,y,'sleep')})()`); await sleep(150); await b.down('KeyE'); await sleep(500); await b.shot(join(out, '28-searching.png')); await sleep(1800); await b.up('KeyE'); assert.equal(await b.js('FL.sim.crates.some(c=>c.id===9999)'), false);
  const e = await at(55, 12); await b.mouse('mouseMoved', ...e); await b.mouse('mousePressed', ...e, 'left'); await sleep(120); await b.mouse('mouseReleased', ...e, 'left'); await sleep(200); assert.equal(await b.js(`FL.sim.enemies.filter(e=>e.mode==='hunt').length`), 3, 'gunfire calls them'); await b.shot(join(out, '29-roused.png')); await until(async () => await b.js('FL.sim.stock.core') === core + 2, 'delivered', 200);
  await press('KeyH'); await b.shot(join(out, '30-help.png')); assert.match(await b.js('document.getElementById("sheet").textContent'), /框选与复制/);
  assert.deepEqual(b.errors, []); console.log('tools ok ' + await b.js('Math.round(FL.view.fps)') + ' fps'); await b.close();
}
// Loading page, night map, the locked dive, thawed ground after a save, reduced motion.
async function opening() {
  const b = await open(url), press = sel => b.js(`document.querySelector(${JSON.stringify(sel)}).click()`), st = () => b.js('[FL.opening.shown,FL.opening.diving,FL.modal,FL.opening.claimed]'), bright = () => b.js(`(()=>{const c=document.getElementById('opening'),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0,g=0;for(let i=0;i<d.length;i+=1604){n++;g+=d[i+1]-d[i+2]}return g/n})()`);
  await b.shot(join(out, '31-loading.png')); await sleep(1500); await b.shot(join(out, '32-title.png')); assert.deepEqual(await st(), [true, false, 'start', 0]); assert.equal(await b.js('!document.getElementById("boot")'), true); assert.match(await b.js('document.querySelector(".slip").textContent'), /4,016/); const night = await bright();
  // The game left behind has news of its own, and the scene of the score is noted for every frame in which the picture clears after the landing.
  await b.js(`for(let i=0;i<5;i++)FL.sim.say('left behind');window.__clear=[];(function look(){if(FL.opening.shown&&!FL.opening.diving&&!FL.modal)__clear.push(FL.view.scene);requestAnimationFrame(look)})()`);
  await press('[data-act=scenario]'); assert.deepEqual((await st()).slice(0, 3), [true, true, 'start']); await sleep(700); await b.shot(join(out, '33-dive.png')); for (let i = 0; i < 60 && (await st())[0]; i++) await sleep(60); assert.deepEqual(await st(), [false, false, null, 0]); assert.ok(await b.js('FL.sim.t<3'), 'the shift starts after the dive');
  assert.ok(await b.js('FL.seen<=FL.sim.evN&&!FL.toasts.some(q=>q.msg==="left behind")'), 'no news from the game that was left behind'); assert.deepEqual(await b.js('[__clear.length>0,[...new Set(__clear)]]'), [true, ['ride']], 'the title music does not return over the truck');
  await b.waitFor('!FL.sim.player.enter','arrival',600);
  await b.js('FL.sim.zones[1].claimed=FL.sim.zones[2].claimed=true'); await press('#corner [data-act=menu]'); await sleep(1300); assert.deepEqual(await st(), [true, false, 'start', 2]); assert.match(await b.js('document.querySelector(".slip").textContent'), /已接管 2 \/ 3/); assert.ok(await bright() > night + 4, 'claimed ground is green'); await b.shot(join(out, '34-title-thawed.png'));
  await b.down('Enter'); await b.up('Enter'); await sleep(80); assert.equal((await st())[1], true); await b.down('Space'); await b.up('Space'); assert.equal((await st())[1],true,'Space cannot skip the dive'); await b.waitFor('!FL.opening.diving','landing',400); assert.equal(await b.js('FL.sim.zones[2].claimed&&!FL.keys.size'), true); await sleep(900); assert.equal((await st())[0], false);
  await b.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }); await press('#corner [data-act=menu]'); await sleep(200); await press('[data-act=continue]'); await sleep(60); assert.equal((await st())[1],true,'locked even with reduced motion'); await b.waitFor('!FL.opening.shown','reduced motion',400);
  assert.deepEqual(b.errors, []); console.log('opening ok'); await b.close();
}
// The truck drives in and hands over, held input survives, a wrecked rig walks out of the station, and red eyes stay inside the light.
async function arrive() {
  const b = await open(url), enter = () => b.js('FL.sim.player.enter&&FL.sim.player.enter.t'), key = async k => { await b.down(k); await b.up(k); }, hud = () => b.js(`getComputedStyle(document.getElementById('left')).display!=='none'`), start = async () => { await b.js(`document.querySelector('[data-act=scenario]').click()`); await sleep(200); await key('KeyZ'); assert.ok(await b.js('FL.opening.diving')); await b.waitFor('!FL.modal && FL.sim.player.enter?.t>0','ride',500); };
  const until = async (t, n) => { for (let i = 0; i < 400; i++) { assert.deepEqual(b.errors,[]); const e = await enter(); if (e === null || e >= t) break; await sleep(12); } if (n) await b.shot(join(out, n)); };
  await sleep(700); await start(); assert.ok(await enter() >= 0); assert.equal(await hud(), false, 'no panels during the ride');
  // Runs the ride up to second t and holds it there, so that slow screenshots do not shift the moments that are checked.
  const hold = async (t, n) => { await b.js(`FL.speed=1;new Promise(done=>{const check=()=>{const e=FL.sim.player.enter;if(!e||e.t>=${t}){FL.speed=0;done(true)}else requestAnimationFrame(check)};check()})`); await sleep(120); assert.deepEqual(b.errors, []); await b.shot(join(out, n)); };
  // Measure the brightest pixel near the gate as it lights before the truck appears.
  const gate =() => b.js(`(()=>{const c=document.getElementById('game'),k=c.width/c.clientWidth,S=32*FL.cam.z,x=(2.2-FL.cam.x)*S+c.clientWidth/2,y=(34.35-FL.cam.y)*S+c.clientHeight/2,d=c.getContext('2d').getImageData((x-S)*k,(y-S)*k,2*S*k,2*S*k).data;let m=0;for(let i=0;i<d.length;i+=4)m=Math.max(m,d[i]);return m})()`), cursor = () => b.js(`getComputedStyle(document.getElementById('game')).cursor`), opacity = id => b.js(`+getComputedStyle(document.getElementById('${id}')).opacity`);
  await hold(0.7, '39a-gate.png'); assert.ok(await gate() > 90, 'no black screen: ' + await gate()); assert.equal(await cursor(), 'none');
  await hold(1.7, '39-truck.png'); assert.ok(await gate() > 90); assert.equal(await b.js('FL.sim.torch()'), null); assert.equal(await b.js('FL.sim.truckFan()'), null); await hold(3.05, '39b-quiet.png'); await hold(3.5, '39c-cab.png'); await hold(3.8, '39d-filament.png'); assert.equal(await hud(), false); await hold(4.3, '40-step-out.png'); assert.equal(await b.js('FL.sim.torch()'), null, 'the flashlight waits for the landing');
  await hold(9, '40a-cab-closes.png'); assert.equal(await enter(), null); assert.ok(await b.js('!!FL.sim.torch()')); assert.ok(await opacity('right') < 0.9, 'panels come up after the handover'); assert.notEqual(await cursor(), 'none');
  await b.js('FL.speed=1'); await sleep(1700); assert.equal(await hud(), true); assert.equal(await opacity('left'), 1); assert.ok(await b.js('FL.cam.z') < 1.3, 'the camera is back'); await b.shot(join(out, '41-handover.png'));
  await b.js('FL.sim.player.dead=.05'); for (let i = 0; i < 40 && await enter() === null; i++) await sleep(10); await until(0.75, '42-station-door.png'); await sleep(900); assert.equal(await enter(), null);
  await b.js(`document.querySelector('#corner [data-act=menu]').click()`); await sleep(300); await start(); assert.ok(await enter() > 0); await b.down('KeyD'); await sleep(60); assert.notEqual(await enter(), null, 'movement cannot skip');
  await b.waitFor('!FL.sim.player.enter && FL.sim.in.mx===1','movement after arrival',650); await b.up('KeyD');
  // A machine at the very edge of the beam: its glow must not colour the dark beside it.
  await b.js(`(()=>{const s=FL.sim;s.cheat.noWaves=s.cheat.freeze=s.cheat.god=s.cheat.air=true;s.enemies=[];s.rock.fill(0);Object.assign(s.player,{x:60,y:50})})()`); await sleep(1700); await b.mouse('mouseMoved', 1300, 465); await sleep(500);
  const red = () => b.js(`(()=>{const s=FL.sim,c=document.getElementById('game'),g=c.getContext('2d'),k=c.width/c.clientWidth,S=32*FL.cam.z,A=s.player.ang;let m=0;for(let d=4;d<8;d+=.1)for(let o=26;o<38;o+=.5){const a=A+o*Math.PI/180,x=(s.player.x+Math.cos(a)*d-FL.cam.x)*S+c.clientWidth/2,y=(s.player.y+Math.sin(a)*d-FL.cam.y)*S+c.clientHeight/2,q=g.getImageData(x*k,y*k,1,1).data;m=Math.max(m,q[0]-q[2])}return m})()`), before = await red();
  await b.js(`(()=>{const s=FL.sim,a=s.player.ang+26*Math.PI/180,e=s.spawnEnemy('runner',s.player.x+Math.cos(a)*6,s.player.y+Math.sin(a)*6,'hunt');e.phase="engage";e.locked=true;e.spot=s.t})()`); await sleep(150); assert.equal(await b.js('FL.sim.grade(FL.sim.enemies[0])'),0); assert.ok(await red() - before < 14, 'red glow in the dark'); await b.shot(join(out, '43-edge-of-light.png'));
  assert.deepEqual(b.errors, []); console.log('arrive ok'); await b.close();
}
// Size of the shift on the start page, the escort lamp with Q and the middle button, a restart, and the change to three.
async function lamp() {
  const b = await open(url), press = async k => { await b.down(k); await b.up(k); await sleep(150); }, text = q => b.js(`(document.querySelector('${q}')||{}).innerText||''`), at = (x, y) => b.js(`(()=>{const c=document.getElementById('game'),S=32*FL.cam.z;return [(${x}-FL.cam.x)*S+c.clientWidth/2,(${y}-FL.cam.y)*S+c.clientHeight/2]})()`);
  await sleep(700); assert.equal(await b.js('FL.squad'), 1); await click(b, '#squad [data-v="3"]'); assert.equal(await b.js('FL.squad'), 3); assert.match(await text('#squad'), /不能联网/); await b.shot(join(out, '38-shift-size.png'));
  await click(b, '#modal [data-act=scenario]'); await sleep(700); assert.equal(await b.js('FL.sim.squad'), 3); assert.equal(await text('#rig .esc'), ''); await press('KeyQ'); assert.match(await text('#toast'), /1 人档/);
  await click(b, '#corner [data-act=menu]'); await sleep(900); await click(b, '#squad [data-v="1"]'); await click(b, '#modal [data-act=scenario][data-v="1"]'); await sleep(700); assert.equal(await b.js('FL.sim.squad'), 1); assert.match(await text('#rig .esc'), /护航浮灯/);
  // Alone in the greenhouse sector with a machine asleep out of the light.
  await b.js(`(()=>{const s=FL.sim;s.cheat.noWaves=s.cheat.air=true;s.cheat.freeze=true;s.enemies=[];Object.assign(s.player,{x:64,y:53,bag:{core:1}});s.helper.x=64;s.helper.y=52;FL.cam.x=64;FL.cam.y=53;s.spawnEnemy('brute',59.5,57,'sleep')})()`); await b.mouse('mouseMoved', 1300, 450); await sleep(900);
  const seen = () => b.js('FL.sim.sighted(FL.sim.enemies[0])'); assert.equal(await seen(), false);
  // The pointer goes to the spot (open floor below the player), Q sends the lamp, then the player turns away again: its light alone shows the machine.
  let [x, y] = await at(61.5, 56); await b.mouse('mouseMoved', x, y); await press('KeyQ'); await b.mouse('mouseMoved', 1300, 450); await sleep(1500); assert.equal(await b.js('FL.sim.helperState()'), 'light'); await b.shot(join(out, '39-escort-lamp.png')); assert.equal(await seen(), true, await b.js('JSON.stringify([FL.sim.helper,FL.sim.helperFan(),FL.sim.enemies[0]])')); assert.match(await text('#rig .esc'), /照明/);
  [x, y] = await at(64.4, 53.4); await b.mouse('mouseMoved', x, y); await press('KeyQ'); assert.equal(await b.js('FL.sim.helper.order'), null, 'called back'); [x, y] = await at(66, 57); await b.mouse('mouseMoved', x, y); await b.mouse('mousePressed', x, y, 'middle'); await b.mouse('mouseReleased', x, y, 'middle'); await sleep(100); assert.ok(await b.js('!!FL.sim.helper.order'), 'middle button');
  // With a tool in hand Q still only puts it away.
  await b.js('FL.sim.helper.order=null;FL.tool="gun"'); await press('KeyQ'); assert.deepEqual(await b.js('[FL.tool,FL.sim.helper.order]'), [null, null]);
  await b.js('FL.sim.hurtPlayer(1e6)'); await sleep(1300); assert.equal(await b.js('FL.sim.player.saved'), true); assert.match(await text('#rig .esc'), /救援/); await b.shot(join(out, '40-restart.png')); await sleep(2600); assert.deepEqual(await b.js('[FL.sim.player.dead,FL.sim.player.bag.core,FL.sim.helper.left]'), [0, 1, 0]);
  await press('KeyH'); assert.match(await text('#sheet'), /紧急重启/); await click(b, '#squad [data-v="3"]'); await sleep(150); assert.match(await text('#squad'), /下一次来袭起改为 3 人档/); await b.shot(join(out, '41-shift-help.png')); await b.js('FL.sim.fireWave()'); assert.deepEqual(await b.js('[FL.sim.squad,FL.sim.escort()]'), [3, null]);
  assert.deepEqual(b.errors, []); console.log('lamp ok'); await b.close();
}
// --only=loop,crew runs just these parts, so that independent parts can run side by side.
const stills = () => Promise.all([campaign(), still(2, '05-stabilised.png', 1600, 900, 1, 2500), still(0, '07-sealed-1366x768.png', 1366, 768, 1, 1500), still(2, '08-stabilised-1080p-2x.png', 1920, 1080, 2, 3000)]);
async function checkDragHud(b, width) {
  const [hint, crew] = await b.js(`['hint','crew'].map(id=>{
    const el=document.getElementById(id), r=el.getBoundingClientRect();
    return {id, text:el.innerText, visible:el.checkVisibility({opacityProperty:true,visibilityProperty:true}),
      left:r.left, right:r.right, top:r.top, bottom:r.bottom, height:innerHeight};
  })`);
  assert.match(hint.text, /C 固定拐点/);
  for (const r of [hint,crew]) {
    assert.ok(r.visible && r.text && r.left>=0 && r.top>=0 && r.right<=width && r.bottom<=r.height &&
      r.right>r.left && r.bottom>r.top, 'hidden or clipped at '+width+': '+JSON.stringify(r));
  }
  const dx = Math.min(hint.right,crew.right)-Math.max(hint.left,crew.left);
  const dy = Math.min(hint.bottom,crew.bottom)-Math.max(hint.top,crew.top);
  assert.ok(dx<=0 || dy<=0, '#hint overlaps #crew at '+width+' by '+dy.toFixed(1)+'px vertically');
}

// A paused overlay fixture after the save checks. The gun chooses its own
// target. Pin a second machine's immediate and final targets for the renderer.
async function checkTargets(b, shot) {
  const locked = await b.js(`(()=>{
    const s=FL.sim;
    FL.paused=true; FL.over.hit=true; FL.zoom=0;
    Object.assign(s.cheat,{reveal:true,noWaves:true});
    Object.assign(s.player,{x:24.5,y:47.5});
    Object.assign(FL.cam,{x:24.5,y:47.1,z:1.9});
    s.enemies=[]; s.fx=[];
    const gun=s.put('gun',22,48,0), walls=[];
    for(let y=45;y<=51;y++) if(y!==48) walls.push(s.put('wall',25,y));
    const runner=s.spawnEnemy('runner',28.5,48.5,'wave');
    s.updGun(gun,1/60);
    runner.hit=0;
    const brute=s.spawnEnemy('brute',26.6,50.5,'wave');
    Object.assign(brute,{tg:walls.find(w=>w.y===50).id,pick:gun.id,bit:s.t});
    s.fx=[];
    return gun.tg===runner.id && runner.hp>0 && s.sighted(runner) && s.sighted(brute);
  })()`);
  assert.ok(locked,'gun failed to lock onto a visible live target through the gap');
  await sleep(500);
  await shot('targets');
  const colors = await b.js(`(()=>{
    const c=document.getElementById('game'), g=c.getContext('2d');
    const data=g.getImageData(c.width/2-320,c.height/2-240,640,480).data;
    const counts={wall:0,turret:0,goal:0,damage:0};
    for(let i=0;i<data.length;i+=4){
      const rgb=(data[i]<<16)|(data[i+1]<<8)|data[i+2];
      if(rgb===0xf9c986) counts.wall++;
      if(rgb===0x74fbd7) counts.turret++;
      if(rgb===0xff89be) counts.goal++;
      if(rgb===0xff5757) counts.damage++;
    }
    return counts;
  })()`);
  assert.ok(Object.values(colors).every(n=>n>15),'missing overlay pixels: '+JSON.stringify(colors));
}

async function v044() {
  const b = await open(pathToFileURL(join(root,'output','First-Shift-v0.4.4-admin.html')).href);
  const shot = name => b.shot(join(out,'v044-'+name+'.png'));
  const resize = async (width,height) => {
    await b.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    await sleep(450);
  };
  const sizes = [[1366,768],[1920,1080],[1600,900]];
  const act = (key,val) => click(b,'[data-act="'+key+'"]'+(val===undefined?'':'[data-v="'+val+'"]'));
  try {
    await b.waitFor('!!window.FL && FL.modal==="start"','title');
    await sleep(800);
    for (const [w,h] of sizes) {
      await resize(w,h); await shot('title-'+w);
    }
    await act('scenario',1);
    await b.waitFor('!FL.modal && !FL.opening.shown','campaign');
    await sleep(600);
    for (const [w,h] of sizes) {
      await resize(w,h); await shot('hud-'+w);
      const ratio = await b.js('Number(getComputedStyle(document.documentElement).getPropertyValue("--ui"))');
      assert.ok(Math.abs(ratio-(w===1366?.9:w===1600?.85:1.02))<.001,'HUD '+ratio);
    }
    const integrated = process.argv.includes('--integrated');
    if (integrated) {
      assert.ok(await b.js('typeof FL.sim.routeVia==="function" && typeof FL.sim.wrecking==="function" && FL.sim.tune.foeCount===0.9'),'missing rules layer');
    }
    const zoom = await b.js('FL.cam.z');
    await b.press('KeyH'); await act('uiSize',110);
    assert.equal(await b.js('FL.cam.z'),zoom);
    assert.equal(await b.js('Number(getComputedStyle(document.documentElement).getPropertyValue("--ui"))'),1.1);
    await act('uiSize',85); await b.press('Escape');
    await b.js(`FL.paused=true;FL.sim.cheat.free=FL.sim.cheat.anywhere=true;Object.assign(FL.sim.player,{x:17.5,y:48.5});Object.assign(FL.cam,{x:17.5,y:48.1,z:1.9});`);
    await b.press('Digit1');
    const at = (x,y) => b.js('['+x+','+y+'].map((v,i)=>(v+.5-(i?FL.cam.y:FL.cam.x))*32*FL.cam.z+(i?450:800))');
    const move = async (x,y) => b.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:(await at(x,y))[0],y:(await at(x,y))[1],buttons:1,button:'left'});
    const from = await at(12,46);
    await b.mouse('mouseMoved',...from); await b.mouse('mousePressed',...from,'left');
    const flood = await b.js('!!FL.sim.player.flood');
    for (const p of [[16,46],[16,50],[20,50]]) {await move(...p);await b.press('KeyC');}
    assert.equal(await b.js('FL.drag?.anchors.length'),3);
    assert.equal(await b.js('!!FL.sim.player.flood'),flood);
    const [x,y] = await at(20,50);
    for (const [type,buttons] of [['mousePressed',3],['mouseReleased',1]]) await b.send('Input.dispatchMouseEvent',{type,x,y,buttons,button:'right',clickCount:1});
    assert.equal(await b.js('FL.drag?.anchors.length'),2);
    await b.press('KeyC'); await move(16,46); await sleep(220);
    assert.equal(await b.js('FL.steps===null'),true,'no crossing');
    await move(20,46); await sleep(300);
    await shot('anchors');
    for (const [w,h] of sizes) {
      await resize(w,h);
      await checkDragHud(b,w);
    }
    await move(20,46); await sleep(250);
    const route = await b.js('FL.steps.map(q=>[q.x,q.y,q.dir])');
    assert.equal(route.length,17);
    await b.mouse('mouseReleased',...await at(20,46),'left');
    assert.ok(await b.js(JSON.stringify(route)+'.every(([x,y,d])=>FL.sim.look(x,y)?.dir===d)'),'placed path');
    await b.press('Escape');
    await b.js(`for(const [x,y,d] of ${JSON.stringify(route)}) {
      const s=FL.sim,q=s.planAt(x,y);
      if(q){s.dropPlan(q);s.cmdBuild('belt',x,y,d);}
      const b=s.at(x,y); b.items=[{i:'iron',p:.5,e:d}];
    }`);
    await b.mouse('mouseMoved',800,780);
    await b.js('FL.sim.cheat.reveal=true'); await sleep(450); await shot('bends');
    console.log('belt checks passed, routeVia:',await b.js('typeof FL.sim.routeVia'));
    await b.press('F2'); await act('d_save');
    await b.js(`window.original=FL.sim;window.backup=localStorage.getItem('first-shift-admin-v043');`);
    assert.ok(await b.js('!!backup && !localStorage.getItem("first-shift-save-v037-study")'));
    await shot('debug');
    for(const id of [1,2,3,'film','report','loss','ride']) {
      await b.js('document.querySelector(\'[data-act="d_preview"][data-v="'+id+'"]\').click()');
      await b.waitFor('original!==FL.sim','preview '+id);
      if(typeof id==='number') {
        await b.waitFor('FL.sim.zones['+id+'].claimed','thaw '+id);
        await sleep(1200);
      } else if (id==='film') {
        await b.waitFor('document.querySelector("#endingTrailer")?.currentTime>0 && !skipFilm.hidden','F2 trailer');
      } else if (id==='report') {
        await b.waitFor('!document.querySelector("#handoff").hidden','docket');
        for(const [w,h] of sizes){await resize(w,h); await shot('report-'+w);}
      } else if (id==='ride') {
        await b.waitFor('document.body.classList.contains("ride")','truck');
        await sleep(1900);
      } else await sleep(750);
      if (id!=='report') await shot('preview-'+id);
      if(id===3) await b.waitFor('original===FL.sim','auto return',320);
      else await b.press('Escape');
      assert.ok(await b.js('FL.sim===original && FL.paused && !FL.modal && !FL.sim.won && backup===localStorage.getItem("first-shift-admin-v043")'),'restore '+id);
    }
    await b.press('F2');
    await b.press('KeyH');
    await act('quality','native');
    assert.equal(await b.js('FL.quality.pixels===Infinity && FL.quality.mode==="native"'),true);
    await act('quality','auto');
    await b.press('Escape');
    await b.js(`FL.paused=true;const world44=FL.sim;world44.cheat.god=false;world44.claim(1);world44.updZones(6);
      Object.assign(world44.player,{x:74,y:6});Object.assign(FL.cam,{x:74,y:6,z:1.4});
      world44.hurtBuilding(world44.hq(),15);
      world44.spawnEnemy('runner',75,6,'wave');
      world44.spawnEnemy('brute',77,8,'wave');true`);
    await sleep(800); await shot('alert');
    assert.ok(await b.js('document.getElementById("attack").textContent.includes("维修站受袭") && !document.getElementById("attack").textContent.includes("100%") && document.getElementById("attack").getBoundingClientRect().bottom<=document.getElementById("toast").getBoundingClientRect().top'));
    assert.ok(await b.js('document.getElementById("eco").textContent.includes("拆除机库")'));
    await b.js('world44.hitNest(1,300)');await sleep(400);await shot('ruin');
    if (integrated) await checkTargets(b,shot);
    assert.deepEqual(b.errors,[]);
    console.log('v044 ok');
  } catch(e) {console.error(b.errors);throw e;} finally {await b.close();}
}
const parts = { opening, arrive, dark, lamp, loop, guided, works, crew, tools, stills, v044 }, only = (process.argv.find(a => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);
// A failed check ends with code 1. Any other end with a part still open means that Node ran out of work during an await.
let part = ''; process.on('exit', code => { if (part && code !== 1) console.error(`"${part}" was cut off: the browser went away while the check was waiting for it. No check failed up to there.`); });
for (const k of process.argv.includes('--play') ? ['loop'] : process.argv.includes('--works') ? ['works'] : only.length ? only : Object.keys(parts).filter(k=>k!=='v044')) { part = k; await parts[k](); part = ''; } // one after the other: input timing should not be disturbed
console.log('ok');
