// Rendering, input and HUD. Reads Sim state, writes only through Sim input / cmd* methods.
import { MAP_W, MAP_H, DX, DY, ITEMS, RECIPES, BUILD, TECH, UPGRADES, ENEMY, OBJECTIVES, GATES, SCENERY, PIPES } from './data.js';
import { SPR, RIG, C, loadArt, drawMachine, icon, beltTile, white, cold, mip } from './gfx.js';
import { PICTURES } from './sprites.js';
import { Ground } from './ground.js';
import { COPY } from './copy.js';
import { guide, yardGuide, describe, statusOf } from './guide.js';
import { Sim, DT, zoneAt } from './sim.js';
import { makeScenario, makeYard, SCENARIOS } from './scenario.js';
import { Debug } from './debug.js';

const T = 32, SAVE_KEY = 'first-shift-save-v1';
const $ = id => document.getElementById(id);
const cv = $('game'), ctx = cv.getContext('2d'), mini = $('mini'), mctx = mini.getContext('2d');
const fog = document.createElement('canvas'), fctx = fog.getContext('2d');
let ground = null;

const HOT = ['belt', 'miner', 'smelter', 'generator', 'assembler', 'unloader', 'gun', 'router', 'salvager', 'wall'];
const fmt = n => (n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(Math.floor(n)));
const clock = s => Math.floor(s / 60) + ':' + String(Math.max(0, Math.floor(s % 60))).padStart(2, '0');
const costStr = (c, sim) => Object.keys(c).map(k => `<span class="${sim && !sim.cheat.free && (sim.stock[k] || 0) < c[k] ? 'bad' : ''}">${icon('item_' + k)}${ITEMS[k].n} ${c[k]}</span>`).join(' ');

export const app = {
  sim: null, paused: false, speed: 1, cam: { x: 16, y: 35, z: 1 }, tool: null, dir: 0, sel: 0, drag: null, mouse: { x: innerWidth * 0.72, y: innerHeight * 0.5, down: false, over: false },
  keys: new Set(), modal: 'start', last: { recipe: 'ammo', filter: 'iron' }, view: { fps: 60, ms: 0 }, seen: 0, toasts: [], over: { field: '', range: false, hit: false, zone: false, load: false, id: false }, spawnK: null, spawnN: 1, endShown: false,
  g: null, // first-belt tutorial, null once it is done
};
let dbg = null;

// ---------- lifecycle ----------
// The painted map is kept while switching between states of the same map, so the thaw plays out instead of cutting.
let groundKey = '', grid = [], props = []; // buried pipes and street furniture of the current map
function newGround(s) {
  props = [...(s.Y || SCENERY).props, ...PIPES.lamps];
  const key = s.layout + ':' + s.seed; if (ground && key === groundKey) return; groundKey = key; firstPaint = true;
  ground = new Ground({ rock: s.rock, ore: s.ore, zone: zoneAt, pads: s.Z.map(z => z.pad), rects: s.Z.map(z => z.rect[0]), rails: (s.Y || SCENERY).rails, lines: (grid = [...(s.Y ? [s.Y.conduit] : SCENERY.brass).map(p => ({ kind: 'brass', p })), ...PIPES.teal.map(p => ({ kind: 'teal', p })), ...PIPES.core.map(p => ({ kind: 'core', p }))]), beds: PIPES.beds, well: PIPES.well, yard: s.Y && s.Y.view, gate: s.Y && GATES[0] }); ground.update(s, 1, true);
}
function setSim(s) {
  app.sim = s; app.sel = 0; app.tool = null; app.drag = null; app.seen = s.evN; app.toasts = []; app.endShown = s.won || s.lost; app.endAt = 0;
  app.cam.x = s.player.x + (s.Y ? 1.6 : 0); app.cam.y = s.player.y - 0.4; app.g = null; newGround(s); if (dbg) dbg.sync();
}
export function startScenario(i, seed) { const s = makeScenario(i, seed); s.grace = i === 0; setSim(s); closeModal(); app.cam.z = cv.clientWidth < 1200 ? 1 : 1.25; }
// Sample yard: 0 sealed, 1 relay warming up, 2 stabilised.
export function startYard(state = 0, keep = false) { const seen = app.read0417 && keep; setSim(makeYard(state)); app.yard = state; app.read0417 = seen; closeModal(); app.cam.z = Math.max(1, Math.min(1.7, cv.clientWidth / 1080)); }
// The single slot belongs to the full run; the yard restarts in seconds and is never saved.
const keeps = s => !s.Y && !s.lost;
export function save() { try { localStorage.setItem(SAVE_KEY, app.sim.serialize()); return true; } catch { return false; } }
export function loadSave(json) { try { const j = json || localStorage.getItem(SAVE_KEY); if (!j) return false; setSim(Sim.load(j)); closeModal(); return true; } catch (e) { console.warn('load failed', e); return false; } }
function hasSave() { try { return !!localStorage.getItem(SAVE_KEY); } catch { return false; } }
function closeModal() { document.body.classList.remove('intro'); app.modal = null; $('modal').hidden = true; }

// ---------- coordinates ----------
const scr = (x, y) => [(x - app.cam.x) * T * app.cam.z + cv.clientWidth / 2, (y - app.cam.y) * T * app.cam.z + cv.clientHeight / 2];
const wld = (sx, sy) => [(sx - cv.clientWidth / 2) / (T * app.cam.z) + app.cam.x, (sy - cv.clientHeight / 2) / (T * app.cam.z) + app.cam.y];
const mouseW = () => wld(app.mouse.x, app.mouse.y);
export const mouseWorld = mouseW;
function toolCell(type) {
  const [wx, wy] = mouseW(), s = BUILD[type].size;
  if (type === 'salvager') for (const n of app.sim.N) if (wx >= n.x - 0.5 && wx < n.x + 2.5 && wy >= n.y - 0.5 && wy < n.y + 2.5) return [n.x, n.y];
  return s === 1 ? [Math.floor(wx), Math.floor(wy)] : [Math.round(wx - s / 2), Math.round(wy - s / 2)];
}
function canWork() { const s = app.sim, p = s.player; return !p.dead && (s.cheat.anywhere || s.clean(p.x, p.y)); }

// ---------- input ----------
function setTool(t) {
  if (t && t !== 'del' && t !== 'spawn' && !app.sim.hasTech(BUILD[t].tech)) { flash('尚未解锁：' + BUILD[t].n, 'bad'); return; }
  app.tool = app.tool === t ? null : t; app.drag = null; if (app.tool) app.sel = 0;
}
export { setTool };
export function flash(msg, kind = 'info') { app.toasts.push({ msg, kind, t: 3 }); if (app.toasts.length > 5) app.toasts.shift(); }

function beltPreview() {
  const [x, y] = toolCell(app.tool), d = app.drag, key = d ? [d.x, d.y, x, y, app.dir].join() : [x, y, app.dir].join();
  if (app._pv && app._pv.key === key && app._pv.t > app.sim.t - 0.4) return app._pv;
  const path = d ? app.sim.route(d.x, d.y, x, y) : [[x, y]];
  return (app._pv = { key, t: app.sim.t, steps: path ? app.sim.planBelt(path, app.tool, app.dir) : null });
}
function placeAt(x, y, quiet) {
  const s = app.sim, t = app.tool, opt = t === 'assembler' ? { recipe: app.last.recipe } : t === 'unloader' ? { filter: app.last.filter } : t === 'sorter' ? { filter: app.last.filter } : null;
  const why = s.cmdBuild(t, x, y, app.dir, opt);
  if (why) { if (!quiet) flash(why, 'bad'); return false; }
  if (opt) { app.sel = s.at(x, y).id; app.tool = null; }
  hudDirty = true;
  return true;
}
function toolDown() {
  const s = app.sim, t = app.tool;
  if (t === 'spawn') { const [x, y] = mouseW(); for (let i = 0; i < app.spawnN; i++) s.spawnEnemy(app.spawnK, x + Math.random() - 0.5, y + Math.random() - 0.5, s.clean(x, y) ? 'wave' : 'hunt'); return; }
  if (!canWork()) { flash('只有站在融雪区里才能建造', 'bad'); return; }
  if (t === 'del') { const [x, y] = mouseW(); const w = s.cmdRemove(Math.floor(x), Math.floor(y)); if (w) flash(w, 'bad'); app.drag = { del: true }; return; }
  const [x, y] = toolCell(t);
  if (t === 'belt' || t === 'fastbelt') {
    const q = app.g && app.g.ghosts[0], near = q && Math.max(Math.abs(q.x - x), Math.abs(q.y - y)) === 1 && !s.at(x, y); app.drag = near ? { x: q.x, y: q.y } : { x, y }; return;
  }
  placeAt(x, y); if (['wall', 'gun', 'miner', 'arc'].includes(t)) app.drag = { multi: true };
}
function toolMove() {
  const d = app.drag; if (!d) return; const s = app.sim;
  if (d.del) { const [x, y] = mouseW(); s.cmdRemove(Math.floor(x), Math.floor(y)); }
  else if (d.multi && app.tool) { const [x, y] = toolCell(app.tool); placeAt(x, y, true); }
}
function toolUp() {
  const d = app.drag; app.drag = null; if (!d || d.del || d.multi || !app.tool) return;
  const [x, y] = toolCell(app.tool), s = app.sim, path = s.route(d.x, d.y, x, y);
  if (!path) { flash('找不到可行路线', 'bad'); return; }
  const steps = s.planBelt(path, app.tool, app.dir), n = s.cmdBelt(steps);
  if (!steps.length) return;
  if (n < steps.length) flash(n ? `只铺了 ${n}/${steps.length} 格，材料不足或有阻挡` : (steps.find(q => q.why) || { why: '材料不足' }).why || '材料不足', 'bad');
  if (path.length > 1) app.dir = steps[steps.length - 1].dir;
}
const threat = () => { const p = app.sim.player; return app.sim.enemies.some(e => e.mode !== 'sleep' && Math.hypot(e.x - p.x, e.y - p.y) < 11); };

function bindInput() {
  cv.addEventListener('contextmenu', e => e.preventDefault());
  cv.addEventListener('pointerdown', e => {
    window.focus(); // needed for keyboard input when embedded in an iframe
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    app.mouse.x = e.clientX; app.mouse.y = e.clientY; app.mouse.over = true; app.sim.lastInput = app.sim.t; const s = app.sim, [wx, wy] = mouseW();
    if (e.button === 2) { if (app.tool) { app.tool = null; app.drag = null; } else { const b = s.at(Math.floor(wx), Math.floor(wy)); app.sel = b ? b.id : 0; } return; }
    if (e.button === 1) { e.preventDefault(); const b = s.at(Math.floor(wx), Math.floor(wy)); if (b && !BUILD[b.type].hidden) { app.dir = b.dir; if (b.recipe) app.last.recipe = b.recipe; if (b.filter) app.last.filter = b.filter; app.tool = null; setTool(b.type); } return; }
    if (e.button !== 0) return;
    cv.setPointerCapture(e.pointerId);
    if (e.altKey && dbg && dbg.open) { s.player.x = wx; s.player.y = wy; return; }
    if (app.tool) { const r = $('build').getBoundingClientRect(); if (e.clientY < r.top || e.clientX < r.left || e.clientX > r.right) toolDown(); return; } // never build underneath the bar
    const b = s.at(Math.floor(wx), Math.floor(wy));
    if (b && !threat()) { app.sel = b.id; return; }
    app.sel = 0; app.mouse.down = true;
  });
  addEventListener('pointermove', e => { app.mouse.x = e.clientX; app.mouse.y = e.clientY; }, true); // the aim follows the pointer over HUD panels too
  cv.addEventListener('pointermove', () => { app.mouse.over = true; if (app.drag) toolMove(); });
  cv.addEventListener('pointerup', e => { if (e.button === 0) { app.mouse.down = false; toolUp(); } });
  cv.addEventListener('pointercancel', () => { app.mouse.down = false; app.drag = null; });
  cv.addEventListener('pointerleave', () => { app.mouse.over = false; });
  cv.addEventListener('wheel', e => { e.preventDefault(); app.cam.z = Math.min(2, Math.max(0.28, app.cam.z * (e.deltaY < 0 ? 1.12 : 1 / 1.12))); }, { passive: false });
  // HUD buttons act on pointerdown because their markup may be refreshed between press and release.
  const act = e => { const el = e.target.closest && e.target.closest('[data-act]'); if (!el) return; e.preventDefault(); window.focus(); doAct(el.dataset.act, el.dataset.v, el.dataset.w); };
  document.addEventListener('pointerdown', e => { if (e.button === 0 && e.target !== cv) act(e); });
  document.addEventListener('click', e => { if (e.detail === 0) act(e); });
  const typing = e => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target.type !== 'range' && e.target.type !== 'checkbox';
  // e.code keeps shortcuts working while an IME is active.
  addEventListener('keydown', e => {
    if (typing(e) || e.ctrlKey || e.metaKey) return;
    const c = e.code; if (['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Quote', 'Slash'].includes(c) && !app.modal) e.preventDefault();
    if (e.repeat) return;
    app.sim.lastInput = app.sim.t;
    if (c === 'Backquote' || c === 'F2') { e.preventDefault(); doAct('debug'); return; }
    if (app.modal) { if ((c === 'Escape' && app.modal !== 'start') || (c === 'KeyT' && app.modal === 'tech') || (c === 'KeyH' && app.modal === 'help') || app.modal === 'start' && c === 'Enter') { if (app.modal === 'start') doAct('begin'); else closeModal(); } return; }
    app.keys.add(c);
    if (e.shiftKey && /^Digit[0-3]$/.test(c) && app.sim.Y) { doAct('yard', c === 'Digit0' ? '0' : String(+c[5] - 1)); return; }
    if (/^Digit\d$/.test(c)) setTool(HOT[(+c[5] + 9) % 10]);
    else if (c === 'KeyR') { if (app.tool || !app.sel) { if (app.tool) app.dir = (app.dir + (e.shiftKey ? 3 : 1)) % 4; else app.sim.cmdReload(); } else app.sim.cmdRotate(app.sel); }
    else if (c === 'KeyX') setTool('del');
    else if (c === 'KeyB') { if (!canWork()) flash('只有站在融雪区里才能重建', 'bad'); else { const n = app.sim.cmdRebuild(); flash(n ? '重建了 ' + n + ' 座建筑' : '附近没有可重建的建筑，或材料不足', n ? 'good' : 'info'); } }
    else if (c === 'KeyT') openTech();
    else if (c === 'KeyH') openHelp();
    else if (c === 'KeyP') doAct('pause');
    else if (c === 'Space') app.sim.cmdDash();
    else if (c === 'KeyQ' || c === 'Escape') { app.tool = null; app.drag = null; app.sel = 0; }
    else if (c === 'KeyM') { app.cam.z = app.cam.z < 0.5 ? 1 : 0.3; }
  });
  addEventListener('keyup', e => app.keys.delete(e.code));
  addEventListener('blur', () => { app.keys.clear(); app.mouse.down = false; });
  addEventListener('beforeunload', () => { if (app.sim && !app.modal && keeps(app.sim)) save(); });
}
function doAct(a, v, w) {
  const s = app.sim;
  switch (a) {
    case 'tool': setTool(v); break;
    case 'help': openHelp(); break;
    case 'techPanel': openTech(); break;
    case 'debug': dbg.toggle(); break;
    case 'close': closeModal(); break;
    case 'desel': app.sel = 0; break;
    case 'pause': app.paused = !app.paused; if (dbg) dbg.sync(); break;
    case 'scenario': startScenario(+v); break;
    case 'yard': startYard(+v, w !== 'reset'); break;
    case 'begin': closeModal(); flash(COPY.hints.shiftBrief, 'good'); break;
    case 'order': openOrder(+v || 0); break;
    case 'menu': if (keeps(app.sim)) save(); openStart(); break;
    case 'continue': if (!loadSave()) flash('存档读取失败', 'bad'); break;
    case 'recipe': app.last.recipe = v; s.cmdRecipe(app.sel, v); break;
    case 'filter': app.last.filter = v; s.cmdFilter(app.sel, v); break;
    case 'keep': s.cmdKeep(app.sel, +v); break;
    case 'rotate': s.cmdRotate(app.sel); break;
    case 'remove': { const b = s.buildings.get(app.sel); if (b) { if (!canWork()) flash('只有站在融雪区里才能拆除', 'bad'); else { s.cmdRemove(b.x, b.y); app.sel = 0; } } break; }
    case 'oc': { const why = s.cmdOverclock(app.sel); if (why) flash(why, 'bad'); break; }
    case 'tech': { const why = s.cmdTech(v); if (why) flash(why, 'bad'); openTech(); break; }
    case 'up': { const why = s.cmdUpgrade(v); if (why) flash(why, 'bad'); openTech(); break; }
    case 'take': { const why = s.cmdTakeKit(v); if (why) flash(why, 'bad'); break; }
    case 'store': s.cmdStoreKit(v); break;
    case 'drop': s.cmdDrop(v); break;
    default: if (dbg) dbg.act(a, v, w);
  }
  hudDirty = true;
}

// ---------- frame ----------
let last = 0, acc = 0, hudT = 0, hudDirty = true, saveT = 0;
function readInput() {
  const s = app.sim, k = app.keys, i = s.in, on = !app.modal;
  i.mx = on ? (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0) : 0;
  i.my = on ? (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0) - (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) : 0;
  const [wx, wy] = mouseW(); i.ax = wx - s.player.x; i.ay = wy - s.player.y;
  i.fire = on && app.mouse.down && !app.tool; i.use = on && k.has('KeyE');
  if (i.mx || i.my || i.fire || i.use) s.lastInput = s.t;
}
export function stepOnce(n = 1) { for (let i = 0; i < n; i++) app.sim.step(DT); }
function frame(ms) {
  const rdt = Math.max(0, Math.min(0.1, (ms - last) / 1000 || 0)); last = ms;
  app.view.fps += ((rdt > 0 ? 1 / rdt : 60) - app.view.fps) * 0.05;
  const s = app.sim, halt = app.paused || (!!app.modal && !(app.modal === 'start' && s.Y && !PICTURES.cover)); // behind the cover the yard waits as it is
  readInput();
  if (!halt) {
    acc += rdt * app.speed; const t0 = performance.now(); let n = 0;
    while (acc >= DT) { s.step(DT); acc -= DT; n++; if (performance.now() - t0 > 28) { acc = 0; break; } }
    if (n) app.view.ms += ((performance.now() - t0) / n - app.view.ms) * 0.1;
    if ((saveT += rdt) > 20) { saveT = 0; if (keeps(s) && !app.modal) save(); }
  }
  const p = s.player, f = Math.min(1, rdt * 10); const cx = p.x + (s.Y ? 1.6 : 0); app.cam.x += (cx - app.cam.x) * f; app.cam.y += (p.y - 0.4 - app.cam.y) * f;
  draw(rdt);
  if (s.Y && !app.read0417 && s.stats.crates > 0 && !app.modal) { app.read0417 = true; openOrder(); }
  // Full map: #0417 comes with the first crate, each zone's own record with its third.
  if (!s.Y && !app.modal && s.stats.opened) { const o = s.stats.opened, seen = s.stats.records || (s.stats.records = []), i = COPY.records.findIndex((_, i) => !seen.includes(i) && (i ? o[i] >= 3 : s.stats.crates > 0)); if (i >= 0) { seen.push(i); openOrder(i); } }
  for (const e of s.events) if (e.i > app.seen) { app.seen = e.i; flash(e.msg, e.kind); }
  placeCard();
  for (const t of app.toasts) t.t -= rdt; app.toasts = app.toasts.filter(t => t.t > 0);
  if ((hudT -= rdt) <= 0 || hudDirty) { hudT = 0.12; hudDirty = false; hud(); if (dbg) dbg.tick(); }
  // A short pause before the end screen, so that the last thaw or the last hit is seen.
  if ((s.won || s.lost) && !app.endShown && !app.modal) { if (!app.endAt) app.endAt = now() + (s.won ? 3 : 1); if (now() > app.endAt) { app.endShown = true; openEnd(); } }
  requestAnimationFrame(frame);
}

// ---------- drawing ----------
const FONT = '"Microsoft YaHei UI","Microsoft YaHei","PingFang SC","Noto Sans SC",system-ui,sans-serif';
const now = () => performance.now() / 1000;
function text(str, x, y, px, c) {
  ctx.font = `700 ${Math.max(11, px)}px ${FONT}`; ctx.lineJoin = 'round'; ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(22,38,46,.92)'; ctx.strokeText(str, x, y); ctx.fillStyle = c; ctx.fillText(str, x, y);
}
// Label on an enamel plate, used for guidance so it reads on any background.
function tag(str, x, y, c = '#fff8e6', bg = C.red) {
  ctx.font = `700 13px ${FONT}`; const w = ctx.measureText(str).width + 18; ctx.fillStyle = C.ink; ctx.beginPath(); ctx.roundRect(x - w / 2 - 2, y - 14, w + 4, 28, 6); ctx.fill(); ctx.fillStyle = bg; ctx.beginPath(); ctx.roundRect(x - w / 2, y - 12, w, 24, 5); ctx.fill(); ctx.fillStyle = c; ctx.fillText(str, x, y + 0.5);
}
const pic = (c, x, y, w, h) => ctx.drawImage(mip(c, w * dpr), x, y, w, h);
// Draws a sprite with its top-left corner at (x, y), w pixels wide. Returns the height used.
function spr(k, f, x, y, w, how) { const s = SPR[k], h = w * s.h / s.w, c = s.f[f % s.f.length]; pic(how ? how(c) : c, x, y, w, h); return h; }
// Centred sprite at map scale, optionally mirrored.
function actor(k, f, x, y, S, flip, how) {
  const s = SPR[k], w = s.w / 16 * S, h = s.h / 16 * S, c = s.f[f % s.f.length]; ctx.save(); ctx.translate(x, y); if (flip) ctx.scale(-1, 1); pic(how ? how(c) : c, -w / 2, -h / 2, w, h); ctx.restore(); return h;
}
const shadow = (x, y, rx, a = 0.3) => { ctx.fillStyle = `rgba(30,38,44,${a})`; ctx.beginPath(); ctx.ellipse(x, y, rx, rx * 0.42, 0, 0, 7); ctx.fill(); };
// Frames 1..n are one walk cycle; n may be any length.
const stride = (k, d) => { const n = SPR[k].f.length - 1; return n < 1 ? 0 : 1 + Math.floor(d * n / 2) % n; };
const poses = new WeakMap(); // last seen position and facing per moving object, for animation only
function pose(o, k = 1) {
  let q = poses.get(o); if (!q) poses.set(o, (q = { x: o.x, y: o.y, left: false, d: 0, go: 0, vy: 0 }));
  const dx = o.x - q.x, dy = o.y - q.y, m = Math.hypot(dx, dy), t = now();
  // Rendering can outpace the fixed simulation step, so a still frame only counts as standing after 60 ms.
  if (m < 1e-6 && t - (q.t || 0) < 0.06) return q; q.t = t; if (Math.abs(dx) > 0.004) q.left = dx < 0; q.moving = m > 0.001; q.go += ((q.moving ? 1 : 0) - q.go) * 0.25; q.vy += ((q.moving ? dy / (m || 1) : 0) - q.vy) * 0.15; q.d += m * k; q.x = o.x; q.y = o.y; return q;
}

// ---------- particles and tracks (visual only) ----------
let parts = [], marks = [], flakes = Array.from({ length: 170 }, (_, i) => [Math.random(), Math.random(), 0.5 + Math.random(), i]), emitT = 0;
function puff(x, y, o = {}) { if (parts.length < 260) parts.push({ x, y, vx: (o.vx || 0) + (Math.random() - 0.5) * 0.3, vy: (o.vy === undefined ? -0.7 : o.vy) + (Math.random() - 0.5) * 0.2, t: 0, life: o.life || 1.5, r: o.r || 0.16, g: o.g === undefined ? 0.35 : o.g, c: o.c || '#fbf6ea', a: o.a || 0.6 }); }
function stepFx(dt, S) {
  const s = app.sim; for (const p of parts) { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.g * dt; } parts = parts.filter(p => p.t < p.life);
  for (const m of marks) m.t += dt; if (marks.length && marks[0].t > 14) marks = marks.filter(m => m.t < 14);
  if ((emitT -= dt) > 0 || S < 14) return; emitT = 0.13;
  for (const b of s.buildings.values()) if (s.active(b)) {
    if (b.type === 'smelter' && b.cur) puff(b.x + 0.62, b.y - 0.32, { r: 0.13, vx: 0.25 });
    if (b.type === 'generator' && b.fuel > 0 && Math.random() < 0.4) puff(b.x + 0.6, b.y - 0.1, { r: 0.1, c: '#cfd2cf' });
    if (b.type === 'hq' && Math.random() < 0.5) puff(b.x + 0.5, b.y - 0.6, { r: 0.12, vx: 0.2 });
    if (b.type === 'relay' && s.zones[b.zone].deploy && !app.paused) { const a = Math.random() * 6.28, r = ground.R[b.zone] * (0.86 + Math.random() * 0.1); puff(b.x + 1 + Math.cos(a) * r, b.y + 1 + Math.sin(a) * r, { r: 0.18, a: 0.45, life: 1.1 }); }
  }
  for (let z = 1; z < 4; z++) if (s.zones[z].claimed && ground.R[z] < 60) for (let i = 0; i < 5; i++) { const a = Math.random() * 6.28, r = ground.R[z]; puff(s.Z[z].pad[0] + 1 + Math.cos(a) * r, s.Z[z].pad[1] + 1 + Math.sin(a) * r, { r: 0.24, life: 1.2 }); }
  const p = s.player; if (!p.dead && p.dash > 0) for (let i = 0; i < 3; i++) puff(p.x - p.dvx * 0.5, p.y + 0.3, { vx: -p.dvx * 2.6, vy: -p.dvy * 2.6 - 0.2, r: 0.16, g: 0.7, life: 0.55, a: 0.8 });
  for (const e of s.enemies) { const q = poses.get(e); if (q && q.moving && Math.random() < 0.3) puff(e.x + (q.left ? 0.5 : -0.5), e.y - 0.3, { r: 0.06, c: '#7f8a90', life: 0.8, a: 0.45 }); }
}
function track(o, q, step, r) { if (q.moving && q.d - (q.md || 0) > step) { q.md = q.d; q.side = !q.side; if (ground.cover(o.x, o.y + 0.4)) { marks.push({ x: o.x + (q.side ? 0.13 : -0.13), y: o.y + 0.5 + (q.side ? 0.05 : -0.05), r, t: 0 }); if (marks.length > 260) marks.shift(); } } }

// ---------- jointed characters ----------
// Draws a thigh and the shin hanging from its knee. (x, y) is the ground point below the waist, cx the waist position in the image.
function leg(thigh, shin, x, y, w, h, cx, flip, hip, knee, how) {
  const put = q => pic(how ? how(q.c) : q.c, -q.at[0] * w, -q.at[1] * h, w, h);
  ctx.save(); ctx.translate(x, y); if (flip) ctx.scale(-1, 1); ctx.translate((thigh.at[0] - cx) * w, (thigh.at[1] - 1) * h); ctx.rotate(hip);
  ctx.save(); ctx.translate((shin.at[0] - thigh.at[0]) * w, (shin.at[1] - thigh.at[1]) * h); ctx.rotate(knee); put(shin); ctx.restore(); put(thigh); ctx.restore();
}
function drawPlayer(p, x, y, PS) {
  const s = app.sim, u = PS / 16, A = SPR.player, w = A.w * u, h = A.h * u, q = pose(p, 1), gy = y + PS * 0.62, left = Math.cos(p.ang) < 0, flash = p.hurt > 2.95 ? white : null, load = s.bagW() / s.bagCap();
  track(p, q, 0.55, 0.13); shadow(x, gy - u, PS * 0.56, 0.36);
  if (!RIG.player) { actor('player', q.moving ? stride('player', q.d * 2.6) : 0, x, gy - h / 2, PS, left, flash); return; }
  const cx = 0.54, R = RIG.player, a = Math.atan2(Math.sin(p.ang), Math.abs(Math.cos(p.ang))), ph = q.d * 3.1, sw = Math.sin(ph) * 0.52 * q.go, bob = Math.abs(Math.cos(ph)) * 1.1 * q.go * u + Math.sin(now() * 2.2) * 0.22 * u * (1 - q.go), dash = p.dash > 0 ? 1 : 0;
  // The lower half follows the movement direction, the upper half follows the aim.
  const legs = q.moving ? q.left : left, back = q.moving && q.left !== left, rot = a * 0.17 + (back ? -0.05 : 0.05) * q.go * (1 + load) + dash * (back ? -0.16 : 0.2);
  // Hip swing around a narrowed stance; the knee bends while that leg travels forward. Positive angles move a foot back.
  const stance = 0.2 * q.go, bend = v => Math.max(0, v) * 0.95 * q.go;
  leg(R.legR, R.shinR, x, gy - bob * 0.3, w, h, cx, legs, stance - sw - dash * 0.3, bend(Math.cos(ph)), flash); leg(R.legL, R.shinL, x, gy - bob * 0.3, w, h, cx, legs, sw - stance + dash * 0.3, bend(-Math.cos(ph)), flash);
  ctx.save(); ctx.translate(x, gy - (1 - R.body.at[1]) * h - bob); if (left) ctx.scale(-1, 1); ctx.rotate(rot);
  const P = (fx, fy) => [(fx - cx) * w, (fy - R.body.at[1]) * h], put = (r, how) => pic(how ? how(r.c) : r.c, -cx * w, -R.body.at[1] * h, w, h);
  // Aiming up moves the grip in front of the face, so both hands stay on the rifle.
  const up = Math.min(1, Math.max(0, (-a - 0.25) / 0.7)), [gx, gy0] = P(...R.fistL.at), [ux, uy] = P(0.93, 0.5), hx = gx + (ux - gx) * up, hy = gy0 + (uy - gy0) * up, ga = a - rot, kick = p.cd > 0.05 && app.sim.in.fire ? 1.6 * u : 0;
  const gun = () => {
    const [sx, sy] = P(0.72, 0.43), L = (R.fistR.at[0] - R.fistL.at[0]) * w * 1.22 - kick, fx = hx + Math.cos(ga) * L, fy = hy + Math.sin(ga) * L - u * 0.6;
    ctx.lineCap = 'round'; for (const [lw, c] of [[5.4 * u, C.ink], [3.8 * u, '#5b524b']]) { ctx.lineWidth = lw; ctx.strokeStyle = c; ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(fx, fy); if (up > 0.05) { ctx.moveTo(gx, gy0); ctx.lineTo(hx, hy); } ctx.stroke(); } ctx.lineCap = 'butt';
    ctx.save(); ctx.translate(hx, hy); ctx.rotate(ga); const G = SPR.rifle, gw = G.w * u; spr('rifle', 0, -gw * 0.17 - kick, -gw * G.h / G.w * 0.74, gw);
    if (kick && p.cd > 0.09) { ctx.fillStyle = '#fff1b8'; ctx.strokeStyle = '#f0852c'; ctx.lineWidth = u; const m = gw * 0.87; ctx.beginPath(); for (let i = 0; i < 10; i++) { const t = i * 0.628, r = (i % 2 ? 1.6 : 4.4) * u; ctx.lineTo(m + Math.cos(t) * r, -u * 3 + Math.sin(t) * r); } ctx.closePath(); ctx.fill(); ctx.stroke(); }
    ctx.restore();
    ctx.save(); ctx.translate(fx, fy); ctx.rotate(ga * 0.7); const f = R.fistR; pic(flash ? flash(f.c) : f.c, -f.at[0] * w, -f.at[1] * h, w, h); ctx.restore();
  };
  const kit = ['relay_kit', 'purifier'].find(k => p.bag[k]); if (kit) { const [bx, by] = P(0.1, 0.33); spr('item_' + kit, 0, bx - 6.4 * u, by - 7.5 * u, 11 * u); } else if (load > 0.35) { const [bx, by] = P(0.1, 0.36); spr('crate', 0, bx - 5.4 * u, by - 9 * u, 9.5 * u); if (load > 0.75) spr('crate', 0, bx - 4.4 * u, by - 15 * u, 8 * u); }
  put(R.body, flash); gun(); ctx.translate(hx - gx, hy - gy0); put(R.fistL, flash); ctx.restore();
}
function drawEnemy(e, S) {
  const s = app.sim, D = ENEMY[e.k], [x, y] = scr(e.x, e.y), q = pose(e, 1), sleep = e.mode === 'sleep', A = SPR[e.k], u = S / 16, w = A.w * u, h = A.h * u, gy = y + h * 0.5, r = D.r * S, how = e.hit > 0 ? white : null;
  track(e, q, 0.35, 0.1); shadow(x, y + h * 0.42, w * 0.46);
  if (e.k === 'runner' && RIG.runner) {
    const R = RIG.runner, bite = e.cd > D.cd * 0.62 && !sleep ? 0.3 : 0, op = sleep ? 0.16 : bite || Math.sin(now() * 9 + e.id) * 0.11 * q.go, bob = q.moving ? Math.sin(now() * 26 + e.id) * 0.35 * u : 0, tilt = q.vy * 0.22;
    ctx.save(); ctx.translate(x, y + bob); if (q.left) ctx.scale(-1, 1); ctx.rotate(tilt);
    for (const [n, a] of [['cutA', op], ['body', 0], ['cutB', -op]]) { const o = R[n]; ctx.save(); ctx.translate((o.at[0] - 0.5) * w, (o.at[1] - 0.5) * h); ctx.rotate(a); pic(how ? how(o.c) : o.c, -o.at[0] * w, -o.at[1] * h, w, h); ctx.restore(); }
    if (sleep) { ctx.fillStyle = '#eef4f8'; ctx.strokeStyle = '#5d7688'; ctx.lineWidth = u * 0.7; ctx.beginPath(); ctx.moveTo(-w * 0.36, -h * 0.3); ctx.quadraticCurveTo(-w * 0.22, -h * 0.56, 0, -h * 0.43); ctx.quadraticCurveTo(w * 0.1, -h * 0.36, w * 0.06, -h * 0.26); ctx.quadraticCurveTo(-w * 0.14, -h * 0.2, -w * 0.36, -h * 0.3); ctx.fill(); ctx.stroke(); }
    ctx.restore();
  } else if (A.file) {
    // Single painted frame: engine shake, a lean into the movement and a lunge or recoil on attack.
    const hitting = !sleep && e.cd > D.cd * 0.7 ? (e.cd / D.cd - 0.7) / 0.3 : 0, push = hitting * (e.k === 'spitter' ? -1.6 : 2.4) * u, shake = sleep ? 0 : Math.sin(now() * (q.moving ? 24 : 7) + e.id) * (q.moving ? 0.35 : 0.18) * u;
    ctx.save(); ctx.translate(x, y + h * 0.5 + shake); if (q.left) ctx.scale(-1, 1); ctx.rotate(q.vy * 0.1 + hitting * (e.k === 'brute' ? 0.09 : 0)); pic(how ? how(A.f[0]) : A.f[0], -w / 2 + push, -h, w, h); ctx.restore();
  } else actor(e.k, q.moving ? stride(e.k, q.d * 2.2) : e.k === 'boss' ? stride(e.k, now() * 3) : 0, x, y, S, q.left, how);
  if (e.hp < e.max) { ctx.fillStyle = C.ink; ctx.fillRect(x - r - 5, y - h / 2 - 11, 2 * r + 10, 7); ctx.fillStyle = C.warn; ctx.fillRect(x - r - 3, y - h / 2 - 9, (2 * r + 6) * Math.max(0, e.hp / e.max), 3); }
  if (sleep && S > 18) text('待机', x, y - h * 0.72 + Math.sin(now() * 2 + e.id) * 1.5, S * 0.26, '#dfe9f0');
  if (app.over.hit) { ctx.strokeStyle = '#f0f'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.stroke(); text(e.mode, x, gy + 7, 10, '#f9f'); }
}
function drawProp(k, X, Y, tw, th, S) {
  const [x, y] = scr(X, Y), w = SPR[k].w / 16 * S, h = SPR[k].h / 16 * S, cx = x + (tw || 1) * S / 2, by = y + (th || 1) * S, warm = !ground.cover(X + (tw || 1) / 2, Y + (th || 1) + 0.4) && (zoneAt(X, Y) ? app.sim.zones[zoneAt(X, Y)].claimed : app.sim.power.supply > 0), snow = ground.cover(X + (tw || 1) / 2, Y + (th || 1) + 0.4);
  if (k === 'tram') { ctx.fillStyle = 'rgba(30,38,44,.32)'; ctx.fillRect(cx + w * 0.3, by - h * 0.86, w * 0.34, h * 0.88); }
  pic(snow ? cold(SPR[k].f[0]) : SPR[k].f[warm ? 1 : 0], cx - w / 2, by - h + S * 0.1, w, h); if (k === 'tram' && snow) pic(SPR.tramsnow.f[0], cx - w / 2, by - h + S * 0.1, w, h);
  return warm;
}

let dpr = 1;
const layerC = document.createElement('canvas'), lctx = layerC.getContext('2d'), lightC = document.createElement('canvas'), gctx = lightC.getContext('2d');
// Source rectangle of a map-sized mask for the current view, drawn at (dx, dy) offset.
function mask(g, img, ox, oy, S, W, H, k = 1, dx = 0, dy = 0) {
  const q = img.width / MAP_W, x0 = Math.max(0, Math.floor(-ox / S)), y0 = Math.max(0, Math.floor(-oy / S)), x1 = Math.min(MAP_W, Math.ceil((W - ox) / S)), y1 = Math.min(MAP_H, Math.ceil((H - oy) / S)); if (x1 <= x0 || y1 <= y0) return;
  g.imageSmoothingEnabled = true; g.drawImage(img, x0 * q, y0 * q, (x1 - x0) * q, (y1 - y0) * q, (ox + x0 * S + dx) * k, (oy + y0 * S + dy) * k, (x1 - x0) * S * k, (y1 - y0) * S * k);
}
let firstPaint = true;
// Flow through the buried pipes: red, green, blue, width in tiles, speed.
const FLOW = { brass: [255, 200, 120, 0.12, 5], teal: [150, 215, 225, 0.1, 3.4], core: [255, 150, 70, 0.26, 2.6] };
const gridLive = (s, x, y) => { if (s.ore[Math.floor(y) * MAP_W + Math.floor(x)]) return false; const z = zoneAt(Math.floor(x), Math.floor(y)); return z ? (s.zones[z].claimed || !!s.zones[z].deploy) && !ground.cover(x, y) : s.power.supply > 0; };
function draw(dt = 0) {
  dpr = Math.min(2, window.devicePixelRatio || 1); const W = cv.clientWidth, H = cv.clientHeight;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const s = app.sim, S = T * app.cam.z, p = s.player, t = now(), [ox, oy] = scr(0, 0);
  ground.begin(); ground.update(s, app.paused ? 0 : dt); stepFx(app.paused ? 0 : dt, S);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = '#4f6779'; ctx.fillRect(0, 0, W, H); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ground.layer(ctx, false, ox, oy, S, W, H, dpr, firstPaint);
  if (layerC.width !== cv.width || layerC.height !== cv.height) { layerC.width = cv.width; layerC.height = cv.height; }
  lctx.setTransform(dpr, 0, 0, dpr, 0, 0); lctx.globalCompositeOperation = 'source-over'; lctx.clearRect(0, 0, W, H); ground.layer(lctx, true, ox, oy, S, W, H, dpr, firstPaint); lctx.globalCompositeOperation = 'destination-in'; lctx.save(); lctx.beginPath(); mask(lctx, ground.snow, ox, oy, S, W, H); lctx.restore(); lctx.globalCompositeOperation = 'source-over';
  mask(ctx, ground.wet, ox, oy, S, W, H, 1, S * 0.03, S * 0.1); ctx.drawImage(layerC, 0, 0, W, H); firstPaint = false;
  const [vx0, vy0] = wld(0, 0), [vx1, vy1] = wld(W, H), vis = (x, y, m = 2) => x > vx0 - m && x < vx1 + m && y > vy0 - m && y < vy1 + m;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const m of marks) if (vis(m.x, m.y) && ground.cover(m.x, m.y)) { const [x, y] = scr(m.x, m.y); ctx.fillStyle = `rgba(70,96,118,${0.55 * Math.min(1, (14 - m.t) / 4)})`; ctx.beginPath(); ctx.ellipse(x, y, m.r * S, m.r * S * 0.7, 0, 0, 7); ctx.fill(); }
  // Heat travelling through the floor conduit.
  if (S > 14) { ctx.lineCap = 'round'; for (const { kind, p } of grid) { const [r, g, b, w, v] = FLOW[kind]; ctx.lineWidth = S * w; for (let i = 0, run = 0; i < p.length - 1; i++) { const [ax, ay] = p[i], [bx, by] = p[i + 1], len = Math.hypot(bx - ax, by - ay); for (let d = 0; d < len; d += 0.5) { const X = ax + (bx - ax) * d / len, Y = ay + (by - ay) * d / len; if (!vis(X, Y, 1) || !gridLive(s, X, Y)) continue; const k = 0.5 + 0.5 * Math.sin((run + d) * 1.3 - t * v); ctx.strokeStyle = `rgba(${r},${g + 40 * k | 0},${b},${0.25 + 0.7 * k})`; const [x, y] = scr(X, Y), [x2, y2] = scr(X + (bx - ax) / len * 0.45, Y + (by - ay) / len * 0.45); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x2, y2); ctx.stroke(); } run += len; } } ctx.lineCap = 'butt'; }
  // The heat well breathes once its sector is thawed.
  { const [X, Y] = PIPES.well; if (S > 8 && vis(X, Y, 10) && gridLive(s, X, Y + 1)) { const [x, y] = scr(X, Y), k = 0.5 + 0.5 * Math.sin(t * 1.7); for (const [r, w, a] of [[7.1, 0.34, 0.3 + 0.4 * k], [3.9, 1.5, 0.12 + 0.16 * k], [2.5, 0.2, 0.5 + 0.4 * k]]) { ctx.strokeStyle = `rgba(255,150,60,${a})`; ctx.lineWidth = S * w; ctx.beginPath(); ctx.arc(x, y, r * S, 0, 7); ctx.stroke(); } } }

  // The build grid only matters while placing something.
  if (S > 14 && app.tool && app.tool !== 'spawn') { ctx.strokeStyle = 'rgba(22,38,46,.22)'; ctx.lineWidth = 1; ctx.beginPath(); for (let x = Math.max(0, Math.floor(vx0)); x <= Math.min(MAP_W, vx1); x++) { const X = Math.round(ox + x * S) + 0.5; ctx.moveTo(X, Math.max(0, oy)); ctx.lineTo(X, Math.min(H, oy + MAP_H * S)); } for (let y = Math.max(0, Math.floor(vy0)); y <= Math.min(MAP_H, vy1); y++) { const Y = Math.round(oy + y * S) + 0.5; ctx.moveTo(Math.max(0, ox), Y); ctx.lineTo(Math.min(W, ox + MAP_W * S), Y); } ctx.stroke(); }

  // points of interest
  for (const n of s.N) if (vis(n.x, n.y) && !s.at(n.x, n.y)) { const [x, y] = scr(n.x, n.y); shadow(x + S, y + S * 1.55, S * 0.95); for (const [a, b, z] of [[0.55, 0.75, 1], [1.4, 0.65, 1.05], [0.95, 1.2, 1.2]]) itemIcon(n.item, x + a * S, y + b * S, S * z); ctx.strokeStyle = 'rgba(247,182,63,.9)'; ctx.lineWidth = 2; ctx.setLineDash([S / 5, S / 6]); ctx.strokeRect(x + 2, y + 2, 2 * S - 4, 2 * S - 4); ctx.setLineDash([]); if (S > 14) text(COPY.landmarks.node, x + S, y + S * 2.2, S * 0.27, '#fbf6e8'); }
  for (let z = 1; z < 4; z++) for (const n of s.Z[z].nests) if (!s.zones[z].claimed && vis(...n)) { const [nx, ny] = scr(n[0], n[1]); shadow(nx, ny + S * 0.9, S * 1.7); actor('nest', Math.floor(t * 2) % 2, nx, ny, S); text(COPY.landmarks.nest, nx, ny + S * 1.8, S * 0.32, '#ffd9cf'); }
  // Exact edge of the workable area, only while building.
  const bub = s.bubble(); if (bub && app.tool) { const [x, y] = scr(bub.x, bub.y); ctx.strokeStyle = C.amber; ctx.lineWidth = 2; ctx.setLineDash([8, 6]); ctx.beginPath(); ctx.arc(x, y, bub.r * S, 0, 7); ctx.stroke(); ctx.setLineDash([]); }
  for (const g of s.ghosts) if (vis(g.x, g.y)) { const [x, y] = scr(g.x, g.y), z = BUILD[g.type].size * S; ctx.globalAlpha = 0.28; building(g.type, 0, x, y, z, g); ctx.globalAlpha = 1; ctx.strokeStyle = 'rgba(217,79,43,.8)'; ctx.setLineDash([3, 3]); ctx.lineWidth = 1; ctx.strokeRect(x + 1.5, y + 1.5, z - 3, z - 3); ctx.setLineDash([]); }

  // belts first, then their items
  const B = []; for (const b of s.buildings.values()) if (vis(b.x, b.y, 3)) B.push(b); B.sort((a, b) => a.y - b.y);
  ctx.fillStyle = 'rgba(30,38,44,.34)'; for (const b of B) if (b.items) { const [x, y] = scr(b.x, b.y); ctx.fillRect(x + S * 0.1, y + S * 0.2, S, S); }
  for (const b of B) if (b.items) {
    const [x, y] = scr(b.x, b.y), act = s.active(b); ctx.globalAlpha = act ? 1 : 0.75; belt(b.type, b.dir, feeds(s, b), act ? s.t : 0, x, y, S); ctx.globalAlpha = 1;
    if (app.over.load) { ctx.fillStyle = `hsla(${120 - Math.min(3, b.items.length) * 40},70%,45%,.5)`; ctx.fillRect(x, y, S, S); }
  }
  if (S > 7) for (const b of B) if (b.items) for (const it of b.items) { const d = it.p < 0.5 ? it.e : b.dir, [x, y] = scr(b.x + 0.5 + DX[d] * (it.p - 0.5), b.y + 0.5 + DY[d] * (it.p - 0.5)); shadow(x, y + S * 0.15, S * 0.24, 0.4); itemIcon(it.i, x, y - S * 0.04, S * 0.56); }

  // Everything that stands on the ground, back to front.
  const Q = []; for (const b of B) if (!b.items) Q.push([b.y + BUILD[b.type].size - (BUILD[b.type].size === 1 ? 0.35 : 0), () => drawBuilding(b, S)]);
  for (const [k, X, Y, w, h] of props) if (vis(X, Y, 7)) Q.push([Y + (h || 1), () => drawProp(k, X, Y, w, h, S)]);
  for (let z = 1; z < 4; z++) { const Z = s.Z[z]; if (s.zones[z].claimed || s.zones[z].deploy || !vis(...Z.pad, 4)) continue; const [x, y] = scr(Z.pad[0] + 1, Z.pad[1] + 1); Q.push([Z.pad[1] + 1.7, () => { shadow(x, y + S * 0.8, S * 1.2); actor('pad', Math.floor(t * 2) % 3, x, y + S * 0.35, S * 0.85); const w = SPR.relay.w / 16 * S; spr('relay', 0, x - w / 2, y + S * 0.95 - w * SPR.relay.h / SPR.relay.w, w, cold); }]); }
  for (const c of s.crates) if (vis(c.x, c.y)) Q.push([c.y + 0.5, () => { const [x, y] = scr(c.x, c.y); shadow(x, y + S * 0.45, S * 0.66); actor(c.safe ? 'safe' : 'crate', 0, x, y, S, false, ground.cover(c.x, c.y) ? null : null); if (ground.cover(c.x, c.y)) { ctx.fillStyle = '#f1f6f9'; ctx.strokeStyle = '#5d7688'; ctx.lineWidth = S * 0.04; ctx.beginPath(); ctx.ellipse(x - S * 0.08, y - S * 0.5, S * 0.42, S * 0.13, -0.06, 0, 7); ctx.fill(); ctx.stroke(); } }]);
  for (const e of s.enemies) if (vis(e.x, e.y)) Q.push([e.y + ENEMY[e.k].r, () => drawEnemy(e, S)]);
  if (!p.dead) Q.push([p.y + 0.55, () => { const [x, y] = scr(p.x, p.y); drawPlayer(p, x, y, Math.max(S, 20)); }]);
  Q.sort((a, b) => a[0] - b[0]); for (const q of Q) q[1]();
  if (S > 14) for (const b of B) { const m = BUILD[b.type].hp; if (b.hp < m - 0.5) { const [x, y] = scr(b.x, b.y), w = BUILD[b.type].size * S - 6; ctx.fillStyle = C.ink; ctx.fillRect(x + 1, y, w + 4, 7); ctx.fillStyle = b.hp / m > 0.5 ? C.green : C.warn; ctx.fillRect(x + 3, y + 2, w * b.hp / m, 3); } }
  for (const d of s.drops) if (vis(d.x, d.y)) { const [x, y] = scr(d.x, d.y), up = Math.sin(performance.now() / 260 + d.x * 5) * S * 0.06; shadow(x, y + S * 0.3, S * 0.28); if (d.bag) actor('lostbag', 0, x, y, S * 0.8); itemIcon(d.i, x, y - (d.bag ? S * 0.6 : 0) + up, S * 0.66); if (S > 18 && d.n > 1) text('×' + d.n, x + S * 0.45, y, S * 0.3, '#fff'); }
  for (const b of s.buildings.values()) if (b.dr) for (const d of b.dr) if (d.s) { const h = s.hq(); if (!h) break; const k = d.s === 1 ? d.p : 1 - d.p, X = b.x + 1 + (h.x + 1.5 - b.x - 1) * k, Y = b.y + 1 + (h.y + 1.5 - b.y - 1) * k; if (!vis(X, Y)) continue; const [x, y] = scr(X, Y); shadow(x, y + S * 0.7, S * 0.4); actor('dronelet', Math.floor(s.t * 16), x, y, S); if (d.cargo) itemIcon(Object.keys(d.cargo)[0], x, y + S * 0.42, S * 0.45); }
  for (const p of parts) if (vis(p.x, p.y)) { const [x, y] = scr(p.x, p.y), k = 1 - p.t / p.life; ctx.globalAlpha = p.a * k; ctx.fillStyle = p.c; ctx.beginPath(); ctx.arc(x, y, p.r * S, 0, 7); ctx.fill(); } ctx.globalAlpha = 1;

  lights(W, H, S, ox, oy, vis, B);
  for (const b of s.bullets) { const [x, y] = scr(b.x, b.y - 0.35), [x2, y2] = scr(b.x - b.vx * 0.022, b.y - 0.35 - b.vy * 0.022); ctx.lineCap = 'round'; ctx.strokeStyle = b.foe ? '#2b6d78' : '#c4531d'; ctx.lineWidth = Math.max(3, S * (b.foe ? 0.3 : 0.15)); ctx.beginPath(); ctx.moveTo(x2, y2); ctx.lineTo(x, y); ctx.stroke(); ctx.strokeStyle = b.foe ? '#b9f0ee' : '#fff0b4'; ctx.lineWidth = Math.max(1.5, S * (b.foe ? 0.16 : 0.07)); ctx.stroke(); ctx.lineCap = 'butt'; }
  if (!p.dead) {
    const [x, y] = scr(p.x, p.y), PS = Math.max(S, 20);
    if (p.use > 0) { const u = s.useTarget(); if (u) { const [ux, uy] = u.k === 'crate' ? scr(u.o.x, u.o.y) : scr(s.Z[u.z].pad[0] + 1, s.Z[u.z].pad[1] + 1), r = PS * (u.k === 'crate' ? 0.85 : 1.5); ctx.strokeStyle = C.ink; ctx.lineWidth = 9; ctx.beginPath(); ctx.arc(ux, uy, r, 0, 7); ctx.stroke(); ctx.strokeStyle = C.amber; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(ux, uy, r, -1.57, -1.57 + 6.283 * p.use / u.time); ctx.stroke(); } }
    if (p.reload > 0) { const X = x - PS * 0.5, Y = y - PS * 1.42; ctx.fillStyle = C.ink; ctx.fillRect(X - 2, Y - 2, PS + 4, 8); ctx.fillStyle = C.amber; ctx.fillRect(X, Y, PS * (1 - p.reload), 4); text('换弹', x, Y - 10, 11, '#fff8e6'); }
  }
  for (const f of s.fx) {
    const [x, y] = scr(f.x, f.y);
    if (f.k === 'line') { const [a, b] = scr(f.x2, f.y2); for (const [w, c] of [[(f.w || 1.5) + 3, 'rgba(150,60,20,.55)'], [f.w || 1.8, '#fff0b4']]) { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(x, y - S * 0.2); ctx.lineTo(a, b); ctx.stroke(); } }
    else if (f.k === 'boom') { const k = Math.max(0, Math.min(1, f.t * 3)); ctx.globalAlpha = k; for (let i = 0; i < 9; i++) { const a = i * 0.7 + f.x * 7, d = (1 - k) * S * 1.1, z = S * 0.17 * k + 1; ctx.fillStyle = i % 3 ? '#5f7a8a' : C.amber; ctx.strokeStyle = C.ink; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.rect(x + Math.cos(a) * d - z / 2, y + Math.sin(a) * d - z / 2, z, z); ctx.fill(); ctx.stroke(); } ctx.globalAlpha = 1; }
    else if (f.k === 'ring') { ctx.globalAlpha = Math.min(1, f.t); ctx.strokeStyle = C.amberL; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(x, y, S * (1.4 - f.t) * 22, 0, 7); ctx.stroke(); ctx.globalAlpha = 1; }
  }
  drawFog(W, H, S, ox, oy);
  for (const q of flakes) { const X = ((q[0] * W + t * 14 * q[2] - app.cam.x * S * 0.9) % W + W) % W, Y = ((q[1] * H + t * 34 * q[2] - app.cam.y * S * 0.9) % H + H) % H, [wx, wy] = wld(X, Y); if (wx < 0 || wy < 0 || wx > MAP_W || wy > MAP_H || !ground.cover(wx, wy)) continue; ctx.fillStyle = 'rgba(248,251,253,.85)'; ctx.beginPath(); ctx.arc(X + Math.sin(t + q[3]) * 5, Y, 1 + q[2] * 1.1, 0, 7); ctx.fill(); }
  if (S > 14) for (const b of B) drawAlert(b, S);
  for (let z = 1; z < 4; z++) if (!s.zones[z].claimed && !s.zones[z].deploy && vis(...s.Z[z].pad)) { const [x, y] = scr(s.Z[z].pad[0] + 1, s.Z[z].pad[1] + 1); if (S > 14) text(p.bag[s.Z[z].kit] ? BUILD.relay.n + ' · 未启用' : COPY.landmarks.pad + ' · 需要' + ITEMS[s.Z[z].kit].n, x, y + S * 1.5, S * 0.27, '#fbf6e8'); }
  for (const f of s.fx) if (f.k === 'text') { const [x, y] = scr(f.x, f.y - (1.1 - f.t) * 0.9); ctx.globalAlpha = Math.min(1, f.t * 2); text(f.s, x, y, 13, '#fff8e6'); ctx.globalAlpha = 1; }
  if (app.g && !app.modal) drawGuide(S, W, H);
  drawTool(S); drawOverlays(S, vx0, vy0, vx1, vy1);
  // compass home while in frozen land
  if (!p.dead && !s.clean(p.x, p.y) && Math.hypot(16.5 - p.x, 35.5 - p.y) > (s.Y ? 42 : 10)) { const [x, y] = scr(p.x, p.y), d = Math.hypot(16.5 - p.x, 35.5 - p.y), a = Math.atan2(35.5 - p.y, 16.5 - p.x), R = 92; arrow(x + Math.cos(a) * R, y + Math.sin(a) * R, a, 11, C.brassL); text(BUILD.hq.n + ' ' + Math.round(d) + ' 格', x + Math.cos(a) * (R + 46), y + Math.sin(a) * (R + 24), 12, '#fbf6e8'); }
  if (p.dead) { ctx.fillStyle = 'rgba(28,42,52,.5)'; ctx.fillRect(0, 0, W, H); text(COPY.hints.playerRespawn, W / 2, H / 2 - 16, 20, '#fff8e6'); text(Math.ceil(p.dead) + ' 秒', W / 2, H / 2 + 18, 24, C.amber); }
  if (app.paused) text('已暂停，按 P 继续', W / 2, 150, 18, C.amberL);
}
// Morning light: a multiply pass with warm and cold ambience, brightened around lamps, then small additive cores.
function lights(W, H, S, ox, oy, vis, B) {
  const s = app.sim, p = s.player, q = 0.25, t = now(), w = Math.ceil(W * q), h = Math.ceil(H * q); if (lightC.width !== w || lightC.height !== h) { lightC.width = w; lightC.height = h; }
  gctx.globalCompositeOperation = 'source-over'; gctx.clearRect(0, 0, w, h); mask(gctx, ground.snow, ox, oy, S, W, H, q); gctx.globalCompositeOperation = 'source-in'; gctx.fillStyle = '#b4c5dd'; gctx.fillRect(0, 0, w, h);
  const area = z => { const [X, Y, zw, zh] = s.Z[z].rect[0]; gctx.fillRect((ox + X * S) * q, (oy + Y * S) * q, zw * S * q, zh * S * q); };
  gctx.globalCompositeOperation = 'source-atop'; gctx.fillStyle = '#aecbd6'; area(2); gctx.fillStyle = '#aab6d4'; area(3); gctx.globalCompositeOperation = 'destination-over'; gctx.fillStyle = '#dfe6d6'; area(2); gctx.fillStyle = '#ecd8c6'; area(3); gctx.fillStyle = '#ece2d4'; gctx.fillRect(0, 0, w, h); gctx.globalCompositeOperation = 'lighter';
  const core = [], L = (x, y, r, a, c = '255,176,84', k = 0.5) => { const [X, Y] = scr(x, y), g = gctx.createRadialGradient(X * q, Y * q, 0, X * q, Y * q, r * S * q); g.addColorStop(0, `rgba(${c},${a})`); g.addColorStop(1, `rgba(${c},0)`); gctx.fillStyle = g; gctx.fillRect((X - r * S) * q, (Y - r * S) * q, 2 * r * S * q, 2 * r * S * q); if (k) core.push([X, Y, r * S * k, a, c]); };
  const fl = i => 0.9 + 0.1 * Math.sin(t * 9 + i * 3) * Math.sin(t * 5.3 + i);
  for (const b of B) if (s.active(b)) {
    if (b.type === 'smelter' && b.cur) L(b.x + 1, b.y + 1.65, 2.7, 0.6 * fl(b.id), '255,140,50', 0.62);
    else if (b.type === 'generator' && b.fuel > 0) L(b.x + 1.5, b.y + 1.5, 1.6, 0.35, undefined, 0.4);
    else if (b.type === 'hq') L(b.x + 2.1, b.y + 2.4, 3.4, 0.5, undefined, 0.4);
    else if (b.type === 'relay') { const d = s.zones[b.zone].deploy, on = d ? 0.55 + 0.45 * Math.abs(Math.sin(t * 3)) : 1; L(b.x + 1, b.y - 0.1, d ? 9 : 8, 0.55 * on, '255,190,96', 0.28); }
  }
  for (const [k, X, Y, tw, th] of props) if (vis(X, Y, 8) && !ground.cover(X + (tw || 1) / 2, Y + (th || 1) + 0.4) && s.zones[zoneAt(X, Y)].claimed && (zoneAt(X, Y) || s.power.supply > 0)) { if (k === 'lamp') L(X + 0.5, Y - 1.4, 4.6, 0.5, undefined, 0.3); else L(X + 1.5, Y + 5.4, 3, 0.5, undefined, 0.45); }
  { const [X, Y] = PIPES.well; if (vis(X, Y, 14) && gridLive(s, X, Y + 1)) L(X, Y, 10, 0.4 + 0.12 * Math.sin(t * 1.7), '255,140,60', 0.5); }
  for (const e of s.enemies) if (e.mode !== 'sleep' && vis(e.x, e.y)) L(e.x, e.y, 1.5, 0.4, '255,70,50', 0.6);
  if (!p.dead) { const [x, y] = scr(p.x, p.y - 0.8), r = 6 * S * q, g = gctx.createRadialGradient(x * q, y * q, 0, x * q, y * q, r); g.addColorStop(0, 'rgba(255,205,130,.13)'); g.addColorStop(1, 'rgba(255,205,130,0)'); gctx.fillStyle = g; for (const k of [0.2, 0.28, 0.36, 0.44]) { gctx.beginPath(); gctx.moveTo(x * q, y * q); gctx.arc(x * q, y * q, r, p.ang - k, p.ang + k); gctx.closePath(); gctx.fill(); } L(p.x, p.y - 0.4, 2, 0.25, undefined, 0); }
  for (const b of s.bullets) if (!b.foe) L(b.x, b.y - 0.35, 0.9, 0.35, undefined, 0);
  ctx.globalCompositeOperation = 'multiply'; ctx.imageSmoothingEnabled = true; ctx.drawImage(lightC, 0, 0, w / q, h / q); ctx.globalCompositeOperation = 'screen';
  for (const [x, y, r, a, c] of core) { const g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, `rgba(${c},${a * 0.62})`); g.addColorStop(1, `rgba(${c},0)`); ctx.fillStyle = g; ctx.fillRect(x - r, y - r, 2 * r, 2 * r); } ctx.globalCompositeOperation = 'source-over';
}
function drawFog(W, H, S, ox, oy) {
  const s = app.sim; if (s.cheat.reveal) return; const q = 0.25, fw = Math.ceil(W * q), fh = Math.ceil(H * q); if (fog.width !== fw || fog.height !== fh) { fog.width = fw; fog.height = fh; }
  fctx.globalCompositeOperation = 'source-over'; fctx.clearRect(0, 0, fw, fh); if (s.zones.every(z => z.claimed) && Math.min(...ground.R) > 80) return;
  mask(fctx, ground.snow, ox, oy, S, W, H, q); fctx.globalCompositeOperation = 'source-in'; const g0 = fctx.createLinearGradient(0, 0, fw, fh); g0.addColorStop(0, 'rgba(120,144,166,.94)'); g0.addColorStop(1, 'rgba(96,121,144,.94)'); fctx.fillStyle = g0; fctx.fillRect(0, 0, fw, fh); fctx.globalCompositeOperation = 'destination-out';
  const hole = (wx, wy, r, k = 0.6) => { const [x, y] = scr(wx, wy), g = fctx.createRadialGradient(x * q, y * q, r * S * q * k, x * q, y * q, r * S * q); g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)'); fctx.fillStyle = g; fctx.beginPath(); fctx.arc(x * q, y * q, r * S * q, 0, 7); fctx.fill(); };
  if (!s.player.dead) hole(s.player.x, s.player.y, s.Y ? 17 : 12.5, s.Y ? 0.5 : 0.6);
  const b = s.bubble(); if (b) hole(b.x, b.y, 17); for (const d of s.drops) if (d.bag) hole(d.x, d.y, 2.5);
  ctx.imageSmoothingEnabled = true; ctx.drawImage(fog, 0, 0, fw / q, fh / q);
  // zone names stay readable through the blizzard as navigation landmarks
  for (let z = 1; z < 4; z++) if (!s.zones[z].claimed && Math.hypot(s.Z[z].pad[0] - s.player.x, s.Z[z].pad[1] - s.player.y) >= 13) { const [x, y] = scr(s.Z[z].pad[0] + 1, s.Z[z].pad[1] - 1.6); text('▼ ' + s.Z[z].n + ' · ' + COPY.landmarks.pad, x, y, 14, '#eef4f8'); }
}
function arrow(x, y, a, r, c) { ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.beginPath(); ctx.moveTo(r, 0); ctx.lineTo(-r * 0.7, -r * 0.8); ctx.lineTo(-r * 0.25, 0); ctx.lineTo(-r * 0.7, r * 0.8); ctx.closePath(); ctx.lineWidth = 4; ctx.lineJoin = 'round'; ctx.strokeStyle = C.ink; ctx.stroke(); ctx.fillStyle = c; ctx.fill(); ctx.restore(); }
function itemIcon(i, x, y, w) { if (w < 7) { ctx.fillStyle = ITEMS[i].c; ctx.fillRect(x - w / 3, y - w / 3, w / 1.5, w / 1.5); } else spr('item_' + i, 0, x - w / 2, y - w / 2, w); }
// Bit k is set when the tile is fed by something moving in direction k.
function feeds(s, b) {
  let m = 0; for (let k = 0; k < 4; k++) { if (k === (b.dir + 2) % 4) continue; const n = s.at(b.x - DX[k], b.y - DY[k]); if (n && (n.items ? n.dir === k : k === b.dir || n.type === 'junction' || n.type === 'router' || n.type === 'sorter')) m |= 1 << k; }
  return m;
}
function belt(type, d, mask, t, x, y, S) {
  const fast = type === 'fastbelt', f = Math.floor(t * (fast ? 4 : 2) * app.sim.tune.beltSpeed * 16) % 8, X = Math.round(x * dpr) / dpr, Y = Math.round(y * dpr) / dpr; pic(beltTile(fast, d, mask, f), X, Y, Math.round((x + S) * dpr) / dpr - X, Math.round((y + S) * dpr) / dpr - Y);
}
// Painted gantry with a claw that lowers on its cable while the machine works.
function salvager(x, by, w, f, b, how) {
  const A = SPR.salvager, R = RIG.salvager, h = w * A.h / A.w, y = by - h, k = f ? 0.5 - 0.5 * Math.cos(app.sim.t * 2.6 + (b.id || 0)) : 0, dy = k * h * 0.17, put = (q, oy) => pic(how ? how(q.c) : q.c, x, y + oy, w, h);
  if (dy > 1) for (const [lw, c] of [[w * 0.045, C.ink], [w * 0.02, C.ironL]]) { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(x + w / 2, y + h * 0.36); ctx.lineTo(x + w / 2, y + h * 0.42 + dy); ctx.stroke(); }
  put(R.claw, dy); put(R.body, 0);
}
// Shared by placed buildings, ruins awaiting rebuild, the tutorial belt and the placement preview.
function building(type, f, x, y, w, b, how) {
  if (type === 'belt' || type === 'fastbelt') { belt(type, b.dir || 0, 1 << (b.dir || 0), 0, x, y, w); return; }
  const n = BUILD[type].size, S = w / n, sw = SPR[type].w / 16 * S; const dh = sw * SPR[type].h / SPR[type].w; if (SPR[type].file && drawMachine(ctx, type, x + (w - sw) / 2, y + w - dh + S * 0.06, sw, dh, f > 0, app.sim.t + (b.id || 0), how)) { if (type === 'assembler' && b.recipe) itemIcon(RECIPES[b.recipe].out[0], x + w * 0.5, y + w * 0.7, w * 0.3); return; }
  if (type === 'salvager' && RIG.salvager) { salvager(x + (w - sw) / 2, y + w + S * 0.06, sw, f, b, how); return; }
  spr(type, f, x + (w - sw) / 2, y + w - sw * SPR[type].h / SPR[type].w + (n > 1 ? S * 0.06 : S * 0.04), sw, how);
  if (type === 'gun') { ctx.save(); ctx.translate(x + w / 2, y + w * 0.36); ctx.rotate(b.ang || 0); if (SPR.gun_barrel.file) spr('gun_barrel', 0, -w * 0.29, -w * 0.265, w * 1.35); else spr('gun_barrel', 0, -w * 0.36, -w * 0.33, w * 1.3); ctx.restore(); }
  if (type === 'unloader' && b.filter) itemIcon(b.filter, x + w / 2, y + w / 2, w * 0.68);
  if (type === 'sorter' && b.filter) itemIcon(b.filter, x + w / 2, y + w * 0.4, w * 0.55);
  if (type === 'assembler' && b.recipe) itemIcon(RECIPES[b.recipe].out[0], x + w * 0.5, y + w * 0.62, w * 0.32);
}
const running = (s, b) => (b.type === 'generator' ? b.fuel > 0 : b.type === 'smelter' || b.type === 'assembler' ? !!b.cur && b.st === 'ok' : b.type === 'miner' ? b.want : b.type === 'repair' || b.type === 'arc' ? s.power.sat >= 0.3 : b.st === 'ok');
function drawBuilding(b, S) {
  const s = app.sim, D = BUILD[b.type], [x, y] = scr(b.x, b.y), w = D.size * S, act = s.active(b), n = SPR[b.type].f.length, over = app.sel === b.id || (app.mouse.over && (([mx, my]) => mx >= b.x && my >= b.y && mx < b.x + D.size && my < b.y + D.size)(mouseW()));
  ctx.fillStyle = 'rgba(30,38,44,.32)'; ctx.beginPath(); if (b.type === 'relay') ctx.ellipse(x + w / 2 + S * 0.1, y + w * 0.86, w * 0.6, w * 0.22, 0, 0, 7); else ctx.roundRect(x + S * 0.1, y + S * 0.25, w + S * 0.12, w - S * 0.1, S * 0.12); ctx.fill();
  building(b.type, act && (n > 1 || SPR[b.type].file) && running(s, b) ? 1 + (Math.floor(s.t * 8) + b.id) % Math.max(1, n - 1) : 0, x, y, w, b, act && !(b.type === 'arc' && SPR.arc.file && !running(s, b)) ? (b.hitT > s.t - 0.07 ? white : null) : cold);
  if (S > 11) {
    if (b.type === 'gun' && b.ar > 0) { ctx.fillStyle = C.red; ctx.fillRect(x + 2, y + w - 5, 5, 3); }
    if (b.type === 'router' && b.item) itemIcon(b.item, x + w / 2, y + w / 2, w * 0.5);
    if (over && b.prog > 0 && D.size > 1) { ctx.fillStyle = C.ink; ctx.fillRect(x + 4, y + w + 4, w - 8, 7); ctx.fillStyle = C.amber; ctx.fillRect(x + 6, y + w + 6, (w - 12) * Math.min(1, b.prog), 3); }
    if (b.oc) { ctx.strokeStyle = '#58aeb0'; ctx.lineWidth = 3; ctx.strokeRect(x + 1.5, y + 1.5, w - 3, w - 3); }
    if (b.type === 'relay') { const d = s.zones[b.zone].deploy, k = d ? d.t / d.dur : s.zones[b.zone].stab / 100; if (d || k < 1) { const bw = S * 2.2, X = x + w / 2 - bw / 2, Y = y + w + S * 0.2; ctx.fillStyle = C.ink; ctx.beginPath(); ctx.roundRect(X - 3, Y - 3, bw + 6, 13, 4); ctx.fill(); ctx.fillStyle = d ? C.amber : C.green; ctx.fillRect(X, Y, bw * k, 7); if (S > 18) text(d ? `接管中 ${Math.ceil(d.dur - d.t)}` : `稳固 ${Math.floor(k * 100)}%`, x + w / 2, Y + 21, 13, '#fff8e6'); } }
    if (b.type === 'hq' && S > 16) text(BUILD.hq.n, x + w / 2, y + w + S * 0.35, S * 0.32, '#fbf6e8');
  }
}
// Problem badge: what a machine is missing, shown right on top of it.
function drawAlert(b, S) {
  const s = app.sim; let ic = null, bad = false;
  if (b.items) { if (!b.items.length || b.items[0].p < 1 || s.at(b.x + DX[b.dir], b.y + DY[b.dir])) return; ic = 'ic_alert'; bad = true; }
  else if (b.type === 'gun') { if (b.nr + b.ar > 0) return; ic = 'item_ammo'; bad = true; }
  else if (b.st === 'noin') { if (b.type === 'smelter') return; ic = b.miss ? 'item_' + b.miss : 'ic_alert'; bad = b.type === 'generator'; }
  else if (b.st === 'nopower') { ic = 'ic_power'; bad = true; }
  else if (b.st === 'nohq' || b.st === 'norecipe') { ic = 'ic_alert'; bad = true; }
  else if (b.st === 'full') ic = 'ic_alert';
  if (!ic || !s.active(b)) return;
  const [x, y] = scr(b.x + BUILD[b.type].size, b.y), r = Math.max(9, S * 0.3), cy = y + Math.sin(performance.now() / 220) * 1.5; ctx.fillStyle = 'rgba(12,15,21,.92)'; ctx.strokeStyle = bad ? '#ff5b4a' : '#ffc83d'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x - r * 0.4, cy + r * 0.3, r, 0, 7); ctx.fill(); ctx.stroke(); spr(ic, 0, x - r * 0.4 - r * 0.68, cy + r * 0.3 - r * 0.68, r * 1.36);
}
function drawGuide(S, W, H) {
  const g = app.g, s = app.sim, k = 0.5 + 0.5 * Math.sin(performance.now() / 260); if (g.dead) return;
  const drag = app.drag && !app.drag.multi && !app.drag.del;
  if (!drag) for (const q of g.ghosts) { const [x, y] = scr(q.x, q.y), w = BUILD[q.type].size * S; ctx.globalAlpha = 0.45 + 0.25 * k; building(q.type, 0, x, y, w, { dir: q.dir, ...q.opt }); ctx.globalAlpha = 1; ctx.strokeStyle = `rgba(255,216,92,${0.5 + 0.5 * k})`; ctx.lineWidth = 2; ctx.setLineDash([5, 4]); ctx.strokeRect(x + 1, y + 1, w - 2, w - 2); ctx.setLineDash([]); }
  if (!g.at) return;
  const [ax, ay, aw, ah] = g.at, [x, y] = scr(ax, ay), w = aw * S, h = ah * S, cx = x + w / 2, cy = y + h / 2, m = 70, off = cx < m || cx > W - m || cy < 90 || cy > H - 190;
  if (off) { // target outside the view: arrow at the edge
    const p = s.player, a = Math.atan2(cy - H / 2, cx - W / 2), hw = W / 2 - 330, hh = H / 2 - 210, t = Math.min(Math.abs(hw / (Math.cos(a) || 1e-6)), Math.abs(hh / (Math.sin(a) || 1e-6))), X = W / 2 + Math.cos(a) * Math.max(120, t), Y = H / 2 - 20 + Math.sin(a) * Math.max(110, t);
    arrow(X + Math.cos(a) * k * 6, Y + Math.sin(a) * k * 6, a, 16, '#ffd15c'); const str = `${g.label || '目标'} · ${Math.round(Math.hypot(ax + aw / 2 - p.x, ay + ah / 2 - p.y))} 格`; ctx.font = `600 13px ${FONT}`; tag(str, X - Math.cos(a) * (ctx.measureText(str).width / 2 + 34), Y - Math.sin(a) * 34); return;
  }
  if (g.drop) { const [dx, dy] = scr(g.drop[0] + 0.5, g.drop[1] + 0.5); tag('拖到这里松开', dx, dy + S * 0.9, '#04202b', '#6fd3ff'); }
  if (drag) return;
  const o = 4 + k * 4, L = Math.min(w, h) * 0.3; ctx.strokeStyle = '#ffd15c'; ctx.lineWidth = 3; ctx.beginPath();
  for (const [px, py, dx, dy] of [[x - o, y - o, 1, 1], [x + w + o, y - o, -1, 1], [x - o, y + h + o, 1, -1], [x + w + o, y + h + o, -1, -1]]) { ctx.moveTo(px + dx * L, py); ctx.lineTo(px, py); ctx.lineTo(px, py + dy * L); } ctx.stroke();
  arrow(cx, y - 20 - k * 7, Math.PI / 2, 12, '#ffd15c'); if (g.label) tag(g.label, cx, y - 48 - k * 7);
}
function drawTool(S) {
  const s = app.sim, t = app.tool; if (!app.mouse.over) return;
  const circle = (x, y, r, c) => { const [a, b] = scr(x, y); ctx.strokeStyle = c; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(a, b, r * S, 0, 7); ctx.stroke(); };
  const sel = s.buildings.get(app.sel); if (sel) { const [x, y] = scr(sel.x, sel.y), w = BUILD[sel.type].size * S; ctx.strokeStyle = '#ffd84a'; ctx.lineWidth = 2; ctx.strokeRect(x, y, w, w); if (BUILD[sel.type].range) circle(...s.mid(sel), BUILD[sel.type].range, 'rgba(255,216,74,.6)'); }
  if (!t || t === 'spawn') return;
  if (t === 'del') { const [wx, wy] = mouseW(), b = s.at(Math.floor(wx), Math.floor(wy)), [x, y] = scr(b ? b.x : Math.floor(wx), b ? b.y : Math.floor(wy)), w = (b ? BUILD[b.type].size : 1) * S; ctx.fillStyle = 'rgba(255,80,60,.4)'; ctx.fillRect(x, y, w, w); return; }
  const ok = canWork();
  const box = (x, y, w, bad) => { ctx.fillStyle = bad ? 'rgba(255,80,60,.42)' : 'rgba(110,255,160,.16)'; ctx.fillRect(x, y, w, w); ctx.strokeStyle = bad ? '#ff7b6b' : '#8dffb0'; ctx.lineWidth = 2; ctx.strokeRect(x + 1, y + 1, w - 2, w - 2); };
  if (t === 'belt' || t === 'fastbelt') {
    const pv = beltPreview();
    if (!pv.steps) { const [x, y] = scr(...toolCell(t)); ctx.fillStyle = 'rgba(255,80,60,.5)'; ctx.fillRect(x, y, S, S); text('无路可走', x + S / 2, y - 10, 12, '#ff9d8a'); return; }
    for (const q of pv.steps) { const [x, y] = scr(q.x, q.y), bad = q.why || !ok; ctx.globalAlpha = 0.85; building(q.type, 0, x, y, S, q); ctx.globalAlpha = 1; if (bad) { ctx.fillStyle = 'rgba(255,80,60,.5)'; ctx.fillRect(x, y, S, S); } else if (q.type !== t) { ctx.strokeStyle = '#ffd15c'; ctx.lineWidth = 2; ctx.strokeRect(x + 1, y + 1, S - 2, S - 2); } }
    if (!app.drag) { const [x, y] = scr(...toolCell(t)); box(x, y, S, !ok || (pv.steps[0] && pv.steps[0].why)); }
    if (app.drag && pv.steps.length > 1) { const [x, y] = scr(...toolCell(t)); text(pv.steps.length + ` 格 · ${ITEMS.iron.n} ` + pv.steps.length, x + S / 2, y - 12, 12, s.stock.iron >= pv.steps.length || s.cheat.free ? '#fff' : '#ff9d8a'); }
    return;
  }
  const [cx, cy] = toolCell(t), why = ok ? s.whyNot(t, cx, cy) : COPY.hints.buildBlocked, [x, y] = scr(cx, cy), w = BUILD[t].size * S;
  ctx.globalAlpha = 0.8; building(t, 0, x, y, w, { dir: app.dir }); ctx.globalAlpha = 1; box(x, y, w, why);
  let tip = why; if (t === 'miner' && !why) { const o = s.oreUnder(cx, cy); tip = ['', '铁矿', '铜矿', '煤'][o.type] + ' ' + (o.n * 0.125 * s.tune.minerRate).toFixed(2) + '/秒'; }
  if (tip) text(tip, x + w / 2, y - 10, 12, why ? '#ff9d8a' : '#bfffd0'); if (BUILD[t].range) circle(cx + 0.5, cy + 0.5, BUILD[t].range, 'rgba(255,255,255,.5)');
}
function drawOverlays(S, x0, y0, x1, y1) {
  const s = app.sim, o = app.over;
  if (o.field && s._f && s._f[o.field] && S > 7) { const d = s._f[o.field].d; ctx.strokeStyle = 'rgba(120,255,160,.6)'; ctx.lineWidth = 1; for (let y = Math.max(1, Math.floor(y0)); y < Math.min(MAP_H - 1, y1); y++) for (let x = Math.max(1, Math.floor(x0)); x < Math.min(MAP_W - 1, x1); x++) { const k = y * MAP_W + x; if (d[k] >= 1e9) continue; let b = d[k], bd = -1; for (let i = 0; i < 4; i++) { const v = d[k + DX[i] + DY[i] * MAP_W]; if (v < b) { b = v; bd = i; } } if (bd < 0) continue; const [a, c] = scr(x + 0.5, y + 0.5); ctx.beginPath(); ctx.moveTo(a - DX[bd] * S * 0.25, c - DY[bd] * S * 0.25); ctx.lineTo(a + DX[bd] * S * 0.3, c + DY[bd] * S * 0.3); ctx.stroke(); ctx.fillStyle = '#8fa'; ctx.fillRect(a + DX[bd] * S * 0.3 - 1.5, c + DY[bd] * S * 0.3 - 1.5, 3, 3); } }
  if (o.range) for (const b of s.buildings.values()) if (BUILD[b.type].range) { const [x, y] = scr(...s.mid(b)); ctx.strokeStyle = b.type === 'repair' ? 'rgba(110,230,150,.4)' : 'rgba(255,216,74,.35)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x, y, BUILD[b.type].range * S, 0, 7); ctx.stroke(); }
  if (o.zone) for (let z = 0; z < 4; z++) { const [rx, ry, rw, rh] = s.Z[z].rect[0], [x, y] = scr(rx, ry); ctx.strokeStyle = s.zones[z].claimed ? '#6fe39a' : '#c65bff'; ctx.lineWidth = 2; ctx.strokeRect(x, y, rw * S, rh * S); }
  if (o.id && S > 16) for (const b of s.buildings.values()) if (b.x > x0 - 2 && b.x < x1 && b.y > y0 - 2 && b.y < y1) { const [x, y] = scr(...s.mid(b)); text('#' + b.id + ' ' + b.st, x, y, 9, '#fff'); }
  if (o.hit) for (const e of s.enemies) if (e.tg) { const b = s.buildings.get(e.tg); if (b) { const [x, y] = scr(e.x, e.y), [a, c] = scr(...s.mid(b)); ctx.strokeStyle = 'rgba(255,0,255,.5)'; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(a, c); ctx.stroke(); } }
}
function drawMini() {
  const s = app.sim, k = 2, flash1 = Math.floor(performance.now() / 350) % 2; mctx.setTransform(1, 0, 0, 1, 0, 0); mctx.imageSmoothingEnabled = true; mctx.drawImage(ground.overview(false), 0, 0, MAP_W * k, MAP_H * k); mctx.save(); mctx.beginPath(); for (let z = 1; z < 4; z++) if (!s.zones[z].claimed) mctx.rect(s.Z[z].rect[0][0] * k, s.Z[z].rect[0][1] * k, s.Z[z].rect[0][2] * k, s.Z[z].rect[0][3] * k); mctx.clip(); mctx.drawImage(ground.overview(true), 0, 0, MAP_W * k, MAP_H * k); mctx.restore();
  for (let z = 1; z < 4; z++) { const [x, y, w, h] = s.Z[z].rect[0]; mctx.strokeStyle = s.zones[z].claimed ? '#f7b63f' : '#24485a'; mctx.lineWidth = 1; mctx.strokeRect(s.Z[z].pad[0] * k - 1, s.Z[z].pad[1] * k - 1, 6, 6); }
  for (const b of s.buildings.values()) { const z = BUILD[b.type].size * k; mctx.fillStyle = b.hitT > s.t - 1.5 && flash1 ? '#ff4a4a' : b.items ? '#4a5258' : b.type === 'gun' || b.type === 'arc' ? '#d94f2b' : '#24485a'; mctx.fillRect(b.x * k, b.y * k, z, z); }
  mctx.fillStyle = '#ff5a4a'; for (const e of s.enemies) if (e.mode !== 'sleep' && (s.clean(e.x, e.y) || e.mode !== 'hunt')) mctx.fillRect(e.x * k - 1, e.y * k - 1, 3, 3);
  for (const d of s.drops) if (d.bag) { mctx.fillStyle = '#ff5fa2'; mctx.fillRect(d.x * k - 2, d.y * k - 2, 4, 4); }
  const W = s.wave; if (W.plan && flash1 && W.next < 40) for (const n of s.Z[W.plan.zone].nests) { mctx.fillStyle = '#ff2f2f'; mctx.beginPath(); mctx.arc(n[0] * k, n[1] * k, 6, 0, 7); mctx.fill(); }
  if (app.g && app.g.at) { const [x, y, w, h] = app.g.at; mctx.strokeStyle = '#ffd15c'; mctx.lineWidth = 2; mctx.beginPath(); mctx.arc((x + w / 2) * k, (y + h / 2) * k, flash1 ? 7 : 5, 0, 7); mctx.stroke(); }
  mctx.fillStyle = '#fff'; mctx.beginPath(); mctx.arc(s.player.x * k, s.player.y * k, 3, 0, 7); mctx.fill();
}

// ---------- HUD ----------
const cache = new Map();
export function setHTML(el, h) { if (cache.get(el) !== h) { cache.set(el, h); el.innerHTML = h; } }
const bar = (ic, v, m, c, label) => `<div class="stat">${icon(ic)}<div class="bar"><i style="width:${Math.max(0, Math.min(100, v / m * 100)).toFixed(0)}%;background:${c}"></i><em>${label}</em></div></div>`;
const chip = (k, n) => `${icon('item_' + k)}${ITEMS[k].n}${n === undefined ? '' : ' <b class="num">' + n + '</b>'}`;
const uiHot = k => app.g && app.g.ui === k && !app.modal;
function hud() {
  const s = app.sim, p = s.player;
  app.g = guide(s, { tool: app.tool }) || yardGuide(s);
  setHTML($('res'), Object.keys(ITEMS).filter(k => (s.stock[k] || 0) >= 1 || s.stats.auto[k] || ['iron', 'copper', 'ammo', 'filter', 'core', 'data'].includes(k)).map(k => { const r = Math.round(s.rate(k)); return `<span>${chip(k, fmt(s.stock[k] || 0))}${r ? ` <small class="num ${r > 0 ? 'good' : 'bad'}">${r > 0 ? '+' : ''}${r}/分</small>` : ''}</span>`; }).join(''));
  // objective, plus steps while the tutorial runs
  const O = OBJECTIVES[s.obj];
  if (!O) setHTML($('obj'), '<b class="good">全部目标完成</b>');
  else {
    const g = app.g, [a, b] = O.p(s), v = Math.min(Math.floor(a), b);
    setHTML($('obj'), `<div class="dim">目标 ${s.obj + 1}/${OBJECTIVES.length}</div><div class="row"><b class="big">${O.t}</b><span class="num warn">${v}/${b}</span></div><div class="bar thin"><i style="width:${v / b * 100}%;background:var(--warn)"></i></div><div class="dim">${O.d}</div>`
      + (g ? `<ol class="steps">${g.steps.map((t, i) => `<li class="${i < g.cur ? 'done' : i === g.cur ? 'cur' : ''}">${t}</li>`).join('')}</ol>` : ''));
  }
  const nk = s.bottlenecks(); $('neck').hidden = !nk.length; setHTML($('neck'), '<div class="dim">工厂卡在哪里</div>' + nk.map(n => `<div class="${['', 'warn', 'warn', 'bad'][n[2]]}">${n[0]} <span class="num">${n[1]}</span></div>`).join(''));
  const zy = s.zones[1], cur = zy.claimed ? 2 : zy.deploy ? 1 : 0; $('strip').hidden = !s.Y;
  if (s.Y) setHTML($('strip'), `<b class="brand">FIRST SHIFT</b><div class="seg">${STATES.map((z, i) => `<button data-act="yard" data-v="${i}" class="${i === cur ? 'on' : ''}" title="${z.short}（Shift+${i + 1}）">${z.label}${i === 2 && cur === 2 && zy.stab < 100 ? ` ${Math.floor(zy.stab)}%` : ''}</button>`).join('')}</div><button data-act="yard" data-v="0" data-w="reset" title="Shift+0">重置</button>${app.read0417 ? `<button data-act="order" title="${COPY.workOrder0417.summary}">${COPY.workOrder0417.id}</button>` : ''}`);
  drawMini();
  const W = s.wave, P = s.power, u = W.plan && W.plan.units;
  setHTML($('wave'), (s.won ? '<b class="good">中央热井已点火</b>' : W.plan ? `<div>${icon('ic_skull')}第 ${W.n + 1} 波 ${s.cheat.noWaves ? '已禁用' : s.grace ? '<span class="good">布好防线后才会来</span>' : `<b class="num ${W.next < 20 ? 'bad' : ''}">${clock(W.next)}</b> 后从<b>${s.Z[W.plan.zone].n}</b>来`}</div><div class="units">${Object.keys(u).filter(k => u[k]).map(k => `<span>${icon(k, 'l')}${ENEMY[k].n}×${u[k]}</span>`).join('')}</div>` : '')
    + `<div class="${P.sat < 0.99 ? 'bad' : ''}">${icon('ic_power')}用电 <span class="num">${Math.round(P.demand)}/${P.supply}</span></div><div class="dim">工厂越忙，拆除队越强：+${Math.round(s.heat / 0.9 * s.tune.heatFactor)}%</div>`
    + s.zones.map((z, i) => i && z.claimed ? `<div class="dim">${icon('ic_flag')}${s.Z[i].n}：${z.stab >= 100 ? '<span class="good">已稳固</span>' : '稳固中 ' + Math.floor(z.stab) + '%'}</div>` : z.deploy ? `<div class="warn">${icon('ic_flag')}${s.Z[i].n}：再守 ${Math.ceil(z.deploy.dur - z.deploy.t)} 秒</div>` : '').join(''));
  // status
  const clean = s.clean(p.x, p.y), bw = s.bagW(), cap = s.bagCap(); let h = bar('ic_hp', p.hp, s.maxHp(), '#d94f2b', `机身 ${Math.ceil(p.hp)}/${s.maxHp()}`) + bar('ic_air', p.air, s.maxAir(), '#3f7086', `滤芯余量 ${Math.ceil(p.air)} 秒 · 备用滤芯 ${p.filter}`);
  h += bar('ic_alert', p.alert, 100, p.alert > 66 ? '#d94f2b' : '#c9943a', `警戒 ${Math.round(p.alert)}%`) + bar('ic_bag', bw, cap, '#8a7a5c', `背包 ${bw}/${cap}`);
  h += `<div>${icon('item_ammo')}弹匣 <b class="num">${p.reload > 0 ? '装填中' : p.mag + '/24'}</b> · 备弹 <b class="num ${p.ammo ? '' : 'bad'}">${p.ammo}</b>${!p.ammo && !p.mag ? ' <span class="bad">回维修站补弹</span>' : ''}</div>`;
  const bag = Object.keys(p.bag); if (bag.length) h += `<div class="chips">${bag.map(k => `<button data-act="drop" data-v="${k}" title="点击丢弃一个">${chip(k, p.bag[k])}</button>`).join('')}</div>`;
  if (s.nearHq()) for (const k of ['relay_kit', 'purifier']) { if (s.stock[k] >= 1) h += `<div class="chips"><button data-act="take" data-v="${k}">携带 ${chip(k)}（重 ${ITEMS[k].w}，库存 ${s.stock[k]}）</button></div>`; if (p.bag[k]) h += `<div class="chips"><button data-act="store" data-v="${k}">放回 ${chip(k)}</button></div>`; }
  setHTML($('status'), h);
  // build bar
  const cats = {}; for (const k in BUILD) if (!BUILD[k].hidden) (cats[BUILD[k].cat] || (cats[BUILD[k].cat] = [])).push(k);
  const bb = (k, name, hk, cls, lock) => `<button data-act="tool" data-v="${k}" data-hover="${k}" class="bb ${app.tool === k ? 'on' : ''} ${uiHot(k) && app.tool !== k ? 'hl' : ''} ${cls}">${hk ? `<kbd>${hk}</kbd>` : ''}${icon(k === 'del' ? 'ic_del' : k)}${lock ? icon('ic_lock', 'lk') : ''}<span>${name}</span></button>`;
  let bh = Object.keys(cats).map(c => `<div class="cat"><b>${c}</b><div>${cats[c].map(k => { const lock = !s.hasTech(BUILD[k].tech), n = HOT.indexOf(k); return bb(k, BUILD[k].n, n >= 0 ? String((n + 1) % 10) : '', lock ? 'locked' : s.afford(BUILD[k].cost) ? '' : 'poor', lock); }).join('')}${c === '防御' ? bb('del', '拆除', 'X', '') : ''}</div></div>`).join('');
  const dk = BUILD[app.hoverB] ? app.hoverB : app.tool && BUILD[app.tool] ? app.tool : null, D = BUILD[dk];
  bh += `<div id="bdesc">${D ? `<b>${D.n}</b> ${s.hasTech(D.tech) ? '' : `<span class="warn">先${TECH[D.tech].auto ? '接管一片封冬区' : '研究「' + TECH[D.tech].n + '」'}</span> `}${costStr(D.cost, s)}${D.power ? ` ${icon('ic_power')}${D.power}` : ''}<br>${D.desc}` : app.tool === 'del' || app.hoverB === 'del' ? '<b>拆除</b><br>按住拖动可连续拆除，全额返还材料。' : '<b>WASD</b> 移动　<b>左键</b> 射击、点选建筑　<b>按住 E</b> 搜刮　<b>空格</b> 闪避　<b>R</b> 换弹<br><b>T</b> 科技　<b>M</b> 俯瞰全图　<b>B</b> 重建附近损毁设施　<b>H</b> 图鉴与帮助'}</div>`;
  setHTML($('build'), bh);
  // inspector
  const b = s.buildings.get(app.sel); $('insp').hidden = !b; if (b) setHTML($('insp'), inspect(b)); else app.sel = 0;
  // context hint
  const ut = !p.dead && !app.tool ? s.useTarget() : null, t = app.tool;
  const hint = t ? (t === 'del' ? '左键拆除，按住可连续拆 · 右键退出' : t === 'spawn' ? '左键生成 · 右键退出' : t === 'belt' || t === 'fastbelt' ? '按住左键，从起点拖到终点 · R 转向 · 右键退出' : `左键放置${BUILD[t].n} · 右键退出`)
    : ut ? (ut.k === 'crate' ? `按住 E 打开${ut.o.safe ? '保险柜（慢，动静大，更值钱）' : '物资箱'}` : ut.ok ? `按住 E 部署${ITEMS[ut.kit].n}，然后守住 ${s.Z[ut.z].dur} 秒` : `这里是${COPY.landmarks.pad}：需要背包里有${ITEMS[ut.kit].n}`)
      : (!clean && p.air < 15 && !p.filter ? COPY.hints.filterLow : bw >= cap - 1 && !clean ? '背包已满，点背包里的物品可以丢弃' : '');
  $('hint').hidden = !hint; setHTML($('hint'), hint);
  setHTML($('toast'), app.toasts.map(t => `<div class="${t.kind}">${t.msg}</div>`).join(''));
  hover();
}
// Card next to the cursor naming whatever is under it.
function hover() {
  const s = app.sim, el = $('card'), off = !app.mouse.over || app.modal || app.mouse.down || app.drag || (app.tool && app.tool !== 'del') || s.player.dead;
  const [wx, wy] = mouseW(), under = app.sel && s.at(Math.floor(wx), Math.floor(wy)); // the inspector already covers the selected building
  const d = off || (under && under.id === app.sel) ? null : describe(s, wx, wy); if (!d || (d.quiet && !s.clean(s.player.x, s.player.y))) { el.hidden = true; return; }
  setHTML(el, `<div class="row"><b>${icon(d.ic, 'l')}${d.t}</b></div><div class="dim">${d.d}</div>${d.st ? `<div class="${d.st[1]}">${d.st[0]}</div>` : ''}${d.a ? `<div class="act">${d.a}</div>` : ''}`); el.hidden = false; placeCard();
}
function placeCard() { const el = $('card'); if (el.hidden) return; const x = app.mouse.x + 20, y = app.mouse.y + 18, w = el.offsetWidth, h = el.offsetHeight; el.style.transform = `translate(${x + w > innerWidth - 8 ? x - w - 36 : x}px,${y + h > innerHeight - 8 ? y - h - 30 : y}px)`; }
function inspect(b) {
  const s = app.sim, D = BUILD[b.type], st = statusOf(s, b);
  let h = `<div class="row"><h3>${icon(b.type, 'xl')}${D.n}${b.oc ? ' <span class="warn">超频</span>' : ''}</h3><button data-act="desel" class="mini">关闭</button></div><div class="dim">${D.desc}</div>`;
  if (st) h += `<div class="st ${st[1]}">${st[0]}</div>`;
  h += `<div>${icon('ic_hp')}<span class="num">${Math.ceil(b.hp)}/${D.hp}</span>${s.drawOf(b) ? `　${icon('ic_power')}${s.drawOf(b)}` : ''}</div>`;
  const R = b.type === 'assembler' && b.recipe ? RECIPES[b.recipe] : null;
  if (R) h += `<div>${Object.keys(R.in).map(k => `${chip(k)} <span class="num ${(b.inv[k] || 0) < R.in[k] ? 'warn' : 'good'}">${b.inv[k] || 0}/${R.in[k]}</span>`).join(' ')} → ${chip(R.out[0])} ×${R.out[1]} <span class="dim">${R.t} 秒</span></div>`;
  if (b.type === 'smelter') h += `<div class="dim">${Object.keys(b.inv).filter(k => b.inv[k]).map(k => chip(k, b.inv[k])).join(' ') || '炉内是空的'}</div>`;
  if (b.items) h += `<div class="dim">载货：${[...new Set(b.items.map(i => i.i))].map(k => chip(k)).join(' ') || '空'}</div>`;
  if (b.type === 'miner') h += `<div>${chip(['', 'iron_ore', 'copper_ore', 'coal'][b.ore])} <span class="num">${(b.n * 0.125 * s.tune.minerRate * (b.oc ? 2 : 1)).toFixed(2)}/秒</span></div>`;
  if (b.type === 'salvager') h += `<div>${chip(s.N[b.node].item)} 每 <span class="num">${(s.N[b.node].every / (b.oc ? 2 : 1) / (s.zones[b.zone].stab >= 100 ? 1.5 : 1)).toFixed(1)}</span> 秒一个</div>`;
  if (b.type === 'gun') h += `<div>${chip('ammo', b.nr)}　${chip('ap', b.ar)}</div>`;
  if (b.type === 'generator') h += `<div>${chip('coal', b.coal)}　负载 ${Math.round((s._load || 0) * 100)}%</div>`;
  if (b.type === 'drone') h += `<div>待运 <span class="num">${b.cnt}/24</span></div>`;
  if (b.type === 'assembler') h += `<div class="lab">生产什么</div><div class="grid">${Object.keys(RECIPES).filter(k => RECIPES[k].m === 'assembler').map(k => { const r = RECIPES[k], lock = !s.hasTech(r.tech); return `<button data-act="recipe" data-v="${k}" class="${b.recipe === k ? 'on' : ''} ${lock ? 'locked' : ''}">${lock ? icon('ic_lock') : ''}${chip(r.out[0])}<br><small class="dim">${Object.keys(r.in).map(i => icon('item_' + i, 's') + r.in[i]).join(' ')}</small></button>`; }).join('')}</div>`;
  if ('filter' in b) h += `<div class="lab">${b.type === 'unloader' ? '取出什么' : '哪种物品直行'}</div><div class="grid">${Object.keys(ITEMS).map(k => `<button data-act="filter" data-v="${k}" class="${b.filter === k ? 'on' : ''}">${chip(k)}</button>`).join('')}</div>`;
  if (b.type === 'unloader') h += `<div class="lab">给维修站至少留多少</div><div class="grid">${[0, 50, 100, 300].map(n => `<button data-act="keep" data-v="${n}" class="${s.keepOf(b) === n ? 'on' : ''}">${n}</button>`).join('')}</div>`;
  if (!D.hidden) h += `<div class="grid">${b.items ? '<button data-act="rotate">旋转 R</button>' : ''}<button data-act="remove">${icon('ic_del', 's')}拆除</button>${s.hasTech('overclock') && !b.oc && ['miner', 'smelter', 'assembler', 'salvager'].includes(b.type) ? `<button data-act="oc">超频（${icon('item_catalyst', 's')}3）</button>` : ''}</div>`;
  return h;
}

// ---------- modals ----------
function show(kind, h) { app.modal = kind; $('modal').hidden = false; setHTML($('sheet'), h); $('modal').className = kind; document.body.classList.toggle('intro', kind === 'start'); app.keys.clear(); app.mouse.down = false; $('card').hidden = true; }
const TECH_IC = { metallurgy: 'item_alloy', repair: 'repair', ap: 'item_ap', fastbelt: 'fastbelt', drone: 'drone', overclock: 'item_catalyst', arc: 'arc', purify: 'item_purifier', salvager: 'salvager' }, UP_IC = { bag: 'ic_bag', lung: 'ic_air', rifle: 'rifle', armor: 'ic_hp' };
function openTech() {
  const s = app.sim;
  show('tech', `<div class="row"><h2>科技</h2><button data-act="close">关闭 T</button></div><div class="dim">${ITEMS.data.n}只能靠搜刮，或在${COPY.landmarks.node}上自动拆解。库存：${chip('data', fmt(s.stock.data || 0))}　${chip('catalyst', fmt(s.stock.catalyst || 0))}</div>
  <div class="cards">${Object.keys(TECH).map(k => { const w = s.techWhy(k), done = s.tech[k]; return `<div class="card ${done ? 'done' : ''}"><b>${icon(TECH_IC[k], 'xl')}${TECH[k].n}</b><span class="dim">${TECH[k].desc}</span><span>${costStr(TECH[k].cost, done ? null : s)}</span>${done ? '<span class="good">已研究</span>' : `<button data-act="tech" data-v="${k}" class="${w ? 'locked' : ''}">${w || '研究'}</button>`}</div>`; }).join('')}</div>
  <h3>工偶改装</h3><div class="cards">${Object.keys(UPGRADES).map(k => { const U = UPGRADES[k], l = s.up[k], max = l >= U.max; return `<div class="card ${max ? 'done' : ''}"><b>${icon(UP_IC[k], 'xl')}${U.n} <span class="num">${l}/${U.max}</span></b><span class="dim">${U.desc}</span>${max ? '<span class="good">已满级</span>' : `<span>${costStr(U.cost[l], s)}</span><button data-act="up" data-v="${k}" class="${s.afford(U.cost[l]) ? '' : 'locked'}">升级</button>`}</div>`; }).join('')}</div>`);
}
const KEYS = [...COPY.controls.map(c => [c.key, c.action]), ['滚轮 / M', '缩放 / 俯瞰全图'], ['T', '科技与改装'], ['P', '暂停'], ['Shift 1–3', '切换封冬、接管、稳固'], ['Shift 0', '重置早班'], ['~ / F2', 'Debug 菜单']];
const HELP = `<div class="keys">${KEYS.map(k => `<div><kbd>${k[0]}</kbd>${k[1]}</div>`).join('')}</div>`;
const row = (ic, n, d) => `<div class="lg">${icon(ic, 'xl')}<div><b>${n}</b><div class="dim">${d}</div></div></div>`;
function openHelp() {
  const made = k => { const r = Object.keys(RECIPES).find(q => RECIPES[q].out[0] === k); return r ? `${BUILD[RECIPES[r].m].n}：${Object.keys(RECIPES[r].in).map(i => ITEMS[i].n + '×' + RECIPES[r].in[i]).join(' + ')}` : ITEMS[k].loot ? '在封冬区搜刮，或用拆解机' : '用采矿机开采'; };
  show('help', `<div class="row"><h2>图鉴与帮助</h2><button data-act="close">关闭 H</button></div>${HELP}
  <h3>建筑</h3><div class="lgs">${Object.keys(BUILD).map(k => row(k, BUILD[k].n, BUILD[k].desc)).join('')}</div>
  <h3>物品从哪来</h3><div class="lgs">${Object.keys(ITEMS).map(k => row('item_' + k, ITEMS[k].n, made(k))).join('')}</div>
  <h3>拆除机想做什么</h3><div class="lgs">${Object.keys(ENEMY).map(k => row(k, ENEMY[k].n, ENEMY[k].wants)).join('')}</div>
  ${app.sim.Y || !(app.sim.stats.records || []).length ? '' : `<h3>收集到的记录</h3><div class="go">${app.sim.stats.records.map(i => `<button data-act="order" data-v="${i}">${COPY.records[i].id}</button>`).join('')}</div>`}
  <h3>出勤须知</h3><div class="lgs">${row('ic_air', '滤芯余量', '在封冬区里不断减少，归零后机身受损')}${row('ic_bag', '背包', '越重走得越慢，带回维修站才算数')}${row('ic_alert', '警戒', '开枪和开箱子会推高它，拉满后拆除队不断')}${row('runner', '待机的拆除机', '机身积着雪，可以绕开，枪声会唤醒它们')}${row('lostbag', '机身损毁', '背包掉在原地，小地图上的粉点就是它')}</div>
  <h3>机器头上的标记</h3><div class="lgs">${row('item_iron', '物品图标', '机器缺这种东西')}${row('ic_alert', '感叹号', '出口堵住、没设置，或传送带断头')}${row('ic_power', '闪电', '电力不足')}${row('ic_hp', '红色虚影', '被毁的建筑，走近按 B 重建')}</div>`);
}
const STATES = [COPY.zoneStates.frozen, COPY.zoneStates.claiming, COPY.zoneStates.stabilized];
function openStart() {
  const touch = matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches;
  show('start', `<div class="poster"><div class="mark">FIRST<br>SHIFT</div><div class="cn">${COPY.intro.title.split(' ')[0]}</div></div><div class="panel"><p class="lead">${COPY.intro.tagline}</p>${touch ? '<div class="bad">这个游戏需要键盘和鼠标，请用电脑打开。</div>' : ''}
  <div class="modes"><button data-act="begin" class="pri">开始早班</button><span class="dim">约 3 分钟。${COPY.hints.shiftBrief}</span>
  <button data-act="scenario" data-v="0">从头建厂 · 完整流程</button><span class="dim">从一条断掉的产线，一路推进到中央热井。${hasSave() ? '会替换现有进度。' : ''}</span>
  ${hasSave() ? '<button data-act="continue">继续进度</button><span class="dim">读取上次的自动存档。</span>' : ''}</div>
  <div class="keys">${COPY.controls.slice(0, 6).map(k => `<div><kbd>${k.key}</kbd>${k.action}</div>`).join('')}</div>
  <details><summary>跳到后面的阶段</summary><div class="cards">${SCENARIOS.slice(1).map((c, i) => `<div class="card"><b>${c.n}</b><span class="dim">${c.d}</span><button data-act="scenario" data-v="${i + 1}">进入</button></div>`).join('')}</div></details></div>`);
  $('modal').classList.toggle('cover', !!PICTURES.cover); if (!app.sim.Y) startBackdrop();
}
function startBackdrop() { const m = app.modal; setSim(makeYard(0)); app.yard = 0; app.modal = m; $('modal').hidden = false; }
// Work orders: found in crates. #0417 is also available any time from the strip of the yard.
function openOrder(i = 0) {
  const o = COPY.records[i];
  show('order', `<div class="slip"><div class="row"><span class="dim">冬管局 · 存根</span><b class="no">${o.id}</b></div><h2>${o.title}</h2><table>${o.fields.map(f => `<tr><td>${f.label}</td><td>${f.value}</td></tr>`).join('')}</table><div class="stamp">${o.stamp}</div></div><div class="go"><button data-act="close" class="pri">收好记录</button></div>`);
}
function openEnd() {
  const s = app.sim, m = s.metrics, E = COPY.ending, avg = a => a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : 0;
  const cells = [['用时', clock(s.t)], ['抵御波次', s.wave.n], ['出勤 / 离线', `${m.raids.length} / ${m.deaths}`], ['平均每趟', avg(m.raids.map(r => r.dur)) + ' 秒'], ['手动搜刮 / 自动拆解', `${['core', 'data', 'scrap', 'catalyst'].reduce((n, k) => n + (s.stats.manual[k] || 0), 0)} / ${s.lootAuto()}`], ['击毁 / 损失建筑', `${s.stats.kills} / ${s.stats.lostBuildings}`]];
  const stats = `<div class="tally">${cells.map(([k, v]) => `<div><b class="num">${v}</b><span>${k}</span></div>`).join('')}</div>`;
  if (s.won) show('end', `${PICTURES.ending ? `<img class="scene" src="${PICTURES.ending}" alt="">` : ''}<div class="cast"><h2>${E.title}</h2><ol>${E.lines.map((l, i) => `<li style="animation-delay:${0.5 + i * 0.7}s">${l}</li>`).join('')}</ol></div>${stats}<div class="go"><button data-act="close" class="pri">${E.button}</button><button data-act="menu">回到开场</button></div>`);
  else show('end', `<h2 class="bad">${COPY.lost.title}</h2>${COPY.lost.text ? `<p class="lead">${COPY.lost.text}</p>` : ''}${stats}<div class="go">${hasSave() ? '<button data-act="continue" class="pri">读取自动存档</button>' : ''}<button data-act="menu">回到开场</button></div>`);
}

// ---------- boot ----------
async function boot() {
  await loadArt(); if (PICTURES.cover) $('cover').style.backgroundImage = `url(${PICTURES.cover})`; else $('cover').remove();
  dbg = new Debug(app, { setSim, startScenario, save, loadSave, flash, setTool, stepOnce, setHTML });
  const q = new URLSearchParams(location.search), st = q.get('state'); // ?state=0..2 opens straight into one state
  if (st !== null && +st >= 0 && +st <= 2) { bindInput(); startYard(+st); } else { app.modal = 'boot'; bindInput(); startYard(0); openStart(); }
  $('build').addEventListener('pointerover', e => { const el = e.target.closest('[data-hover]'); app.hoverB = el ? el.dataset.hover : null; hudDirty = true; });
  $('build').addEventListener('pointerleave', () => { app.hoverB = null; });
  app.frame = frame; window.FL = app; requestAnimationFrame(frame);
}
boot();
