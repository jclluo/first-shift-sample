import { preloadTrailer, trailerElement, startTrailer, docket } from './handover.js';
// Rendering, input and HUD. Reads Sim state, writes only through Sim input / cmd* methods.
import { DEV, ADMIN } from './flags.js';
import { cargoOffset, hudRatio, dragPath, targetLinks } from './placement.js';
import { MAP_W, MAP_H, DX, DY, ITEMS, RECIPES, BUILD, TECH, UPGRADES, ENEMY, OBJECTIVES, GATES, SCENERY, PIPES, GAIT, ARMS, ARRIVAL, BOOT } from './data.js';
import { SPR, RIG, C, loadArt, bootPhase, drawVertical, fanAt, icon, beltTile, shade, white, struck, cold, asleep, awake, dusk, LENS, mip } from './gfx.js';
import { PICTURES } from './sprites.js';
import { Ground } from './ground.js';
import { Dark } from './dark.js';
import { isTurret } from './sight.js';
import { TRUCK, HATCH } from './entry.js';
import { COPY } from './copy.js';
import { guide, yardGuide, describe, statusOf, stageOf, fill } from './guide.js';
import { Sim, DT, zoneAt } from './sim.js';
import { makeScenario, makeGuided, makeYard, SCENARIOS } from './scenario.js';
import { turned } from './crew.js';
import { showBuild, showItem, showPanel, newlyOpen } from './unlock.js';
import { sound, wake, mute, alarm, cue, hush, ambience, primeArrival, arrivalReady, stand, volume } from './audio.js';
import { music, tune } from './music.js';
import { Debug } from './debug.js';
import { Stage } from './stage.js';
import { juice, clearJuice, sparks, wreck, scar, flare, wave, shake, punch, hold, boom, stepJuice, jolt, drawScars, drawBits, drawSparks, sow, drawPlant } from './juice.js';
import { opening, loadOpening, showOpening, diveIn, drawOpening, arrivalLamps, arrivalGlints, GATE_LAMP } from './opening.js';

const T = 32, SAVE_KEY = ADMIN ? 'first-shift-admin-v043' : 'first-shift-save-v037-study', AID_KEY = 'first-shift-sound-aid-v037-study', SQUAD_KEY = 'first-shift-squad-v037-study';
const $ = id => document.getElementById(id);
const cv = $('game'), main = cv.getContext('2d'), mini = $('mini'), mctx = mini.getContext('2d');
let ctx = main, dev = 1; // the canvas being painted on, and its pixels per CSS pixel
let ground = null, dark = null;
// Picture quality: pixels of the lit picture and the share of them the light is worked out for. "auto" starts high and steps down when frames come late.
const GRADES = { native: { pixels: Infinity, light: 0.5 }, high: { pixels: 3.8e6, light: 0.5 }, mid: { pixels: 2.1e6, light: 0.4 }, low: { pixels: 1.55e6, light: 0.34 } }, GRADE_NAMES = { auto: '自动', native: '原生', high: '高', mid: '中', low: '低' };
const quality = { mode: 'auto', now: 'high', ...GRADES.high, t: -3, n: 0 };
function setQuality(mode) { quality.mode = GRADE_NAMES[mode] ? mode : 'auto'; Object.assign(quality,{probe:null,limited:false,retry:3,raised:false}); grade(quality.mode === 'auto' ? 'high' : quality.mode); }
function grade(k) { Object.assign(quality, GRADES[k], { now: k, t: -3, n: 0, slow: 0, fast: 0 }); }
try { setQuality(localStorage.getItem('fs40-quality')); } catch {}
function pace(rdt) {
  if (quality.mode !== 'auto' || document.hidden || app.modal || app.paused || riding()) return;
  quality.t += rdt;
  if (quality.t > 0) quality.n++;
  if (quality.t < 4) return;
  const fps = quality.n / quality.t;
  quality.t = quality.n = 0;
  quality.slow = fps < 42 ? (quality.slow || 0) + 1 : 0;
  quality.fast = fps > 55 ? (quality.fast || 0) + 1 : 0;
  // A frame cap or a CPU bottleneck won't respond to rendering fewer pixels.
  if (quality.probe) {
    const {before, from} = quality.probe;
    quality.probe = null;
    if (fps < before*1.15) { grade(from); quality.limited=true; return; }
  }
  if (fps>50) quality.limited=false;
  if (quality.slow>=2 && quality.now!=='low' && !quality.limited) {
    if (quality.raised) quality.retry=Math.min(60,quality.retry*2);
    quality.raised=false;
    quality.probe={before:fps,from:quality.now};
    grade(quality.now==='high'?'mid':'low');
  } else if (quality.fast>=quality.retry && quality.now!=='high') {
    quality.raised=true; grade(quality.now==='low'?'mid':'high');
  } else if (quality.fast>=6 && quality.now==='high') {
    quality.retry=3; quality.raised=false;
  }
}
// Optical evidence is transient. Nothing in this layer enters the explored map or the targeting logic.
const hints=new WeakMap(), inks=new Map();
function cutout(k) {
  if(!inks.has(k)){
    const a=SPR[k].f[0], c=document.createElement('canvas');
    c.width=a.width;c.height=a.height;
    const g=c.getContext('2d');g.drawImage(a,0,0);g.globalCompositeOperation='source-in';g.fillStyle='#020609';g.fillRect(0,0,c.width,c.height);
    inks.set(k,c);
  }
  return inks.get(k);
}
function traces(s,S,ox,oy,vis) {
  const p=s.player, f=s.torch(), burst=s.muzzle(), foot=s.closeFan(), t=s.t;
  const disc=(x,y,r,c)=>{ctx.fillStyle=c;ctx.beginPath();ctx.arc(x,y,r,0,7);ctx.fill()};
  const stamp=(k,x,y,left,a,eye)=>{
    const A=SPR[k],w=A.w*S/16,h=A.h*S/16,L=LENS[k];
    ctx.save();ctx.translate(...scr(x,y));if(left)ctx.scale(-1,1);ctx.globalAlpha=a;
    ctx.shadowColor='#b3d9df77';ctx.shadowBlur=1.8;ctx.drawImage(cutout(k),-w/2,-h/2,w,h);
    if(eye){ctx.shadowColor='#fc352c';ctx.shadowBlur=3;disc(((L[0]+L[2])/2-.5)*w,((L[1]+L[3])/2-.5)*h,Math.max(1,S*.046),'#fa503b')}
    ctx.restore();
  };
  if(burst&&!(stage&&stage.ok)){
    const [x,y]=scr(burst.x,burst.y),g=ctx.createRadialGradient(x,y,0,x,y,S*burst.r);
    g.addColorStop(0,'#ffba7380');g.addColorStop(.64,'#ffbc7050');g.addColorStop(1,'#ffbe7615');
    ctx.save();ctx.globalAlpha=((calm.matches||soften.flash)?.10:.77)*(.99-(t-p.burstAt)*9);
    ctx.fillStyle=g;dark.path(ctx,burst,dark.rays(s.rock,burst),ox,oy,S);ctx.fill();ctx.restore();
  }
  for(const e of s.enemies){
    if(!vis(e.x,e.y,5))continue;
    const d=Math.hypot(e.x-p.x,e.y-p.y),v=s.grade(e),awake=e.mode!=='sleep',left=poses.get(e)?.left??(p.x<e.x);
    let m=hints.get(e);
    if(!m){hints.set(e,m={x:e.x,y:e.y,prints:[],last:-1})}
    if(d<11&&awake&&Math.hypot(e.x-m.x,e.y-m.y)>.65){
      if(Math.hypot(e.x-m.x,e.y-m.y)<1.7&&ground.cover(m.x,m.y))m.prints.push([m.x,m.y,t,Math.atan2(e.y-m.y,e.x-m.x)]);
      m.x=e.x;m.y=e.y;
    }
    while(m.prints.length&&t-m.prints[0][2]>2.5)m.prints.shift();
    for(const [x,y,at,a] of m.prints){
      if(t-at<.32||!s.isKnown(x,y)||Math.hypot(x-p.x,y-p.y)>6.5||!s.clearLine(p.x,p.y,x,y))continue;
      ctx.save();ctx.translate(...scr(x,y));ctx.rotate(a);ctx.fillStyle='#92becf';ctx.globalAlpha=.23*(1-(t-at)/2.5);
      for(const side of [-1,1])ctx.fillRect(-.13*S,side*.15*S,.25*S,.064*S);
      ctx.restore();
    }
    if(v>0){
      const beam=s.inFan(f,e.x,e.y);
      if(beam&&awake&&Math.hypot(e.x-m.x,e.y-m.y)>.02){m.last=t;m.gx=e.x;m.gy=e.y;m.left=left}else m.last=-1;
      if(v===1){
        const source=beam?f:s.inFan(foot,e.x,e.y)?foot:burst;
        if(!source)continue;
        ctx.save();dark.path(ctx,source,dark.rays(s.rock,source),ox,oy,S);ctx.clip();
        if(!(stage&&stage.ok))stamp(e.k,e.x,e.y,left,.97,awake);ctx.restore();
      }
    } else {
      if(t-m.last<.12&&!soften.flash&&!calm.matches&&f&&s.clearLine(p.x,p.y,m.gx,m.gy))stamp(e.k,m.gx,m.gy,m.left,.32*(1-(t-m.last)/.12),false);
      if(!awake||d>13||!s.clearLine(p.x,p.y,e.x,e.y))continue;
      if(e.k==='spitter'&&e.wind-t>1.27&&e.wind-t<1.43){
        const [x,y]=scr(e.x,e.y);ctx.save();ctx.shadowBlur=7;ctx.shadowColor='#59ddbe';disc(x,y,Math.max(1,S*.047),'#86e7cfaa');ctx.restore();
      }
      if(e.k==='brute'&&m.prints.length&&t-m.prints.at(-1)[2]<.5&&d<7&&s.isKnown(e.x,e.y)){
        const [x,y]=scr(Math.floor(e.x)+.5,Math.floor(e.y)+.6);
        for(let i=0;i<8;i++){const a=(i*.177+t*.93)%1;disc(x+Math.cos(i*31)*S*a,y-S*.52*a,S*.08*a,'#9ab6c733')}
      }
    }
  }
}
const seenK = new WeakMap(); // how far each machine is faded in, 0..1
const shown = e => seenK.get(e) || 0;

const HOT = ['belt', 'miner', 'smelter', 'generator', 'assembler', 'unloader', 'gun', 'router', 'salvager', 'wall'];
const fmt = n => (n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(Math.floor(n)));
const clock = s => Math.floor(s / 60) + ':' + String(Math.max(0, Math.floor(s % 60))).padStart(2, '0');
const costStr = (c, sim) => Object.keys(c).map(k => `<span class="${sim && !sim.cheat.free && (sim.stock[k] || 0) + (sim.player.bag[k] || 0) < c[k] ? 'bad' : ''}">${icon('item_' + k)}${ITEMS[k].n} ${c[k]}</span>`).join(' ');

export const app = {
  sim: null, paused: false, speed: 1, cam: { x: 16, y: 35, z: 1 }, tool: null, dir: 0, sel: 0, drag: null, mouse: { x: innerWidth * 0.72, y: innerHeight * 0.5, down: false, over: false },
  keys: new Set(), modal: 'start', last: { recipe: 'ammo', filter: 'iron' }, view: { fps: 60, ms: 0 }, seen: 0, toasts: [], over: { field: '', range: false, hit: false, zone: false, load: false, id: false }, spawnK: null, spawnN: 1, endShown: false,
  pick: new Set(), box: null, clips: [], clip: 0, // selection, selection rectangle being drawn, last blueprints
  g: null, // first-belt tutorial, null once it is done
  hit: { t: -9 }, // the last blow: when it was shown, direction
};
let dbg = null;
try { app.aid = localStorage.getItem(AID_KEY) === '1'; } catch { app.aid = false; }
try { app.squad = Math.max(1, Math.min(4, Math.round(+localStorage.getItem(SQUAD_KEY)) || 1)); } catch { app.squad = 1; } // size of the shift for a new game

// ---------- lifecycle ----------
// The painted map is kept while switching between states of the same map, so the thaw plays out instead of cutting.
let groundKey = '', grid = [], props = []; // buried pipes and street furniture of the current map
function newGround(s) {
  props = [...(s.Y || SCENERY).props, ...PIPES.lamps];
  const key = s.layout + ':' + s.seed; if (ground && key === groundKey) return; groundKey = key; firstPaint = true;
  ground = new Ground({ rock: s.rock, ore: s.ore, zone: zoneAt, pads: s.Z.map(z => z.pad), rects: s.Z.map(z => z.rect[0]), rails: (s.Y || SCENERY).rails, lines: (grid = [...(s.Y ? [s.Y.conduit] : SCENERY.brass).map(p => ({ kind: 'brass', p })), ...PIPES.teal.map(p => ({ kind: 'teal', p })), ...PIPES.core.map(p => ({ kind: 'core', p }))]), beds: PIPES.beds, well: PIPES.well, yard: s.Y && s.Y.view, gate: s.Y && GATES[0] }); ground.update(s, 1, true);
}
function setSim(s) {
  app.zoneMode = null; app.musicRequest = null; app._pv = null; clearJuice(); app.claimAt = -99; app.down = false; app.downOf = null; leadAt[0] = leadAt[1] = 0; marks.length = 0; parts.length = 0; app.sim = s; app.sel = 0; app.tool = null; app.drag = null; app.seen = s.evN; app.toasts = []; app.endShown = (s.won && !s.stats.pendingFilm) || s.lost; app.endAt = 0; app.pop = false; app.cat = '物流'; app.lastObj = s.obj; app.fresh = new Set(); app.moreRes = false; app.pick.clear(); app.box = null; app.swap = s.player.swapT;
  app.cam.x = s.player.x + (s.Y ? 1.6 : 0); app.cam.y = s.player.y - 0.4; app.g = null; newGround(s); if (dbg) dbg.sync();
}
// The picture and the panels keep their proportions on larger screens: a 1600 x 900 window is the measure.
let scale = 1, uiScale = 0, uiPercent = 85;
const uiOptions = [80,85,90,95,100,105,110];
try {
  const v = Number(localStorage.getItem('fs43-ui'));
  if (uiOptions.includes(v)) uiPercent = v;
} catch {}
function fitView() {
  const w = cv.clientWidth, h = cv.clientHeight;
  const k = Math.round(20 * Math.max(1, Math.min(2.4, w / 1600, h / 900))) / 20;
  if (k !== scale) {
    app.cam.z *= k / scale;
    if (app.zoom) app.zoom *= k / scale;
    scale = k;
  }
  const ratio = k * hudRatio(uiPercent, w, h);
  if (ratio !== uiScale) {
    uiScale = ratio;
    document.documentElement.style.setProperty('--ui', ratio);
  }
}
// Scenario 0 is the guided run from the first broken belt.
export function startScenario(i, seed) { setSim(i === 0 ? makeGuided(seed, app.squad, true) : makeScenario(i, seed, app.squad)); closeModal(); fitView(); app.rode = 0; app.landed = false; app.cam.z = cv.clientWidth < 1200 ? 1 : 1.25 * scale; if (riding()) { app.sim.player.enter.still=calm.matches; app.waitUntil=performance.now()+ARRIVAL.wait*1000; document.body.classList.add("ride"); if (!calm.matches) { app.zoom = app.cam.z; app.cam.z = Math.min(2 * scale, Math.max(1, cv.clientWidth / 800)); } [app.cam.x, app.cam.y] = RIDE; opening.to = scr(...GATE_LAMP); } else if (i === 0) flash(COPY.light.dark); }
// While the truck drives in, the camera stays on the scene; afterwards it glides back to the player.
const RIDE = [9.6, 35.6], riding = () => { const e = app.sim && app.sim.player.enter; return !!e && e.k === 'truck'; };
function endRide() { app.sim.skipEntry(); hush('truck'); }
// Sample yard: 0 sealed, 1 relay warming up, 2 stabilised.
export function startYard(state = 0, keep = false) { const seen = app.read0417 && keep; setSim(makeYard(state)); app.yard = state; app.read0417 = seen; closeModal(); fitView(); app.cam.z = Math.max(1, Math.min(1.7 * scale, cv.clientWidth / 1080)); }
// The single slot belongs to the full run; the yard restarts in seconds and is never saved.
const keeps = s => !dbg?.snapshot && !s.Y && !s.lost;
export function save() { if (dbg?.snapshot) return false; try { localStorage.setItem(SAVE_KEY, app.sim.serialize()); return true; } catch { return false; } }
export function loadSave(json) { try { const j = json || localStorage.getItem(SAVE_KEY); if (!j) return false; setSim(Sim.load(j)); closeModal(); return true; } catch (e) { console.warn('load failed', e); return false; } }
function hasSave() { try { return !!localStorage.getItem(SAVE_KEY); } catch { return false; } }
function closeModal() { if(filmStop)finishFilm(); document.body.classList.remove('intro'); app.modal = null; $('modal').hidden = true; }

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
  if (BUILD[t] && !showBuild(app.sim, t)) { flash(app.sim.hasTech(BUILD[t].tech) ? fill(COPY.tutorial.lockedYet, { name: BUILD[t].n }) : '尚未解锁：' + BUILD[t].n, 'bad'); return; }
  app.pick.clear(); app.box = null;
  if (BUILD[t]) { app.cat = BUILD[t].cat; app.fresh.delete(t); }
  app.aimed = false;
  app.tool = app.tool === t ? null : t; app.drag = null; if (app.tool) app.sel = 0;
}
export { setTool };
// quiet: news from the simulation, as opposed to an action that was refused.
export function flash(msg, kind = 'info', quiet) { if (kind === 'bad' && !quiet) cue('deny'); app.toasts.push({ msg, kind, t: 3 }); if (app.toasts.length > 5) app.toasts.shift(); }

function beltPreview() {
  const [x, y] = toolCell(app.tool), d = app.drag, key = JSON.stringify([app.tool, d, x, y, app.dir]);
  if (app._pv && app._pv.key === key && app._pv.t > app.sim.t - 0.4) return app._pv;
  const path = d ? dragPath(app.sim, d, [x,y]) : [[x, y]];
  return (app._pv = { key, t: app.sim.t, steps: path ? app.sim.gauge(app.sim.planBelt(path, app.tool, app.dir)) : null });
}
// Everything but belts is placed as a straight row from the pressed cell; a plain click is a row of one.
const rowPlan = () => { const d = app.drag && app.drag.row ? app.drag : null, [x, y] = toolCell(app.tool); return app.sim.planLine(app.tool, d ? d.x : x, d ? d.y : y, x, y); };
// One line about what was just planned, only when something keeps it from starting right away.
function told(steps) {
  const go = steps.filter(q => !q.why), far = go.filter(q => q.far).length, short = go.filter(q => q.short).length, K = COPY.crew;
  if (go.length < steps.length) flash(fill(COPY.row.partial, { n: go.length, m: steps.length }), 'warn');
  if (short) flash(fill(K.short, { n: short }) + '，先留规划', 'warn'); if (far) flash(K.planned + '，' + (far < go.length ? fill(K.far, { n: far }) : K.tooFar));
}
function placeRow(steps) {
  const s = app.sim, t = app.tool, opt = t === 'assembler' ? { recipe: app.last.recipe } : t === 'unloader' ? { filter: app.last.filter } : t === 'sorter' ? { filter: app.last.filter } : null;
  let n = 0, last = null; for (const q of steps) if (!q.why && !s.cmdPlan(t, q.x, q.y, t==='unloader' && !app.aimed ? s.outlet(q.x,q.y) : app.dir, opt)) { n++; last = q; }
  hudDirty = true;
  if (!n) { flash((steps.find(q => q.why) || { why: '材料不足' }).why, 'bad'); return; }
  told(steps); lesson(); if (opt) { app.sel = s.planAt(last.x, last.y).id; app.tool = null; }
}
// Said once per game, with the first thing that is placed.
function lesson() { const s = app.sim; if (s.learn.crew || s.Y) return; s.learn.crew = true; flash(COPY.crew.lesson, 'good'); app.toasts[app.toasts.length - 1].t = 8; }
// ---------- selection and blueprints ----------
const CLIPS = 3;
function pasteAt() { const c = app.clips[app.clip], [wx, wy] = mouseW(); return app.sim.pasteSteps(c, Math.round(wx - c.w / 2), Math.round(wy - c.h / 2)); }
function paste() {
  const s = app.sim, steps = pasteAt(), n = s.cmdPaste(steps), bad = steps.filter(q => q.why).length; hudDirty = true;
  if (!n) { flash((steps.find(q => q.why) || { why: COPY.crew.taken }).why, 'bad'); return; }
  told(steps.filter(q => !q.why && !q.same)); if (bad) flash(fill(COPY.crew.skipped, { n: bad }), 'warn');
}
function copyPick() {
  const s = app.sim, c = s.copyOf(app.pick.size ? app.pick : [app.sel]); if (!c) { flash(COPY.crew.noPick); return; }
  app.clips.unshift(c); app.clips.length = Math.min(app.clips.length, CLIPS); app.clip = 0; flash(fill(COPY.crew.copied, { n: c.items.length }) + '，Ctrl+V', 'good');
}
// Ctrl+V starts pasting; pressed again it goes through the last blueprints.
function startPaste() {
  if (!app.clips.length) { flash(COPY.crew.noClip); return; }
  if (app.tool === 'paste') app.clip = (app.clip + 1) % app.clips.length; else { app.clip = 0; app.tool = null; setTool('paste'); }
}
function tearPick() {
  if (!canWork() && [...app.pick].some(id => app.sim.buildings.has(id))) { flash('只有站在融雪区里才能拆除', 'bad'); return; }
  const [n, far] = app.sim.cmdTearAll(app.pick); if (n) { cue('remove'); flash(fill(COPY.crew.removed, { n })); } if (far) flash(fill(COPY.crew.removedFar, { n: far }), 'warn'); app.pick.clear(); hudDirty = true;
}
// A press that did not move is a click: it cancels a plan, selects a building, or with Shift adds one to the selection.
function boxDone() {
  const s = app.sim, b = app.box, [wx, wy] = mouseW(); app.box = null; hudDirty = true;
  if (b.moved) { if (!b.add) app.pick.clear(); for (const id of s.pickBox(b.x, b.y, wx, wy)) app.pick.add(id); app.sel = 0; return; }
  const o = s.look(Math.floor(wx), Math.floor(wy));
  if (b.add) { if (app.sel) app.pick.add(app.sel); app.sel = 0; if (o && !BUILD[o.type].hidden) { if (app.pick.has(o.id)) app.pick.delete(o.id); else app.pick.add(o.id); } return; }
  app.pick.clear(); if (o && s.planOf(o.id)) { s.cmdCancel(o.id); cue('remove'); app.sel = 0; } else app.sel = o ? o.id : 0;
}
// Sends one drone home with goods from the backpack; without an item it takes the finds.
function haul(k) { const s = app.sim, away = new Set(s.crew.filter(c => c.cargo)), why = s.cmdHaul(k), c = s.crew.find(c => c.cargo && !away.has(c)); flash(why || fill(COPY.crew.sent, { n: Object.keys(c.cargo).reduce((w, i) => w + ITEMS[i].w * c.cargo[i], 0) }), why ? 'bad' : 'good'); hudDirty = true; }
function removeAt(quiet) { const [x, y] = mouseW(), w = app.sim.cmdTear(Math.floor(x), Math.floor(y)); if (!w) cue('remove'); else if (!quiet) flash(w, 'bad'); }
// Finished goods into the backpack: from the building under the pointer, the selected one, or the nearest.
function grab() {
  const s = app.sim, [x, y] = mouseW(), ok = b => b && s.inReach(b) && Object.keys(b.items ? s.goods(b) : s.made(b)).length;
  const b = [s.at(Math.floor(x), Math.floor(y)), s.buildings.get(app.sel)].find(ok) || s.grabTarget(), why = b ? s.cmdGrab(b.id) : COPY.machine.none; if (why) flash(why, 'bad');
}
function toolDown() {
  const s = app.sim, t = app.tool;
  if (t === 'spawn') { dbg?.spawn(...mouseW()); return; }
  if (!canWork()) { flash('只有站在融雪区里才能建造', 'bad'); return; }
  if (t === 'del') { removeAt(); app.drag = { del: true }; return; }
  if (t === 'paste') { paste(); return; }
  const [x, y] = toolCell(t);
  if (t === 'belt' || t === 'fastbelt') {
    const q = app.g && app.g.ghosts[0], near = q && Math.max(Math.abs(q.x - x), Math.abs(q.y - y)) === 1 && !s.look(x, y); app.drag = { x: near ? q.x : x, y: near ? q.y : y, anchors: [] }; return;
  }
  app.drag = { row: true, x, y };
}
function toolMove() {
  if (app.drag && app.drag.del) removeAt(true);
}
function toolUp() {
  const d = app.drag, steps0 = d && d.row && app.tool ? rowPlan() : null; app.drag = null; if (!d || d.del || !app.tool) return;
  if (!canWork()) { flash('只有站在融雪区里才能建造', 'bad'); return; }
  if (steps0) { placeRow(steps0); return; }
  const [x, y] = toolCell(app.tool), s = app.sim, path = dragPath(s, d, [x,y]); app._pv = null;
  if (!path) { flash('找不到可行路线', 'bad'); return; }
  const steps = s.gauge(s.planBelt(path, app.tool, app.dir)), n = s.cmdPlanBelt(steps);
  if (!steps.length) return; if (n) { told(steps); lesson(); } else
  flash((steps.find(q => q.why) || { why: '材料不足' }).why || '材料不足', 'bad');
  if (path.length > 1) app.dir = steps[steps.length - 1].dir;
}
// A click on a building fires instead of selecting it: in frozen land, while a relay is being held, right after a shot, or with a machine in view.
// It never depends on machines out of sight, as that would give them away.
const threat = () => { const s = app.sim, p = s.player; return !s.clean(p.x, p.y) || !!s.bubble() || now() - firedAt < 3 || s.enemies.some(e => e.mode !== 'sleep' && shown(e) > 0.5 && Math.hypot(e.x - p.x, e.y - p.y) < 11); };
let firedAt = -9;

function bindInput() {
  document.addEventListener('contextmenu', e => { if (!/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) e.preventDefault(); });
  cv.addEventListener('pointerdown', e => {
    if (riding()) return;
    window.focus(); wake(); // focus is needed for keyboard input when embedded in an iframe
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    app.mouse.x = e.clientX; app.mouse.y = e.clientY; app.mouse.over = true; app.sim.lastInput = app.sim.t; const s = app.sim, [wx, wy] = mouseW();
    if (e.button === 2) { if (app.tool) { app.tool = null; app.drag = null; } else { cv.setPointerCapture(e.pointerId); app.box = { x: wx, y: wy, sx: e.clientX, sy: e.clientY, add: e.shiftKey, moved: false }; } return; }
    if (e.button === 1) { e.preventDefault(); const b = s.look(Math.floor(wx), Math.floor(wy)); if (!b || !s.clean(s.player.x, s.player.y)) sendLamp(); else if (b && !BUILD[b.type].hidden) { app.dir = b.dir; if (b.recipe) app.last.recipe = b.recipe; if (b.filter) app.last.filter = b.filter; app.tool = null; setTool(b.type); } return; }
    if (e.button !== 0) return;
    cv.setPointerCapture(e.pointerId);
    if (e.altKey && dbg && dbg.open) { s.player.x = wx; s.player.y = wy; return; }
    if (app.tool) { toolDown(); return; }
    if (e.shiftKey && (s.clean(s.player.x,s.player.y) || app.pick.size || s.look(Math.floor(wx),Math.floor(wy)))) { app.box = { x: wx, y: wy, sx: e.clientX, sy: e.clientY, add: true, moved: false }; return; }
    app.pick.clear();
    const b = s.look(Math.floor(wx), Math.floor(wy));
    if (b && !threat()) { app.sel = b.id; return; }
    app.sel = 0; app.mouse.down = true; s.in.tap = !riding() && !app.paused && !app.modal;
  });
  addEventListener('pointermove', e => { app.mouse.x = e.clientX; app.mouse.y = e.clientY; }, true); // the aim follows the pointer over HUD panels too
  cv.addEventListener('pointermove', () => { app.mouse.over = true; if (app.drag) toolMove(); const b = app.box; if (b && Math.hypot(app.mouse.x - b.sx, app.mouse.y - b.sy) > 6) b.moved = true; });
  cv.addEventListener('pointerup', e => { if (app.box) { boxDone(); return; } if (e.button === 0) { app.mouse.down = false; toolUp(); } });
  // A second button pressed during a drag raises no pointerdown, only mousedown.
  cv.addEventListener('mousedown', e => {
    if (e.button !== 2 || !app.drag) return;
    if (app.drag.anchors?.length) app.drag.anchors.pop();
    else { app.drag = null; app.tool = null; app.mouse.down = false; }
    app._pv = null; hudDirty = true;
  });
  cv.addEventListener('pointercancel', () => { app.mouse.down = false; app.drag = null; app.box = null; });
  cv.addEventListener('pointerleave', () => { app.mouse.over = false; });
  cv.addEventListener('wheel', e => { e.preventDefault(); if (riding()) return; app.zoom = 0; app.cam.z = Math.min(2 * scale, Math.max(0.28 * scale, app.cam.z * (e.deltaY < 0 ? 1.12 : 1 / 1.12))); }, { passive: false });
  // HUD buttons act on pointerdown because their markup may be refreshed between press and release.
  const act = e => { const el = e.target.closest && e.target.closest('[data-act]'); if (!el) return; e.preventDefault(); window.focus(); wake(); doAct(el.dataset.act, el.dataset.v, el.dataset.w); };
  document.addEventListener('pointerdown', e => { if (opening.diving || (riding() && !app.modal)) return; if (e.button === 0 && e.target !== cv) act(e); });
  document.addEventListener('click', e => { if (e.detail === 0) act(e); });
  const typing = e => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target.type !== 'range' && e.target.type !== 'checkbox';
  // e.code keeps shortcuts working while an IME is active.
  addEventListener('keydown', e => {
    if (dbg?.snapshot) {
      if (e.code === 'Escape') { e.preventDefault(); dbg.restore(); }
      else if (filmStop && e.code === 'Space') dbg.restore();
      else if (riding()) endRide();
      return;
    }
    if (opening.diving || (riding() && !app.modal)) {
      if (/^(Key[WASD]|Arrow.+|Shift.+|Space|Tab|Enter)$/.test(e.code)) e.preventDefault();
      if (/^(Key[WASD]|Arrow.+|Shift.+)$/.test(e.code)) app.keys.add(e.code);
      return;
    }
    if (typing(e)) return;
    if (e.ctrlKey || e.metaKey) { if (app.modal || e.repeat || (e.code !== 'KeyC' && e.code !== 'KeyV')) return; e.preventDefault(); if (e.code === 'KeyC') copyPick(); else startPaste(); return; }
    const c = e.code; if (['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Quote', 'Slash'].includes(c) && !app.modal) e.preventDefault();
    if(filmStop){if(c==='Escape'||c==='Space'){e.preventDefault();if(!lockedFilm)finishFilm()}return}
    if (e.repeat) return;
    app.sim.lastInput = app.sim.t; wake();
    if (DEV && (c === 'Backquote' || c === 'F2')) { e.preventDefault(); doAct('debug'); return; }
    if (app.modal) { if ((c === 'Escape' && app.modal !== 'start') || (c === 'KeyT' && app.modal === 'tech') || (c === 'KeyH' && app.modal === 'help') || app.modal === 'start' && c === 'Enter') { if (app.modal === 'start') doAct(hasSave() ? 'continue' : 'scenario', '0'); else closeModal(); } return; }
    if (c === 'KeyC' && app.drag?.anchors) {
      const d = app.drag, cell = toolCell(app.tool), prev = d.anchors.at(-1) || [d.x,d.y];
      if (cell[0] === prev[0] && cell[1] === prev[1]) return;
      const s = app.sim;
      if (s.look(...cell) || s.isRock(...cell) || s.truckAt(...cell) ||
          (!s.cheat.anywhere && !s.clean(...cell)) || !dragPath(s, d, cell)) {
        flash('锚点需要空地，线路不能交叉', 'bad');
      } else d.anchors.push(cell);
      app._pv = null; hudDirty = true; return;
    }
    if(c==='KeyC'||c==='KeyV'){
      const p=app.sim.player;
      if(c==='KeyC'){p.flood=!p.flood;p.blackout=false}else p.blackout=!p.blackout;
      flash(p.blackout?'手电关闭 · V 恢复':p.flood?'散光  90°  /  6.5 格':'聚光  50°  /  11 格');return;
    }
    app.keys.add(c);
    if (DEV && e.shiftKey && /^Digit[0-3]$/.test(c) && app.sim.Y) { doAct('yard', c === 'Digit0' ? '0' : String(+c[5] - 1)); return; }
    if (/^Digit\d$/.test(c)) setTool(HOT[(+c[5] + 9) % 10]);
    else if (c === 'KeyR') { if (app.tool === 'paste') { for (let i = e.shiftKey ? 3 : 1; i--;) app.clips[app.clip] = turned(app.clips[app.clip]); } else if (app.tool || !app.sel) { if (app.tool) { app.dir = (app.dir + (e.shiftKey ? 3 : 1)) % 4; app.aimed = true; } else app.sim.cmdReload(); } else app.sim.cmdRotate(app.sel); }
    else if (c === 'KeyX' || c === 'Delete') { if (app.pick.size) tearPick(); else setTool('del'); }
    else if (c === 'KeyG') haul();
    else if (c === 'KeyB') { if (!canWork()) flash('只有站在融雪区里才能重建', 'bad'); else { const n = app.sim.cmdPlanGhosts(); flash(n ? fill(COPY.crew.rebuilt, { n }) : COPY.crew.noGhosts, n ? 'good' : 'info'); } }
    else if (c === 'Tab') doAct('bag');
    else if (c === 'KeyF') grab();
    else if (c === 'KeyT') { if (showPanel(app.sim, 'tech')) openTech(); }
    else if (c === 'KeyH') openHelp();
    else if (c === 'KeyP') doAct('pause');
    else if (c === 'Space') app.sim.cmdDash();
    else if (c === 'KeyQ' && !(app.tool || app.drag || app.sel || app.pop || app.pick.size || app.box)) sendLamp();
    else if (c === 'KeyQ' || c === 'Escape') { app.tool = null; app.drag = null; app.sel = 0; app.pop = false; app.pick.clear(); app.box = null; }
    else if (c === 'KeyM') { app.cam.z = (app.cam.z < 0.5 * scale ? 1.25 : 0.3) * scale; }
  });
  addEventListener('keyup', e => app.keys.delete(e.code));
  addEventListener('blur', () => { app.keys.clear(); app.mouse.down = false; app.box = null; });
  for (const k of ['pointerdown', 'keydown']) document.addEventListener(k, () => wake(), { capture: true }); // browsers allow sound from the first press on, wherever it lands
  document.addEventListener('visibilitychange', () => { if (document.hidden) ambience({}); }); // no frames run in a hidden tab, so nothing else would turn it down
  addEventListener('beforeunload', () => { if (app.sim && !app.modal && keeps(app.sim)) save(); });
}
// Q first puts away whatever is in hand; with nothing in hand it sends the escort lamp.
function sendLamp() { const s = app.sim, [x, y] = mouseW(), why = s.cmdHelper(x, y); if (why) flash(why, 'info'); hudDirty = true; }
function doAct(a, v, w) {
  if (lockedFilm || opening.diving || (riding() && !app.modal && !dbg?.snapshot)) return;
  if (dbg?.snapshot) {
    if (a === 'skipFilm') dbg.restore();
    else if (a === 'replay') playFilm();
    else if (a === 'menu' || a === 'continue' || a === 'close' || a === 'debug') dbg.restore();
    return;
  }
  const s = app.sim;
  switch (a) {
    case 'tool': setTool(v); break;
    case 'help': openHelp(); break;
    case 'techPanel': if (showPanel(s, 'tech')) openTech(); break;
    case 'debug': if (DEV && dbg) dbg.toggle(); break;
    case 'close': closeModal(); break;
    case 'desel': app.sel = 0; break;
    case 'pause': app.paused = !app.paused; if (dbg) dbg.sync(); break;
    case 'scenario': if (!DEV && +v > 0) break; leave(() => startScenario(+v)); break;
    case 'yard': startYard(+v, w !== 'reset'); break;
    case 'begin': leave(() => { closeModal(); flash(COPY.hints.shiftBrief, 'good'); }); break;
    case 'order': openOrder(+v || 0); break;
    case 'menu': if (keeps(app.sim)) save(); openStart(); break;
    case 'continue': leave(() => { if (!loadSave()) { closeModal(); startYard(0); openStart(); flash('存档读取失败', 'bad'); } }); break;
    case 'recipe': app.last.recipe = v; if (!s.setPlan(app.sel, 'recipe', v)) s.cmdRecipe(app.sel, v); break;
    case 'filter': app.last.filter = v; if (!s.setPlan(app.sel, 'filter', v)) s.cmdFilter(app.sel, v); break;
    case 'keep': if (!s.setPlan(app.sel, 'keep', +v)) s.cmdKeep(app.sel, +v); break;
    case 'unplan': if (!s.cmdCancel(app.sel)) { cue('remove'); flash(COPY.crew.cancelled); } app.sel = 0; break;
    case 'unplanAll': if (s.cmdClearPlans()) { cue('remove'); flash(COPY.crew.cancelled); } break;
    case 'rotate': s.cmdRotate(app.sel); break;
    case 'music': case 'effects': volume(a, +v); openHelp(); break;
    case 'uiSize':
      if (!uiOptions.includes(+v)) break;
      uiPercent = +v;
      try { localStorage.setItem('fs43-ui', v); } catch {}
      fitView(); openHelp(); break;
    case 'quality': setQuality(v); try { localStorage.setItem('fs40-quality', quality.mode); } catch {} openHelp(); break;
    case 'ease':if(Object.hasOwn(soften,v)){soften[v]=!soften[v];sound.lightBass=soften.bass;
      try{localStorage.setItem('fs37-'+v,soften[v]?'1':'0')}catch{}openHelp()}break;
    case 'aid': app.aid = !app.aid; try { localStorage.setItem(AID_KEY, app.aid ? '1' : '0'); } catch { /* storage may be blocked */ } openHelp(); break;
    case 'squad': if (w === 'new') { app.squad = +v; try { localStorage.setItem(SQUAD_KEY, v); } catch { /* storage may be blocked */ } $('squad').outerHTML = squadPick(true); } else { s.cmdSquad(+v); openHelp(); } break;
    case 'remove': { const b = s.buildings.get(app.sel); if (b) { if (!canWork()) flash('只有站在融雪区里才能拆除', 'bad'); else { const why = s.cmdTear(b.x, b.y); if (why) flash(why, 'bad'); else { cue('remove'); app.sel = 0; } } } break; }
    case 'returnFlow': {
      const b = s.buildings.get(app.sel);
      if (b) b.returnOff = !b.returnOff;
      break;
    }
    case 'oc': { const why = s.cmdOverclock(app.sel); if (why) flash(why, 'bad'); break; }
    case 'tech': { const why = s.cmdTech(v); if (why) flash(why, 'bad'); openTech(); break; }
    case 'up': { const why = s.cmdUpgrade(v); if (why) flash(why, 'bad'); openTech(); break; }
    case 'take': { let why = null, n = w === '5' ? 5 : 1; while (n-- && !why) why = s.cmdTakeKit(v); if (why) flash(why, 'bad'); break; }
    case 'store': { const why = s.cmdStoreKit(v); if (why) flash(why, 'bad'); break; }
    case 'drop': s.cmdDrop(v); break;
    case 'haul': haul(v); break;
    case 'replay': if(s.won && !s.stats.pendingFilm) playFilm(); break;
    case 'skipFilm': finishFilm(); break;
    case 'log': copyText(playLog()); break;
    // goods handled by hand on the selected belt or machine
    case 'get': { const why = s.cmdTake(app.sel, v, w === 'all' ? 99 : 1); if (why) flash(why, 'bad'); break; }
    case 'put': { const why = s.cmdPut(app.sel, v); if (why) flash(why, 'bad'); break; }
    case 'grab': { const why = s.cmdGrab(app.sel); if (why) flash(why, 'bad'); break; }
    case 'power':
      // Below 860px the inspector and the power breakdown share the same space.
      if (app.sel && innerHeight < 860) { app.sel = 0; app.pw = true; }
      else app.pw = !app.pw;
      break;
    case 'bag': app.pop = !app.pop; s.learn.bag = true; break;
    case 'cat': app.cat = v; break;
    case 'res': app.moreRes = !app.moreRes; break;
    case 'mute': mute(!sound.muted); break;
    case 'skip': s.guided = false; s.mark('skip'); flash(COPY.tutorial.skipped, 'good'); break;
    default: if (dbg) dbg.act(a, v, w);
  }
  hudDirty = true;
}

// ---------- frame ----------
const soften={flash:false,shake:false,bass:false};
try{for(const k in soften)soften[k]=localStorage.getItem('fs37-'+k)==='1'}catch{}
sound.lightBass=soften.bass;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
let last = 0, acc = 0, hudT = 0, hudDirty = true, saveT = 0;
function readInput() {
  const s = app.sim, k = app.keys, i = s.in, on = !app.modal;
  i.mx = on ? (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0) : 0;
  i.my = on ? (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0) - (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) : 0;
  const [wx, wy] = mouseW(); i.ax = wx - s.player.x; i.ay = wy - s.player.y;
  i.sprint = on && !app.tool && !app.drag && !app.box && (k.has('ShiftLeft') || k.has('ShiftRight'));
  i.fire = on && app.mouse.down && !app.tool; if (i.fire) firedAt = now(); i.use = on && k.has('KeyE');
  if (i.mx || i.my || i.fire || i.use) s.lastInput = s.t;
}
export function stepOnce(n = 1) { for (let i = 0; i < n; i++) app.sim.step(DT); }
function frame(ms) {
  if (dbg?.snapshot && ms >= dbg.until) dbg.restore();
  const rdt = Math.max(0, Math.min(0.1, (ms - last) / 1000 || 0)); last = ms;
  app.view.fps += ((rdt > 0 ? 1 / rdt : 60) - app.view.fps) * 0.05;
  pace(rdt);
  const waiting = riding() && !app.sim.player.enter.t && ms < app.waitUntil && !arrivalReady();
  const s = app.sim, halt = waiting || app.paused || (!!app.modal && !false); // behind the opening the game waits as it is
  readInput(); alarm(halt || s.player.dead ? 0 : s.player.airStage);
  juice.still = soften.shake || calm.matches; juice.dim = soften.flash; if (juice.stop > 0) juice.stop -= rdt; // a blow holds the picture for a few hundredths
  if (!halt && juice.stop <= 0) {
    acc += rdt * app.speed; const t0 = performance.now(); let n = 0;
    while (acc >= DT) { s.step(DT); acc -= DT; n++; if (performance.now() - t0 > 28) { acc = 0; break; } }
    if (n) app.view.ms += ((performance.now() - t0) / n - app.view.ms) * 0.1;
    if ((saveT += rdt) > 20) { saveT = 0; if (keeps(s) && !app.modal) save(); }
  }
  if (s.zones[3].deploy && !dbg?.snapshot) preloadTrailer();
  for (const [n, x, y] of s.cues) { feel(n, x, y); hear(n, x, y); } s.cues.length = 0; if (!halt && !riding()) prowl(rdt * app.speed);
  const p = s.player, f = Math.min(1, rdt * 10); const ride = riding(), L = lead(ride, rdt), [cx, cy] = ride ? RIDE : [p.x + (s.Y ? 1.6 : 0) + L[0], p.y - 0.4 + L[1]], g = app.zoom && !ride ? Math.min(1, rdt * 3.2) : f; app.cam.x += (cx - app.cam.x) * g; app.cam.y += (cy - app.cam.y) * g; if (halt && Math.hypot(cx - app.cam.x, cy - app.cam.y) < 0.03) { app.cam.x = cx; app.cam.y = cy; }
  if (app.zoom && !ride) { if (!app.landed) { app.landed = true; if (app.sim.truck && app.sim.truck.lit) flash(COPY.light.truck); } app.cam.z += (app.zoom - app.cam.z) * g; if (Math.abs(app.cam.z - app.zoom) < 0.004) { app.cam.z = app.zoom; app.zoom = 0; app.landed = false; } }
  const reveal = s.hudReveal(0.4); // the goal comes first, the other panels follow
  document.body.classList.toggle('ride', ride);
  document.body.classList.toggle('settle', !ride && reveal < 1);
  document.body.style.setProperty('--goal', s.hudReveal()); document.body.style.setProperty('--reveal', reveal);
  drawOpening(rdt);
  if (app.sim !== s) { requestAnimationFrame(frame); return; } // the dive has just landed in another game: the rest of this frame would still read the old one
  if (!opening.solid) {
    const { x, y, z } = app.cam, [jx, jy] = jolt(now()), out = now() - app.claimAt; app.cam.x += jx; app.cam.y += jy;
    if (out < 4.2 && !calm.matches && !app.zoom) app.cam.z *= 1 - 0.13 * Math.pow(Math.sin(Math.min(1, out / 1.5) * Math.PI / 2), 2) * (1 - Math.pow(Math.max(0, (out - 1.5) / 2.7), 2) * (3 - 2 * Math.max(0, (out - 1.5) / 2.7))); // the view opens as a district thaws
    draw(rdt); app.cam.x = x; app.cam.y = y; app.cam.z = z;
  }
  // Records are filed without interrupting: #0417 comes with the first crate, each zone's own record with its third.
  if (s.Y && !app.read0417 && s.stats.crates > 0) { app.read0417 = true; flash(fill(COPY.crew.archived, COPY.records[0])); }
  if (!s.Y && !app.modal && s.stats.opened) { const o = s.stats.opened, seen = s.stats.records || (s.stats.records = []), i = COPY.records.findIndex((_, i) => !seen.includes(i) && (i ? o[i] >= 3 : s.stats.crates > 0)); if (i >= 0) { seen.push(i); flash(fill(COPY.crew.archived, COPY.records[i])); } }
  // A spent filter is felt: a puff of steam from the rig, a click, one light less on the panel.
  if (p.swapT !== app.swap) { app.swap = p.swapT; app.swapAt = now(); if (p.swapT) for (let i = 0; i < 9; i++) puff(p.x + (Math.random() - 0.5) * 0.3, p.y - 1, { vx: (Math.random() - 0.5) * 1.6, vy: -1 - Math.random() * 0.5, r: 0.1, g: 0.5, life: 0.7, a: 0.9 }); }
  // A blow is felt: sparks on the side it came from, a short jolt of the picture.
  if (app.hit.of !== p) app.hit = { at: p.hitT, of: p, t: -9 };
  if (p.hitT !== app.hit.at) { const a = p.hitA; app.hit = { at: p.hitT, of: p, t: now(), a }; shake(0.42); hold(0.05); if (a !== undefined) { punch(a + Math.PI, 0.22); sparks(p.x + Math.cos(a) * 0.3, p.y + Math.sin(a) * 0.3, 14, { a, spread: 1.7, v: 7 }); } if (a !== undefined) for (let i = 0; i < 10; i++) puff(p.x + Math.cos(a) * 0.35, p.y - 0.35 + Math.sin(a) * 0.3, { vx: Math.cos(a) * 2 + (Math.random() - 0.5) * 5, vy: Math.sin(a) * 2 + (Math.random() - 0.5) * 4, r: 0.05, g: -0.04, c: i % 3 ? '#ffc46b' : '#fff2c4', life: 0.3, a: 1 }); }
  if (!!p.dead !== app.down) { app.down = !!p.dead; if (p.dead && !p.saved && app.downOf === p) { boom(p.x, p.y, 1.1); hold(0.12); } app.downOf = p; }
  for (const e of s.events) if (e.i > app.seen) { app.seen = e.i; if (e.msg !== COPY.filter.warn2 && e.msg !== COPY.filter.warn3) flash(e.msg, e.kind, true); } // the banner already says these
  placeCard();
  for (const t of app.toasts) t.t -= rdt; app.toasts = app.toasts.filter(t => t.t > 0);
  if ((hudT -= rdt) <= 0 || hudDirty || p.reload>0) { hudT = 0.12; hudDirty = false; hud(); listen(halt, riding() && !app.paused && !app.modal); if (dbg) dbg.tick(); }
  // A short pause before the end screen, so that the last thaw or the last hit is seen.
  if ((s.won || s.lost) && !app.endShown && !app.modal) { if (!app.endAt) app.endAt = now() + (s.won ? 3 : 1); if (now() > app.endAt) { app.endShown = true; if(s.won){if(keeps(s))save();playFilm(true)}else openEnd(); } }
  requestAnimationFrame(frame);
}

// ---------- weight ----------
// Out in the snow the camera leans towards the aim and the way ahead. At home and while building it stays put, so that clicks land where they were meant.
const leadAt = [0, 0];
function lead(ride, dt) {
  if (app.paused || app.modal) return leadAt;
  const s = app.sim, p = s.player, free = !ride && !app.tool && !app.drag && !app.box && !app.modal && !app.paused && !p.dead && !p.enter && !calm.matches && (!s.clean(p.x, p.y) || now() - firedAt < 2.5), S = T * app.cam.z;
  let x = 0, y = 0; if (free) { x = Math.max(-1.7, Math.min(1.7, (app.mouse.x - cv.clientWidth / 2) / S * 0.13 + p.vx * 0.10)); y = Math.max(-1.2, Math.min(1.2, (app.mouse.y - cv.clientHeight / 2) / S * 0.13 + p.vy * 0.10)); }
  const k = 1 - Math.exp(-dt * 2.6); leadAt[0] += (x - leadAt[0]) * k; leadAt[1] += (y - leadAt[1]) * k; for (const i of [0, 1]) if (!free && Math.abs(leadAt[i]) < 0.004) leadAt[i] = 0; return leadAt;
}
const SIZE = { runner: 0.62, spitter: 0.74, brute: 1.15, boss: 2.1 };
// What the rules report, given weight: pieces, sparks, light, a push of the picture. Nothing is shown where the player cannot see.
function feel(name, x, y) {
  if (name === 'wave') app.waveAt = now();
  if (riding()) return; const s = app.sim, p = s.player, d = Math.hypot(x - p.x, y - p.y); if (d > 34) return;
  const sees = () => s.litZone(s.zoneOf(x, y)) || s.canSee(x, y, 0.5), near = Math.max(0, 1 - d / 16), snow = (X, Y) => ground && ground.cover(X, Y), dust = (n, X, Y, w, o = {}) => { for (let i = 0; i < n; i++) puff(X + (Math.random() - 0.5) * w, Y + (Math.random() - 0.5) * 0.3, { vx: (Math.random() - 0.5) * 2.4, vy: -0.15, r: 0.12, g: 0.55, life: 0.6, a: 0.5, c: snow(X, Y) ? '#eef4fa' : '#a59c90', ...o }); };
  if (name === 'shot') {
    const a = p.ang, side = Math.cos(a) < 0 ? 1 : -1, m = app.view.muzzle; punch(a + Math.PI, s.up.rifle ? 0.055 : 0.085); wreck(p.x + Math.cos(a) * 0.25, p.y + 0.15, 1, 'shell', { a: a + side * 1.9, spread: 0.8, v: 2.6, up: 4.4, s: 0.12, life: 24, z: 0.6 });
    if (m) { sparks(m.x, m.y + 0.35, 4, { a, spread: 0.7, v: 11, up: 1.2, life: 0.16, z: 0.35 }); for (let i = 0; i < 2; i++) puff(m.x + Math.cos(a) * 0.15, m.y + Math.sin(a) * 0.15, { vx: Math.cos(a) * 1.6, vy: Math.sin(a) * 1.6 - 0.3, r: 0.06, g: 0.4, life: 0.5, a: 0.35, c: '#cfd3d4' }); }
  } else if (name === 'turret') { if (sees()) wreck(x + 0.5, y + 0.4, 1, 'shell', { v: 2, up: 3.6, s: 0.11, life: 16 }); if (d < 7) shake(0.025); }
  else if (name === 'hit') { app.markAt = now(); if (sees()) { const a = Math.atan2(y - p.y, x - p.x); sparks(x, y, 9, { a: a + Math.PI, spread: 2, v: 7, life: 0.34 }); sparks(x, y, 4, { a, spread: 0.8, v: 9, life: 0.3 }); if (Math.random() < 0.4) wreck(x, y, 1, 'plate', { a, spread: 1.4, v: 3.6, s: 0.13, hot: 0.5, life: 14 }); flare(x, y, 1.9, [1, 0.66, 0.3], 0.08, 2.2); } }
  else if (name === 'boom') {
    const f = s.fx.find(q => q.k === 'boom' && q.x === x && q.y === y), k = f && Object.keys(ENEMY).find(q => ENEMY[q].c === f.c); if (!f || !sees()) { shake(0.12 * near); return; }
    const size = k ? SIZE[k] : 1.35; boom(x, y, size, !k); if (snow(x, y + 0.3)) wreck(x, y, Math.round(7 * size), 'ice', { v: 4.4, s: 0.16, life: 7 }); dust(Math.round(6 * size), x, y, 0.8, { r: 0.22, g: 0.8, life: 0.95, c: '#5b5a5a', a: 0.6 }); if (d < 13) hold(k === 'boss' ? 0.16 : k === 'brute' ? 0.075 : 0.042);
  } else if (name === 'gnaw') { if (sees()) sparks(x, y, 7, { v: 5 }); }
  else if (name === 'place') { dust(5, x, y + 0.4, 1.4); if (d < 9) shake(0.05); }
  else if (name === 'crate') { dust(7, x, y, 0.8); sparks(x, y, 9, { v: 3, up: 6, life: 0.6, c: '#ffe08a' }); wreck(x, y, 3, 'plate', { v: 2.2, s: 0.14, life: 18, c: '#7a5a34' }); flare(x, y, 3, [1, 0.74, 0.36], 0.35, 1.6); punch(-Math.PI / 2, 0.05); }
  else if (name === 'dash') { const a = Math.atan2(p.dvy, p.dvx); punch(a, 0.12); if (snow(p.x, p.y + 0.4)) wreck(p.x, p.y + 0.4, 5, 'ice', { a: a + Math.PI, spread: 1.3, v: 3.2, up: 3, s: 0.1, life: 5 }); }
  else if (name === 'claim') { app.claimAt = now(); { const z = s.zoneOf(x + 1, y + 1); app.placeAt = { ...app.placeAt, [z]: now() }; sign(s.Z[z].n, COPY.opening.claimed, true); } wave(x + 1, y + 1, 1.5, 17, 1.5); shake(0.5); hold(0.10); flare(x + 1, y + 1, 19, [1, 0.70, 0.34], 1.9, 3.4); sparks(x + 1, y + 1, 60, { v: 11, up: 8, life: 1.1 }); wreck(x + 1, y + 1, 18, 'ice', { v: 7.5, up: 7, s: 0.2, life: 7 }); dust(16, x + 1, y + 1.4, 3, { r: 0.4, g: 1.5, life: 1.3 }); }
  else if (name === 'relayLost') shake(0.5);
  else if (name === 'shutter') shake(0.16 * near);
  else if (name === 'bruteStrike' || name === 'bossStrike') { const k = name === 'bossStrike' ? 1.7 : 1; shake(0.26 * k * near); if (sees()) { wave(x, y + 0.4, 0.6 * k, 12, 0.35); dust(Math.round(8 * k), x, y + 0.5, 1.6, { r: 0.2, g: 0.9 }); if (snow(x, y + 0.5)) wreck(x, y + 0.5, 6, 'ice', { v: 4, up: 4, s: 0.14, life: 6 }); } }
  else if (name === 'spitterStrike') { if (sees()) flare(x, y, 2.6, [0.25, 0.9, 1], 0.14, 2.4); }
}

// ---------- sound ----------
// How far each sound of the machines carries, in tiles. Everything else carries 20.
const CARRY = { Idle: 15, Move: 19, Wind: 17, Strike: 17, Rouse: 19 }, FOE = /^(?:runner|spitter|brute|boss)(Idle|Move|Wind|Strike|Rouse)$/;
// Left and right follow the screen. Walls muffle, and so does having one's back turned.
function hear(name, x, y) {
  if (name==='underAttack') { cue('underAttack',{near:1,pan:Math.tanh((x-app.sim.player.x)/20)}); return; }
  if (name.startsWith('truck')) { cue(name); return; }
  if (riding() && name!=='stepHard') return;
  const s = app.sim, p = s.player, m = FOE.exec(name), dx = x - p.x, dy = y - p.y, d = Math.hypot(dx, dy); let R = m ? CARRY[m[1]] : name === 'shutter' ? 46 : 20;
  if (m && d > 5 && Math.hypot(p.vx, p.vy) > 1) R *= 0.72; // one's own steps cover what is far away
  if (d >= R) return;
  if ((name === 'bruteMove' || name === 'bossMove') && d <= 9) { shake(0.10 * (1 - d / 11) * (name === 'bossMove' ? 1.6 : 1)); if (!calm.matches && d <= 6 && now() - dipAt > 2.2 && Math.random() < 0.32) dipAt = now(); }
  let muffle = 0; if (m || ['lock','vent','chain'].includes(name) || name === 'gnaw' || name === 'shutter') { const back = p.dead > 0 ? 0 : (1 - Math.cos(Math.atan2(dy, dx) - p.ang)) / 2; muffle = Math.min(0.9, (d > 1 && !s.clearLine(p.x, p.y, x, y) ? 0.6 : 0) + 0.3 * back); }
  cue(name, { pan: Math.max(-1, Math.min(1, dx / 12)), near: 1 - d / R, muffle });
  if (app.aid && m && !s.canSee(x, y, 0.4)) { const a = Math.round(Math.atan2(dy, dx) / 0.7854) * 0.7854; if (!echoes.some(q => q.a === a && q.t < 0.6)) echoes.push({ a, t: 0 }); }
}
let dipAt = -5;
const echoes = []; // optional marks for sounds from the dark, off by default
// The machines have a voice of their own: a low hum at rest, steps and tracks on the move. Only the nearest few speak at once.
const voiceT = new WeakMap(), FOE_PACE = { runner: 0.3, spitter: 0.45, brute: 0.7, boss: 0.8 };
function prowl(dt) {
  const s = app.sim, p = s.player, L = [];
  for (const e of s.enemies) {
    const d = Math.hypot(e.x - p.x, e.y - p.y); if (d > CARRY.Move) continue;
    let q = voiceT.get(e); if (!q) voiceT.set(e, (q = { t: Math.random() * 2.5, x: e.x, y: e.y, go: 0 })); q.t -= dt;
    if (dt > 0) q.go = q.go * 0.8 + (Math.hypot(e.x - q.x, e.y - q.y) / dt > 0.4 ? 0.2 : 0); q.x = e.x; q.y = e.y;
    const go = q.go > 0.5; if (go && q.t > FOE_PACE[e.k]) q.t = Math.random() * FOE_PACE[e.k]; if (q.t <= 0 && (go || d < CARRY.Idle)) L.push([d, e, q, go]);
  }
  L.sort((a, b) => a[0] - b[0]); for (const [i, [, e, q, go]] of L.entries()) { q.t = go ? FOE_PACE[e.k] * (0.85 + Math.random() * 0.3) : 2.5 + Math.random() * 1.5; if(i<3){
    hear(e.k+(go?'Move':'Idle'),e.x,e.y);
    if(go&&['brute','runner','boss'].includes(e.k)&&L[i][0]>5 && (!q.chain||s.t>q.chain)){
      hear('chain',e.x,e.y);q.chain=s.t+2.3+Math.random()*2;
    }else if(!go&&L[i][0]<9&&Math.random()<.35)hear('vent',e.x,e.y);
  } }
}
// Levels of the continuous layers. wind: the arrival is on screen, so its wind blows even while the game still waits for its sounds.
function listen(halt, wind) {
  const s = app.sim, p = s.player, ride = riding(), claimed = !!s.zones[s.zoneOf(p.x, p.y)].claimed, unclaimed = (!p.dead || p.saved) && !claimed, away = (!p.dead || p.saved) && !s.clean(p.x, p.y), kinds = {}; let m = 0;
  // kinds: per machine type how much of it runs nearby (0..1) and from which side (-1..1), so that each can have a voice of its own.
  if (!ride) for (const b of s.buildings.values()) {
    if ((BUILD[b.type].size < 2 && !b.items) || b.type === 'relay') continue; const dx = b.x + 1 - p.x, d = Math.hypot(dx, b.y + 1 - p.y); if (d > 10 || !s.active(b) || (b.items ? !b.items.length : b.type !== 'hq' && !running(s, b))) continue;
    const v = (1 - d / 10) * (b.items ? 0.04 : 0.3), k = kinds[b.items ? 'belt' : b.type] || (kinds[b.items ? 'belt' : b.type] = [0, 0]); k[0] += v; k[1] += v * dx / 8; if (!b.items) m += v;
  }
  for (const k in kinds) { const q = kinds[k]; q[1] = Math.max(-1, Math.min(1, q[1] / q[0])); q[0] = Math.min(1, q[0]); }
  // A few updates per second are enough, the sound module smooths between them.
  ambience(halt ? (wind ? { wind: 0.35 } : {}) : { wind: ride ? 0.35 : unclaimed ? 1 : 0.18, machines: Math.min(1, m), kinds });
  score(halt, away, claimed);
  dbg?.afterScore();
}
// What the score hears of the game. Danger counts only what the player knows of: machines in sight, blows, shots, an announced wave.
function score(halt, away, claimed) {
  const s = app.sim, p = s.player, d = s.zones.find(z => z.deploy);
  // While the picture of the valley clears after the dive the game already runs: that is no longer the title.
  const mode = app.view.scene = opening.diving ? 'ride' : opening.solid || app.modal === 'start' ? 'title' : app.modal === 'end' ? 'end' : riding() ? 'ride' : p.dead ? 'down' : !claimed ? 'frozen' : 'home';
  tune(); const on = stand(); if (!on) return;
  let heat = Math.max(0, 0.75 - (s.t - p.hitT) / 8, app.waveAt !== undefined && now() - app.waveAt < 14 ? 0.35 : 0);
  if (!opening.shown) for (const e of s.enemies) if (e.mode !== 'sleep' && s.grade(e) > 0) { const q = Math.hypot(e.x - p.x, e.y - p.y); if (q < 17) heat += (e.k === 'boss' ? 0.9 : e.k === 'brute' ? 0.5 : 0.24) * (1 - q / 24); }
  music(on[0], on[1], { mode, claimed, request: app.musicRequest, zoneMode: app.zoneMode, heat: Math.min(1, heat), hold: d ? Math.min(1, d.deploy.t / d.deploy.dur) : 0, left: d ? d.deploy.dur - d.deploy.t : 99, spring: s.zones.filter((z, i) => i && z.claimed).length / 3, air: away ? p.airStage || 0 : 0, halt, claims: s.zones.filter((z, i) => i && z.claimed).length, world: s });
}

// ---------- drawing ----------
const FONT = '"Microsoft YaHei UI","Microsoft YaHei","PingFang SC","Noto Sans SC",system-ui,sans-serif';
const now = () => performance.now() / 1000;
function text(str, x, y, px, c) {
  ctx.font = `700 ${Math.max(11, px) * scale}px ${FONT}`; ctx.lineJoin = 'round'; ctx.lineWidth = 3.5 * scale; ctx.strokeStyle = 'rgba(22,38,46,.92)'; ctx.strokeText(str, x, y); ctx.fillStyle = c; ctx.fillText(str, x, y);
}
// Label on an enamel plate, used for guidance so it reads on any background.
function tag(str, x, y, c = '#fff8e6', bg = C.red) {
  ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale); x = y = 0; ctx.font = `700 13px ${FONT}`; const w = ctx.measureText(str).width + 18; ctx.fillStyle = C.ink; ctx.beginPath(); ctx.roundRect(x - w / 2 - 2, y - 14, w + 4, 28, 6); ctx.fill(); ctx.fillStyle = bg; ctx.beginPath(); ctx.roundRect(x - w / 2, y - 12, w, 24, 5); ctx.fill(); ctx.fillStyle = c; ctx.fillText(str, x, y + 0.5); ctx.restore();
}
const pic = (c, x, y, w, h) => ctx.drawImage(mip(c, w * dev), x, y, w, h);
// Draws a sprite with its top-left corner at (x, y), w pixels wide. Returns the height used.
// bare: how much of the snow on it has melted, 0..1.
let bare = 0;
function spr(k, f, x, y, w, how) {
  const s = SPR[k], h = w * s.h / s.w, c = s.f[f % s.f.length], n = bare > 0.01 && SPR['n_' + k]; if (!n || bare < 0.99) pic(how ? how(c) : c, x, y, w, h);
  if (n) { const a = ctx.globalAlpha; if (bare < 0.99) ctx.globalAlpha = a * bare; pic(how ? how(n.f[0]) : n.f[0], x, y, w, h); ctx.globalAlpha = a; } return h;
}
// Melted share of the snow on something that stands at (x, y).
function melted(x, y) { const i = Math.floor(y * 14) * ground.w + Math.floor(x * 14), z = ground.zn[i]; return z ? Math.max(0, Math.min(1, (ground.grown[z] - ground.dn[i]) / 5)) : ground.mild ? 1 : 0; }
const thawed = (x, y, f) => { const b = bare; bare = melted(x, y); try { f(); } finally { bare = b; } };
// Centred sprite at map scale, optionally mirrored.
function actor(k, f, x, y, S, flip, how) {
  const s = SPR[k], w = s.w / 16 * S, h = s.h / 16 * S, c = s.f[f % s.f.length]; ctx.save(); ctx.translate(x, y); if (flip) ctx.scale(-1, 1); pic(how ? how(c) : c, -w / 2, -h / 2, w, h); ctx.restore(); return h;
}
// Contact shadows lie on the ground, whatever layer their owner is painted on.
const low = f => { if (ctx === LY.stand.g || ctx === LY.foe.g) on(LY.ground, f); else if (ctx !== LY.glow.g) f(); };
const shadow = (x, y, rx, a = 0.3) => low(() => { ctx.fillStyle = `rgba(30,38,44,${a})`; ctx.beginPath(); ctx.ellipse(x, y, rx, rx * 0.42, 0, 0, 7); ctx.fill(); });
// Frames 1..n are one walk cycle; n may be any length.
const stride = (k, d) => { const n = SPR[k].f.length - 1; return n < 1 ? 0 : 1 + Math.floor(d * n / 2) % n; };
const poses = new WeakMap(); // last seen position and facing per moving object, for animation only
function pose(o, k = 1) {
  let q = poses.get(o); if (!q) poses.set(o, (q = { x: o.x, y: o.y, left: false, d: 0, go: 0, vy: 0 }));
  const dx = o.x - q.x, dy = o.y - q.y, m = Math.hypot(dx, dy), t = now();
  // Rendering can outpace the fixed simulation step, so a still frame only counts as standing after 60 ms.
  if (m < 1e-6 && t - (q.t || 0) < 0.06) return q; q.t = t; if (Math.abs(dx) > 0.004) q.left = dx < 0; q.moving = m > 0.001; q.go += ((q.moving ? 1 : 0) - q.go) * 0.25; q.vy += ((q.moving ? dy / (m || 1) : 0) - q.vy) * 0.15; if (q.moving) q.side1 = (q.side1 || 0) + (Math.abs(dx) / m - (q.side1 || 0)) * 0.2; if (q.moving) { q.ux = (q.ux || 0) + (dx / m - (q.ux || 0)) * 0.3; q.uy = (q.uy || 0) + (dy / m - (q.uy || 0)) * 0.3; } q.d += m * k; q.x = o.x; q.y = o.y; return q;
}

// ---------- particles and tracks (visual only) ----------
const PRINT = 75; // seconds a print in the snow stays
let parts = [], marks = [], flakes = Array.from({ length: 170 }, (_, i) => [Math.random(), Math.random(), 0.5 + Math.random(), i]), emitT = 0;
// Soft cloud in one colour.
const clouds = new Map();
function smoke(c) {
  let q = clouds.get(c); if (q) return q; clouds.set(c, (q = document.createElement('canvas'))); q.width = q.height = 48; const g = q.getContext('2d');
  for (const [x, y, r] of [[24, 24, 22], [16, 20, 13], [32, 21, 14], [25, 32, 14]]) { const G = g.createRadialGradient(x, y, 0, x, y, r); G.addColorStop(0, 'rgba(0,0,0,.5)'); G.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = G; g.fillRect(0, 0, 48, 48); } g.globalCompositeOperation = 'source-in'; g.fillStyle = c; g.fillRect(0, 0, 48, 48); return q;
}
function puff(x, y, o = {}) { if (parts.length < 420) parts.push({ x, y, vx: (o.vx || 0) + (Math.random() - 0.5) * 0.3, vy: (o.vy === undefined ? -0.7 : o.vy) + (Math.random() - 0.5) * 0.2, t: 0, life: o.life || 1.5, r: o.r || 0.16, g: o.g === undefined ? 0.35 : o.g, c: o.c || '#fbf6ea', a: o.a || 0.6 }); }
function stepFx(dt, S) {
  const s = app.sim; for (const p of parts) { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.g * dt; } parts = parts.filter(p => p.t < p.life);
  for (const m of marks) m.t += dt; if (marks.length && marks[0].t > PRINT) marks = marks.filter(m => m.t < PRINT);
  if ((emitT -= dt) > 0 || S < 14) return; emitT = 0.13;
  for (const b of s.buildings.values()) if (s.active(b)) {
    if (b.type === 'smelter' && b.cur) puff(b.x + 1.42, b.y - 0.15, { r: 0.13, vx: 0.25 });
    if (b.type === 'generator' && b.fuel > 0 && Math.random() < 0.4) puff(b.x + 0.6, b.y - 0.1, { r: 0.1, c: '#cfd2cf' });
    if (b.type === 'hq' && Math.random() < 0.5) puff(b.x + 0.5, b.y - 0.6, { r: 0.12, vx: 0.2 });
    if (b.type === 'relay' && s.zones[b.zone].deploy && !app.paused) { const a = Math.random() * 6.28, r = ground.R[b.zone] * (0.86 + Math.random() * 0.1); puff(b.x + 1 + Math.cos(a) * r, b.y + 1 + Math.sin(a) * r, { r: 0.18, a: 0.45, life: 1.1 }); }
  }
  for (let z = 1; z < 4; z++) if (s.zones[z].claimed && ground.R[z] < 60) for (let i = 0; i < 5; i++) { const a = Math.random() * 6.28, r = ground.R[z]; puff(s.Z[z].pad[0] + 1 + Math.cos(a) * r, s.Z[z].pad[1] + 1 + Math.sin(a) * r, { r: 0.24, life: 1.2 }); }
  const p = s.player; if (!p.dead && p.dash > 0) for (let i = 0; i < 3; i++) puff(p.x - p.dvx * 0.5, p.y + 0.3, { vx: -p.dvx * 2.6, vy: -p.dvy * 2.6 - 0.2, r: 0.16, g: 0.7, life: 0.55, a: 0.8 });
  for (const e of s.enemies) if (shown(e) > 0.5) { const q = poses.get(e); if (q && q.moving && Math.random() < 0.3) puff(e.x + (q.left ? 0.5 : -0.5), e.y - 0.3, { r: 0.06, c: '#7f8a90', life: 0.8, a: 0.45 }); }
}
function track(o, q, step, r) { if (q.moving && q.d - (q.md || 0) > step) { q.md = q.d; q.side = !q.side; if (ground.cover(o.x, o.y + 0.4)) { marks.push({ x: o.x + (q.side ? 0.13 : -0.13), y: o.y + 0.5 + (q.side ? 0.05 : -0.05), r, t: 0 }); if (marks.length > 900) marks.shift(); } } }

// A boot coming down: a print and a kick of snow on covered ground, a little grit elsewhere.
function footfall(p, dx, q, sign) {
  const snow = ground.cover(p.x, p.y + 0.4), x = p.x + dx, y = p.y + 0.56; const fallback=!app.sim.tune.sprint && q.winter>.5;
  app.view.contact={t:app.sim.t,side:sign,x:p.x,y:p.y,sprint:p.sprinting,snow,winter:q.winter};
  if (!fallback || sign>0) cue(snow ? 'stepSnow' : 'stepHard',{pan:sign*BOOT.pan,winter:q.winter,sprint:p.sprinting,tail:p.sprinting?.22:Math.max(BOOT.tail, q.interval-.21)});
  if (snow) { marks.push({ x, y, r: 0.13, t: 0, a: (q.ux || q.uy) ? Math.atan2((q.uy || 0) * 0.7, q.ux || 0) : 0 }); if (marks.length > 900) marks.shift(); }
  for (let i = 0; i < (snow ? 3 : 1); i++) puff(x, y, { vy: -0.25, r: snow ? 0.07 : 0.05, g: 0.3, life: snow ? 0.42 : 0.3, a: snow ? 0.75 : 0.35, c: snow ? '#f4f8fb' : '#9aa0a0' });
}

// ---------- jointed characters ----------
// Two-joint leg. The foot is placed at (tx, ty) relative to the waist and the joints follow from that, so a planted foot stays
// where it is while the body moves on. sole is the foot in the painted image; there both joint angles are zero.
// fwd blends from the painted knee direction to both knees pointing where the rig faces.
function leg(thigh, shin, sole, x, y, w, h, cx, flip, tx, ty, fwd, how, pin, name) {
  const put = q => pic(how ? how(q.c) : q.c, -q.at[0] * w, -q.at[1] * h, w, h), wrap = v => Math.atan2(Math.sin(v), Math.cos(v));
  const ax = (shin.at[0] - thigh.at[0]) * w, ay = (shin.at[1] - thigh.at[1]) * h, bx = (sole[0] - shin.at[0]) * w, by = (sole[1] - shin.at[1]) * h, A = Math.hypot(ax, ay), B = Math.hypot(bx, by);
  const hx = (thigh.at[0] - cx) * w, gx = tx - hx, d = Math.max(Math.abs(A - B) * 1.05, Math.min((A + B) * 0.998, Math.hypot(gx, ty))), to = Math.atan2(ty, gx);
  const k = Math.acos(Math.max(-1, Math.min(1, (A * A + d * d - B * B) / (2 * A * d)))), solve = sg => { const t = to + sg * k, kx = Math.cos(t) * A, ky = Math.sin(t) * A, hip = wrap(t - Math.atan2(ay, ax)); return [hip, wrap(Math.atan2(Math.sin(to) * d - ky, Math.cos(to) * d - kx) - Math.atan2(by, bx) - hip)]; };
  const own = solve(ax * by - ay * bx > 0 ? -1 : 1), run = solve(-1), hip = own[0] + (run[0] - own[0]) * fwd, knee = own[1] + (run[1] - own[1]) * fwd;
  ctx.save(); ctx.translate(x, y); if (flip) ctx.scale(-1, 1); ctx.translate(hx, 0); ctx.rotate(hip);
  ctx.save(); ctx.translate(ax, ay); ctx.rotate(knee); pin(name,bx,by); put(shin); ctx.restore(); put(thigh); ctx.restore();
}
const SOLE = { L: [0.19, 0.93], R: [0.83, 0.9] };
// Which way the rig faces, with a dead zone so that aiming straight up or down does not flicker, and a short turn.
function facing(p, q) {
  const c = Math.cos(p.ang); if (q.face === undefined) { q.face = c < 0; q.ph = 0; q.way = 1; }
  if (q.face ? c > 0.14 : c < -0.14) { q.face = !q.face; }
  const g = q.d - (q.pd || 0); q.pd = q.d; const s=app.sim, home=s.clean(p.x,p.y), nowT=s.t;
  const shift=Math.min(1,(nowT-(q.mixT??nowT))/GAIT.fade);
  q.mixT=nowT; q.winter=Math.min(1,Math.max(0,(q.winter??Number(!home))+(home?-shift:shift)));
  const distance = home || !s.tune.sprint ? GAIT.homeStride : p.sprinting ? GAIT.runStride : GAIT.stride;
  const speed = Math.max(2,Math.hypot(p.vx,p.vy));
  q.length=distance+(q.offset||0);
  q.interval=Math.min(.76,q.length/speed);
  const prev=Math.floor(q.ph/Math.PI);
  if(g<1.5)q.ph += g * Math.PI/q.length;
  if(Math.floor(q.ph/Math.PI)!==prev)q.offset=(2*Math.random()-1)*GAIT.jitter*speed;
   if (!q.moving && q.go < 0.02) q.ph = 0;
  return q.face;
}
function drawPlayer(p, x, y, PS) {
  const s = app.sim, u = PS / 16, A = SPR.player, w = A.w * u, h = A.h * u, q = pose(p, 1), gy = y + PS * 0.62, left = facing(p, q), flash = p.hurt > 2.86 ? struck : null, load = s.bagW() / s.bagCap();
  if(p.enter?.k==='truck'){
    const k=Math.max(0,Math.min(1,(p.enter.t-ARRIVAL.step)/(ARRIVAL.land-ARRIVAL.step)));
    q.go=Math.min(1,Math.sin(k*Math.PI)*1.8);q.ph=k*2*Math.PI;q.ux=0;q.uy=1;q.side1=0;
  }
  if (!p.enter) shadow(x, gy - u, PS * 0.56, 0.36);
  if (!RIG.player) { actor('player', q.moving ? stride('player', q.d * 2.6) : 0, x, gy - h / 2, PS, left, flash); return; }
  const cx = 0.54, R = RIG.player, m = left ? -1 : 1, a = Math.atan2(Math.sin(p.ang), Math.cos(p.ang) * m), side = q.side1 || 0, go = q.go, ph = q.ph, dash = p.dash > 0 ? 1 : 0;
  // Direction of travel as the rig sees it: +x is where it faces. Walking backwards needs no special case.
  const vx = (q.ux || 0) * m, vy = q.uy || 0, waist = (1 - R.body.at[1]) * h;
  // The body rises over the planted foot and sinks at full stride. Standing still it only breathes.
  const bob = (Math.cos(2 * ph) * -0.9 - 0.5) * go * u + Math.sin(now() * 2.2) * 0.22 * u * (1 - go), hipY = gy - waist - bob;
  const foot = (n, off) => {
    const {plant,reach,k,up}=bootPhase(ph+off,q.length,7.4);
    const rest = [(SOLE[n][0] - cx) * w, (SOLE[n][1] - R.body.at[1]) * h], mid = (n === 'L' ? -1 : 1) * (1.4 * side + 4.4 * (1 - side)) * u;
    const wx = mid + vx * k * reach * u, wy = rest[1] + ((vy * k * reach - 1.05 * Math.abs(vy)) - up * (3.4 - 0.2 * Math.abs(vy))) * u;
    if (plant !== q['on' + n]) { q['on' + n] = plant; if (!p.enter && plant && q.moving && go > 0.3) footfall(p, wx / u / 16 * m,q,n==='L'?-1:1); }
    return [rest[0] + (wx - rest[0]) * go, rest[1] + (wy - rest[1]) * go + bob];
  };
  const fL = foot('L', 0), fR = foot('R', Math.PI), lean = vx * side * go * (0.1 + 0.08 * load + (dash || p.sprinting) * 0.16), sway = Math.sin(ph) * go * (0.035 + 0.05 * (1 - side)), rot = a * 0.17 + lean + sway;
  // Lock the actual painted sole after joint limits and body motion have been applied.
  // An anchor belongs to a single contact and is discarded on lift, turn, stop or teleport.
  if(ctx===LY.stand.g)app.view.soles={};
  const pin=(name,px,py,plant=q['on'+name])=>{
    const id='plant'+name,view=q.vertical?'vertical':left?'left':'right';
    if(!plant||!q.moving||p.enter||p.dead||p.dash>0){q[id]=null;return}
    const matrix=ctx.getTransform(),sole=matrix.transformPoint({x:px,y:py});
    const [wx,wy]=wld(sole.x/dev,sole.y/dev);
    if(!q[id]||q[id].view!==view)q[id]={x:wx,y:wy,view,since:s.t};
    const a=q[id],[sx,sy]=scr(a.x,a.y);
    const local=matrix.inverse().transformPoint({x:sx*dev,y:sy*dev});
    ctx.translate(local.x-px,local.y-py);
    const result=ctx.getTransform().transformPoint({x:px,y:py});
    const [X,Y]=wld(result.x/dev,result.y/dev);
    if(ctx===LY.stand.g)app.view.soles[name]={x:X,y:Y,since:a.since,pixel:wld(Math.round(result.x)/dev,Math.round(result.y)/dev)};
  };
  function mount(px,py,angle,unit,flip){
    const id=s.up.rifle?'rifle':'pistol', G=SPR[id], width=G.w*unit,height=G.h*unit;
    const [ax,ay,mx,my]=s.up.rifle?[.198,.775,.992,.36]:[.212,.678,.949,.353];
    ctx.save();ctx.translate(px,py);ctx.rotate(angle);ctx.scale(1,flip);
    spr(id,0,-ax*width,-ay*height,width);
    const M=ctx.getTransform(), at=(a,b)=>{const t=M.transformPoint({x:a,y:b});return wld(t.x/dev,t.y/dev)};
    const [X,Y]=at((mx-ax)*width,(my-ay)*height);
    if(ctx===LY.stand.g)app.view.muzzle={x:X,y:Y,angle:p.ang,grip:at(0,0)};
    ctx.restore();
  }
  if (drawVertical(ctx, p, q, x, gy, u, bob, flash, spr, pic, s.t-p.shotT<.085, load, !!s.up.rifle, mount, pin)) return;
  ctx.save();
  leg(R.legR, R.shinR, SOLE.R, x, hipY, w, h, cx, left, ...fR, side * go, flash,pin,'R'); leg(R.legL, R.shinL, SOLE.L, x, hipY, w, h, cx, left, ...fL, side * go, flash,pin,'L');
  const press = Math.cos(2 * ph - 0.7) * 0.028 * go;
  ctx.translate(x + sway * 9 * u * (1 - side) * m, hipY); if (left) ctx.scale(-1, 1); ctx.rotate(rot); ctx.scale(1 + press, 1 - press);
  const P = (fx, fy) => [(fx - cx) * w, (fy - R.body.at[1]) * h], put = (r, how) => pic(how ? how(r.c) : r.c, -cx * w, -R.body.at[1] * h, w, h);
  const [gx,gy0]=P(...R.fistL.at), auto=!!s.up.rifle;
  const lift=Math.max(0,Math.min(1,-a/.78));
  const ga=a-rot, kick=s.t-p.shotT<.07?.56*u:0;
  const hx=(auto?1.1:4.5)*u+lift*(auto?3.6:1.9)*u-kick*Math.cos(ga);
  const hy=gy0+(.35+1.2*lift)*u-kick*Math.sin(ga);
  const gun = () => {
    // Rear palm encloses the grip. The other hand braces the long fore-end or stays at the wrist.
    const length=auto?8.1:1.15, fx=hx+Math.cos(ga)*length*u, fy=hy+Math.sin(ga)*length*u-(auto?1:.35)*u;
    const [sx,sy]=P(.7,.43);
    // Extend the painted wrist from the original elbow to each moving palm.
    function sleeve(x,y,X,Y){
      const r=Math.hypot(X-x,Y-y);
      if(r<u)return;
      ctx.save();ctx.translate(x,y);ctx.rotate(Math.atan2(Y-y,X-x));
      ctx.beginPath();ctx.roundRect(-u,-1.34*u,r+1.35*u,2.68*u,1.1*u);ctx.clip();
      const src=A.f[0];
      ctx.drawImage(src,.214*src.width,.448*src.height,.196*src.width,.089*src.height,-u,-1.34*u,r+1.35*u,2.68*u);
      ctx.restore();
    }
    sleeve(sx,sy,fx,fy);sleeve(gx-1.7*u,gy0,hx,hy);
    ctx.save();ctx.translate(fx,fy);ctx.rotate(ga*.52);
    const f=R.fistR;pic(flash?flash(f.c):f.c,-f.at[0]*w,-f.at[1]*h,w,h);ctx.restore();
    mount(hx,hy,ga,u,1);
    ctx.save();ctx.translate(hx,hy);ctx.rotate(ga*.45);
    const palm=R.fistL;pic(flash?flash(palm.c):palm.c,-palm.at[0]*w,-palm.at[1]*h,w,h);ctx.restore();
  };
  const kit = ['relay_kit', 'purifier'].find(k => p.bag[k]); if (kit) { const [bx, by] = P(0.1, 0.33); spr('item_' + kit, 0, bx - 6.4 * u, by - 7.5 * u, 11 * u); } else if (load > 0.35) { const [bx, by] = P(0.1, 0.36); spr('crate', 0, bx - 5.4 * u, by - 9 * u, 9.5 * u); if (load > 0.75) spr('crate', 0, bx - 4.4 * u, by - 15 * u, 8 * u); }
  put(R.body, flash); gun(); ctx.restore();
}
function drawEnemy(e, S, dim = false) {
  const s = app.sim, D = ENEMY[e.k], [x, y] = scr(e.x, e.y), q = pose(e, 1), sleep = e.mode === 'sleep'||e.phase==='search'||(e.phase==='investigate'&&e.mode==='hunt'&&!e.locked), A = SPR[e.k], u = S / 16, w = A.w * u, h = A.h * u, gy = y + h * 0.5, r = D.r * S, how = e.hit > 0 ? white : dim ? dusk : A.file ? c => (sleep ? asleep : awake)(c, e.k) : null;
  track(e, q, 0.35, 0.1); shadow(x, y + h * 0.42, w * 0.46);
  if (e.k === 'runner' && RIG.runner) {
    const R = RIG.runner, bite = e.cd > D.cd * 0.62 && !sleep ? 0.3 : 0, op = sleep ? 0.16 : bite || Math.sin(now() * 9 + e.id) * 0.11 * q.go, bob = q.moving ? Math.sin(now() * 26 + e.id) * 0.35 * u : 0, tilt = q.vy * 0.22;
    ctx.save(); ctx.translate(x, y + bob); if (q.left) ctx.scale(-1, 1); ctx.rotate(tilt);
    for (const [n, a] of [['cutA', op], ['body', 0], ['cutB', -op]]) { const o = R[n]; ctx.save(); ctx.translate((o.at[0] - 0.5) * w, (o.at[1] - 0.5) * h); ctx.rotate(a); pic(how ? how(o.c) : o.c, -o.at[0] * w, -o.at[1] * h, w, h); ctx.restore(); }
    if (sleep && !A.file) { ctx.fillStyle = '#eef4f8'; ctx.strokeStyle = '#5d7688'; ctx.lineWidth = u * 0.7; ctx.beginPath(); ctx.moveTo(-w * 0.36, -h * 0.3); ctx.quadraticCurveTo(-w * 0.22, -h * 0.56, 0, -h * 0.43); ctx.quadraticCurveTo(w * 0.1, -h * 0.36, w * 0.06, -h * 0.26); ctx.quadraticCurveTo(-w * 0.14, -h * 0.2, -w * 0.36, -h * 0.3); ctx.fill(); ctx.stroke(); }
    ctx.restore();
  } else if (A.file) {
    // Single painted frame: engine shake, a lean into the movement and a lunge or recoil on attack.
    const hitting = !sleep && e.cd > D.cd * 0.7 ? (e.cd / D.cd - 0.7) / 0.3 : 0, push = hitting * (e.k === 'spitter' ? -1.6 : 2.4) * u, shake = sleep ? 0 : Math.sin(now() * (q.moving ? 24 : 7) + e.id) * (q.moving ? 0.35 : 0.18) * u;
    ctx.save(); ctx.translate(x, y + h * 0.5 + shake); if (q.left) ctx.scale(-1, 1); ctx.rotate(q.vy * 0.1 + hitting * (e.k === 'brute' ? 0.09 : 0)); pic(how ? how(A.f[0]) : A.f[0], -w / 2 + push, -h, w, h); ctx.restore();
  } else actor(e.k, q.moving ? stride(e.k, q.d * 2.2) : e.k === 'boss' ? stride(e.k, now() * 3) : 0, x, y, S, q.left, how);
  if (app.over.hit) { ctx.strokeStyle = '#f0f'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.stroke(); text(e.mode, x, gy + 7, 10, '#f9f'); }
}
function drawProp(k, X, Y, tw, th, S) {
  const [x, y] = scr(X, Y), w = SPR[k].w / 16 * S, h = SPR[k].h / 16 * S, cx = x + (tw || 1) * S / 2, by = y + (th || 1) * S, warm = !ground.cover(X + (tw || 1) / 2, Y + (th || 1) + 0.4) && (zoneAt(X, Y) ? app.sim.zones[zoneAt(X, Y)].claimed : app.sim.power.supply > 0), snow = ground.cover(X + (tw || 1) / 2, Y + (th || 1) + 0.4);
  if (k === 'tram') low(() => { ctx.fillStyle = 'rgba(8,13,18,.5)'; ctx.beginPath(); ctx.roundRect(cx - w * 0.36, by - h * 0.86, w * 0.78, h * 0.9, S * 0.4); ctx.fill(); }); else shadow(cx, by - S * 0.02, S * 0.34, 0.45);
  const tone = snow || !warm ? cold : null; thawed(X + (tw || 1) / 2, Y + (th || 1) - 0.3, () => spr(k, 0, cx - w / 2, by - h + S * 0.1, w, tone));
  if (warm) emit(() => { const R = k === 'lamp' ? [[0.755, 0.2, 0.3, 1]] : [[0.35, 0.9, 0.42, 0.5], [0.65, 0.9, 0.42, 0.5]]; for (const [u, v, r, a] of R) { const X0 = cx - w / 2 + u * w, Y0 = by - h + S * 0.1 + v * h, q = r * S * 1.5, G = ctx.createRadialGradient(X0, Y0, 0, X0, Y0, q); G.addColorStop(0, `rgba(255,226,160,${a})`); G.addColorStop(0.25, `rgba(255,186,98,${a * 0.5})`); G.addColorStop(1, 'rgba(255,150,60,0)'); ctx.fillStyle = G; ctx.fillRect(X0 - q, Y0 - q, q * 2, q * 2); } });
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
// Retain the projected muzzle at launch even if the shooter turns or walks away.
const launch = new WeakMap();
function drawRounds(s,p,S){
  const muzzle=app.view.muzzle, elapsed=s.t-p.shotT;
  ctx.save();
  if(muzzle&&!p.dead&&!p.enter&&elapsed>=0&&elapsed<.076&&!soften.flash){
    const [x,y]=scr(muzzle.x,muzzle.y);
    ctx.save();ctx.translate(x,y);ctx.rotate(muzzle.angle);
    const power=(1-elapsed/.076)**1.4;
    ctx.globalCompositeOperation='lighter';
    for(const [r,aspect,a] of [[.41,.55,.39],[.32,.24,.96],[.18,.34,1]]){
      ctx.save();ctx.scale(1,aspect);
      const size=r*S*(.7+power*.5),grad=ctx.createRadialGradient(.4*size,0,0,.4*size,0,size);
      grad.addColorStop(0,'#ffffed');grad.addColorStop(.32,'#fff2b9');grad.addColorStop(1,'#ffb44800');
      ctx.globalAlpha=power*a;ctx.fillStyle=grad;ctx.fillRect(-size,-size,size*3,2*size);ctx.restore();
    }
    ctx.restore();
  }
  for(const b of s.bullets){
    if(b.foe && Math.hypot(b.x-p.x,b.y-p.y)>3 && !s.canSee(b.x,b.y,.3))continue;
    const speed=Math.hypot(b.vx,b.vy),a=Math.atan2(b.vy,b.vx);
    let x=b.x,y=b.y-.35,len=.55;
    if(b.fromRig && muzzle){
      if(!launch.has(b))launch.set(b,{...muzzle});
      const m=launch.get(b),d=Math.max(0,s.t-b.fired+DT)*speed;
      len=Math.min(d,.84);x=m.x+Math.cos(a)*d;y=m.y+Math.sin(a)*d;
      app.view.tracer={origin:[m.x,m.y],end:[x,y],t:s.t};
    }
    ctx.save();ctx.translate(...scr(x,y));ctx.rotate(a);
    const l=S*len;
    for(const [w,c] of b.foe?[[.16,'#378da877'],[.066,'#c4fbff']]:[[.065,'#ffc85d77'],[.022,'#fffbd6']]){
      const grad=ctx.createLinearGradient(-l,0,0,0);
      grad.addColorStop(0,'transparent');grad.addColorStop(.85,c);grad.addColorStop(1,c);
      const h=Math.max(1,S*w);ctx.fillStyle=grad;ctx.fillRect(-l,-h/2,l,h);
    }
    ctx.restore();
  }
  ctx.restore();
}
// ---------- layers ----------
// The picture is painted in flat layers without any light. stage.js lights them; without WebGL2 they are stacked and shaded in 2D.
const layer = q => { const c = document.createElement('canvas'); return { c, g: c.getContext('2d'), q }; };
const LY = { ground: layer(1), stand: layer(1), foe: layer(1), air: layer(0.5), glow: layer(0.5), foot: layer(0.25) };
const on = (L, f) => { const c = ctx, d = dev; ctx = L.g; dev = dpr * L.q; try { f(); } finally { ctx = c; dev = d; } };
// Whatever shines is painted a second time among the emitters. What stands in front of it takes it away again.
const emit = f => { if (ctx === LY.stand.g || ctx === LY.ground.g || ctx === LY.foe.g) on(LY.glow, f); };
const cut = (L, f) => on(L, () => { ctx.save(); ctx.globalCompositeOperation = 'destination-out'; f(); ctx.restore(); });
// Footprint and height (in tiles) of a standing thing. Shadows are cast from these.
function foot(x, y, w, h, z, round) { const g = LY.foot.g, [X, Y] = scr(x, y), S = T * app.cam.z, v = Math.min(255, Math.round(z / 3 * 255)); g.fillStyle = `rgb(${v},${v},${v})`; g.beginPath(); if (round) g.ellipse(X, Y, w * S, h * S, 0, 0, 7); else g.roundRect(X, Y, w * S, h * S, Math.min(w, h) * S * 0.12); g.fill(); }
const births = new WeakMap(); let birthsOf = null; // when each machine was put up, for the moment it settles
let stage = null, plantsOf = null, plants = [], tileRev = -1; const tileData = new Uint8Array(MAP_W * MAP_H * 4);
const noGL = /[?&]gl=0/.test(location.search);
// How far the morning has come: 0 before the first zone is won back, 1 once the well burns.
function morning(s) { const n = s.zones.reduce((a, z, i) => a + (i && z.claimed ? 1 : 0), 0), to = s.won ? 1 : [0, 0.5, 0.78, 1][n]; if (app.dawnOf !== s) { app.dawnOf = s; app.dawn = to; } return app.dawn; }
function stepMorning(s, dt) { morning(s); const n = s.zones.reduce((a, z, i) => a + (i && z.claimed ? 1 : 0), 0), to = s.won ? 1 : [0, 0.5, 0.78, 1][n]; app.dawn += Math.max(-dt * 0.5, Math.min(dt * 0.12, to - app.dawn)); }
// Tiles where no water gathers: rails, pipes, belts, machines.
const dry = new Uint8Array(MAP_W * MAP_H); let dryOf = -1;
function drain(s) { dryOf = s.buildings.size; const rails = (s.Y || SCENERY).rails || []; for (let y = 0, i = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++, i++) dry[i] = s.at(x, y) || s.ore[i] || ground.paved(x + 0.5, y + 0.5) || ground.pipe(x + 0.5, y + 0.5) < 0.7 || rails.some(r => x + 1 > r - 0.4 && x < r + 2.4) ? 1 : 0; }
function sizeLayers(W, H) {
  for (const k in LY) { const L = LY[k], w = Math.max(1, Math.round(W * dpr * L.q)), h = Math.max(1, Math.round(H * dpr * L.q)); if (L.c.width !== w || L.c.height !== h) { L.c.width = w; L.c.height = h; } const g = L.g; g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; if (k === 'foot') { g.fillStyle = '#000'; g.fillRect(0, 0, w, h); g.globalCompositeOperation = 'lighten'; } else if (k !== 'ground') g.clearRect(0, 0, w, h); g.setTransform(w / W, 0, 0, h / H, 0, 0); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.textAlign = 'center'; g.textBaseline = 'middle'; }
}
function drawGround(S, W, H, ox, oy, vis, t) {
  const s = app.sim; ctx.fillStyle = '#28343f'; ctx.fillRect(0, 0, W, H);
  ground.layer(ctx, false, ox, oy, S, W, H, dpr, firstPaint);
  if (layerC.width !== LY.ground.c.width || layerC.height !== LY.ground.c.height) { layerC.width = LY.ground.c.width; layerC.height = LY.ground.c.height; }
  lctx.setTransform(dpr, 0, 0, dpr, 0, 0); lctx.globalCompositeOperation = 'source-over'; lctx.clearRect(0, 0, W, H); ground.layer(lctx, true, ox, oy, S, W, H, dpr, firstPaint); lctx.globalCompositeOperation = 'destination-in'; lctx.save(); lctx.beginPath(); mask(lctx, ground.snow, ox, oy, S, W, H); lctx.restore(); lctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(layerC, 0, 0, W, H); firstPaint = false;
  drawScars(ctx, S, scr, vis);
  // Prints: pressed-down snow, darker inside, with a raised far rim. They fill up slowly.
  for (const m of marks) if (vis(m.x, m.y) && ground.cover(m.x, m.y)) { const [x, y] = scr(m.x, m.y), k = Math.min(1, (PRINT - m.t) / 20), r = m.r * S; ctx.globalAlpha = 0.62 * k; ctx.fillStyle = '#eef4fa'; ctx.beginPath(); ctx.ellipse(x + r * 0.16, y + r * 0.26, r * 1.12, r * 0.86, m.a || 0, 0, 7); ctx.fill(); ctx.globalAlpha = 0.72 * k; ctx.fillStyle = '#3f566b'; ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.7, m.a || 0, 0, 7); ctx.fill(); } ctx.globalAlpha = 1;
  // Heat travelling through the floor conduit.
  if (S > 14) on(LY.glow, () => { ctx.lineCap = 'round'; ctx.globalCompositeOperation = 'lighter'; for (const { kind, p } of grid) { const [r, g, b, w, v] = FLOW[kind]; ctx.lineWidth = S * w * 0.8; for (let i = 0, run = 0; i < p.length - 1; i++) { const [ax, ay] = p[i], [bx, by] = p[i + 1], len = Math.hypot(bx - ax, by - ay); for (let d = 0; d < len; d += 0.5) { const X = ax + (bx - ax) * d / len, Y = ay + (by - ay) * d / len; if (!vis(X, Y, 1) || !gridLive(s, X, Y)) continue; const k = Math.pow(0.5 + 0.5 * Math.sin((run + d) * 1.3 - t * v), 2); ctx.strokeStyle = `rgba(${r},${g * (0.72 + 0.28 * k) | 0},${b * 0.8 | 0},${(kind === 'brass' ? 0.72 : 0.5) * (0.12 + 0.6 * k)})`; const [x, y] = scr(X, Y), [x2, y2] = scr(X + (bx - ax) / len * 0.45, Y + (by - ay) / len * 0.45); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x2, y2); ctx.stroke(); } run += len; } } ctx.lineCap = 'butt'; ctx.globalCompositeOperation = 'source-over'; });
  // The heat well breathes once its sector is thawed.
  { const [X, Y] = PIPES.well; if (S > 8 && vis(X, Y, 10) && gridLive(s, X, Y + 1)) { const [x, y] = scr(X, Y), r = 9.3 * S, ring = () => { ctx.globalAlpha = 0.72 + 0.28 * Math.sin(t * 1.7); for (let i = 0; i < 4; i++) { ctx.save(); ctx.translate(x, y); ctx.rotate(i * Math.PI / 2); pic(SPR.well_glow.f[0], 0, -r, r, r); ctx.restore(); } ctx.globalAlpha = 1; }; ring(); on(LY.glow, ring); } }
  // What grows on thawed ground. Low plants lie under everything that stands.
  if (S > 12) for (const q of plants) { if (!vis(q.x, q.y, 1)) continue; const z = q.z, up = z ? (ground.grown[z] - q.dn) / 5 : 1; if (up <= 0 || q.b === undefined && (q.b = 0, false)) continue; if (s.at(Math.floor(q.x), Math.floor(q.y))) continue; drawPlant(ctx, q, S, scr, Math.min(1, up - q.d * 0.6), t, dpr); }
  drawBits(ctx, S, scr, vis, true, dpr);
}
// Buildings and street furniture of the full map that nothing else draws.
const FIXTURES = [['chem_pump', 52, 61, 2, '2 号配液站'], ['broken_glasshouse', 57, 43, 2.8, '碎玻璃主穹顶'], ['chem_tanks', 72, 47, 3, '冻液储罐区'], ['well_panel', 103, 33, 1.6, '换季主控台'], ['exchanger', 101, 24, 2.7, '北冷却塔残基'], ['tunnel', 111, 48, 3, '三号避难所'], ['tunnel', 93, 26, 2, ''], ['tunnel', 93, 43, 2, '']];
function drawFixtures(S, vis, Q) {
  const s = app.sim; if (s.Y) return; const stage3 = s.zones[3].deploy?.stage ?? -1;
  for (const [tile, x, y, size] of FIXTURES) {
    if (!vis(x, y, 4)) continue; const A = SPR['d_' + tile], h = size * A.h / A.w;
    Q.push([y + h - 0.1, () => {
      const [X, Y] = scr(x, y); foot(x + 0.08, y + h * 0.5, size - 0.16, h * 0.46, 1.4); cut(LY.glow, () => spr('d_' + tile, 0, X, Y, size * S)); thawed(x + size / 2, y + h - 0.3, () => spr('d_' + tile, 0, X, Y, size * S));
      if (tile === 'chem_pump' && s.zones[2].claimed || tile === 'tunnel' && y === 48 && stage3 >= 2 || tile === 'well_panel') { const f = () => { ctx.fillStyle = tile === 'well_panel' && stage3 < 0 ? '#c8402f' : '#ffe59c'; ctx.fillRect(X + size * S * 0.44, Y + 0.55 * S, S * 0.17, S * 0.09); }; f(); emit(f); }
    }]);
  }
}
const HIGH = { gun: 0.75, arc: 1.5, relay: 1.35, hq: 1.7, wall: 0.95, sorter: 0.45, router: 0.45, junction: 0.4, unloader: 0.7, repair: 1.3, drone: 0.5 };
function draw(dt = 0) {
  fitView(); const W = cv.clientWidth, H = cv.clientHeight, full = Math.min(quality.mode === 'native' ? Infinity : 2, window.devicePixelRatio || 1);
  dpr = Math.min(full, Math.sqrt(quality.pixels / Math.max(1, W * H)));
  if (cv.width !== Math.round(W * full) || cv.height !== Math.round(H * full)) { cv.width = Math.round(W * full); cv.height = Math.round(H * full); }
  const s = app.sim, S = T * app.cam.z, p = s.player, t = now(), [ox, oy] = scr(0, 0), live = app.paused ? 0 : dt;
  if (!stage) { app.view.layers = LY; stage = noGL ? { ok: false } : new Stage(); app.view.gl = () => stage; }
  ground.begin(); ground.update(s, live); if (!dark || dark.of !== s) { dark = new Dark(); dark.of = s; tileRev = -1; dryOf = -1; } dark.update(s, ground, dt); stepMorning(s, live); ground.setMild(app.dawn > 0.3);
  if (stage.ok && stage.of !== ground) { stage.of = ground; stage.survey(s.rock, ground); }
  if (plantsOf !== ground) { plantsOf = ground; const Y = s.Y || SCENERY, rails = Y.rails || []; plants = sow(MAP_W, MAP_H, (x, y) => !s.isRock(x, y) && !s.ore[y * MAP_W + x] && !ground.paved(x + 0.5, y + 0.5) && ground.pipe(x + 0.5, y + 0.5) > 0.6 && !props.some(([, X, Y, w, h]) => x >= X && x < X + (w || 1) && y >= Y && y < Y + (h || 1)), (x, y) => zoneAt(x, y), (x, y) => s.isRock(x, y - 1) || s.isRock(x - 1, y) || s.isRock(x + 1, y) || rails.some(r => x === r - 1 || x === r + 2)); for (const q of plants) { const i = Math.floor(q.y * 14) * ground.w + Math.floor(q.x * 14); q.z = ground.zn[i]; q.dn = ground.dn[i]; } }
  // Out of the light a machine is gone, not faint.
  for (const e of s.enemies) { const to = s.sighted(e) ? 1 : 0, k = shown(e); seenK.set(e, to ? Math.min(1, k + dt * 9) : 0); }
  stepFx(live, S); stepJuice(app.paused || app.modal ? 0 : dt * Math.min(1, app.speed), live);
  const [vx0, vy0] = wld(0, 0), [vx1, vy1] = wld(W, H), vis = (x, y, m = 2) => x > vx0 - m && x < vx1 + m && y > vy0 - m && y < vy1 + m;
  sizeLayers(W, H);
  on(LY.ground, () => { drawGround(S, W, H, ox, oy, vis, t); drawFloor(S, vis); });
  for (const b of s.buildings.values()) if (!births.has(b)) births.set(b, birthsOf === s ? t : -9); birthsOf = s;
  let lit = null; const flat = !stage.ok, B = []; for (const b of s.buildings.values()) if (vis(b.x, b.y, 3)) B.push(b); B.sort((a, b) => a.y - b.y);
  on(LY.ground, () => drawBelts(S, B));

  // Everything that stands on the ground, back to front. Machines, crates and gates that must not be guessed at go to a layer
  // of their own, which is uncovered by the light that falls on it.
  const Q = [], foes = [], hides = (x, y, w, h, f) => { if (foes.some(q => q[0] < x + w && q[0] + q[2] > x && q[1] < y + h && q[1] + q[3] > y)) cut(LY.foe, f); };
  drawFixtures(S, vis, Q);
  for (const q of s.plans) if (!BUILD[q.type].logi && vis(q.x, q.y)) Q.push([q.y + BUILD[q.type].size - (BUILD[q.type].size === 1 ? 0.35 : 0), () => drawPlanBody(q, S)]);
  for (const b of B) if (!b.items) { const n = BUILD[b.type].size; Q.push([b.y + n - (n === 1 ? 0.35 : 0), () => {
    const [x, y] = scr(b.x, b.y), w = n * S; foot(b.x + 0.07, b.y + 0.1, n - 0.14, n - 0.16, HIGH[b.type] || 1.25, false);
    const born = Math.min(1, (t - births.get(b)) / 0.32), sq = born < 1 && !calm.matches ? Math.sin(born * Math.PI) * 0.13 * (1 - born) + (1 - born) * (1 - born) * 0.1 : 0;
    if (b.type !== 'hq') { const body = () => building(b.type, 0, x, y, w, b); cut(LY.glow, body); hides(x, y - S, w, w + S, body); }
    if (sq) { ctx.save(); ctx.translate(x + w / 2, y + w); ctx.scale(1 + sq, 1 - sq); ctx.translate(-x - w / 2, -y - w); } thawed(b.x + n / 2, b.y + n - 0.3, () => drawBuilding(b, S)); if (sq) ctx.restore();
  }]); }
  for (const [k, X, Y, w, h] of props) if (vis(X, Y, 7)) Q.push([Y + (h || 1), () => { if (k === 'tram') foot(X + 0.15, Y + 0.3, (w || 1) - 0.3, (h || 1) - 0.4, 1.7); else foot(X + 0.5, Y + 0.92, 0.13, 0.09, 2.8, true); drawProp(k, X, Y, w, h, S); }]);
  for (let z = 1; z < 4; z++) { const Z = s.Z[z]; if (s.zones[z].claimed || s.zones[z].deploy || !vis(...Z.pad, 4)) continue; const [x, y] = scr(Z.pad[0] + 1, Z.pad[1] + 1); Q.push([Z.pad[1] + 1.7, () => { shadow(x, y + S * 0.8, S * 1.2); spr('pad', 0, x - 1.16 * S, y - 1.08 * S, 2.32 * S); }]); }
  for (const c of s.crates) if (vis(c.x, c.y) && s.spots(c)) Q.push([c.y + 0.5, () => on(LY.foe, () => { const [cx, y] = scr(c.x, c.y), busy = p.use > 0 && p.useKey === 'c' + c.id, x = cx + (busy ? Math.sin(t * 41) * S * 0.035 : 0); if (busy && Math.random() < 0.25) puff(c.x + (Math.random() - 0.5) * 0.7, c.y - 0.5, { r: 0.05, g: 0.25, life: 0.5 }); shadow(x, y + S * 0.45, S * 0.66); foot(c.x - 0.45, c.y - 0.12, 0.9, 0.58, 0.55); actor(c.safe ? 'safe' : 'crate', 0, x, y - S * 0.05, S); foes.push([x - S, y - S, 2 * S, 2 * S]); })]);
  for (let z = 1; z < 4; z++) for (const n of s.Z[z].nests) if ((!s.zones[z].claimed || s.zones[z].nest) && vis(...n) && s.canSee(...n, 1)) Q.push([n[1] + 0.8, () => on(LY.foe, () => { const [nx, ny] = scr(n[0], n[1]); shadow(nx, ny + S * 0.9, S * 1.7); foot(n[0] - 1.1, n[1] - 0.3, 2.2, 1.15, 1.4); const nest=s.zones[z].nest;
    if (nest?.state==='razed') { spr('d_rubble_1',0,nx-S,ny-S,2*S); return; }
    actor('nest', nest?.state==='thawed' ? 0 : Math.floor(t*2)%2, nx, ny, S); foes.push([nx - 1.5 * S, ny - 1.5 * S, 3 * S, 3 * S]); })]);
  for (const e of s.enemies) if (shown(e) > 0.02 && vis(e.x, e.y)) Q.push([e.y + ENEMY[e.k].r, () => on(LY.foe, () => { ctx.save();
    if (flat && !s.cheat.reveal && !s.litZone(s.zoneOf(e.x, e.y))) ctx.clip(lit ||= litPath(ox, oy, S));
    ctx.globalAlpha = shown(e); drawEnemy(e, S); ctx.restore(); const r = ENEMY[e.k].r, [x, y] = scr(e.x, e.y); foot(e.x, e.y + r * 0.35, r * 0.95, r * 0.62, e.k === 'boss' ? 2 : e.k === 'brute' ? 1.2 : 0.62, true); foes.push([x - 2 * S, y - 2 * S, 4 * S, 4 * S]); })]);
  // At the rim of the light a machine is only a shape with a red lens.
  if (stage.ok) for (const e of s.enemies) if (shown(e) <= 0.02 && vis(e.x, e.y) && s.grade(e) === 1) Q.push([e.y + ENEMY[e.k].r, () => on(LY.foe, () => {
    drawEnemy(e, S, true); const r = ENEMY[e.k].r, A = SPR[e.k], q = LENS[e.k], [x, y] = scr(e.x, e.y), w = A.w / 16 * S, h = A.h / 16 * S, X = x + ((poses.get(e) || {}).left ? -1 : 1) * ((q[0] + q[2]) / 2 - 0.5) * w, Y = y + ((q[1] + q[3]) / 2 - 0.5) * h, R = S * 0.16; foot(e.x, e.y + r * 0.35, r * 0.95, r * 0.62, e.k === 'boss' ? 2 : e.k === 'brute' ? 1.2 : 0.62, true); foes.push([x - 2 * S, y - 2 * S, 4 * S, 4 * S]);
    if (e.mode !== 'sleep') on(LY.glow, () => { const G = ctx.createRadialGradient(X, Y, 0, X, Y, R); G.addColorStop(0, 'rgba(255,96,62,.95)'); G.addColorStop(0.3, 'rgba(255,40,24,.5)'); G.addColorStop(1, 'rgba(255,24,10,0)'); ctx.fillStyle = G; ctx.fillRect(X - R, Y - R, 2 * R, 2 * R); });
  })]);
  if (p.saved) Q.push([p.y + 0.55, () => { const [x, y] = scr(p.x, p.y), PS = Math.max(S, 20); ctx.save(); ctx.translate(x, y + PS * 0.3); ctx.rotate(1.45); drawPlayer(p, 0, 0, PS); ctx.restore(); }]);
  if (s.truck && vis(TRUCK.x + 2, TRUCK.y, 7)) Q.push([TRUCK.y, () => { const X = s.truckX(); foot(Math.max(2, X + 0.1), TRUCK.y - 1.75, Math.max(0, 4.7 - Math.max(0, 2 - X)), 1.7, 1.5); drawTruck(S); }]);
  if (p.enter && !s.inside()) Q.push([Math.max(p.y + 0.55, p.enter.k === 'truck' ? TRUCK.y + 0.05 : HATCH[1] + 0.05), () => drawExit(S)]);
  else if (!p.dead && !p.enter) Q.push([p.y + 0.55, () => {
    const [x, y] = scr(p.x, p.y), PS = Math.max(S, 20); foot(p.x, p.y + 0.5, 0.27, 0.19, 0.95, true);
    const k = Math.max(0, 1 - (now() - app.hit.t) / 0.2), body = () => { if (!k || app.hit.a === undefined) { drawPlayer(p, x, y, PS); return; } ctx.save(); ctx.translate(x - Math.cos(app.hit.a) * k * S * 0.12, y + S * 0.5); ctx.rotate(-Math.cos(app.hit.a) * 0.3 * k); drawPlayer(p, 0, -S * 0.5, PS); ctx.restore(); };
    body(); cut(LY.glow, body); hides(x - PS, y - PS * 1.6, PS * 2, PS * 2.4, body); { const lens = lampAt(p, x, y, PS); if (lens && s.torch()) emit(() => { const g = ctx.createRadialGradient(...lens, 0, ...lens, PS * 0.3); g.addColorStop(0, 'rgba(255,240,205,.85)'); g.addColorStop(0.3, 'rgba(255,214,150,.3)'); g.addColorStop(1, 'rgba(255,190,110,0)'); ctx.fillStyle = g; ctx.fillRect(lens[0] - PS * 0.3, lens[1] - PS * 0.3, PS * 0.6, PS * 0.6); }); }
  }]);
  on(LY.stand, () => { Q.sort((a, b) => a[0] - b[0]); for (const q of Q) q[1](); drawBits(ctx, S, scr, vis, false, dpr); drawDrops(S, vis); drawLife(S, vis); drawDrones(S, vis); drawCrew(S, vis); drawLamp(S, vis); if (s.truck && vis(TRUCK.x + 2, TRUCK.y, 7)) on(LY.glow, () => { arrivalGlints(ctx, s, scr, S); if (s.truckFan()) headlight(S); }); });
  on(LY.air, () => { for (const q of parts) if (vis(q.x, q.y)) { const [x, y] = scr(q.x, q.y), k = 1 - q.t / q.life; ctx.globalAlpha = q.a * k; const r = q.r * S; if (r > 4) { ctx.globalAlpha *= 0.8; ctx.drawImage(smoke(q.c), x - r * 1.5, y - r * 1.5, r * 3, r * 3); } else { ctx.fillStyle = q.c; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); } } ctx.globalAlpha = 1; });
  on(LY.glow, () => { ctx.globalCompositeOperation = 'lighter'; drawEyes(S, vis); drawRounds(s, p, S); drawArcs(S); drawSparks(ctx, S, scr, vis); ctx.globalCompositeOperation = 'source-over'; });

  // Light, then everything that is information and not part of the scene.
  ctx = main; dev = full; ctx.setTransform(full, 0, 0, full, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  if (stage.ok) {
    if (tileRev !== dark.rev || app.dawn !== app.dawnUp || dryOf !== s.buildings.size) { tileRev = dark.rev; if (dryOf !== s.buildings.size) drain(s); app.dawnUp = app.dawn; for (let i = 0, o = 0; i < MAP_W * MAP_H; i++, o += 4) { const z = zoneAt(i % MAP_W, (i / MAP_W) | 0), l = dark.lit[i]; tileData[o] = dark.mem[i] * 255; tileData[o + 1] = l * 255; tileData[o + 2] = l * 255 * (z ? Math.max(0.72, app.dawn) : app.dawn); tileData[o + 3] = dry[i] ? 0 : 255; } stage.tiles(tileData); }
    ctx.drawImage(stage.render({ ground: LY.ground.c, stand: LY.stand.c, foe: LY.foe.c, air: LY.air.c, glow: LY.glow.c, foot: LY.foot.c }, lamps(S, vis, B), mood(W, H, S)), 0, 0, W, H);
  } else {
    for (const L of [LY.ground, LY.stand, LY.foe, LY.air]) ctx.drawImage(L.c, 0, 0, W, H); drawFlakes(W, H, S, t); lights(W, H, S, ox, oy, vis, B); drawMemory(W, H, S, ox, oy, vis, dt); ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(LY.glow.c, 0, 0, W, H); ctx.globalCompositeOperation = 'source-over'; drawVeil(W, H, S, ox, oy); drawBeyond(W, H, S, ox, oy);
  }
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  if (rangeShown()) { const [x, y] = scr(p.x, p.y), r = s.buildRange() * S; ctx.fillStyle = 'rgba(6,12,20,.42)'; ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, 6.2832, true); ctx.fill('evenodd'); }
  traces(s, S, ox, oy, vis);
  // The build grid only matters while placing something.
  if (S > 14 && app.tool && app.tool !== 'spawn') { ctx.strokeStyle = 'rgba(214,232,242,.085)'; ctx.lineWidth = 1; ctx.beginPath(); for (let x = Math.max(0, Math.floor(vx0)); x <= Math.min(MAP_W, vx1); x++) { const X = Math.round(ox + x * S) + 0.5; ctx.moveTo(X, Math.max(0, oy)); ctx.lineTo(X, Math.min(H, oy + MAP_H * S)); } for (let y = Math.max(0, Math.floor(vy0)); y <= Math.min(MAP_H, vy1); y++) { const Y = Math.round(oy + y * S) + 0.5; ctx.moveTo(Math.max(0, ox), Y); ctx.lineTo(Math.min(W, ox + MAP_W * S), Y); } ctx.stroke(); }
  // Exact edge of the workable area, only while building.
  const bub = s.bubble(); if (bub && app.tool) { const [x, y] = scr(bub.x, bub.y); ctx.strokeStyle = C.amber; ctx.lineWidth = 2; ctx.setLineDash([8, 6]); ctx.beginPath(); ctx.arc(x, y, bub.r * S, 0, 7); ctx.stroke(); ctx.setLineDash([]); }
  for (const g of s.ghosts) if (vis(g.x, g.y)) { const [x, y] = scr(g.x, g.y), z = BUILD[g.type].size * S; ctx.globalAlpha = 0.28; building(g.type, 0, x, y, z, g); ctx.globalAlpha = 1; ctx.strokeStyle = 'rgba(217,79,43,.8)'; ctx.setLineDash([3, 3]); ctx.lineWidth = 1; ctx.strokeRect(x + 1.5, y + 1.5, z - 3, z - 3); ctx.setLineDash([]); }
  for (const q of s.plans) if (vis(q.x, q.y)) drawPlan(q, S);
  drawPreview(S); drawRange(S);
  drawSigns(S, vis, B);
  drawAttacks(s,W,H,S);
  if (!p.dead) {
    const [x, y] = scr(p.x, p.y), PS = Math.max(S, 20);
    if (p.use > 0) { const u = s.useTarget(); if (u) { const [ux, uy] = u.k === 'crate' ? scr(u.o.x, u.o.y) : scr(s.Z[u.z].pad[0] + 1, s.Z[u.z].pad[1] + 1), r = PS * (u.k === 'crate' ? 0.85 : 1.5); dial(ux, uy, r, p.use / u.time, C.amber); } }
    if (p.reload > 0) { dial(x, y - PS * 1.55, PS * 0.26, 1 - p.reload / ARMS.reload, '#fff1cf', 3); }
  }
  drawEchoes(W, H, dt); if (!stage.ok) drawHit(W, H); else drawHitSide(W, H);
  if (S > 14) for (const b of B) drawAlert(b, S);
  for (const f of s.fx) if (f.k === 'text') { const k = 1.1 - f.t, [x, y] = scr(f.x, f.y - 0.5 - (1 - Math.exp(-k * 3.4)) * 0.8); ctx.globalAlpha = Math.min(1, f.t * 2.4); text(f.s, x, y, 13 + 3 * Math.max(0, 1 - k * 7), '#fff8e6'); ctx.globalAlpha = 1; }
  if (app.g && !riding() && s.hudReveal() > 0.5 && !app.modal && (p.airStage < 2 || s.clean(p.x, p.y))) drawGuide(S, W, H);
  drawTool(S); drawPick(S); drawOverlays(S, vx0, vy0, vx1, vy1);
  // compass to the nearest thawed ground, along the way that can actually be walked
  if (!p.dead && !s.clean(p.x, p.y)) { const h = s.airInfo(); if (h.dist > 6) { const [x, y] = scr(p.x, p.y), a = Math.atan2(h.y - p.y, h.x - p.x), r = 92, k = p.airStage ? 1 : 0.72; ctx.globalAlpha = k; arrow(x + Math.cos(a) * r, y + Math.sin(a) * r, a, 9, C.amber); text(fill(COPY.filter.home, { n: Math.round(h.dist) }), x + Math.cos(a) * (r + 44), y + Math.sin(a) * (r + 22), 12, '#fbf6e8'); ctx.globalAlpha = 1; } }
  if (p.saved) text(COPY.helper.restarting + ' ' + Math.ceil(p.dead), W / 2, H * 0.3, 18, C.amberL);
  else if (p.dead) { ctx.fillStyle = 'rgba(8,12,18,.42)'; ctx.fillRect(0, 0, W, H); text(COPY.hints.playerRespawn, W / 2, H / 2 - 16, 20, '#fff8e6'); text(Math.ceil(p.dead) + ' 秒', W / 2, H / 2 + 18, 24, C.amber); }
  drawSight();
  if (app.paused && !riding()) text('已暂停，按 P 继续', W / 2, H * 0.3, 18, C.amberL);
}
// A round gauge: thin track, bright arc.
function dial(x, y, r, k, c, w = 4) { ctx.lineCap = 'round'; ctx.strokeStyle = 'rgba(6,10,16,.62)'; ctx.lineWidth = w + 3; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.stroke(); ctx.strokeStyle = 'rgba(255,255,255,.16)'; ctx.lineWidth = w - 1.5; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.stroke(); ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.arc(x, y, r, -1.5708, -1.5708 + 6.2832 * Math.max(0.001, Math.min(1, k))); ctx.stroke(); ctx.lineCap = 'butt'; }
// Where the glass of the rig's lamp is on the screen, for its shine.
function lampAt(p, x, y, PS) { if (p.dead) return null; const c = Math.cos(p.ang), s = Math.sin(p.ang); return Math.abs(s) > 0.82 && s < 0 ? null : [x + c * PS * 0.34, y - PS * 0.52 + s * PS * 0.05]; }
// Facilities waiting for a salvager lie flat enough to be walked past.
function drawFloor(S, vis) {
  const s = app.sim;
  for (const n of s.N) if (vis(n.x, n.y) && !s.at(n.x, n.y)) {
    const [x, y] = scr(n.x, n.y); shadow(x + S, y + S * 1.57, S * 0.89, 0.43);
    on(LY.stand, () => { spr('node_' + n.item, 0, x - 0.09 * S, y - 0.17 * S, S * 2.18); foot(n.x + 0.25, n.y + 0.55, 1.5, 1.05, 0.8); });
    if (n.item === 'catalyst' && s.canSee(n.x + 1, n.y + 1)) on(LY.glow, () => { ctx.fillStyle = '#53ffd98c'; ctx.fillRect(x + 0.884 * S, y + 0.94 * S, 0.066 * S, 0.34 * S); });
  }
}
function drawBelts(S, B) {
  const s = app.sim; ctx.globalAlpha = 0.42; for (const b of B) if (b.items) { const [x, y] = scr(b.x, b.y); pic(shade(beltTile(false, b.dir, feeds(s, b), 0)), x + S * 0.05, y + S * 0.1, S, S); } ctx.globalAlpha = 1;
  for (const b of B) if (b.items) {
    const [x, y] = scr(b.x, b.y), act = s.active(b); ctx.globalAlpha = act ? 1 : 0.75; belt(b.type, b.dir, feeds(s, b), act ? s.t : 0, x, y, S, melted(b.x + 0.5, b.y + 0.5) > 0.5); ctx.globalAlpha = 1;
    if (app.over.load) { ctx.fillStyle = `hsla(${120 - Math.min(3, b.items.length) * 40},70%,45%,.5)`; ctx.fillRect(x, y, S, S); }
  }
  if (S > 7) for (const b of B) if (b.items?.length) {
    const mask = feeds(s,b);
    for (const it of b.items) {
      const [u,v] = cargoOffset(mask,it.e,b.dir,it.p), [x,y] = scr(b.x+.5+u,b.y+.5+v);
      shadow(x, y + S*.15, S*.24, .4); itemIcon(it.i, x, y - S*.04, S*.56);
    }
  }
}
function drawDrops(S, vis) { const s = app.sim; on(LY.foe, () => { for (const d of s.drops) if (vis(d.x, d.y) && (d.bag || s.spots(d))) { const [x, y] = scr(d.x, d.y), up = Math.sin(performance.now() / 260 + d.x * 5) * S * 0.06; shadow(x, y + S * 0.3, S * 0.28); if (d.bag) actor('lostbag', 0, x, y, S * 0.8); itemIcon(d.i, x, y - (d.bag ? S * 0.6 : 0) + up, S * 0.66); } }); }
// Butterflies over the flowers, and now and then a flock that crosses the thawed districts.
function drawLife(S, vis) {
  if (S < 16 || app.dawn < 0.3) return; const t = now(), s = app.sim;
  for (const q of plants) if (q.d > 0.86 && (q.k === 'white' || q.k === 'blue' || q.k === 'yellow') && q.z && ground.grown[q.z] - q.dn > 6 && vis(q.x, q.y, 1)) {
    const a = t * (0.5 + q.d * 0.4) + q.x * 7, X = q.x + Math.sin(a) * 0.9 + Math.sin(a * 2.7) * 0.25, Y = q.y + Math.cos(a * 0.8) * 0.5, z = 0.55 + 0.25 * Math.sin(a * 1.9), [x, y0] = scr(X, Y), y = y0 - z * S, w = Math.abs(Math.sin(t * 13 + q.d * 50)) * 0.8 + 0.2, r = S * 0.085, c = q.k === 'blue' ? '#a9bdf2' : q.k === 'white' ? '#f4efe0' : '#f2c14e';
    shadow(x, y0, S * 0.07, 0.35); ctx.save(); ctx.translate(x, y); ctx.rotate(Math.sin(a) * 0.5); ctx.fillStyle = c; for (const e of [-1, 1]) { ctx.beginPath(); ctx.ellipse(e * r * 0.75 * w, -r * 0.2, r * 0.85 * w, r, e * 0.5, 0, 7); ctx.fill(); } ctx.fillStyle = '#2a2420'; ctx.fillRect(-r * 0.12, -r * 0.7, r * 0.24, r * 1.3); ctx.restore();
  }
  const round = 47, u = (t % round) / 13, n = Math.floor(t / round); if (u > 1 || s.Y && app.dawn < 0.4) return; const h = i => { const v = Math.sin((n * 7.3 + i) * 12.9898) * 43758.5; return v - Math.floor(v); }, y1 = 6 + h(1) * 56, y2 = y1 + (h(2) - 0.5) * 30;
  for (let i = 0; i < 7; i++) { const k = i - 3, X = -6 + (MAP_W + 12) * u - Math.abs(k) * 0.95 + Math.sin(t * 0.9 + i) * 0.2, Y = y1 + (y2 - y1) * u + k * 0.8 + Math.sin(t * 1.1 + i * 2) * 0.15; if (!vis(X, Y, 5)) continue; const [x, y0] = scr(X, Y), y = y0 - 3.4 * S, f = Math.sin(t * 9 + i * 1.3) * (0.5 + 0.5 * Math.sin(t * 0.7 + i)), r = S * 0.3; on(LY.ground, () => { ctx.fillStyle = 'rgba(8,12,18,.4)'; ctx.beginPath(); ctx.ellipse(x + S * 2.2, y0 - S * 0.6, r * 0.9, r * 0.24, 0, 0, 7); ctx.fill(); }); ctx.strokeStyle = '#1c232b'; ctx.lineWidth = Math.max(1.4, S * 0.05); ctx.lineJoin = 'round'; ctx.beginPath(); ctx.moveTo(x - r * 0.2, y - r * (0.5 + f * 0.7)); ctx.quadraticCurveTo(x, y - r * 0.2, x + r * 0.25, y); ctx.quadraticCurveTo(x, y + r * 0.2, x - r * 0.2, y + r * (0.5 + f * 0.7)); ctx.stroke(); }
}
function drawDrones(S, vis) { const s = app.sim; for (const b of s.buildings.values()) if (b.dr) for (const d of b.dr) if (d.s) { const h = s.hq(); if (!h) break; const k = d.s === 1 ? d.p : 1 - d.p, X = b.x + 1 + (h.x + 1.5 - b.x - 1) * k, Y = b.y + 1 + (h.y + 1.5 - b.y - 1) * k; if (!vis(X, Y)) continue; const [x, y] = scr(X, Y); on(LY.ground, () => shadow(x, y + S * 0.9, S * 0.4)); actor('dronelet', Math.floor(s.t * 16), x, y, S); if (d.cargo) itemIcon(Object.keys(d.cargo)[0], x, y + S * 0.42, S * 0.45); } }
// The red lens lights up as a machine wakes and stays lit. Only machines in the light are drawn at all.
function drawEyes(S, vis) {
  const s = app.sim;
  for (const e of s.enemies) if (e.mode !== 'sleep' && e.phase !== 'search' && (e.phase !== 'investigate' || e.mode !== 'hunt' || e.locked) && shown(e) > 0.5 && vis(e.x, e.y)) {
    const A = SPR[e.k], q = LENS[e.k], left = (poses.get(e) || {}).left, w = A.w / 16 * S, h = A.h / 16 * S, [cx, cy] = scr(e.x, e.y), x = cx + (left ? -1 : 1) * ((q[0] + q[2]) / 2 - 0.5) * w, y = cy + ((q[1] + q[3]) / 2 - 0.5) * h, wake = e.spot ? Math.max(0, 1 - (s.t - e.spot) / 0.6) : 0, r = S * (0.3 + 0.9 * wake) * (e.k === 'boss' ? 2 : 1);
    if (!s.cheat.reveal && !s.litZone(s.zoneOf(e.x, e.y)) && !s.canSee(e.x, e.y)) continue;
    const G = ctx.createRadialGradient(x, y, 0, x, y, r); G.addColorStop(0, `rgba(255,${90 + 100 * wake},${60 + 90 * wake},${0.85})`); G.addColorStop(0.2, `rgba(255,44,24,${0.5 + 0.4 * wake})`); G.addColorStop(1, 'rgba(255,24,10,0)'); ctx.fillStyle = G; ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
}
// Beams of the defences and the repair arms, shock rings of the relays.
function drawArcs(S) {
  const s = app.sim;
  for (const f of s.fx) {
    const [x, y] = scr(f.x, f.y);
    if (f.k === 'line') { const cutAt = s.canSee(f.x2, f.y2, 0.6) ? 1 : 1.2 / Math.max(1.2, Math.hypot(f.x2 - f.x, f.y2 - f.y)), [a, b] = scr(f.x + (f.x2 - f.x) * cutAt, f.y + (f.y2 - f.y) * cutAt), arc = f.w === 3; // into the dark only the flash at the muzzle
      const line = () => { ctx.beginPath(); ctx.moveTo(x, y - S * 0.2); if (arc) { const n = 7; for (let i = 1; i < n; i++) { const k = i / n, h = Math.sin(i * 91.7 + Math.floor(s.t * 40) * 13.1) * S * 0.22; ctx.lineTo(x + (a - x) * k + h, y - S * 0.2 + (b - y) * k - h * 0.7); } } ctx.lineTo(a, b); ctx.stroke(); };
      for (const [w, c] of arc ? [[7, 'rgba(70,150,255,.35)'], [2, '#d8f1ff']] : [[(f.w || 1.5) + 3, 'rgba(255,130,40,.35)'], [f.w || 1.6, '#ffeab0']]) { ctx.strokeStyle = c; ctx.lineWidth = w * Math.max(1, S / 40); line(); } }
    else if (f.k === 'ring') { ctx.globalAlpha = Math.min(1, f.t) * 0.7; ctx.strokeStyle = C.amberL; ctx.lineWidth = S * 0.09; ctx.beginPath(); ctx.arc(x, y, S * (1.4 - f.t) * 22, 0, 7); ctx.stroke(); ctx.globalAlpha = 1; }
  }
}
// Names, gauges and counts, drawn over the lit picture so that they stay legible.
function drawSigns(S, vis, B) {
  const s = app.sim, bar = (x, y, w, k, c, h = 3) => { ctx.fillStyle = 'rgba(6,10,16,.72)'; ctx.fillRect(x - 1.5, y - 1.5, w + 3, h + 3); ctx.fillStyle = c; ctx.fillRect(x, y, w * Math.max(0, Math.min(1, k)), h); };
  if (!s.Y && S > 19) for (const [, x, y, size, label] of FIXTURES) if (label && vis(x, y, 4) && s.canSee(x + size * 0.5, y + 1)) { const [X, Y] = scr(x, y); text(label, X + size * S * 0.5, Y - 0.14 * S, S * 0.255, '#ebe1c8'); }
  if (app.tool === 'salvager') for (const n of s.N) if (vis(n.x, n.y) && !s.at(n.x, n.y)) { const [x, y] = scr(n.x, n.y); ctx.save(); ctx.strokeStyle = '#f2c469'; ctx.lineWidth = 1.5; ctx.setLineDash([S / 5, S / 6]); ctx.strokeRect(x + 1, y + 1, S * 2 - 2, S * 2 - 2); ctx.restore(); if (S > 14) text(ITEMS[n.item].n, x + S, y + 2.2 * S, 0.3 * S, '#fbf6e8'); }
  for (let z = 1; z < 4; z++) for (const n of s.Z[z].nests) if ((!s.zones[z].claimed || s.zones[z].nest) && vis(...n) && s.canSee(...n, 1)) { const [nx, ny] = scr(n[0], n[1]); const a=s.zones[z].nest;
    if (a?.delay>0 || a?.state==='razed') continue;
    const exposed = a && a.state!=='sealed';
    const status = exposed ? (a.left>0 ? ' · '+Math.ceil(a.left)+'s' : ' · 出怪中') : ' · 积雪保护';
    if (exposed) bar(nx-S,ny-S*1.4,2*S,a.hp/300,'#ff865b',5);
    text(COPY.landmarks.nest+status,nx,ny+S*1.8,Math.max(12,S*.3),'#ffd9cf'); }
  for (const e of s.enemies) if (e.hp < e.max && shown(e) > 0.3 && vis(e.x, e.y)) { const [x, y] = scr(e.x, e.y), r = ENEMY[e.k].r * S, h = SPR[e.k].h / 16 * S; bar(x - r - 3, y - h / 2 - 9, 2 * r + 6, e.hp / e.max, '#ff7a52'); }
  if (S > 14) for (const b of B) { const m = BUILD[b.type].hp; if (b.hp < m - 0.5 && s.canSee(...s.mid(b), 0.6)) { const [x, y] = scr(b.x, b.y), w = BUILD[b.type].size * S - 8; bar(x + 4, y + 3, w, b.hp / m, b.hp / m > 0.5 ? '#9fd08a' : '#ff9a5a'); } }
  if (S > 18) for (const d of s.drops) if (d.n > 1 && vis(d.x, d.y) && (d.bag || s.spots(d))) { const [x, y] = scr(d.x, d.y); text('×' + d.n, x + S * 0.45, y, S * 0.3, '#fff'); }
  if (S > 11) for (const b of B) {
    const D = BUILD[b.type], [x, y] = scr(b.x, b.y), w = D.size * S, over = app.sel === b.id || (app.mouse.over && (([mx, my]) => mx >= b.x && my >= b.y && mx < b.x + D.size && my < b.y + D.size)(mouseW()));
    if (b.sent && s.t-b.sent.t<2 && b.sent.dx!=null) {
      const {i,dx,dy}=b.sent, u=x+w/2+dx*w*.64, v=y+w/2+dy*w*.64;
      itemIcon(i,u,v,S*.48);
      text(dx>0?'→':dx<0?'←':dy>0?'↓':'↑',u+dx*S*.55,v+dy*S*.55,S*.55,'#ffdc67');
    }
    if (over && b.prog > 0 && D.size > 1) bar(x + 6, y + w + 6, w - 12, b.prog, C.amber);
    if (b.type === 'relay') { const d = s.zones[b.zone].deploy, k = d ? d.t / d.dur : s.zones[b.zone].stab / 100; if (d || k < 1) { if (d) dial(x + w / 2, y + w * 0.62, S * 1.62, k, C.amber, 4); else bar(x + w / 2 - S * 0.9, y + w + S * 0.22, S * 1.8, k, '#a9d48c', 4); if (S > 18) text(d ? d.t<5 ? '准备 '+Math.ceil(5-d.t) : `接管中 ${Math.ceil(d.dur - d.t)}` : `稳固 ${Math.floor(k * 100)}%`, x + w / 2, y + w + S * (d ? 0.92 : 0.6), 13, '#fff8e6'); } }
    if (b.type === 'hq' && S > 16 && !s.stationDoor() && Math.hypot(s.player.x - b.x - 1.5, s.player.y - b.y - 1.5) < 9) text(BUILD.hq.n, x + w / 2, y + w + S * 0.35, S * 0.3, '#fbf6e8');
  }
  for (let z = 1; z < 4; z++) if (!s.zones[z].claimed && !s.zones[z].deploy && vis(...s.Z[z].pad) && s.canSee(s.Z[z].pad[0] + 1, s.Z[z].pad[1] + 1, 1)) { const [x, y] = scr(s.Z[z].pad[0] + 1, s.Z[z].pad[1] + 1); if (S > 14) text(s.player.bag[s.Z[z].kit] ? BUILD.relay.n + ' · 未启用' : COPY.landmarks.pad + ' · 需要' + ITEMS[s.Z[z].kit].n, x, y + S * 1.5, S * 0.27, '#fbf6e8'); }
  if (!s.Y) { const st = s.zones[3].deploy?.stage ?? -1; if (st >= 0) { const [x, y] = scr(105, 36); dial(x, y, 1.28 * S, (st + 1) / 3, ['#ffd692', '#a2d6f2', '#7effe1'][st], 3); } }
}
// Every lamp of the visible scene for stage.js. Colours are linear.
function lamps(S, vis, B) {
  const s = app.sim, p = s.player, t = now(), L = [], fl = i => 0.9 + 0.1 * Math.sin(t * 9 + i * 3) * Math.sin(t * 5.3 + i), add = (x, y, r, c, i, o = {}) => { if (i > 0.004 && vis(x, y, r + 1)) L.push({ x, y, r, c: c.map(v => v * i), ...o }); };
  const FIRE = [1, 0.36, 0.09], WARM = [1, 0.62, 0.28], HEAD = [1, 0.9, 0.72], COOL = [0.62, 0.82, 1], day = (x, y) => dark.litAt(x, y);
  const beam = (f, c, i, o = {}) => { if (f && vis(f.x, f.y, f.r + 1)) L.push({ x: f.x, y: f.y, r: f.r * 1.12, c: c.map(v => v * i), a: f.a, half: f.half * 1.06, soft: Math.min(0.2, f.half * 0.34), cast: 2, haze: 1, lens: 0.8, fall: 1.6, z: 0.95, hard: 9, ...o }); };
  // The torch, its spill around the rig, and what the ground throws back.
  const torch = s.torch(), k0 = 1 - 0.62 * day(p.x, p.y); if (torch) { beam({ ...torch, y: torch.y + 0.1 }, HEAD, (p.flood ? 2.3 : 2.9) * k0); if (!p.enter) add(p.x + Math.cos(p.ang) * 1.1, p.y + 0.3 + Math.sin(p.ang) * 1.1, 3.1, HEAD, 0.24 * k0, { cast: 1, haze: 0.2, seen: 0.5 }); }
  if (s.closeFan()) add(p.x, p.y + 0.35, 2.7, COOL, 0.30 * k0, { cast: 1, haze: 0.1, fall: 2, z: 1.4 });
  const muzzle = app.view.muzzle, hot = s.t - p.shotT; if (muzzle && hot >= 0 && hot < 0.075 && !p.dead) add(muzzle.x, muzzle.y + 0.5, 5.2, [1, 0.66, 0.3], (soften.flash || calm.matches ? 0.7 : 5.5) * (1 - hot / 0.075), { cast: 2, z: 0.8, haze: 1.2 });
  for (const b of B) if (s.active(b)) {
    if (b.type === 'smelter') { const k = fire(b); if (k > 0.02) { add(b.x + 1, b.y + 2.1, 5.4, FIRE, 3.4 * k * fl(b.id), { z: 0.45, cast: 2, fall: 5, haze: 0.5 }); } }
    else if (b.type === 'generator' && b.fuel > 0) add(b.x + 1, b.y + 2.1, 3.2, WARM, 0.9, { z: 0.5, fall: 4 });
    else if (b.type === 'hq') { add(b.x + 1.5, b.y + 3.4, 6.8, WARM, 1.7 * s.lamps + 0.25, { z: 1.5, cast: 2, fall: 4 }); if (s.lamps > 0) add(b.x + 1.5, b.y + 1.5, 4.6, [0.3, 0.85, 1], 0.45 * s.lamps, { z: 2, cast: 1, fall: 3 }); }
    else if (b.type === 'relay') { const d = s.zones[b.zone].deploy, on = d ? 0.62 + 0.38 * Math.abs(Math.sin(t * 3)) : 1; add(b.x + 1, b.y + 1.9, d ? 9.4 : 10, WARM, (d ? 2.5 : 1.5) * on, { z: 1.7, cast: 2, fall: 3, haze: 1 }); }
    else if (b.type === 'gun' && b.live) add(b.x + 0.5, b.y + 1.05, 1.8, [0.25, 0.9, 1], 0.4, { cast: 0, haze: 0 });
    else if (b.type === 'arc' && running(s, b)) add(b.x + 0.5, b.y + 0.7, 3, [0.3, 0.6, 1], 0.9 + 0.3 * Math.sin(t * 11 + b.id), { z: 1.6 });
    else if (b.type === 'assembler' && running(s, b)) add(b.x + 1, b.y + 1.8, 2.6, COOL, 0.45 + (Math.sin(t * 23 + b.id * 2) > 0.86 ? 1.2 : 0), { fall: 4 });
  }
  for (const [k, X, Y, tw, th] of props) if (vis(X, Y, 8) && !ground.cover(X + (tw || 1) / 2, Y + (th || 1) + 0.4) && s.zones[zoneAt(X, Y)].claimed && (zoneAt(X, Y) || s.power.supply > 0)) { if (k === 'lamp') add(X + 0.78, Y + 0.85, 6.4, WARM, 2.2, { z: 2.2, cast: 2, fall: 3.4, haze: 0.8 }); else add(X + 1.5, Y + 6.3, 4.6, WARM, 1.7, { z: 0.9, fall: 4 }); }
  { const [X, Y] = PIPES.well; if (vis(X, Y, 14) && gridLive(s, X, Y + 1)) add(X, Y, 15, [1, 0.45, 0.14], 3 + 0.8 * Math.sin(t * 1.7), { z: 0.5, cast: 2, fall: 3, haze: 1.2 }); }
  for (const c of s.crew) { const q = weldAt(c); if (q && vis(...q)) add(q[0], q[1] + 0.4, 4.2, [0.5, 0.75, 1], (0.8 + 1.8 * Math.abs(Math.sin(t * 37 + q[0]) * Math.sin(t * 23))) * (soften.flash ? 0.4 : 1), { z: 0.5, cast: 2 }); else if (!p.dead || c.leg) add(c.x, c.y, 1.9, COOL, 0.32, { cast: 0, haze: 0 }); }
  for (const f of s.turretFans()) beam(f, [1, 0.88, 0.66], 1.9 * (1 - 0.8 * day(f.x + Math.cos(f.a) * 2, f.y + Math.sin(f.a) * 2)), { lens: 0.5, haze: 0.7 });
  arrivalLamps(s, { add, beam, day, t });
  const door = s.stationDoor(); if (door > 0) { add(HATCH[0], HATCH[1] + 0.3, 2.4, WARM, 2 * door, { cast: 1 }); beam({ x: HATCH[0], y: HATCH[1] - 0.2, a: Math.PI / 2, half: 0.62 * door, r: 5 }, WARM, 3 * door, { cast: 1, lens: 0 }); }
  const round = s.helperFan(), lamp = s.escort(); if (round) add(round.x, round.y, round.r * 1.12, HEAD, 2.6 * (1 - 0.6 * day(round.x, round.y)), { z: 1.9, cast: 2, fall: 2, haze: 0.9 }); if (lamp && !(lamp.jam > s.t)) add(lamp.x, lamp.y + 0.3, 2.6, WARM, 0.55, { cast: 1, haze: 0.4 }); if (lamp && s.t - lamp.fired < 0.07) add(lamp.x, lamp.y, 4, WARM, 3 * (soften.flash ? 0.2 : 1));
  for (const b of s.bullets) if (!b.foe || s.canSee(b.x, b.y, 0.3)) add(b.x, b.y, 1.7, b.foe ? [0.25, 0.9, 1] : [1, 0.6, 0.25], 0.8, { cast: 0, haze: 0.3, fall: 5, seen: 0.3 });
  for (const f of s.fx) if (f.k === 'line' && vis(f.x, f.y)) add(f.x, f.y, 3.6, f.w === 3 ? [0.3, 0.6, 1] : [1, 0.6, 0.25], (soften.flash ? 0.6 : 2.6), { cast: 1 });
  for (const e of s.enemies) if (shown(e) > 0.5 && e.mode !== 'sleep' && e.phase !== 'search') add(e.x, e.y + 0.35, e.k === 'boss' ? 4 : 1.7, [1, 0.1, 0.05], 0.8, { cast: 0, haze: 0.3, fall: 5, seen: 0 });
  for (const f of juice.flashes) add(f.x, f.y, f.r, f.c, f.i * Math.pow(1 - f.t / f.life, 1.6) * (soften.flash ? 0.25 : 1), { cast: 2, z: 0.9 });
  L.sort((a, b) => (b.lens ? 9 : Math.max(...b.c)) - (a.lens ? 9 : Math.max(...a.c))); app.view.lamps = L.length; return L;
}
// Weather, time of day and the state of the rig, as numbers for the lens.
function mood(W, H, S) {
  const s = app.sim, p = s.player, d = app.dawn, mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k), wv = new Float32Array(12);
  juice.waves.forEach((q, i) => { const [x, y] = scr(q.x, q.y), k = 1 - q.t / q.life; wv.set([x / W, y / H, q.t * q.v * S / H, q.k * k * k], i * 4); });
  const hurt = Math.max(0, 1 - (now() - app.hit.t) / 0.45), low = Math.max(0, 0.45 - p.hp / s.maxHp()) * 0.9, away = !s.clean(p.x, p.y) && !p.dead, air = away ? [0, 0.35, 0.65, 1][p.airStage] || 0 : 0; app.ice = (app.ice || 0) + (air - (app.ice || 0)) * 0.04;
  const melt = ground.R, Z = s.zones, blink = [0, 1, 2, 3].map(z => z && (Z[z].claimed || Z[z].deploy) ? (Z[z].deploy ? 0.09 + 0.05 * Math.sin(now() * 3) : melt[z] < 80 ? 0.9 : 0) : 0);
  return {
    res: [W, H], cam: [app.cam.x, app.cam.y, S], t: now() % 3600, half: quality.light, cut: 0.9,
    sun: mix([0.95, 0.42, 0.20], [1.55, 1.12, 0.72], d).map(v => v * 1.18), sunDir: [-0.92, 0.39, 0.42 + 0.3 * d],
    scene: { uMeltR: melt, uGrow: ground.grown, uNight: [0.155, 0.20, 0.30], uDay: mix([0.27, 0.27, 0.40], [0.40, 0.47, 0.56], d), uMoon: [0.040, 0.062, 0.104], uFog: mix([0.0045, 0.0085, 0.0165], [0.012, 0.017, 0.028], d), uSky: mix([0.62, 0.40, 0.34], [0.62, 0.72, 0.84], d), uMe: [p.x, p.y, 0, 0], uBlink: blink, uSnow: 0.62 },
    lens: { uWave: wv, uMood: [app.ice, Math.min(1, hurt * 0.8 + low), p.dead && !p.saved ? 0.75 : 0, 1.0], uLift: mix([0.012, 0.020, 0.040], [0.022, 0.016, 0.022], d), uGain: mix([0.97, 1.0, 1.04], [1.03, 1.0, 0.965], d) },
  };
}
// The side a blow came from, as a short red edge.
function drawHitSide(W, H) { const k = 1 - (now() - app.hit.t) / 0.5; if (k <= 0 || app.hit.a === undefined) return; const a = app.hit.a, r = Math.min(W, H) * 0.36; ctx.save(); ctx.translate(W / 2, H / 2); ctx.lineCap = 'round'; for (const [w, o] of [[16, 0.16], [7, 0.4], [2.5, 0.9]]) { ctx.strokeStyle = `rgba(255,74,48,${o * k})`; ctx.lineWidth = w; ctx.beginPath(); ctx.arc(0, 0, r + (1 - k) * 14, a - 0.42, a + 0.42); ctx.stroke(); } ctx.restore(); }
// Fire in a furnace, 0..1. It catches quickly and dies down slowly, so that a short pause does not flicker.
const fires = new WeakMap();
function fire(b) { let q = fires.get(b); if (!q) fires.set(b, (q = { k: 0, t: now() })); const t = now(), d = Math.min(0.1, t - q.t); q.t = t; q.k = running(app.sim, b) && app.sim.active(b) ? Math.min(1, q.k + d * 4) : Math.max(0, q.k - d * 0.7); return q.k; }
// Where a drone is welding right now, or null.
function weldAt(c) { const s = app.sim, o = c.leg ? null : c.job ? s.planOf(c.job) : c.fix ? s.buildings.get(c.fix) : null; if (!o) return null; const h = BUILD[o.type].size / 2, X = o.x + h, Y = o.y + h; return Math.hypot(X - c.x, Y - c.y) < h + 2.6 ? [X, Y, h] : null; }
// Morning light: a multiply pass with warm and cold ambience, brightened around lamps, then small additive cores.
function lights(W, H, S, ox, oy, vis, B) {
  const s = app.sim, p = s.player, q = 0.25, t = now(), w = Math.ceil(W * q), h = Math.ceil(H * q); if (lightC.width !== w || lightC.height !== h) { lightC.width = w; lightC.height = h; }
  gctx.globalCompositeOperation = 'source-over'; gctx.clearRect(0, 0, w, h); mask(gctx, ground.snow, ox, oy, S, W, H, q); gctx.globalCompositeOperation = 'source-in'; gctx.fillStyle = '#cbd4e0'; gctx.fillRect(0, 0, w, h);
  const area = z => { const [X, Y, zw, zh] = s.Z[z].rect[0]; gctx.fillRect((ox + X * S) * q, (oy + Y * S) * q, zw * S * q, zh * S * q); };
  gctx.globalCompositeOperation = 'source-atop'; gctx.fillStyle = '#bcd2dc'; area(2); gctx.fillStyle = '#b8c1da'; area(3); gctx.globalCompositeOperation = 'destination-over'; gctx.fillStyle = '#cfdcdc'; area(2); gctx.fillStyle = '#d8d3d6'; area(3); gctx.fillStyle = '#d2dae4'; gctx.fillRect(0, 0, w, h); gctx.globalCompositeOperation = 'lighter';
  gctx.globalCompositeOperation = 'source-over'; mask(gctx, dark.shade.c, ox, oy, S, W, H, q); gctx.globalCompositeOperation = 'lighter';
  const core = [], L = (x, y, r, a, c = '255,176,84', k = 0.5) => { const [X, Y] = scr(x, y), g = gctx.createRadialGradient(X * q, Y * q, 0, X * q, Y * q, r * S * q); g.addColorStop(0, `rgba(${c},${a})`); g.addColorStop(1, `rgba(${c},0)`); gctx.fillStyle = g; gctx.fillRect((X - r * S) * q, (Y - r * S) * q, 2 * r * S * q, 2 * r * S * q); if (k) core.push([X, Y, r * S * k, a, c]); };
  const fl = i => 0.9 + 0.1 * Math.sin(t * 9 + i * 3) * Math.sin(t * 5.3 + i);
  for (const b of B) if (s.active(b)) {
    if (b.type === 'smelter') { const k = fire(b); if (k > 0.02) L(b.x + 1, b.y + 1.65, 2.7, 0.6 * k * fl(b.id), '255,140,50', 0.62); }
    else if (b.type === 'generator' && b.fuel > 0) L(b.x + 1.5, b.y + 1.5, 1.6, 0.35, undefined, 0.4);
    else if (b.type === 'hq') L(b.x + 2.1, b.y + 2.4, 3.4, 0.5, undefined, 0.4);
    else if (b.type === 'relay') { const d = s.zones[b.zone].deploy, on = d ? 0.55 + 0.45 * Math.abs(Math.sin(t * 3)) : 1; L(b.x + 1, b.y - 0.1, d ? 4 : 8, (d ? 0.4 : 0.55) * on, '255,190,96', 0.28); }
  }
  for (const [k, X, Y, tw, th] of props) if (vis(X, Y, 8) && !ground.cover(X + (tw || 1) / 2, Y + (th || 1) + 0.4) && s.zones[zoneAt(X, Y)].claimed && (zoneAt(X, Y) || s.power.supply > 0)) { if (k === 'lamp') L(X + 0.74, Y - 1, 4.6, 0.5, undefined, 0.3); else L(X + 1.5, Y + 5.4, 3, 0.5, undefined, 0.45); }
  { const [X, Y] = PIPES.well; if (vis(X, Y, 14) && gridLive(s, X, Y + 1)) L(X, Y, 10, 0.4 + 0.12 * Math.sin(t * 1.7), '255,140,60', 0.5); }
  for (const c of s.crew) { const q = weldAt(c); if (q && vis(...q)) L(q[0], q[1], 1.9, 0.3 + 0.3 * Math.abs(Math.sin(t * 37 + q[0])), '190,225,255', 0.35); }
  for (const f of s.turretFans()) if (vis(f.x, f.y, f.r + 1)) dark.shine(gctx, f, dark.rays(s.rock, f), ox * q, oy * q, S * q, '255,233,196', 0.8 - 0.62 * dark.litAt(f.x + Math.cos(f.a) * 2, f.y + Math.sin(f.a) * 2));
  const head = s.truckFan(), small = s.arrivalGlow(); if (small && small.gate) L(2.4, 36.2, 4.8, 0.42 * small.gate, '255,196,120', 0); if (small && small.cab) L(TRUCK.x + TRUCK.door, TRUCK.y + 0.4, 2.2, 0.7 * small.cab, '255,196,110', 0);
  if (head) { L(1.35,35.25,4.3,.73 * head.k,"204,224,234",0); const k = (1 - 0.6 * dark.litAt(8.5, 36)) * head.k, X = s.truckX(); dark.shine(gctx, head, dark.rays(s.rock, head), ox * q, oy * q, S * q, '255,226,170', k); L(X + 2.6, TRUCK.y - 1, 4, p.enter ? 0.5 : 0.24, '255,214,160', 0); L(X + 4.8, TRUCK.y - 1, 1.6, 0.5 * k, '255,220,160', 0.5); }
  const door = s.stationDoor(); if (door > 0) { L(HATCH[0], HATCH[1] - 0.1, 1.1, door, '255,206,140', 0.5); const gateLight={x:HATCH[0],y:HATCH[1]-.2,a:Math.PI/2,half:.55*door,r:5}; dark.shine(gctx,gateLight,dark.rays(s.rock,gateLight), ox * q, oy * q, S * q, '255,206,140', 0.9 * door); }
  const torch=s.torch(),foot=s.closeFan(),exposure=1-.6*dark.litAt(p.x,p.y);
  const castLight=(f,rgb,k)=>dark.shine(gctx,f,dark.rays(s.rock,f),ox*q,oy*q,S*q,rgb,k);
  if(torch){castLight(torch,'185,213,225',.41*exposure);castLight(s.core(torch),'255,241,218',exposure)}
  if(torch&&!p.enter)L(p.x,p.y-.25,.72,.36,'225,235,241',0);
  if(foot)castLight(foot,'195,218,229',.32);
  const beam = s.helperFan(); if (beam && vis(beam.x, beam.y, beam.r + 1)) dark.shine(gctx, beam, dark.rays(s.rock, beam), ox * q, oy * q, S * q, '255,236,200', 0.95 - 0.6 * dark.litAt(beam.x, beam.y));
  const lamp = s.escort(); if (lamp && !(lamp.jam>s.t) && vis(lamp.x, lamp.y)) L(lamp.x, lamp.y - 0.7, 0.8, 0.4, '255,214,140', beam ? 0.7 : 0.35);
  for (const b of s.bullets) if (!b.foe&&!b.fromRig) L(b.x,b.y-.35,.42,.22,undefined,0);
  // Out of the construction range everything is dimmed alike, ground, machines and rig.
  if (rangeShown()) { const [x, y] = scr(p.x, p.y); gctx.globalCompositeOperation = 'source-over'; gctx.fillStyle = 'rgba(16,29,40,.36)'; gctx.beginPath(); gctx.rect(0, 0, w, h); gctx.moveTo((x + s.buildRange() * S) * q, y * q); gctx.arc(x * q, y * q, s.buildRange() * S * q, 0, 6.2832, true); // moveTo: otherwise a wedge joins the circle to the corner
     gctx.fill('evenodd'); }
  ctx.globalCompositeOperation = 'multiply'; ctx.imageSmoothingEnabled = true; ctx.drawImage(lightC, 0, 0, w / q, h / q); ctx.globalCompositeOperation = 'screen';
  for (const [x, y, r, a, c] of core) { const g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, `rgba(${c},${a * 0.62})`); g.addColorStop(1, `rgba(${c},0)`); ctx.fillStyle = g; ctx.fillRect(x - r, y - r, 2 * r, 2 * r); } ctx.globalCompositeOperation = 'source-over';
}
// Falling snow is part of the scene, so that it shows in the beam and not in the dark.
function drawFlakes(W, H, S, t) {
  for (const q of flakes) { const X = ((q[0] * W + t * 14 * q[2] - app.cam.x * S * 0.9) % W + W) % W, Y = ((q[1] * H + t * 34 * q[2] - app.cam.y * S * 0.9) % H + H) % H, [wx, wy] = wld(X, Y); if (wx < 0 || wy < 0 || wx > MAP_W || wy > MAP_H || (!ground.cover(wx, wy) && q[3] % 3)) continue; ctx.fillStyle = ground.cover(wx, wy) ? 'rgba(236,243,248,.8)' : 'rgba(214,226,236,.4)'; ctx.beginPath(); ctx.arc(X + Math.sin(t + q[3]) * 5, Y, 1 + q[2] * 1.1, 0, 7); ctx.fill(); }
}
// Ground out of the light is only remembered: a surveyed plan covers whatever stands there. The light is cut out of it.
const memC = document.createElement('canvas'), mem = memC.getContext('2d');
function drawMemory(W, H, S, ox, oy, vis,dt) {
  const s = app.sim, q = Math.min(1,1920/W), w = Math.ceil(W * q), h = Math.ceil(H * q), p = s.player; if (s.cheat.reveal) return;
  if (memC.width !== w || memC.height !== h) { memC.width = w; memC.height = h; }
  mem.globalCompositeOperation = 'source-over'; mem.clearRect(0, 0, w, h); mem.imageSmoothingEnabled = true; mask(mem, dark.cover(s), ox, oy, S, W, H, q); mem.globalCompositeOperation = 'source-atop'; mask(mem, dark.recall(s,ground), ox, oy, S, W, H, q); mem.fillStyle='rgba(2,8,15,.24)';mem.fillRect(0,0,w,h);dark.afterglow(mem,s.torch(),ox*q,oy*q,S*q,app.paused?0:dt); mem.globalCompositeOperation = 'source-over';
  const fan = f => dark.cut(mem, f, dark.rays(s.rock, f), ox * q, oy * q, S * q), spot = (x, y, r, a = 1) => { const X = (ox + x * S) * q, Y = (oy + y * S) * q, R = r * S * q, G = mem.createRadialGradient(X, Y, 0, X, Y, R); G.addColorStop(0, `rgba(0,0,0,${a})`); G.addColorStop(0.55, `rgba(0,0,0,${a})`); G.addColorStop(1, 'rgba(0,0,0,0)'); mem.globalCompositeOperation = 'destination-out'; mem.fillStyle = G; mem.fillRect(X - R, Y - R, R * 2, R * 2); };
  for (const f of s.turretFans()) if (vis(f.x, f.y, f.r + 1)) fan(f); { const t = s.truckFan(), k = s.stationDoor(); if (t) fan(t); if (t || riding()) { spot(1.3,35.45,3.95); spot(s.truckX() + 2.7, TRUCK.y - 1, 3.4, p.enter ? 1 : 0.6); } if (k > 0) spot(HATCH[0], HATCH[1] + 0.8, 3, k); }
  for (const o of s.players) { const t = s.torch(o); if (t){mem.globalAlpha=.31;fan(t);mem.globalAlpha=1;fan(s.core(t));} if (s.inside(o)) continue; const circle=s.closeFan(o);if(circle){mem.globalAlpha=.67;fan(circle);mem.globalAlpha=1;} }
  if(!p.dead&&!s.inside())spot(p.x,p.y-.25,.74,.94);
  const beam = s.helperFan(), lamp = s.escort(), bub = s.bubble(); if (beam) fan(beam); if (lamp&&!(lamp.jam>s.t)) spot(lamp.x, lamp.y - 0.6, 1.2); for (const c of s.crew) if (!p.dead || c.leg) spot(c.x, c.y - 0.6, 1); if (bub) spot(bub.x, bub.y, bub.r + 1, 0.5);
  ctx.drawImage(memC, 0, 0, w / q, h / q);
}
// Outline of everything that is lit by a lamp right now.
function litPath(ox, oy, S) {
  const s = app.sim, P = new Path2D(), pen = { beginPath() {}, moveTo: (x, y) => P.moveTo(x, y), lineTo: (x, y) => P.lineTo(x, y), closePath: () => P.closePath() };
  for (const f of [...s.players.map(o => s.torch(o)),...s.players.map(o=>s.closeFan(o)), s.helperFan(), s.truckFan(), ...s.turretFans()]) if (f) dark.path(pen, f, dark.rays(s.rock, f), ox, oy, S); return P;
}
// Struck: a dark red arc at the edge of the screen on the side the blow came from. It says from where, not who or how far.
function drawHit(W, H) {
  const k = 1 - (now() - app.hit.t) / 0.5; if (k <= 0 || app.hit.a === undefined) return; const a = Math.atan2(Math.sin(app.hit.a) * W, Math.cos(app.hit.a) * H); ctx.save(); ctx.translate(W / 2, H / 2); ctx.scale(W / 2, H / 2);
  const G = ctx.createRadialGradient(0, 0, 0.62, 0, 0, 1.3); G.addColorStop(0, 'rgba(190,30,18,0)'); G.addColorStop(0.55, `rgba(200,34,20,${0.07 * k})`); G.addColorStop(1, `rgba(214,40,24,${0.13 * k})`); ctx.fillStyle = G;
  for (let r = 0.8; r > 0.08; r -= 0.06) { ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 1.6, a - r, a + r); ctx.closePath(); ctx.fill(); } ctx.restore();
}
// Black over everything nobody has looked at yet.
function drawVeil(W, H, S, ox, oy) { mask(ctx, dark.veil.c, ox, oy, S, W, H); }
// Nothing exists past the edge of the map.
function drawBeyond(W, H, S, ox, oy) { ctx.fillStyle = '#03060a'; const x = ox + MAP_W * S, y = oy + MAP_H * S; if (ox > 0) ctx.fillRect(0, 0, ox + 1, H); if (oy > 0) ctx.fillRect(0, 0, W, oy + 1); if (x < W) ctx.fillRect(x - 1, 0, W - x + 1, H); if (y < H) ctx.fillRect(0, y - 1, W, H - y + 1); }
// Optional aid: a faint ripple near the edge of the view, roughly where a sound out of the dark came from.
function drawEchoes(W, H, dt) {
  if (echoes.length > 12) echoes.splice(0, echoes.length - 12);
  for (const q of echoes) { q.t += dt; const k = 1 - q.t / 1.1; if (k <= 0) continue; const r = Math.min(W, H) * 0.4 + q.t * 14; ctx.strokeStyle = `rgba(190,214,232,${0.32 * k})`; ctx.lineWidth = 3; for (const o of [0, 9]) { ctx.beginPath(); ctx.arc(W / 2, H / 2, r + o, q.a - 0.3 + o * 0.008, q.a + 0.3 - o * 0.008); ctx.stroke(); } }
  while (echoes.length && echoes[0].t > 1.1) echoes.shift();
}
// Outline of what a turret sees and hits.
function drawFan(f, S, c, fill) { const [ox, oy] = scr(0, 0); dark.path(ctx, f, dark.rays(app.sim.rock, f, 3), ox, oy, S); if (fill) { ctx.fillStyle = fill; ctx.fill(); } ctx.strokeStyle = c; ctx.lineWidth = 1.5; ctx.stroke(); }
function arrow(x, y, a, r, c) { ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.beginPath(); ctx.moveTo(r, 0); ctx.lineTo(-r * 0.7, -r * 0.8); ctx.lineTo(-r * 0.25, 0); ctx.lineTo(-r * 0.7, r * 0.8); ctx.closePath(); ctx.lineWidth = 4; ctx.lineJoin = 'round'; ctx.strokeStyle = C.ink; ctx.stroke(); ctx.fillStyle = c; ctx.fill(); ctx.restore(); }
function itemIcon(i, x, y, w) { if (w < 7) { ctx.fillStyle = ITEMS[i].c; ctx.fillRect(x - w / 3, y - w / 3, w / 1.5, w / 1.5); } else spr('item_' + i, 0, x - w / 2, y - w / 2, w); }
// Bit k is set when the tile is fed by something moving in direction k.
function feeds(s, b) {
  let m = 0; for (let k = 0; k < 4; k++) { if (k === (b.dir + 2) % 4) continue; const n = s.at(b.x - DX[k], b.y - DY[k]); if (n && (n.items ? n.dir === k : n.type==='unloader' ? !n.one || n.dir===k : k === b.dir || n.type === 'junction' || n.type === 'router' || n.type === 'sorter')) m |= 1 << k; }
  return m;
}
function belt(type, d, mask, t, x, y, S, clean = false) {
  const fast = type === 'fastbelt', f = Math.floor(t * (fast ? 4 : 2) * app.sim.tune.beltSpeed * 16) % 16, X = Math.round(x * dpr) / dpr, Y = Math.round(y * dpr) / dpr; pic(beltTile(fast, d, mask, f, clean), X, Y, Math.round((x + S) * dpr) / dpr - X, Math.round((y + S) * dpr) / dpr - Y);
}
// Shared by placed buildings, ruins awaiting rebuild, the tutorial belt and the placement preview.
function building(type, f, x, y, w, b, how) {
  if (type === 'belt' || type === 'fastbelt') { belt(type, b.dir || 0, b.feedMask ?? (1 << (b.dir || 0)), 0, x, y, w); return; }
  const n = BUILD[type].size, S = w / n, sw = SPR[type].w / 16 * S, dh = sw * SPR[type].h / SPR[type].w, X = x + (w - sw) / 2, Y = (type === 'sorter' || type === 'junction' || type === 'router' ? y + (w - dh) / 2 : y + w - dh + S * 0.04), t = app.sim.t + (b.id || 0), on = f > 0 && !how;
  spr(type, 0, X, Y, sw, how); if (type === 'miner') fanAt(ctx, X, Y, sw, on ? t * 5 : 0.4, how);
  if (on && SPR[type + '_glow'] && type !== 'smelter' && type !== 'gun') { const a = ctx.globalAlpha; ctx.globalAlpha = a * (type === 'relay' || type === 'arc' || type === 'repair' ? 0.8 + 0.2 * Math.sin(t * 2.4) : 1); spr(type + '_glow', 0, X, Y, sw); ctx.globalAlpha = a; emit(() => { ctx.globalAlpha = 0.7; spr(type + '_glow', 0, X, Y, sw); ctx.globalAlpha = 1; }); }
  if (type === 'gun') { if (b.live && !how) { spr('gun_glow', 0, X, Y, sw); emit(() => { ctx.globalAlpha = 0.8; spr('gun_glow', 0, X, Y, sw); ctx.globalAlpha = 1; }); } const g = sw * 324 / 256, a = b.ang || 0; ctx.save(); ctx.translate(X + sw / 2, Y + sw * 98 / 256); ctx.rotate(a); if (Math.cos(a) < 0) ctx.scale(1, -1); spr('gun_barrel', 0, -g * 60 / 324, -g * 55 / 324, g, how); ctx.restore(); }
  if (type==='unloader' && (b.one ?? !b.id)) {
    ctx.save(); ctx.translate(x+w/2,y+w/2); ctx.rotate((b.dir||0)*Math.PI/2);
    ctx.beginPath(); ctx.moveTo(.6*w,0); ctx.lineTo(.31*w,-.19*w); ctx.lineTo(.31*w,.19*w); ctx.closePath();
    ctx.lineWidth=2; ctx.strokeStyle='#172328'; ctx.stroke(); ctx.fillStyle='#ffdc67'; ctx.fill(); ctx.restore();
  }
  if (type === 'unloader' && b.filter) itemIcon(b.filter, x + w / 2, y + w * 0.5, w * 0.58);
  if (type === 'sorter' && b.filter) itemIcon(b.filter, x + w / 2, y + w * 0.4, w * 0.55);
  if (type === 'assembler' && b.recipe) itemIcon(RECIPES[b.recipe].out[0], x + w * 0.5, y + w * 0.62, w * 0.32);
}
// The engineering truck and the gate it came through. Order: way out, shutter, frame, truck; the left post hides what has not come out yet.
function drawExit(S) {
  const s=app.sim,p=s.player,truck=p.enter.k==='truck',k=s.steppedOut(),u=Math.max(20,S);
  const [x,y]=scr(p.x,p.y),[cx,cy]=truck?scr(TRUCK.x+TRUCK.door,TRUCK.y):scr(...HATCH);
  if(truck){
    const elapsed=p.enter.t-ARRIVAL.step, span=ARRIVAL.land-ARRIVAL.step;
    const ramp=(d,v)=>{const f=Math.max(0,Math.min(1,(elapsed-d)/v));return f*f*(3-2*f)};
    // Step from behind the left jamb onto the track. Keep the painted rig at world scale.
    const emerge=ramp(0,.21), step=ramp(.21,.26), drop=ramp(.42,span-.42);
    const xRig=x-S*(1-emerge)*1.12, sole=cy+S*(-.08+.15*emerge+.51*step+1.24*drop-.105*Math.sin(Math.PI*step)-.095*Math.sin(Math.PI*drop));
    const clear=ramp(.19,.21), top=cy-S*(1.83+.25*clear), hw=S*(.50+.51*clear);
    const sill=cy+S*(-.74+2.96*ramp(.21,.34));
    ctx.save();
    ctx.beginPath();
    ctx.rect(cx-hw,top,hw*2,sill-top);
    ctx.clip();
    if(step>.1)shadow(xRig,cy+1.82*S,.46*u,.25+.12*drop);
    drawPlayer(p,xRig,sole-.62*u,u);
    ctx.restore();return;
  }
  const t=-1.02;
  // Only the doorway and the foreground in front of the sill may show the rig.
  const reach=truck?.51:.46, threshold=truck?-.63:0;
  const edge=cy+S*(threshold-.04),lift=Math.max(0,Math.min(1,(k-.12)*2.6)),rise=lift*lift*(3-2*lift);
  const top=cy+t*S-1.4*u*rise,hw=reach*S+.6*u*rise;
  ctx.save(); ctx.beginPath();ctx.rect(cx-hw,top,2*hw,edge-top+1);ctx.rect(cx-3*u,edge,6*u,4*u);ctx.clip();
  const sole=truck?cy+S*(-.65+2.47*k):cy+S*(.02+2*k);
  const step=Math.sin(Math.PI*k*2)**2*.12*u;
  ctx.globalAlpha=.32+.6*rise;shadow(x,sole,.42*u);ctx.globalAlpha=1;
  if(!truck&&!p.enter.tread&&k>=.43){p.enter.tread=1;cue('stepHard')}
  if(!truck&&p.enter.tread===1&&k>=.93){p.enter.tread=2;footfall(p,.08,{winter:0,interval:.3},1)}
  drawPlayer(p,x,sole-.62*u-step,u);ctx.restore();
}
// The aperture follows the right jamb of the sliding cab door in truck_body.
function cabinLight(S) {
  const k=app.sim.truckDoor(), [x,y]=scr(TRUCK.x+4.155,TRUCK.y-.75);
  ctx.save();
  if(k>0){
    ctx.translate(x,y);ctx.scale(S,S);
    const w=1.08*k;
    ctx.globalAlpha=.92*k*Math.min(1,k*12);
    const glow=ctx.createRadialGradient(-w*.5,-.52,0,-w*.5,-.52,1.65);
    glow.addColorStop(0,'#ffb448aa'); glow.addColorStop(.4,'#ef903c44'); glow.addColorStop(1,'#ef7a2000');
    ctx.fillStyle=glow;ctx.fillRect(-2.4,-2.3,4,4);
    const light=ctx.createLinearGradient(0,-1.12,0,0);
    for(const [v,c] of [[0,'#ffc069'],[.06,'#fff3bd'],[.27,'#ffce7b'],[.65,'#eb9046'],[1,'#ffe896']])light.addColorStop(v,c);
    ctx.fillStyle=light;ctx.beginPath();ctx.roundRect(-w,-1.12,w,1.12,.085*k);ctx.fill();

    ctx.save(); ctx.beginPath();ctx.rect(-w,-1.1,w,1.1);ctx.clip();
    ctx.globalAlpha*=.46;
    ctx.drawImage(SPR.truck_body.f[0],-4.155,-2.25,5,3);
    ctx.fillStyle='#58291d';ctx.beginPath();ctx.ellipse(-.21,-.67,.23,.043,-.87,0,Math.PI*2);ctx.fill();
    ctx.fillRect(-.23,-.55,.039,.52);ctx.fillStyle='#3c261dcd';ctx.beginPath();ctx.roundRect(-1.08,-.45,.53,.43,.09);ctx.fill();ctx.restore();
    const spill=ctx.createLinearGradient(0,0,0,2);
    spill.addColorStop(0,'#ffcb7399');spill.addColorStop(1,'#e4953200');ctx.fillStyle=spill;
    ctx.beginPath();ctx.moveTo(-w,0);ctx.lineTo(0,0);ctx.lineTo(.7*k,2);ctx.lineTo(-2*w,2);ctx.fill();
  }
  ctx.restore();
}
function drawTruck(S) {
  const s=app.sim,e=s.player.enter,ride=e?.k==='truck',X=s.truckX(),[gx,gb]=scr(0,TRUCK.y+.3);
  // The covered lane is open to the east. Back wall, floor, truck, eaves and the near support.
  const roof=gx+S*2.35, top=gb-S*3.7;
  ctx.fillStyle='#111923'; ctx.fillRect(gx,top,2.36*S,3.68*S);
  for(let i=0;i<3;i++)pic(SPR.t_face.f[0],gx+i*.79*S,top,.80*S,.68*S);
  ctx.fillStyle='#484b47'; for(let j of [.65,3.06])ctx.fillRect(gx,top+j*S,S*2.42,.065*S);
  const u=S/256;

  const [x, y] = scr(X, TRUCK.y), w = TRUCK.w * S, h = TRUCK.h * S, go = ride && e.t < 2.6 ? 1 : 0, idle = ride && e.t < ARRIVAL.off + 0.12 ? 1 : 0, bob = (go * Math.sin(now() * 31) * 0.012 + idle * Math.sin(now() * 47) * 0.006) * S, rock = ride && e.t > 2.35 && e.t < 3.2 ? Math.sin((e.t - 2.35) * 9) * Math.exp((2.35 - e.t) * 4) * 0.02 : 0;
  ctx.save(); if (X < TRUCK.gate) { ctx.beginPath(); ctx.rect(gx, 0, cv.clientWidth + 400, cv.clientHeight); ctx.clip(); }

  shadow(x+.49*w,y-S*.06,w*.52,.47);shadow(x+.53*w,y-S*.11,w*.43,.46);
  spr('truck_track', 0, x + go * Math.sin(now() * 40) * S * 0.008, y - h, w);
  ctx.translate(x + w * 0.45, y); ctx.rotate(rock); ctx.translate(-x - w * 0.45, -y); spr('truck_body', 0, x, y - h + bob, w); spr('truck_door', 0, x - 285 / 1280 * w * s.truckDoor(), y - h + bob, w); ctx.restore();
  if(s.truckDoor()>0)cabinLight(S);
  const wall=SPR.t_face.f[0], panel=SPR.t_well.f[0];
  ctx.save();
  const shade=ctx.createLinearGradient(roof-.85*S,0,roof+.12*S,0);
  shade.addColorStop(0,'#02070dec');shade.addColorStop(1,'#04080a00');ctx.fillStyle=shade;ctx.fillRect(gx,top,2.5*S,3.76*S);
  pic(panel,gx,top-.35*S,2.26*S,1.3*S);
  pic(wall,gx,top+.84*S,2.36*S,.46*S);
  pic(wall,gx,gb-.28*S,2.36*S,.54*S);
  ctx.translate(roof,gb);ctx.rotate(-Math.PI/2);pic(wall,0,-.5*S,1.0*S,.53*S);
  ctx.fillStyle='#e5a350';for(let i=0;i<4;i++){ctx.fillRect(.16*S+i*.19*S,-.13*S,S*.091,S*.08)}
  ctx.restore();
  ctx.save(); ctx.translate(gx,top);ctx.scale(S,S);
  const plate=(x,y,w,h,c)=>{ctx.fillStyle=c;ctx.fillRect(x,y,w,h)};
  plate(0,-.48,2.56,.86,'#394854');
  for(let i=0;i<13;i++){plate(.19*i,-.47,.11,.81,'#687681');plate(.19*i,-.45,.026,.78,'#acb8bb')}
  plate(2.04,.51,.07,2.67,'#141b1f');
  plate(2.12,.51,.07,2.67,'#90989b');
  plate(2.16,.56,.075,.31,'#ffd181');
  plate(0,.32,2.57,.17,'#202932');plate(0,.32,2.57,.04,'#abb4b6');
  for(let y of [.46,3.08]){plate(2.11,y,.39,.60,'#1d262b');plate(2.15,y,.26,.57,'#67747a');for(let j=0;j<3;j++)plate(2.18,y+.17*j,.2,.08,'#df9b43')}
  ctx.restore();
  if (go && X > -2.4 && Math.random() < 0.5) puff(Math.max(2.2, X + Math.random() * 4.6), TRUCK.y - 0.05, { vx: -1.2, vy: -0.4, r: 0.12, g: 0.5, life: 0.7, a: 0.5, c: '#dfe8ef' });
}
// The glass of the headlights stays bright in the dark.
function headlight(S) {
  const X=app.sim.truckX(),[x,y]=scr(X,TRUCK.y),w=TRUCK.w*S,r=.7*S;
  if(X+4.86<2.25)return;
  ctx.save();ctx.beginPath();ctx.rect(scr(2.25,0)[0],0,cv.clientWidth+300,cv.clientHeight);ctx.clip();const k=app.sim.headUp();ctx.globalAlpha=k;
  on(LY.stand,()=>{ctx.save();ctx.globalAlpha=k;spr('truck_lamp',0,x,y-TRUCK.h*S,w);ctx.restore()});spr('truck_lamp',0,x,y-TRUCK.h*S,w);
  for(const [a,b] of [[1207,156],[1243,507]]){
    const lx=x+a*S/256,ly=y-(768-b)*S/256,G=ctx.createRadialGradient(lx,ly,0,lx,ly,r);
    G.addColorStop(0,'#ffebbdcc');G.addColorStop(.27,'#ffd58848');G.addColorStop(1,'#ffca8200');
    ctx.globalCompositeOperation='lighter';ctx.fillStyle=G;ctx.fillRect(lx-r,ly-r,r*2,r*2);
  }
  ctx.restore();
}
// Repair station: windows light up with the power, the hatch opens for a rig coming out.
function drawStation(x, y, w, how) {
  const s = app.sim, h = w * 766 / 768, Y = y + w - h, k = s.stationDoor(); spr('hq', 0, x, Y, w, how); if (s.lamps > 0) { ctx.globalAlpha = s.lamps; spr('hq_glow', 0, x, Y, w); ctx.globalAlpha = 1; emit(() => { ctx.globalAlpha = s.lamps * (0.55 + 0.1 * Math.sin(now() * 2.1)); spr('hq_glow', 0, x, Y, w); ctx.globalAlpha = 1; }); }
  ctx.save();ctx.translate(x+w/2,y+w);ctx.scale(w/3,w/3);
  const panel=(x,y,w,h,c)=>{ctx.fillStyle=c;ctx.fillRect(x,y,w,h)};
  const contact=ctx.createLinearGradient(0,-.06,0,.26);
  contact.addColorStop(0,'#070e17b3');contact.addColorStop(1,'#090f1400');panel(-.64,-.06,1.28,.32,contact);
  panel(-.63,-1.13,1.26,1.17,'#21282c');
  panel(-.52,-1.04,1.04,1.02,'#0c1219');
  panel(-.42,-.95,.84,.95,'#352d28');
  for(let i of [-1,1]){
    panel(i*.56-.043,-1.09,.086,1.1,'#869399');
    panel(i*.46-.018,-.89,.036,.86,k?'#ffd38b':'#594d3d');
    for(let j=0;j<4;j++)panel(i*.56-.044,-.53+j*.13,.088,.065,'#da963e');
  }
  panel(-.44,-.94,.88,.94*(1-k),'#535d61');
  for(let j=0;j<7*(1-k);j++)panel(-.44,-.94+j*.13,.88,.036,'#29353a');
  panel(-.66,-1.16,1.32,.10,'#b5bdba');panel(-.38,-1.045,.76,.047,'#ffcc89');
  const inset=ctx.createLinearGradient(-.53,0,.53,0);
  for(const [d,c] of [[0,'#02070bc9'],[.21,'#15192312'],[.79,'#141a2112'],[1,'#030608c9']])inset.addColorStop(d,c);
  panel(-.53,-.985,1.06,.99,inset);
  panel(-.58,-.03,1.16,.06,k?'#ffc779':'#77848a');
  ctx.restore();
}
// Shadow of a building on the ground. Plans have a fainter one, so that nothing jumps when they are finished.
function footing(x, y, w, S, a = 0.32) { low(() => { ctx.fillStyle = `rgba(14,20,26,${a * 1.2})`; ctx.beginPath(); ctx.roundRect(x - S * 0.04, y + S * 0.18, w + S * 0.12, w - S * 0.1, S * 0.16); ctx.fill(); }); }
const running = (s, b) => (b.type === 'generator' ? b.fuel > 0 : b.type === 'smelter' || b.type === 'assembler' ? !!b.cur && b.st === 'ok' : b.type === 'miner' ? b.want : b.type === 'repair' || b.type === 'arc' ? s.power.sat >= 0.3 : b.st === 'ok');
function drawBuilding(b, S) {
  const s = app.sim, D = BUILD[b.type], [x, y] = scr(b.x, b.y), w = D.size * S, act = s.active(b);
  if (b.type === 'hq') low(() => { ctx.fillStyle = 'rgba(10,15,20,.5)'; ctx.beginPath(); ctx.ellipse(x + w / 2, y + w * 0.62, w * 0.53, w * 0.46, 0, 0, 7); ctx.fill(); }); else if (b.type === 'relay') low(() => { ctx.fillStyle = 'rgba(12,18,24,.42)'; ctx.beginPath(); ctx.ellipse(x + w / 2, y + w * 0.86, w * 0.6, w * 0.24, 0, 0, 7); ctx.fill(); }); else footing(x, y, w, S);
  if (b.type === 'hq') drawStation(x, y, w, b.hitT > s.t - 0.07 ? white : null);
  const heat = b.type === 'smelter' && act ? fire(b) : 0;
  if (b.type === 'gun') b.live = s.watching(b); // lamp of the turret: ammunition, not power
  if (b.type !== 'hq') building(b.type, act && running(s, b) ? 1 : 0, x, y, w, b, b.hitT > s.t - 0.07 ? white : act && !(b.type === 'arc' && !running(s, b)) ? null : cold);
  if (heat > 0.02 && !(b.hitT > s.t - 0.07)) { ctx.globalAlpha = heat; const h = w * SPR.smelter.h / SPR.smelter.w; const flame = () => { ctx.globalAlpha = heat * (0.86 + 0.14 * Math.sin(now() * 13 + b.id)); spr('smelter_glow', 0, x, y + w - h + S * 0.04, w); ctx.globalAlpha = 1; }; flame(); emit(flame); }
  if (S > 11) {
    if (b.type === 'gun' && b.ar > 0) { ctx.fillStyle = C.red; ctx.fillRect(x + 2, y + w - 5, 5, 3); }
    if (b.type === 'router' && b.item) itemIcon(b.item, x + w / 2, y + w / 2, w * 0.5);
    if (b.oc) { ctx.strokeStyle = '#58aeb0'; ctx.lineWidth = 3; ctx.strokeRect(x + 1.5, y + 1.5, w - 3, w - 3); }
  }
}
// Problem badge: what a machine is missing, shown right on top of it.
function drawAlert(b, S) {
  const s = app.sim, jam = b.st === 'noin' && b.jam && b.jam.n > 1; let ic = null, bad = false;
  if (b.items) { if (!b.items.length || b.items[0].p < 1 || s.at(b.x + DX[b.dir], b.y + DY[b.dir])) return; ic = 'ic_alert'; bad = true; }
  else if (b.type === 'gun') { if (b.nr + b.ar > 0) return; ic = 'item_ammo'; bad = true; }
  else if (jam) { ic = 'item_' + b.jam.block; bad = true; }
  else if (b.st === 'noin') { if (b.type === 'smelter') return; ic = b.miss ? 'item_' + b.miss : 'ic_alert'; bad = b.type === 'generator'; }
  else if (b.st === 'nopower') { ic = 'ic_power'; bad = true; }
  else if (b.st === 'nohq' || b.st === 'norecipe') { ic = 'ic_alert'; bad = true; }
  else if (b.st === 'full') ic = 'ic_alert';
  if (!ic || !s.active(b)) return;
  const [x, y] = scr(b.x + BUILD[b.type].size, b.y), r = Math.max(9, S * 0.3), cy = y + Math.sin(performance.now() / 220) * 1.5; ctx.fillStyle = 'rgba(12,15,21,.92)'; ctx.strokeStyle = bad ? '#ff5b4a' : '#ffc83d'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x - r * 0.4, cy + r * 0.3, r, 0, 7); ctx.fill(); ctx.stroke(); spr(ic, 0, x - r * 0.4 - r * 0.68, cy + r * 0.3 - r * 0.68, r * 1.36);
  if (jam) { const q = r * 0.71; ctx.beginPath(); ctx.moveTo(x - r * 0.4 - q, cy + r * 0.3 - q); ctx.lineTo(x - r * 0.4 + q, cy + r * 0.3 + q); ctx.lineWidth = 2.5; ctx.stroke(); } // struck out: in the way, not missing
}
function drawGuide(S, W, H) {
  const g = app.g, s = app.sim, k = 0.5 + 0.5 * Math.sin(performance.now() / 260); if (g.dead || s.player.enter) return;
  const drag = app.drag && !app.drag.row && !app.drag.del;
  if (!drag) for (const q of g.ghosts) { const [x, y] = scr(q.x, q.y), w = BUILD[q.type].size * S; ctx.globalAlpha = 0.45 + 0.25 * k; building(q.type, 0, x, y, w, { dir: q.dir, ...q.opt }); ctx.globalAlpha = 1; ctx.strokeStyle = `rgba(255,216,92,${0.5 + 0.5 * k})`; ctx.lineWidth = 2; ctx.setLineDash([5, 4]); ctx.strokeRect(x + 1, y + 1, w - 2, w - 2); ctx.setLineDash([]); }
  if (!g.at) return;
  const [ax, ay, aw, ah] = g.at, [x, y] = scr(ax, ay), w = aw * S, h = ah * S, cx = x + w / 2, cy = y + h / 2, m = 70, off = cx < m || cx > W - m || cy < 90 || cy > H - 190;
  if (off) { // target outside the view: arrow at the edge
    const p = s.player, a = Math.atan2(cy - H / 2, cx - W / 2), hw = W / 2 - 360, hh = H / 2 - 210, t = Math.min(Math.abs(hw / (Math.cos(a) || 1e-6)), Math.abs(hh / (Math.sin(a) || 1e-6))), X = W / 2 + Math.cos(a) * Math.max(120, t), Y = H / 2 - 20 + Math.sin(a) * Math.max(110, t);
    arrow(X + Math.cos(a) * k * 6, Y + Math.sin(a) * k * 6, a, 16, '#ffd15c'); const str = `${g.label || '目标'} · ${Math.round(Math.hypot(ax + aw / 2 - p.x, ay + ah / 2 - p.y))} 格`; ctx.font = `600 13px ${FONT}`; tag(str, X - Math.cos(a) * (ctx.measureText(str).width / 2 + 34), Y - Math.sin(a) * 34); return;
  }
  if (g.drop) { const [dx, dy] = scr(g.drop[0] + 0.5, g.drop[1] + 0.5); tag('拖到这里松开', dx, dy + S * 0.9, '#04202b', '#6fd3ff'); }
  if (drag) return;
  const o = 4 + k * 4, L = Math.min(w, h) * 0.3; ctx.strokeStyle = '#ffd15c'; ctx.lineWidth = 3; ctx.beginPath();
  for (const [px, py, dx, dy] of [[x - o, y - o, 1, 1], [x + w + o, y - o, -1, 1], [x - o, y + h + o, 1, -1], [x + w + o, y + h + o, -1, -1]]) { ctx.moveTo(px + dx * L, py); ctx.lineTo(px, py); ctx.lineTo(px, py + dy * L); } ctx.stroke();
  arrow(cx, y - 20 - k * 7, Math.PI / 2, 12, '#ffd15c'); if (g.label) tag(g.label, cx, y - 48 - k * 7);
}
// ---------- construction ----------
const PLAN = '#8fd8ff', WAIT = '#ffbc65';
// The construction range is shown while something is being placed or taken down; lights() dims what lies outside.
const rangeShown = () => { const s = app.sim, t = app.tool; return !!t && t !== 'spawn' && Number.isFinite(s.buildRange()) && s.crewReady(); };
function drawRange(S) {
  if (!rangeShown()) return; const s = app.sim, [x, y] = scr(s.player.x, s.player.y);
  ctx.strokeStyle = PLAN; ctx.globalAlpha = 0.75; ctx.lineWidth = 2; ctx.setLineDash([12, 7]); ctx.lineDashOffset = -now() * 8; ctx.beginPath(); ctx.arc(x, y, s.buildRange() * S, 0, 7); ctx.stroke(); ctx.setLineDash([]); ctx.lineDashOffset = 0; ctx.globalAlpha = 1;
}
// Plans are see-through and outlined; under construction the building fills up from the ground.
function drawPlanBody(p, S) {
  const s = app.sim, [x, y] = scr(p.x, p.y), w = BUILD[p.type].size * S, k = p.paid ? 1 - p.left / Math.max(0.01, s.buildTime(p.type)) : 0; if (!(k > 0 && w > S)) return;
  footing(x, y, w, S, 0.32 * k); foot(p.x + 0.1, p.y + 0.15, BUILD[p.type].size - 0.2, BUILD[p.type].size - 0.25, 1.1 * k); ctx.save(); ctx.beginPath(); ctx.rect(x - S, y + w - (w + S * 0.8) * k, w + 2 * S, (w + S * 0.8) * k + 2); ctx.clip(); building(p.type, 0, x, y, w, { dir: p.dir, ...p.opt }); ctx.restore();
}
function drawPlan(p, S) {
  const s = app.sim, [x, y] = scr(p.x, p.y), w = BUILD[p.type].size * S, busy = p.by >= 0, k = p.paid ? 1 - p.left / Math.max(0.01, s.buildTime(p.type)) : 0, view = { dir: p.dir, ...p.opt };
  ctx.globalAlpha = k > 0 && w > S ? 0.12 : 0.38; building(p.type, 0, x, y, w, view); ctx.globalAlpha = 1;
  const c = p.why ? WAIT : PLAN; ctx.fillStyle = busy ? 'rgba(143,216,255,.10)' : p.why ? 'rgba(255,188,101,.14)' : 'rgba(143,216,255,.16)'; ctx.fillRect(x, y, w, w); ctx.strokeStyle = c; ctx.lineWidth = 1.5; if (!busy) ctx.setLineDash([5, 4]); ctx.strokeRect(x + 1.5, y + 1.5, w - 3, w - 3); ctx.setLineDash([]);
  if (k > 0 && w > S) { ctx.fillStyle = C.ink; ctx.fillRect(x + 3, y + w - 9, w - 6, 7); ctx.fillStyle = busy ? PLAN : C.dim || '#adbfca'; ctx.fillRect(x + 5, y + w - 7, (w - 10) * Math.min(1, k), 3); }
  if (app.sel === p.id) { ctx.strokeStyle = '#ffd84a'; ctx.lineWidth = 2; ctx.strokeRect(x, y, w, w); }
}
// What the current tool would place, worked out once per frame.
function toolSteps() {
  const t = app.tool; if (!t || t === 'spawn' || t === 'del' || !app.mouse.over) return null;
  if (t === 'paste') return pasteAt(); if (t === 'belt' || t === 'fastbelt') return beltPreview().steps;
  if (t==='unloader' && !app.aimed) app.dir = app.sim.outlet(...toolCell(t));
  if (isTurret(t) && !app.aimed) { const [mx, my] = toolCell(t); app.dir = app.sim.facing(mx, my); } // faces the frozen side until R is used
  const L = rowPlan(), e = L[L.length - 1], q = !app.drag && app.sim.planAt(e.x, e.y); return q && q.type === t && q.x === e.x && q.y === e.y ? null : L; // null: the pointer still rests on what was just planned
}
// The preview belongs to the scene: it stands on its own shadow and takes the light of the place.
function drawPreview(S) {
  const t = app.tool, L = app.steps = toolSteps(); if (!L) return;
  const masks = new Map();
  if (t === 'belt' || t === 'fastbelt') for (const q of L) {
    if (q.type !== t) continue;
    const key = (q.y + DY[q.dir])*MAP_W + q.x + DX[q.dir];
    masks.set(key, (masks.get(key) || 0) | (1 << q.dir));
  }
  for (const q of [...L].sort((a, b) => a.y - b.y)) { const [x, y] = scr(q.x, q.y), w = BUILD[q.type].size * S; if (!BUILD[q.type].logi) footing(x, y, w, S, 0.24); ctx.globalAlpha = 0.85; building(q.type, 0, x, y, w, { ...q.opt, feedMask: masks.size ? (masks.get(q.y*MAP_W+q.x) || 0) | feeds(app.sim,q) : undefined, dir: q.dir ?? (q.type==='unloader'&&!app.aimed ? app.sim.outlet(q.x,q.y) : app.dir) }); } ctx.globalAlpha = 1;
}
function drawPick(S) {
  const s = app.sim, b = app.box; for (const id of app.pick) { const o = s.thing(id); if (!o) { app.pick.delete(id); continue; } const [x, y] = scr(o.x, o.y), w = BUILD[o.type].size * S; ctx.fillStyle = 'rgba(255,216,74,.16)'; ctx.fillRect(x, y, w, w); ctx.strokeStyle = '#ffd84a'; ctx.lineWidth = 2; ctx.strokeRect(x + 1, y + 1, w - 2, w - 2); }
  if (b && b.moved) { const [x, y] = scr(b.x, b.y), w = app.mouse.x - x, h = app.mouse.y - y; ctx.fillStyle = 'rgba(255,216,74,.10)'; ctx.fillRect(x, y, w, h); ctx.strokeStyle = '#ffd84a'; ctx.lineWidth = 1.5; ctx.setLineDash([7, 5]); ctx.strokeRect(x, y, w, h); ctx.setLineDash([]); }
}
// Pictures of 256 x 224 with the middle of the body at (128, 68) and the tip of the torch at (141, 164). They face right.
function drawCrew(S, vis) {
  const s = app.sim, t = now();
  s.crew.forEach((c, i) => {
    if (((s.player.dead || s.player.enter) && !c.leg) || !vis(c.x, c.y)) return; const p = weldAt(c), z = Math.max(S, 18) * 1.35;
    // Only move the idle sprite. Construction time and pathing still use the simulation's launch position.
    const idle=!c.leg&&!c.job&&!c.fix, [px,py]=scr(s.player.x,s.player.y);
    const [gx,gy]=idle?[px+(i%2?1:-1)*(1.52+Math.floor(i/2)*1.12)*z,py-.96*z]:scr(c.x,c.y);
    const x = gx, y = gy - z * 0.55 + Math.sin(t * 5 + i * 2) * z * 0.04; const w = z * 0.98, vx = c.x - (c.px === undefined ? c.x : c.px); shadow(gx, gy + z * 0.25, z * 0.2);
    // The body leans into its flight and turns towards the work.
    c._left = p ? p[0] < c.x : Math.abs(vx) > 0.004 ? vx < 0 : c._left; const left = c._left, tilt = Math.max(-0.2, Math.min(0.2, Math.abs(vx) * 1.6)); c.px = c.x;
    if (p) { const h = p[2], [tx, ty] = scr(p[0] + Math.sin(t * 9 + i) * h * 0.6, p[1] + Math.cos(t * 7 + i) * h * 0.5); if (Math.random() < 0.35) sparks(p[0] + Math.sin(t * 9 + i) * h * 0.6, p[1] + Math.cos(t * 7 + i) * h * 0.5 + 0.3, 1, { v: 3.4, up: 4, life: 0.4, z: 0.3, c: '#bfe2ff' }); on(LY.glow, () => { ctx.lineCap = 'round'; for (const [lw, q] of [[4, 'rgba(143,216,255,.35)'], [1.5, '#eafaff']]) { ctx.strokeStyle = q; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(x + (left ? -1 : 1) * w * 0.19, y + w * 0.36); ctx.lineTo(tx, ty); ctx.stroke(); } ctx.lineCap = 'butt'; ctx.fillStyle = '#fff6d8'; ctx.beginPath(); ctx.arc(tx, ty, z * (0.07 + 0.05 * Math.abs(Math.sin(t * 40 + i))), 0, 7); ctx.fill(); }); }
    ctx.save(); ctx.translate(x, y); if (left) ctx.scale(-1, 1); ctx.rotate(tilt); spr(c.cargo ? 'crew_cargo' : p ? 'crew_weld' : 'crew_idle', 0, -w / 2, -w * 0.266, w); ctx.restore();
    if (c.cargo) itemIcon(Object.keys(c.cargo)[0], x, y + w * 0.37, w * 0.34);
  });
}
// The escort lamp hovers a little higher than the drones and carries a bright lens.
function drawLamp(S, vis) {
  const s = app.sim, h = s.escort(), t = now(); if (!h || !vis(h.x, h.y)) return; const p = s.player, z = Math.max(S, 18), w = z * 1.3, [gx, gy] = scr(h.x, h.y), y = gy - z * 0.75 + Math.sin(t * 3.1) * z * 0.05, at = p.saved ? p : s.t - h.fired < 1 ? { x: h.x + Math.cos(h.ang), y: h.y } : h.order || { x: h.x + Math.cos(p.ang), y: h.y }, left = at.x < h.x;
  if (h.order && Math.hypot(h.order.x - h.x, h.order.y - h.y) > 1) { const [x, y] = scr(h.order.x, h.order.y); ctx.strokeStyle = C.amber; ctx.lineWidth = 1.5; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.arc(x, y, z * 0.35, 0, 7); ctx.stroke(); ctx.setLineDash([]); }
  shadow(gx, gy + z * 0.2, z * 0.24);
  if (p.saved && Math.hypot(p.x - h.x, p.y - h.y) < 1.3) on(LY.glow, () => { const [tx, ty] = scr(p.x + Math.sin(t * 11) * 0.3, p.y + 0.1); for (const [w, q] of [[4, 'rgba(255,196,96,.35)'], [1.5, '#fff2cf']]) { ctx.strokeStyle = q; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(gx, y + z * 0.2); ctx.lineTo(tx, ty); ctx.stroke(); } });
  const lit = !(h.jam>s.t)&&(!!s.helperFan() || s.t - h.fired < 0.4); ctx.save(); ctx.translate(gx, y); if (left) ctx.scale(-1, 1); spr('escort_lamp', 0, -w / 2, -w * 0.41, w); if (lit) {ctx.globalCompositeOperation='lighter';spr('escort_lamp_glow', 0, -w / 2, -w * 0.41, w);} ctx.restore(); if (lit) emit(() => { ctx.save(); ctx.translate(gx, y); if (left) ctx.scale(-1, 1); spr('escort_lamp_glow', 0, -w / 2, -w * 0.41, w); ctx.restore(); });
}
// The sight of the rig: four ticks that open with every shot, a mark for a hit, the magazine as a ring.
const aiming = () => { const s = app.sim, p = s.player; return app.mouse.over && !app.tool && !app.modal && !app.paused && !p.dead && !p.enter && !riding() && (!s.clean(p.x, p.y) || now() - firedAt < 2.5 || !!s.bubble()); };
function drawSight() {
  const show = aiming(); if (app.aim !== show) { app.aim = show; document.body.classList.toggle('aim', show); } if (!show) return;
  const s = app.sim, p = s.player, { x, y } = app.mouse, hot = Math.exp(-Math.max(0, s.t - p.shotT) * 9), r = 7 + 9 * hot + Math.min(5, Math.hypot(p.vx, p.vy) * 0.7), m = s.magSize(), low = p.mag <= m * 0.25, mark = 1 - (now() - (app.markAt || -9)) / 0.16;
  ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale); ctx.lineCap = 'round';
  for (const [w, c] of [[4.4, 'rgba(4,8,13,.55)'], [1.9, low ? '#ff9468' : '#fff6e2']]) { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2, u = Math.cos(a), v = Math.sin(a); ctx.moveTo(u * r, v * r); ctx.lineTo(u * (r + 6), v * (r + 6)); } ctx.stroke(); }
  ctx.fillStyle = '#fff6e2'; ctx.beginPath(); ctx.arc(0, 0, 1.4, 0, 7); ctx.fill();
  if (p.reload > 0) dial(0, 0, 21, 1 - p.reload / ARMS.reload, C.amber, 2.6); else { ctx.lineWidth = 2; ctx.lineCap = 'butt'; for (const [k, c] of [[1, 'rgba(255,246,226,.16)'], [p.mag / m, low ? '#ff9468' : 'rgba(255,214,150,.75)']]) if (k > 0) { ctx.strokeStyle = c; ctx.beginPath(); ctx.arc(0, 0, 21, Math.PI * 0.75, Math.PI * (0.75 - 0.5 * k), true); ctx.stroke(); } }
  if (mark > 0) { ctx.globalAlpha = mark; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.beginPath(); for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + i * Math.PI / 2, u = Math.cos(a), v = Math.sin(a), q = 6 + 5 * (1 - mark); ctx.moveTo(u * q, v * q); ctx.lineTo(u * (q + 7), v * (q + 7)); } ctx.stroke(); }
  ctx.restore();
}
function drawTool(S) {
  const s = app.sim, t = app.tool; if (!app.mouse.over) return;
  const circle = (x, y, r, c) => { const [a, b] = scr(x, y); ctx.strokeStyle = c; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(a, b, r * S, 0, 7); ctx.stroke(); };
  const sel = s.buildings.get(app.sel); if (sel) { const [x, y] = scr(sel.x, sel.y), w = BUILD[sel.type].size * S; ctx.strokeStyle = '#ffd84a'; ctx.lineWidth = 2; ctx.strokeRect(x, y, w, w); if (isTurret(sel.type)) drawFan(s.fanOf(sel), S, 'rgba(255,216,74,.7)', 'rgba(255,216,74,.07)'); else if (BUILD[sel.type].range) circle(...s.mid(sel), BUILD[sel.type].range, 'rgba(255,216,74,.6)'); }
  { const q = !sel && s.plans.find(o => o.id === app.sel && isTurret(o.type)); if (q) drawFan(s.fanAt(q.type, q.x, q.y, q.dir || 0), S, 'rgba(255,216,74,.7)', 'rgba(255,216,74,.07)'); }
  if (!t || t === 'spawn') return;
  if (t === 'del') { const [wx, wy] = mouseW(), b = s.look(Math.floor(wx), Math.floor(wy)), [x, y] = scr(b ? b.x : Math.floor(wx), b ? b.y : Math.floor(wy)), w = (b ? BUILD[b.type].size : 1) * S; ctx.fillStyle = 'rgba(255,80,60,.4)'; ctx.fillRect(x, y, w, w); if (b && !s.planOf(b.id) && !BUILD[b.type].hidden && !s.inRange(b)) text(COPY.crew.tearFar, x + w / 2, y - 10, 12, '#ff9d8a'); return; }
  const ok = canWork();
  // Green starts now, blue is out of range, amber still lacks materials, red cannot be planned.
  const TINT = { bad: ['rgba(255,80,60,.42)', '#ff7b6b'], short: ['rgba(255,188,101,.3)', WAIT], far: ['rgba(143,216,255,.26)', PLAN], go: ['rgba(110,255,160,.16)', '#8dffb0'] }, kind = q => (!ok || q.why ? 'bad' : q.short ? 'short' : q.far ? 'far' : 'go');
  const box = (x, y, w, k) => { ctx.fillStyle = TINT[k][0]; ctx.fillRect(x, y, w, w); ctx.strokeStyle = TINT[k][1]; ctx.lineWidth = 2; ctx.strokeRect(x + 1, y + 1, w - 2, w - 2); };
  const note = L => { const far = L.filter(q => !q.why && q.far).length, short = L.filter(q => q.short).length, K = COPY.crew; return (short ? ' · ' + fill(K.short, { n: short }) : '') + (far ? ' · ' + fill(K.far, { n: far }) : ''); }, tone = L => (L.some(q => q.why) ? '#ff9d8a' : L.some(q => q.short) ? '#ffcf8a' : L.some(q => q.far) ? '#d3efff' : '#fff');
  if (t === 'belt' || t === 'fastbelt') {
    const pv = { steps: app.steps };
    if (app.drag?.anchors?.length) {
      const last = app.drag.anchors.at(-1);
      ctx.save();
      ctx.fillStyle = '#64edd02c';
      for (const q of pv.steps || []) {
        ctx.fillRect(...scr(q.x,q.y),S,S);
        if (q.x === last[0] && q.y === last[1]) break;
      }
      const size = Math.max(6, Math.min(14, S*.32));
      for (const [x,y] of app.drag.anchors) {
        ctx.save(); ctx.translate(...scr(x+.5,y+.5)); ctx.rotate(Math.PI/4);
        ctx.lineWidth = 2; ctx.strokeStyle = '#102f38'; ctx.fillStyle = '#84ffe0';
        ctx.fillRect(-size/2,-size/2,size,size); ctx.strokeRect(-size/2,-size/2,size,size);
        ctx.restore();
      }
      ctx.restore();
    }
    if (!pv.steps) { const [x, y] = scr(...toolCell(t)); ctx.fillStyle = 'rgba(255,80,60,.5)'; ctx.fillRect(x, y, S, S); text('无路可走', x + S / 2, y - 10, 12, '#ff9d8a'); return; }
    for (const q of pv.steps) { const [x, y] = scr(q.x, q.y), k = kind(q); if (k !== 'go') { ctx.fillStyle = TINT[k][0]; ctx.fillRect(x, y, S, S); } else if (q.type !== t) { ctx.strokeStyle = '#ffd15c'; ctx.lineWidth = 2; ctx.strokeRect(x + 1, y + 1, S - 2, S - 2); } }
    if (!app.drag) { const [x, y] = scr(...toolCell(t)); box(x, y, S, pv.steps[0] ? kind(pv.steps[0]) : ok ? 'go' : 'bad'); }
    if (app.drag && pv.steps.length > 1) { const [x, y] = scr(...toolCell(t)); text(pv.steps.length + ` 格 · ${ITEMS.iron.n} ` + pv.steps.length + note(pv.steps), x + S / 2, y - 12, 12, tone(pv.steps)); }
    return;
  }
  const steps = app.steps; if (!steps) return;
  if (t === 'paste') {
    for (const q of steps) if (!q.same) { const [a, b] = scr(q.x, q.y); box(a, b, BUILD[q.type].size * S, kind(q)); }
    const c = app.clips[app.clip], go = steps.filter(q => !q.why && !q.same), sum = {}; for (const q of go) for (const k in BUILD[q.type].cost) sum[k] = (sum[k] || 0) + BUILD[q.type].cost[k];
    if (!go.length && !steps.some(q => q.why)) return; // resting on what was just pasted
    const [a, b] = scr(steps[0].x - c.items[0].x + c.w / 2, steps[0].y - c.items[0].y); text(ok ? fill(COPY.row.count, { n: go.length }) + ' · ' + Object.keys(sum).slice(0, 4).map(k => `${ITEMS[k].n} ${sum[k]}`).join(' ') + note(steps) : COPY.hints.buildBlocked, a, b - 14, 12, ok ? tone(steps) : '#ff9d8a'); return;
  }
  const { x: cx, y: cy } = steps[steps.length - 1];
  const why = ok ? steps[steps.length - 1].why : COPY.hints.buildBlocked, [x, y] = scr(cx, cy), w = BUILD[t].size * S, good = ok ? steps.filter(q => !q.why) : [], gone = new Set(good.flatMap(q => BUILD[t].logi ? [] : s.covers(t, q.x, q.y)));
  for (const q of steps) { const [a, b] = scr(q.x, q.y); box(a, b, w, kind(q)); }
  for (const o of gone) { const [a, b] = scr(o.x, o.y); ctx.strokeStyle = '#ffb454'; ctx.lineWidth = 2; ctx.setLineDash([4, 3]); ctx.strokeRect(a + 3, b + 3, S - 6, S - 6); ctx.setLineDash([]); }
  if (gone.size) text(fill(COPY.row.covers, { n: gone.size }), x + w / 2, y + w + 14, 12, '#ffcf8a');
  if (steps.length > 1 && ok) { const D = BUILD[t].cost; text(fill(COPY.row.count, { n: good.length }) + ' · ' + Object.keys(D).map(k => `${ITEMS[k].n} ${D[k] * good.length}`).join(' ') + note(steps), x + w / 2, y - 12 - (BUILD[t].size > 1 ? S * 0.45 : 0), 12, tone(steps)); return; }
  let tip = why; if (t === 'miner' && !why) { const o = s.oreUnder(cx, cy); tip = ['', '铁矿', '铜矿', '煤'][o.type] + ' ' + (o.n * 0.125 * s.tune.minerRate).toFixed(2) + '/秒'; }
  const one = steps[0], state = why ? '' : one.short ? COPY.crew.noMaterial : one.far ? COPY.crew.tooFar : ''; if (state) tip = tip ? tip + ' · ' + state : state;
  if (tip) text(tip, x + w / 2, y - 10, 12, why ? '#ff9d8a' : one.short ? '#ffcf8a' : one.far ? '#d3efff' : '#bfffd0'); if (isTurret(t)) { drawFan(s.fanAt(t, cx, cy, app.dir), S, 'rgba(255,244,214,.75)', 'rgba(255,226,150,.1)'); if (!tip) text(COPY.turret.placeHint, x + w / 2, y + w + 14, 12, '#fff8e6'); } else if (BUILD[t].range) circle(cx + 0.5, cy + 0.5, BUILD[t].range, 'rgba(255,255,255,.5)');
}
function drawOverlays(S, x0, y0, x1, y1) {
  const s = app.sim, o = app.over;
  if (o.field && s._f && s._f[o.field] && S > 7) { const d = s._f[o.field].d; ctx.strokeStyle = 'rgba(120,255,160,.6)'; ctx.lineWidth = 1; for (let y = Math.max(1, Math.floor(y0)); y < Math.min(MAP_H - 1, y1); y++) for (let x = Math.max(1, Math.floor(x0)); x < Math.min(MAP_W - 1, x1); x++) { const k = y * MAP_W + x; if (d[k] >= 1e9) continue; let b = d[k], bd = -1; for (let i = 0; i < 4; i++) { const v = d[k + DX[i] + DY[i] * MAP_W]; if (v < b) { b = v; bd = i; } } if (bd < 0) continue; const [a, c] = scr(x + 0.5, y + 0.5); ctx.beginPath(); ctx.moveTo(a - DX[bd] * S * 0.25, c - DY[bd] * S * 0.25); ctx.lineTo(a + DX[bd] * S * 0.3, c + DY[bd] * S * 0.3); ctx.stroke(); ctx.fillStyle = '#8fa'; ctx.fillRect(a + DX[bd] * S * 0.3 - 1.5, c + DY[bd] * S * 0.3 - 1.5, 3, 3); } }
  if (o.range) for (const b of s.buildings.values()) if (BUILD[b.type].range) { const [x, y] = scr(...s.mid(b)); ctx.strokeStyle = b.type === 'repair' ? 'rgba(110,230,150,.4)' : 'rgba(255,216,74,.35)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x, y, BUILD[b.type].range * S, 0, 7); ctx.stroke(); }
  if (o.zone) for (let z = 0; z < 4; z++) { const [rx, ry, rw, rh] = s.Z[z].rect[0], [x, y] = scr(rx, ry); ctx.strokeStyle = s.zones[z].claimed ? '#6fe39a' : '#c65bff'; ctx.lineWidth = 2; ctx.strokeRect(x, y, rw * S, rh * S); }
  if (o.id && S > 16) for (const b of s.buildings.values()) if (b.x > x0 - 2 && b.x < x1 && b.y > y0 - 2 && b.y < y1) { const [x, y] = scr(...s.mid(b)); text('#' + b.id + ' ' + b.st, x, y, 9, '#fff'); }
  if (o.hit) {
    ctx.save();
    ctx.lineWidth = 2;
    ctx.strokeStyle='#f9c986';
    for (const b of s.buildings.values()) if (b.type==='wall') {
      ctx.strokeRect(...scr(b.x,b.y),S,S);
    }
    const colors = { goal:'#ff89be', building:'#ff89be', damage:'#ff5757', hunt:'#ffb185', turret:'#74fbd7' };
    targetLinks(s, (a,b,kind) => {
      ctx.setLineDash(kind === 'goal' ? [6,5] : []);
      ctx.strokeStyle = colors[kind];
      ctx.beginPath(); ctx.moveTo(...scr(...a)); ctx.lineTo(...scr(...b)); ctx.stroke();
    });
    ctx.restore();
  }
}
function drawAttacks(s,W,H,S) {
  const pulse = soften.flash || calm.matches ? 1 : .8+.2*Math.cos(now()*6);
  for (const b of s.buildings.values()) {
    if (!(s.t-b.hitT<4) || !['hq','relay'].includes(b.type)) continue;
    const [x,y]=scr(...s.mid(b)), size=BUILD[b.type].size*S+10;
    const dx=x-W/2,dy=y-H/2,a=Math.atan2(dy,dx);
    const k=Math.min(1,(W/2-38)/(Math.abs(dx)||1),(H/2-38)/(Math.abs(dy)||1));
    ctx.save();ctx.globalAlpha=pulse;ctx.strokeStyle='#ff5146';ctx.lineWidth=4;
    ctx.strokeRect(x-size/2,y-size/2,size,size);
    ctx.translate(W/2+dx*k,H/2+dy*k);ctx.rotate(a);
    if (k===1) ctx.translate(-size*.65,0);
    ctx.beginPath();ctx.moveTo(13,0);ctx.lineTo(-10,-12);ctx.lineTo(-5,0);ctx.lineTo(-10,12);ctx.closePath();
    ctx.fillStyle='#ff493d';ctx.fill();ctx.strokeStyle='#fff2cc';ctx.lineWidth=2;ctx.stroke();ctx.restore();
  }
}
function drawMini() {
  const s = app.sim, k = 2, flash1 = Math.floor(performance.now() / 350) % 2; mctx.setTransform(1, 0, 0, 1, 0, 0); mctx.imageSmoothingEnabled = true; mctx.drawImage(ground.overview(false), 0, 0, MAP_W * k, MAP_H * k); mctx.save(); mctx.beginPath(); for (let z = 1; z < 4; z++) if (!s.zones[z].claimed) mctx.rect(s.Z[z].rect[0][0] * k, s.Z[z].rect[0][1] * k, s.Z[z].rect[0][2] * k, s.Z[z].rect[0][3] * k); mctx.clip(); mctx.drawImage(ground.overview(true), 0, 0, MAP_W * k, MAP_H * k); mctx.restore(); if (dark) { mctx.globalAlpha = 0.93; mctx.drawImage(dark.veil.c, 0, 0, MAP_W * k, MAP_H * k); mctx.globalAlpha = 1; }
  for (let z = 1; z < 4; z++) { const [x, y, w, h] = s.Z[z].rect[0]; mctx.strokeStyle = s.zones[z].claimed ? '#f7b63f' : '#24485a'; mctx.lineWidth = 1; mctx.strokeRect(s.Z[z].pad[0] * k - 1, s.Z[z].pad[1] * k - 1, 6, 6); }
  for (const b of s.buildings.values()) { const z = BUILD[b.type].size * k; mctx.fillStyle = b.items ? '#4a5258' : isTurret(b.type) ? '#ffd15c' : '#24485a'; mctx.fillRect(b.x * k, b.y * k, z, z); }
  for (const e of s.enemies) {
    if (e.hp<=0 || !s.zones[s.zoneOf(e.x,e.y)].claimed || !s.sighted(e)) continue;
    mctx.save(); mctx.translate(e.x*k,e.y*k); mctx.beginPath();
    if (e.k==='runner') mctx.arc(0,0,2.3,0,7);
    else if (e.k==='boss') {
      for (let i=0;i<10;i++) { const a=i*Math.PI/5-Math.PI/2,r=i%2?3:6; mctx.lineTo(r*Math.cos(a),r*Math.sin(a)); }
      mctx.closePath();
    } else { if (e.k==='spitter') mctx.rotate(Math.PI/4); const r=e.k==='brute'?4:2.8; mctx.rect(-r,-r,r*2,r*2); }
    mctx.strokeStyle='#411115'; mctx.lineWidth=2; mctx.stroke(); mctx.fillStyle='#ff3d32'; mctx.fill(); mctx.restore();
  }
  for (const b of s.buildings.values()) if (s.t-b.hitT<4 && ['hq','relay'].includes(b.type)) {
    const [x,y]=s.mid(b);mctx.strokeStyle=flash1?'#ff3d32':'#ffefc0';mctx.lineWidth=2;
    mctx.beginPath();mctx.arc(x*k,y*k,8,0,7);mctx.stroke();
  }
  for (const z of [1,2]) {
    const n=s.zones[z].nest;
    if (s.won || n.delay>0 || !['thawed','active'].includes(n.state)) continue;
    const [x,y]=s.Z[z].nests[0]; mctx.strokeStyle=n.left>30?'#ffc75c':flash1?'#ff563c':'#ffe6b4';
    mctx.lineWidth=2; mctx.strokeRect(x*k-5,y*k-5,10,10);
  }
  mctx.fillStyle = '#8fd8ff'; for (const p of s.plans) mctx.fillRect(p.x * k, p.y * k, BUILD[p.type].size * k, BUILD[p.type].size * k);
  mctx.fillStyle = '#8fd8ff'; for (const c of s.crew) if (c.leg) mctx.fillRect(c.x * k - 1.5, c.y * k - 1.5, 3, 3);
  for (const d of s.drops) if (d.bag) { mctx.fillStyle = '#ff5fa2'; mctx.fillRect(d.x * k - 2, d.y * k - 2, 4, 4); }
  if (app.g && app.g.at) { const [x, y, w, h] = app.g.at; mctx.strokeStyle = '#ffd15c'; mctx.lineWidth = 2; mctx.beginPath(); mctx.arc((x + w / 2) * k, (y + h / 2) * k, flash1 ? 7 : 5, 0, 7); mctx.stroke(); }
  mctx.fillStyle = '#fff'; mctx.beginPath(); mctx.arc(s.player.x * k, s.player.y * k, 3, 0, 7); mctx.fill();
}

// ---------- HUD ----------
const cache = new Map();
export function setHTML(el, h) { if (cache.get(el) !== h) { cache.set(el, h); el.innerHTML = h; } }
const chip = (k, n) => `${icon('item_' + k)}${ITEMS[k].n}${n === undefined ? '' : ' <b class="num">' + n + '</b>'}`;
const uiHot = k => app.g && app.g.ui === k && !app.modal;
const mmss = s => String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(Math.max(0, Math.floor(s % 60))).padStart(2, '0');
const RES = ['iron', 'copper', 'coal', 'ammo', 'circuit', 'filter', 'core', 'data', 'alloy', 'catalyst', 'scrap', 'relay_kit', 'ap', 'purifier', 'iron_ore', 'copper_ore'];
const ALWAYS = ['iron', 'copper', 'ammo', 'filter', 'core', 'data'];
const FOCUS = ['iron', 'copper', 'coal', 'ammo', 'ammo', 'core', 'circuit', 'relay_kit', 'relay_kit', 'core', 'alloy', 'relay_kit', 'purifier', 'purifier']; // the item each objective is about
const CATS = ['物流', '生产', '防御'];
function hud() {
  if (riding() && app.rode === 0 && app.sim.player.enter.t > 0.3) { app.rode = 1; sign(COPY.opening.slip.day, COPY.opening.slip.title); $('place').classList.add('brief'); } // gone again before the cab opens
  const s = app.sim, p = s.player, clean = s.clean(p.x, p.y), z = zoneAt(Math.floor(p.x), Math.floor(p.y)), Z = s.zones[z], H = COPY.hud;
  app.g = guide(s, { tool: app.tool }) || yardGuide(s);
  if (s.obj !== app.lastObj) { if (s.guided) { const n = newlyOpen(app.lastObj, s.obj); if (n.length) { n.forEach(k => app.fresh.add(k)); app.cat = BUILD[n[0]].cat; flash(fill(COPY.tutorial.unlocked, { list: n.map(k => BUILD[k].n).join('、') }), 'good'); } } app.lastObj = s.obj; }
  const body = document.body.classList, away = !clean && (!p.dead || p.saved); body.toggle('frozen', away); for (const i of [1, 2, 3]) body.toggle('air' + i, away && p.airStage === i);
  // stock: the current goal first, as much as fits in one line
  const items = RES.filter(k => showItem(s, k) && ((s.stock[k] || 0) >= 1 || s.stats.auto[k] || (!s.guided && ALWAYS.includes(k)))), f = FOCUS[s.obj]; if (items.includes(f)) items.unshift(...items.splice(items.indexOf(f), 1));
  const cols = Math.max(2, Math.floor(($('top').clientWidth - 70) / 92)), more = items.length > cols, list = app.moreRes ? items : items.slice(0, cols); $('res').className = 'box' + (app.moreRes ? ' all' : items.length < 4 ? ' few' : '');
  setHTML($('res'), list.map(k => { const q = Math.round(s.rate(k)); return `<div title="${ITEMS[k].n}"><span class="nm">${icon('item_' + k, 'l')}${ITEMS[k].n}</span><b class="num">${fmt(s.stock[k] || 0)}</b><small class="num ${q > 0 ? 'good' : q < 0 ? 'warn' : 'dim'}">${q > 0 ? '+' : ''}${q}/分</small></div>`; }).join('') + (more ? `<button data-act="res">${app.moreRes ? '收起' : H.more}</button>` : ''));
  // zone sign with one objective, plus the steps while the tutorial runs
  const O = OBJECTIVES[s.obj], g = app.g, badge = Z.claimed ? (z ? (Z.stab >= 100 ? COPY.zoneStates.stabilized.label : '稳固中 ' + Math.floor(Z.stab) + '%') : s.power.supply > 0 ? '已供电' : '未供电') : Z.deploy ? COPY.zoneStates.claiming.label : COPY.zoneStates.frozen.label;
  let h = `<h1>${s.Z[z].n}<span>${badge}</span></h1>`;
  if (!O) h += '<b class="good">全部目标完成</b>';
  else {
    const [a, b] = O.p(s), v = Math.min(Math.floor(a), b), st = stageOf(s);
    h += `${st >= 0 ? `<div class="row"><span class="stage">${fill(COPY.tutorial.progress, { i: st + 1, n: COPY.stages.length })}　${COPY.stages[st].title}</span><button data-act="skip" class="mini">${COPY.tutorial.skip}</button></div>` : ''}<div class="row"><b class="big">${O.t}</b><span class="num cnt">${O.auto ? `<small class="dim">${COPY.goal.auto}</small> ` : ''}${v} / ${b}</span></div>${g ? '' : `<div class="dim">${O.d}</div>`}${s.obj === 10 && !s.tech.metallurgy ? `<div class="warn">${fill(COPY.goal.research, { tech: TECH.metallurgy.n })}</div>` : ''}`
      + (g ? `<ol class="steps">${g.steps.map((t, i) => `<li class="${i < g.cur ? 'done' : i === g.cur ? 'cur' : ''}">${t}</li>`).join('')}</ol>` : '');
  }
  setHTML($('obj'), h);
  const nk = s.guided && s.obj < 2 ? [] : s.bottlenecks(); $('neck').hidden = !nk.length; setHTML($('neck'), '<div class="dim">工厂卡在哪里</div>' + nk.map(n => `<div class="row ${['', 'warn', 'warn', 'bad'][n[2]]}"><span>${n[0]}</span><span class="num">${n[1]}</span></div>`).join(''));
  const zy = s.zones[1], cur = zy.claimed ? 2 : zy.deploy ? 1 : 0; $('strip').hidden = !s.Y;
  if (s.Y) setHTML($('strip'), `<b class="brand">FIRST SHIFT</b><div class="seg">${STATES.map((q, i) => `<button data-act="yard" data-v="${i}" class="${i === cur ? 'on' : ''}" title="${q.short}${DEV ? `（Shift+${i + 1}）` : ''}">${q.label}${i === 2 && cur === 2 && zy.stab < 100 ? ` ${Math.floor(zy.stab)}%` : ''}</button>`).join('')}</div><button data-act="yard" data-v="0" data-w="reset"${DEV ? ' title="Shift+0"' : ''}>重置</button>${app.read0417 ? `<button data-act="order" title="${COPY.workOrder0417.summary}">${COPY.workOrder0417.id}</button>` : ''}`);
  // right column
  $('b-tech').hidden = !showPanel(s, 'tech'); setHTML($('b-mute'), sound.muted ? H.soundOff : H.soundOn); $('map').hidden = !showPanel(s, 'map'); if (!$('map').hidden) drawMini();
  h = s.won ? '<b class="good">中央热井已点火</b>' : '';
  h += s.zones.map((q, i) => q.deploy ? `<div class="warn">${icon('ic_flag')}${s.Z[i].n} · ${q.deploy.t<5 ? '准备 '+Math.ceil(5-q.deploy.t) : '再守 '+Math.ceil(q.deploy.dur-q.deploy.t)} 秒</div>` : i && q.claimed && q.stab < 100 && i !== z ? `<div class="dim factory">${icon('ic_flag')}${s.Z[i].n}：稳固中 ${Math.floor(q.stab)}%</div>` : '').join('');
  if (!s.won) for (const z of [1,2]) {
    const n=s.zones[z].nest;
    if (!n.delay && ['active','thawed'].includes(n.state)) h += '<div class="warn">'+s.Z[z].n+' · 摧毁拆除机库 '+(n.left>0?Math.ceil(n.left)+' 秒':'出怪中')+'</div>';
  }
  const rest = away && !/<div class="(row|warn|)"/.test(h.replace(/<div class="factory">.*?<\/div><\/div>/g, '')); if (showPanel(s, 'power')) h = powerPanel(s) + h; $('eco').hidden = !h || rest; setHTML($('eco'), h);
  // rig and backpack
  const hp = p.hp / s.maxHp(), cells = Math.ceil(hp * 10); $('rig').className = 'box' + (hp < 0.35 ? ' low' : '');
  setHTML($('rig'), `<div class="row"><b>${H.hp}</b><div class="cells">${Array.from({ length: 10 }, (_, i) => `<i class="${i < cells ? 'f' : ''}"></i>`).join('')}</div><span class="num">${Math.ceil(p.hp)}/${s.maxHp()}</span></div>${escortRow(s)}`);
  const B = COPY.bag, bag = Object.keys(p.bag), bw = s.bagW(), cap = s.bagCap(), count = bag.reduce((n, k) => n + p.bag[k], 0), nearHq = s.nearHq();
  if (count > (app.bagN || 0)) app.gotT = now(); app.bagN = count; const got = now() - (app.gotT || -9) < 1.4;
  $('bag').classList.toggle('hl', !!uiHot('bag'));
  const slot = (k, x) => `<div class="has ${got && x === bag.length - 1 ? 'got' : ''}" title="${ITEMS[k].n}">${icon('item_' + k)}<b class="num">${p.bag[k]}</b></div>`, fits = bag.length <= 5;
  setHTML($('bag'), `<div class="row"><span><b>${B.title}</b> <kbd>Tab</kbd></span><span class="${bw >= cap ? 'bad' : 'dim'}">${B.weight} <b class="num">${bw} / ${cap}</b></span></div><div class="slots">${(fits ? bag : bag.slice(0, 4)).map(slot).join('')}${fits ? '<div>—</div>'.repeat(5 - bag.length) : `<div class="has num">+${bag.length - 4}</div>`}</div>`
    + (nearHq ? ['relay_kit', 'purifier'].map(k => s.stock[k] >= 1 && !p.bag[k] ? `<div class="chips"><button data-act="take" data-v="${k}">携带 ${chip(k)}（重 ${ITEMS[k].w}）</button></div>` : '').join('') : ''));
  $('pop').hidden = !app.pop;
  if (app.pop) {
    const stock = nearHq ? RES.filter(k => s.stock[k] >= 1 && showItem(s, k)) : [];
    setHTML($('pop'), `<div class="row"><h3>${B.title}</h3><button data-act="bag" class="mini">关闭 Tab</button></div>${bag.length ? bag.map(k => `<div class="it">${icon('item_' + k, 'l')}<span>${ITEMS[k].n} <b class="num">×${p.bag[k]}</b> <small class="dim">重 ${ITEMS[k].w * p.bag[k]}</small></span><span>${nearHq ? `<button data-act="store" data-v="${k}">${B.store}</button>` : ''}${ITEMS[k].kit || nearHq ? '' : `<button data-act="haul" data-v="${k}" title="${COPY.crew.sendFull}：${fill(COPY.crew.sendTip, { n: s.tune.haulLoad })}">${COPY.crew.send}</button>`}<button data-act="drop" data-v="${k}">${B.drop}</button></span></div>`).join('') : `<p class="dim">${B.empty}</p>`}
      <p class="dim">${p.bag.ammo?COPY.items.ammo.note+'<br>':''}${B.hand}<br>${B.auto}<br><kbd>G</kbd> ${fill(COPY.crew.sendTip, { n: s.tune.haulLoad })}</p>${stock.length ? `<div class="lab dim">${B.take}</div><div class="chips">${stock.map(k => `<button data-act="take" data-v="${k}" data-w="${ITEMS[k].kit ? 1 : 5}" title="${ITEMS[k].kit ? '' : '一次 5 个'}">${chip(k, fmt(s.stock[k]))}</button>`).join('')}</div>` : ''}`);
  }
  // filter and rifle
  const A = s.airInfo(), sec = clean ? s.airTotal() + p.fill : A.sec, spare = p.filter + (p.bag.filter || 0), stg = away ? p.airStage : 0;
  $('air').style.setProperty('--c', ['var(--acc)', 'var(--acc)', 'var(--warn)', 'var(--bad)'][stg]);
  setHTML($('air'), `<div class="row"><span><b>${COPY.filter.title}</b> <span class="pips ${now() - (app.swapAt || -9) < 0.8 ? 'pop' : ''}" title="${COPY.filter.spare} ${spare}">${[0, 1, 2].map(i => `<i class="${i < p.filter ? 'f' : ''}"></i>`).join('')}${p.bag.filter ? `<b class="num">+${p.bag.filter}</b>` : ''}</span></span><span class="num big">${mmss(sec)}</span></div><div class="bar"><i style="width:${(100 * Math.min(1, clean ? p.air / s.maxAir() : A.pct)).toFixed(1)}%"></i></div>${stg > 1 ? `<div class="row back ${sec < A.back + 2 ? 'bad' : sec < A.back * 1.6 + 5 ? 'warn' : 'dim'}"><span>${fill(COPY.filter.back, { b: Math.round(A.back) })}</span><span>${fill(COPY.filter.left, { n: Math.floor(sec) })}</span></div>` : ''}`
    + `<div class="row gun"><span>${icon(s.up.rifle?'rifle':'pistol', 'l')}<b>${s.up.rifle ? H.rifle : H.pistol}</b></span><span>${p.reload > 0 ? `<b class="warn">${H.reload}</b>` : `<span class="num ${p.mag ? '' : 'bad'}">${p.mag} / ${s.magSize()}</span>`} <span class="dim">${H.reserve} <b class="num ${s.reserve() ? '' : 'bad'}">${s.reserve()}</b></span> <kbd>R</kbd></span></div>${p.reload > 0 ? `<div class="bar"><i style="width:${100 * (1 - p.reload / ARMS.reload)}%"></i></div>` : `<div class="mag ${s.magSize() > 14 ? 'many' : ''}">${Array.from({ length: s.magSize() }, (_, i) => `<i class="${i < p.mag ? 'f' : ''}"></i>`).join('')}</div>`}${!p.ammo && !p.mag && !p.bag.ammo ? `<div class="bad">${H.empty} · ${H.noAmmo}</div>` : ''}`);
  const low = away && p.airStage > 1; $('evac').hidden = !low;
  if (low) { const a = Math.atan2(A.y - p.y, A.x - p.x) * 57.3, last = p.airStage === 3; $('evac').className = last ? '' : 'soft'; setHTML($('evac'), `<svg viewBox="0 0 34 34" style="transform:rotate(${a.toFixed(0)}deg)"><path d="M33 17 17 3v8H2v12h15v8z" fill="${last ? '#ff8060' : '#ffbc65'}"/></svg><span>${A.sec <= 0.5 ? COPY.filter.empty : COPY.filter['warn' + p.airStage]}<br><small>${fill(COPY.filter.home, { n: Math.round(A.dist) })}</small></span><span class="num">${mmss(A.sec)}</span>`); }
  // build bar: numbers are fixed per building, groups appear once there is more than one line's worth
  const shown = Object.keys(BUILD).filter(k => showBuild(s, k)), tabs = shown.length > 6, inCat = tabs ? shown.filter(k => BUILD[k].cat === app.cat) : shown, hk = k => { const n = HOT.indexOf(k); return n < 0 ? '' : String((n + 1) % 10); };
  $('tabs').hidden = !tabs; if (tabs) setHTML($('tabs'), CATS.map(c => `<button data-act="cat" data-v="${c}" class="${c === app.cat ? 'on' : ''} ${app.g && BUILD[app.g.ui] && BUILD[app.g.ui].cat === c && c !== app.cat ? 'hl' : ''}">${c}${shown.some(k => BUILD[k].cat === c && app.fresh.has(k)) ? ' <span class="warn">●</span>' : ''}</button>`).join(''));
  const bb = (k, name, key, cls) => `<button data-act="tool" data-v="${k}" data-hover="${k}" class="bb ${app.tool === k ? 'on' : ''} ${uiHot(k) && app.tool !== k ? 'hl' : ''} ${cls}">${key ? `<kbd>${key}</kbd>` : ''}${icon(k === 'del' ? 'ic_del' : k)}<span>${name}</span></button>`;
  $('bar').hidden = s.guided && stageOf(s) === 0;
  setHTML($('build'), inCat.map(k => bb(k, BUILD[k].n, hk(k), `${s.afford(BUILD[k].cost, true) ? '' : 'poor'} ${app.fresh.has(k) ? 'new' : ''}`)).join('') + bb('del', H.remove, 'X', ''));
  // construction crew, shown while it matters
  const busy = s.crew.filter(c => c.job || c.fix || c.leg).length, KC = COPY.crew; $('crew').hidden = $('bar').hidden || (!away && !busy && !s.plans.length && !app.tool && !app.pick.size);
  // One cell per drone, so that sending one away is seen as one less at work.
  if (!$('crew').hidden) setHTML($('crew'), `<b>${KC.name}</b>${s.crew.map(c => { const [k, sec] = s.droneState(c); return `<span class="dc ${k}">${KC[k]}${sec ? ` <b class="num">${Math.ceil(sec)}</b>` : ''}</span>`; }).join('')}${away ? `<span class="${s.cargo() ? '' : 'dim'}"><kbd>G</kbd> ${KC.haul}</span>` : s.plans.length ? `<span class="num">${fill(KC.count, { n: s.plans.length })}</span>${s.plans.some(q => q.why === 'cost') ? `<span class="warn">${KC.noMaterial}</span>` : ''}<button data-act="unplanAll" class="mini">${KC.clearPlans}</button>` : app.tool ? `<span class="dim">${KC.rangeHint}</span>` : ''}`);
  $('tip').classList.toggle('up', !$('crew').hidden);
  // cost card for the hovered or active building: what is paid from where
  const dk = BUILD[app.hoverB] ? app.hoverB : app.tool && BUILD[app.tool] ? app.tool : null, D = BUILD[dk], K = COPY.cost; $('tip').hidden = !D || away || !!app.drag;
  if (D) setHTML($('tip'), `<div class="row"><b>${D.n}</b><span class="dim">${D.time >= 0.5 ? fill(COPY.crew.time, { n: +s.buildTime(dk).toFixed(1) }) : ''}${D.power ? `　用电 <span class="num">${D.power}</span>` : ''}</span></div><div class="dim">${D.desc}</div><table><thead><tr><td>${K.need}</td><td>${K.bag}</td><td>${K.stock}</td><td>${K.pay}</td></tr></thead>${s.split(D.cost).map(([k, n, b, q, x]) => `<tr><td>${chip(k)} <b class="num">${n}</b></td><td class="num">${b}</td><td class="num">${fmt(q)}</td><td class="num ${b + q < n ? 'bad' : 'pay'}">${x}+${n - x}</td></tr>`).join('')}</table>${s.afford(D.cost, true) ? '' : `<div class="bad">${K.short}</div>`}${D.power && showPanel(s, 'power') ? (n => `<div class="${n > s.power.supply ? 'warn' : 'dim'}">${fill(COPY.power.after, { n: Math.round(n), m: s.power.supply })}</div>`)(s.powerUse().full + D.power) : ''}`);
  // inspector
  const b = s.buildings.get(app.sel), pl = !b && app.sel && s.planOf(app.sel); $('insp').hidden = !b && !pl; if (b) setHTML($('insp'), inspect(b)); else if (pl) setHTML($('insp'), inspectPlan(pl)); else app.sel = 0;
  // context hint
  const ut = !p.dead && !app.tool ? s.useTarget() : null, t = app.tool;
  const hint = app.drag?.anchors ? 'C 固定拐点 · 右键撤销或退出 · Esc 取消 · 松开左键铺设' : D && !away && !app.drag && !t ? '' : t ? (t === 'del' ? '左键拆除，按住可连续拆 · 右键退出' : t === 'spawn' ? '左键生成 · 右键退出' : t === 'paste' ? COPY.crew.pasteHint + (app.clips.length > 1 ? ` · Ctrl+V 换一份（${app.clip + 1}/${app.clips.length}）` : '') : '')
    : app.pick.size ? fill(COPY.crew.picked, { n: app.pick.size }) + ' · Ctrl+C 复制 · X 拆除 · Shift 加选'
    : ut ? (ut.k === 'crate' ? `按住 E 打开${ut.o.safe ? '保险柜（慢，动静大，更值钱）' : '物资箱'}` : ut.ok ? `按住 E 部署${ITEMS[ut.kit].n}，然后守住 ${s.Z[ut.z].dur} 秒` : `这里是${COPY.landmarks.pad}：需要背包里有${ITEMS[ut.kit].n}`)
      : bw >= cap && !clean ? '背包已满，按 Tab 可以丢下物品' : '';
  $('hint').hidden = !hint; setHTML($('hint'), hint);
  const attacked = [];
  for (const b of s.buildings.values()) if (s.t-b.hitT<4 && ['hq','relay'].includes(b.type)) {
    const [x,y] = s.mid(b);
    const dir = Math.round(Math.atan2(y-p.y,x-p.x)*4/Math.PI);
    const title = b.type==='hq' ? '维修站' : s.Z[b.zone].n+'信标';
    attacked.push('<div><b>'+'→↘↓↙←↖↑↗'[(dir+8)%8]+'</b>'+title+'受袭　'+Math.max(1,Math.floor(b.hp/BUILD[b.type].hp*100))+'%</div>');
  }
  $('attack').hidden=!attacked.length;
  setHTML($('attack'),attacked.join(''));
  setHTML($('toast'), app.toasts.filter(t=>!attacked.length || !t.msg.endsWith('正在遭受攻击！')).map(t => `<div class="${t.kind}">${t.msg}</div>`).join(''));
  hover();
  // The name of a place is shown on arrival, and once more in warm light when it has been won back.
  if (!riding() && !app.modal && !opening.shown && !p.dead && s.hudReveal(0.4) >= 1) {
    if (app.placeOf !== s) { app.placeOf = s; app.place = -1; app.placeAt = {}; }
    if (app.place !== z) { app.place = z; if (now() - (app.placeAt[z] ?? -99) > 45) sign(s.Z[z].n, badge); app.placeAt[z] = now(); }
  }
}
function sign(name, note, won) { const el = $('place'); el.innerHTML = `<b>${name}</b><i></i><span>${note}</span>`; el.className = ''; void el.offsetWidth; el.className = 'on' + (won ? ' won' : ''); }
// The escort lamp in the panel of the rig: what it does and how many restarts it has left.
function escortRow(s) {
  const h = s.escort(), K = COPY.helper; if (!h) return ''; const k = s.helperState(), n = s.tune.helperRescue;
  return `<div class="row esc ${k}"><span><kbd>Q</kbd> ${K.name}</span><b>${h.jam>s.t?'失联':h.warn>s.t?'干扰':K.states[k]}</b><span class="pips" title="${K.restarts} ${h.left} / ${n}">${Array.from({ length: n }, (_, i) => `<i class="${i < h.left ? 'f' : ''}"></i>`).join('')}</span></div>`;
}
// Power: what is drawn now, what everything at work would draw, and what the generators give. A click opens the list.
function powerPanel(s) {
  const P = s.power, U = s.powerUse(), T = COPY.power, list = app.pw && !(app.sel && innerHeight < 860), // on a low screen the inspector needs the room
     sup = P.supply, bad = P.sat < 0.99, over = U.full > sup, max = Math.max(1, sup, U.full), gens = [...s.buildings.values()].filter(b => b.type === 'generator' && s.active(b));
  return `<div class="factory pw" data-act="power" title="${T.title}：${T.idle}"><div class="row"><span>${icon('ic_power')}<small class="dim">${list ? '▲' : '▼'}</small></span><span class="dim">${T.now} <b class="num ${bad ? 'bad' : 'good'}">${Math.round(P.demand)}</b></span><span class="dim">${T.full} <b class="num ${over ? 'warn' : ''}">${Math.round(U.full)}</b></span><span class="dim">${T.supply} <b class="num">${sup}</b></span></div>`
    + `<div class="bar"><i style="width:${Math.min(100, P.demand / max * 100).toFixed(0)}%;background:var(--${bad ? 'bad' : 'acc'})"></i></div>${!sup && U.full ? `<div class="bad">${T.none}</div>` : bad ? `<div class="bad">${T.short}</div>` : over ? `<div class="warn">${fill(T.over, { n: Math.round(U.full - sup) })}</div>` : ''}`
    + (list ? `<div class="use">${icon('generator', 'l')}<span>${fill(T.gens, { n: gens.filter(b => b.fuel > 0).length, m: gens.length })}</span><b class="num good">+${sup}</b>${U.list.map(([k, n, a, f]) => `${icon(k, 'l')}<span>${BUILD[k].n} <span class="dim">${fill(T.each, { n })}</span></span><span class="num">${Math.round(a)} <span class="dim">/ ${f}</span></span>`).join('')}</div><div class="dim">${T.idle}</div>` : '') + '</div>';
}
// Ice creeping in from the edges, painted once.
function frostPicture() {
  const c = document.createElement('canvas'); c.width = 1280; c.height = 720; const g = c.getContext('2d'); let q = 7; const R = () => ((q = (q * 16807) % 2147483647) / 2147483647);
  for (const [x, y, w, h, x2, y2] of [[0, 0, 1280, 60, 0, 60], [0, 660, 1280, 60, 0, -60], [0, 0, 60, 720, 60, 0], [1220, 0, 60, 720, -60, 0]]) { const X = x2 < 0 ? x + w : x, Y = y2 < 0 ? y + h : y, l = g.createLinearGradient(X, Y, X + x2, Y + y2); l.addColorStop(0, 'rgba(205,228,240,.5)'); l.addColorStop(1, 'rgba(205,228,240,0)'); g.fillStyle = l; g.fillRect(x, y, w, h); }
  g.lineCap = 'round';
  const twig = (x, y, a, len, w) => { if (len < 5) return; const n = 4; for (let i = 0; i < n; i++) { const X = x + Math.cos(a) * len / n, Y = y + Math.sin(a) * len / n; g.lineWidth = w; g.strokeStyle = `rgba(226,241,248,${0.34 + R() * 0.3})`; g.beginPath(); g.moveTo(x, y); g.lineTo(X, Y); g.stroke(); x = X; y = Y; if (i) for (const k of [-1, 1]) if (R() < 0.8) twig(x, y, a + k * (0.85 + R() * 0.3), len * (0.42 - i * 0.07), w * 0.62); a += (R() - 0.5) * 0.35; } };
  for (let i = 0; i < 132; i++) { const t = R(), e = i % 4, corner = Math.abs(t - 0.5) * 2, len = 22 + corner ** 3 * 105 * (0.5 + R() * 0.5); if (e < 2) twig(t * 1280, e ? 722 : -2, (e ? -1.57 : 1.57) + (R() - 0.5) * 1.1, len, 1.8); else twig(e === 2 ? -2 : 1282, t * 720, (e === 2 ? 0 : 3.14) + (R() - 0.5) * 1.1, len, 1.8); }
  return c.toDataURL();
}
// Card next to the cursor naming whatever is under it.
function hover() {
  const s = app.sim, el = $('card'), off = !app.mouse.over || app.modal || app.mouse.down || app.drag || app.box || (app.tool && app.tool !== 'del') || s.player.dead;
  const [wx, wy] = mouseW(), under = app.sel && s.at(Math.floor(wx), Math.floor(wy)); // the inspector already covers the selected building
  const d = off || (under && under.id === app.sel) ? null : describe(s, wx, wy); if (!d || (d.quiet && !s.clean(s.player.x, s.player.y))) { el.hidden = true; return; }
  setHTML(el, `<div class="row"><b>${icon(d.ic, 'l')}${d.t}</b></div><div class="dim">${d.d}</div>${d.st ? `<div class="${d.st[1]}">${d.st[0]}</div>` : ''}${d.a ? `<div class="act">${d.a}</div>` : ''}`); el.hidden = false; placeCard();
}
function placeCard() { const el = $('card'); if (el.hidden) return; const x = app.mouse.x + 20, y = app.mouse.y + 18, w = el.offsetWidth * uiScale, h = el.offsetHeight * uiScale; el.style.transform = `translate(${(x + w > innerWidth - 8 ? x - w - 36 : x) / uiScale}px,${(y + h > innerHeight - 8 ? y - h - 30 : y) / uiScale}px)`; }
// A plan has the same settings as the finished building, so that nothing has to be waited for.
const recipes = (s, cur) => `<div class="lab">生产什么</div><div class="grid">${Object.keys(RECIPES).filter(k => RECIPES[k].m === 'assembler' && s.hasTech(RECIPES[k].tech)).map(k => { const r = RECIPES[k]; return `<button data-act="recipe" data-v="${k}" class="${cur === k ? 'on' : ''}">${chip(r.out[0])}<br><small class="dim">${Object.keys(r.in).map(i => icon('item_' + i, 's') + r.in[i]).join(' ')}</small></button>`; }).join('')}</div>`;
const filters = (s, type, cur) => `<div class="lab">${type === 'unloader' ? '取出什么' : '哪种物品直行'}</div><div class="grid">${Object.keys(ITEMS).filter(k => showItem(s, k)).map(k => `<button data-act="filter" data-v="${k}" class="${cur === k ? 'on' : ''}">${chip(k)}</button>`).join('')}</div>`;
function inspectPlan(p) {
  const s = app.sim, D = BUILD[p.type], K = COPY.crew, [k, n] = s.planState(p), done = p.paid ? 1 - p.left / Math.max(0.01, s.buildTime(p.type)) : 0;
  return `<div class="row"><h3>${icon(p.type, 'xl')}${D.n}</h3><button data-act="desel" class="mini">关闭</button></div><div class="st ${k === 'building' ? 'good' : k === 'noMaterial' || k === 'blocked' ? 'warn' : 'dim'}">${fill(K[k], { n: k === 'building' ? n.toFixed(1) : n })}</div>`
    + (done > 0 ? `<div class="bar"><i style="width:${(done * 100).toFixed(0)}%"></i></div>` : '') + `<div>${costStr(D.cost, p.paid ? null : s)}</div>`
    + (p.type === 'assembler' ? recipes(s, p.opt.recipe) : p.type === 'unloader' || p.type === 'sorter' ? filters(s, p.type, p.opt.filter) : '') + `<div class="grid"><button data-act="unplan">${icon('ic_del', 's')}${K.cancel}</button></div>`;
}
function inspect(b) {
  const s = app.sim, p = s.player, D = BUILD[b.type], st = statusOf(s, b), M = COPY.machine, L = COPY.belt, near = s.inReach(b), off = near ? '' : 'disabled', bag = Object.keys(p.bag);
  const get = (k, all) => `<button data-act="get" data-v="${k}" ${all ? 'data-w="all"' : ''} ${off}>${all || M.take}</button>`, put = k => `<button data-act="put" data-v="${k}" ${off}>${M.feed}</button>`;
  // One line per material: amount, limit, and what the backpack can add or take.
  const slot = (k, n, cap, need, out) => `<div class="slot ${n >= cap ? 'full' : ''} ${n < need ? 'low' : ''}">${icon('item_' + k, 'l')}<span>${ITEMS[k].n}</span><span class="num">${n} / ${cap}</span><span>${!out && p.bag[k] ? put(k) : ''}${n > 0 ? ' ' + get(k) : ''}</span><div class="bar"><i style="width:${Math.min(100, n / cap * 100).toFixed(0)}%"></i></div></div>`;
  const far = (goods, any) => near || !(goods || any) ? '' : `<div class="dim">${L.far}</div>`;
  let h = `<div class="row"><h3>${icon(b.type, 'xl')}${D.n}${b.oc ? ' <span class="warn">超频</span>' : ''}</h3><button data-act="desel" class="mini">关闭</button></div>`;
  if (st) h += `<div class="st ${st[1]}">${st[0]}</div>`;
  if (b.items) {
    const goods = s.goods(b), kinds = Object.keys(goods).sort();
    h += `<div class="lab">${L.title}</div>` + (kinds.map(k => `<div class="slot">${icon('item_' + k, 'l')}<span>${ITEMS[k].n}</span><span class="num">×${goods[k]}</span><span>${get(k, '').replace(M.take, L.take)}</span></div>`).join('') || `<div class="dim">${L.empty}</div>`)
      + `<div class="lab">${L.put}</div>` + (bag.length ? `<div class="grid">${bag.map(k => `<button data-act="put" data-v="${k}" ${off}>${chip(k, p.bag[k])}</button>`).join('')}</div>` : `<div class="dim">${L.nothing}</div>`) + far(true);
  }
  const R = b.type === 'assembler' && b.recipe ? RECIPES[b.recipe] : null;
  if (R) h += `<div class="lab">${M.slots}</div>${Object.keys(R.in).map(k => slot(k, b.inv[k] || 0, s.invCap(b.recipe, k), R.in[k])).join('')}<div class="lab">${M.output}　<span class="dim">${R.t} 秒一次</span></div>${slot(R.out[0], b.on, ITEMS[R.out[0]].kit ? 1 : 8, 0, true)}${far(true)}`;
  if (b.type === 'smelter') {
    const list = ['iron', 'copper', 'alloy'].filter(k => k === 'alloy' ? showPanel(s, 'tech') : showItem(s, k));
    h += `<div class="lab">${M.recipes}</div>${list.map(k => { const r = RECIPES[k], on = s.hasTech(r.tech); return `<div class="rec ${on ? '' : 'off'}"><span>${Object.keys(r.in).map(i => chip(i)).join(' + ')} → ${chip(k)}</span><span class="num dim">${r.t} 秒</span>${on ? '' : `<span class="warn">${fill(M.research, { tech: TECH[r.tech].n })}</span>`}</div>`; }).join('')}`;
    const rk = ['iron', 'copper', 'alloy'].filter(k => s.hasTech(RECIPES[k].tech) && showItem(s, k)), ins = [...new Set(rk.flatMap(k => Object.keys(RECIPES[k].in)))];
    h += `<div class="lab">${M.slots}</div>${ins.map(k => slot(k, b.inv[k] || 0, 4, 0)).join('')}<div class="lab">${M.output}</div>${rk.map(k => slot(k, b.outs[k] || 0, 8, 0, true)).join('')}${far(true)}`;
  }
  if (b.type === 'generator') h += slot('coal', b.coal, 8, 1) + `<div class="dim">负载 ${Math.round((s._load || 0) * 100)}%</div>${far(true)}`;
  if (b.type === 'miner') h += `<div>${chip(['', 'iron_ore', 'copper_ore', 'coal'][b.ore])} <span class="num">${(b.n * 0.125 * s.tune.minerRate * (b.oc ? 2 : 1)).toFixed(2)}/秒</span></div>`;
  if (b.type === 'salvager') h += `<div>${chip(s.N[b.node].item)} 每 <span class="num">${(s.N[b.node].every / (b.oc ? 2 : 1) / (s.zones[b.zone].stab >= 100 ? 1.5 : 1)).toFixed(1)}</span> 秒一个</div>`;
  if (isTurret(b.type)) h += `<div class="dim">${COPY.turret.selectedNote}</div>`;
  if (b.type === 'gun') h += `<div>${chip('ammo', b.nr)}　${b.ar ? chip('ap', b.ar) : ''}</div><div class="grid">${['ammo', 'ap'].filter(k => p.bag[k]).map(put).join('')}</div>`;
  if (b.type === 'drone') h += `<div>待运 <span class="num">${b.cnt}/24</span></div>`;
  h += `<div class="row dim" style="margin-top:6px"><span>${COPY.hud.hp} <span class="num">${Math.ceil(b.hp)}/${D.hp}</span></span>${s.drawOf(b) ? `<span>用电 <span class="num">${s.drawOf(b)}</span></span>` : ''}</div>`;
  if (b.type==='smelter' || b.type==='assembler') {
    const counts = {};
    for (const q of b.returns || []) if (s.t-q.t<60) counts[q.i]=(counts[q.i]||0)+1;
    h += '<div class="lab">近 60 秒回流到维修站 · '+(Object.entries(counts).map(([k,n])=>chip(k,n)).join(' ')||'0')+'</div><button data-act="returnFlow">混合带自动回流 · '+(b.returnOff?'关':'开')+'</button>';
  }
  if (b.type==='unloader') h += '<div class="warn">'+(b.one?'出货 '+ '→↓←↑'[b.dir]+' · 按 R 旋转':'旧式四向 · 按 R 改为单向')+'</div>';
  if (b.sent && s.t - b.sent.t < 8) h += `<div class="good">${fill(M.sent, { item: ITEMS[b.sent.i].n })}</div>`;
  if (Object.keys(s.made(b)).length) h += `<div class="grid"><button data-act="grab" ${off}>${M.grab} F</button></div>`;
  if (b.type === 'assembler') h += recipes(s, b.recipe);
  if ('filter' in b) h += filters(s, b.type, b.filter);
  if (b.type === 'unloader') h += `<div class="lab">给维修站至少留多少</div><div class="grid">${[0, 50, 100, 300].map(n => `<button data-act="keep" data-v="${n}" class="${s.keepOf(b) === n ? 'on' : ''}">${n}</button>`).join('')}</div>`;
  if (!D.hidden) h += `<div class="grid">${b.items || isTurret(b.type) ? '<button data-act="rotate">旋转 R</button>' : ''}<button data-act="remove">${icon('ic_del', 's')}${COPY.hud.remove}</button>${s.hasTech('overclock') && !b.oc && ['miner', 'smelter', 'assembler', 'salvager'].includes(b.type) ? `<button data-act="oc">超频（${icon('item_catalyst', 's')}3）</button>` : ''}</div>`;
  return h;
}

// ---------- modals ----------
function show(kind, h) { app.modal = kind; $('modal').hidden = false; setHTML($('sheet'), h); $('modal').className = kind; document.body.classList.toggle('intro', kind === 'start'); app.keys.clear(); app.mouse.down = false; $('card').hidden = true; }
const TECH_IC = { metallurgy: 'item_alloy', repair: 'repair', ap: 'item_ap', fastbelt: 'fastbelt', drone: 'drone', overclock: 'item_catalyst', arc: 'arc', purify: 'item_purifier', salvager: 'salvager' }, UP_IC = { bag: 'ic_bag', lung: 'ic_air', rifle: 'rifle', armor: 'ic_hp' };
function openTech() {
  const s = app.sim;
  show('tech', `<div class="row"><h2>科技</h2><button data-act="close">关闭 T</button></div><div class="dim">${ITEMS.data.n}只能靠搜刮，或在${COPY.landmarks.node}上自动拆解。${COPY.cost.stock}＋${COPY.cost.bag}：${['data', 'catalyst'].map(k => chip(k, fmt(s.stock[k] || 0) + (s.player.bag[k] ? ' + ' + s.player.bag[k] : ''))).join('　')}</div>
  <div class="cards">${Object.keys(TECH).map(k => { const w = s.techWhy(k), done = s.tech[k]; return `<div class="card ${done ? 'done' : ''}"><b>${icon(TECH_IC[k], 'xl')}${TECH[k].n}</b><span class="dim">${TECH[k].desc}</span><span>${costStr(TECH[k].cost, done ? null : s)}</span>${done ? '<span class="good">已研究</span>' : `<button data-act="tech" data-v="${k}" class="${w ? 'locked' : ''}">${w || '研究'}</button>`}</div>`; }).join('')}</div>
  <h3>工偶改装</h3><div class="cards">${Object.keys(UPGRADES).filter(k => !UPGRADES[k].meta).map(k => { const U = UPGRADES[k], l = s.up[k], max = l >= U.max; return `<div class="card ${max ? 'done' : ''}"><b>${icon(UP_IC[k], 'xl')}${U.n} <span class="num">${l}/${U.max}</span></b><span class="dim">${U.desc}</span>${max ? '<span class="good">已满级</span>' : `<span>${costStr(U.cost[l], s)}</span><button data-act="up" data-v="${k}" class="${!s.rifleLocked(k) && s.afford(U.cost[l], true) ? '' : 'locked'}">${s.rifleLocked(k) ? COPY.upgrades.rifle.reqZone1 : '升级'}</button>`}</div>`; }).join('')}</div>`);
}
const KEYS = [...COPY.controls.map(c => [c.key, c.action]), ['C','拖带时固定拐点，平时切换手电'], ['右键 / Esc','逐个撤销锚点 / 取消整条线路'], ['V','开关手电'], ['Tab', COPY.bag.title], ['G','施工浮机送货'], ['F', COPY.machine.grab], ['Q / 中键', COPY.helper.name + '：' + COPY.helper.order], ['滚轮 / M', '缩放 / 俯瞰全图'], ['T', '科技与改装'], ['P', '暂停'], ...(DEV ? [['Shift 1–3', '切换封冬、接管、稳固'], ['Shift 0', '重置早班'], ['~ / F2', 'Debug 菜单']] : [])];
const HELP = yard => `<div class="keys">${KEYS.filter(k=>app.sim.tune.sprint||k[0]!=='按住 Shift').filter(k=>yard||!k[0].startsWith("Shift ")).map(k => `<div><kbd>${k[0]}</kbd>${k[1]}</div>`).join('')}</div>`;
const row = (ic, n, d) => `<div class="lg">${icon(ic, 'xl')}<div><b>${n}</b><div class="dim">${d}</div></div></div>`;
// Size of the shift: on the start page for a new game, in the help sheet for the running one.
function squadPick(fresh) {
  const Q = COPY.squad, s = app.sim, n = fresh ? app.squad : s.squadNext;
  return `<div class="squad" id="squad"><div class="row"><b>${Q.heading}</b><span class="dim">${Q.note}</span></div><div class="seg">${Q.options.map((o, i) => `<button data-act="squad" data-v="${i + 1}" data-w="${fresh ? 'new' : ''}" class="${i + 1 === n ? 'on' : ''}">${o.name}</button>`).join('')}</div><div class="dim">${Q.options[n - 1].desc}${fresh ? (hasSave() ? Q.fresh : '') : s.squad !== n ? fill(Q.pending, { n }) : Q.later}</div></div>`;
}
const STEPS = [[0, '关'], [0.35, '低'], [0.7, '中'], [1, '高']];
function settings() {
  const line = (n, note, list, extra = '') => `<div class="set"><span><b>${n}</b>${note ? `<small>${note}</small>` : ''}</span><span class="seg${extra}">${list}</span></div>`, pick = (act, v, n, on) => `<button data-act="${act}" data-v="${v}" class="${on ? 'on' : ''}">${n}</button>`;
  return `<h3>设置</h3><div class="sets">${line("界面大小", "小窗口最低 90% · 不影响镜头", uiOptions.map(v => pick("uiSize", v, v+"%", uiPercent === v)).join(""), " ui-size")}${line('音乐', '', STEPS.map(([v, n]) => pick('music', v, n, Math.abs(sound.music - v) < 0.1)).join(''))}${line('音效', '警报也随它变化', STEPS.map(([v, n]) => pick('effects', v, n, Math.abs(sound.effects - v) < 0.1)).join(''))}${line('画质', quality.mode === 'auto' ? '当前：' + GRADE_NAMES[quality.now] : '', Object.keys(GRADE_NAMES).map(k => pick('quality', k, GRADE_NAMES[k], quality.mode === k)).join(''))}${line('感官', '', [['flash', '减弱闪光'], ['shake', '减弱震屏'], ['bass', '减弱机械低频']].map(([k, n]) => pick('ease', k, n + ' · ' + (soften[k] ? '开' : '关'), soften[k])).join(''))}${line(COPY.aid.soundCueLabel, COPY.aid.soundCueDesc, `<button data-act="aid" class="${app.aid ? 'on' : ''}">${app.aid ? COPY.aid.soundCueOn : COPY.aid.soundCueOff}</button>`)}</div>`;
}
function openHelp() {
  const s0 = app.sim;
  const made = k => { const r = Object.keys(RECIPES).find(q => RECIPES[q].out[0] === k); return r ? `${BUILD[RECIPES[r].m].n}：${Object.keys(RECIPES[r].in).map(i => ITEMS[i].n + '×' + RECIPES[r].in[i]).join(' + ')}` : ITEMS[k].loot ? '在封冬区搜刮，或用拆解机' : '用采矿机开采'; };
  show('help', `<div class="row"><h2>图鉴与帮助</h2><span>${s0.won&&!s0.stats.pendingFilm?'<button data-act="replay">重看片尾</button>':""} <button data-act="log">复制试玩记录</button> <button data-act="close">关闭 H</button></span></div>${settings()}${HELP(s0.Y)}
  <h3>${COPY.help.weaponsHeading}</h3><div class="lgs">${COPY.help.weapons.map((q,i)=>row(['pistol','rifle','item_ammo'][i],q.title,q.text)).join('')}</div>
  ${s0.tune.sprint?`<h3>${COPY.help.movementHeading}</h3><div class="lgs">${COPY.help.movement.map((q,i)=>row(['ic_bag','ic_alert'][i],q.title,q.text)).join('')}</div>`:''}
  <h3>${COPY.sight.heading}</h3><div class="lgs">${COPY.sight.items.map((q, i) => row({ flashlight: 'ic_power', explored: 'ic_flag', hitFeedback: 'ic_hp', enemyEyes: 'runner', listen: 'ic_alert', turretFacing: 'gun' }[q.id], q.title, q.text)).join('')}</div>
  ${s0.Y ? '' : squadPick(false)}
  <h3>${COPY.helper.name}</h3><div class="lgs">${COPY.helper.help.map((q, i) => row(['ic_flag', 'item_ammo', 'ic_hp'][i], q.title, q.text)).join('')}</div>
  <h3>建筑</h3><div class="lgs">${Object.keys(BUILD).map(k => row(k, BUILD[k].n, BUILD[k].desc)).join('')}</div>
  <h3>物品从哪来</h3><div class="lgs">${Object.keys(ITEMS).map(k => row('item_' + k, ITEMS[k].n, made(k))).join('')}</div>
  <h3>拆除机想做什么</h3><div class="lgs">${Object.keys(ENEMY).map(k => row(k, ENEMY[k].n, ENEMY[k].wants)).join('')}</div>
  ${app.sim.Y || !(app.sim.stats.records || []).length ? '' : `<h3>收集到的记录</h3><div class="go">${app.sim.stats.records.map(i => `<button data-act="order" data-v="${i}">${COPY.records[i].id}</button>`).join('')}</div>`}
  <h3>出勤须知</h3><div class="lgs">${Object.values(COPY.help.duty).map((q,i)=>row(['ic_air','ic_bag','ic_alert','runner','lostbag'][i],q.title,q.text)).join('')}</div>
  <h3>${COPY.crew.name}</h3><div class="lgs">${COPY.crew.help.map((q, i) => row(['crew_weld', 'belt', 'crew_cargo', 'repair'][i], q.title, q.text)).join('')}${row('ic_del', '拆除 X', '同样只能在圈内进行')}</div>
  <h3>框选与复制</h3><div class="keys"><div><kbd>右键拖动</kbd>框选建筑和规划</div><div><kbd>Shift</kbd>${COPY.help.selectShift}</div><div><kbd>Ctrl C / V</kbd>复制、粘贴，保留配方和方向</div><div><kbd>R</kbd>粘贴时旋转</div><div><kbd>X</kbd>拆除选中的</div><div><kbd>右键单击</kbd>取消一个规划</div></div>
  <h3>机器头上的标记</h3><div class="lgs">${row('item_iron', '物品图标', '机器缺这种东西')}${row('item_copper', '带斜线的物品', '它堵在入口，后面的原料进不来')}${row('ic_alert', '感叹号', '出口堵住、没设置，或传送带断头')}${row('ic_power', '闪电', '电力不足')}${row('ic_hp', '红色虚影', '被毁的建筑，按 B 全部重新规划')}</div>`);
}
const STATES = [COPY.zoneStates.frozen, COPY.zoneStates.claiming, COPY.zoneStates.stabilized];
const St = COPY.start;
// What the save says about the last shift: claimed zones and time. Null without a readable save.
function lastShift() { try { const j = JSON.parse(localStorage.getItem(SAVE_KEY)); return j && { n: j.won ? 3 : j.zones.slice(1).filter(z => z.claimed).length, t: j.t }; } catch { return null; } }
function openStart() {
  const touch = matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches, L = hasSave() && lastShift(), O = COPY.opening;
  show('start', `<div class="poster"><div class="mark">FIRST<br>SHIFT</div><div class="cn">${COPY.intro.title.split(' ')[0]}</div></div>
  <div class="slip note">${L ? `<div class="row"><span class="dim">${O.progress}</span></div><h2>${fill(O.zones, { n: L.n })}</h2><p>${fill(O.time, { t: clock(L.t) })}</p>` : `<div class="row"><span class="dim">${O.slip.title}</span></div><h2>${O.slip.day}</h2><p>${O.slip.lines.join('<br>')}</p>`}<div class="stamp">${O.slip.stamp}</div></div>
  <div class="panel"><p class="lead">${COPY.intro.tagline}</p>${touch ? '<div class="bad">这个游戏需要键盘和鼠标，请用电脑打开。</div>' : ''}
  ${squadPick(true)}
  <div class="modes">${hasSave() ? `<button data-act="continue" class="pri">${St.continue}</button><span class="dim">${St.continueNote}</span>` : ''}
  <button data-act="scenario" data-v="0" class="${hasSave() ? '' : 'pri'}">${St.main}</button><span class="dim">${St.mainNote}${hasSave() ? St.replace : ''}</span>
  <button data-act="begin">${St.quick}</button><span class="dim">${St.quickNote}</span></div>
  <div class="keys">${COPY.controls.slice(0, 6).map(k => `<div><kbd>${k.key}</kbd>${k.action}</div>`).join('')}</div>
  ${DEV ? `<details><summary>跳到后面的阶段</summary><div class="cards">${SCENARIOS.slice(1).map((c, i) => `<div class="card"><b>${c.n}</b><span class="dim">${c.d}</span><button data-act="scenario" data-v="${i + 1}">进入</button></div>`).join('')}</div></details>` : ''}</div>`);
  showOpening(L ? L.n : 0); if (!app.sim.Y) startBackdrop();
}
// From the start page the camera dives into the station first; everywhere else the change is immediate.
function leave(enter) { if (app.modal === 'start' && opening.shown) diveIn(enter); else enter(); }
function startBackdrop() { const m = app.modal; setSim(makeYard(0)); app.yard = 0; app.modal = m; $('modal').hidden = false; }
// Work orders: found in crates. #0417 is also available any time from the strip of the yard.
function openOrder(i = 0) {
  const o = COPY.records[i];
  show('order', `<div class="slip"><div class="row"><span class="dim">冬管局 · 存根</span><b class="no">${o.id}</b></div><h2>${o.title}</h2><table>${o.fields.map(f => `<tr><td>${f.label}</td><td>${f.value}</td></tr>`).join('')}</table><div class="stamp">${o.stamp}</div></div><div class="go"><button data-act="close" class="pri">收好记录</button></div>`);
}
let filmStop = null, lockedFilm = false;
function finishFilm() {
  if (!filmStop) return;
  filmStop(); filmStop = null;
  if (lockedFilm) {
    lockedFilm = false;
    delete app.sim.stats.pendingFilm;
    if (keeps(app.sim)) save();
  }
  $('skipFilm').hidden = true;
  if (dbg?.kind === 'film') { dbg.restore(); return; }
  $('handoff').hidden = false;
  $('handoff').classList.add('arrived');
  $('sheet').scrollTop = 0;
}
function playFilm(automatic = false) {
  if (filmStop) return;
  lockedFilm = automatic;
  cache.delete($('sheet'));
  const s=app.sim, data=s.stats.handover||{sectors:s.claimedCount(),cores:(s.stats.manual.core||0)+(s.stats.auto.core||0),elapsed:s.metrics.first.win??s.played()};
  show('end','<button id="skipFilm" data-act="skipFilm" hidden>退出回看　Esc</button><div id="handoff" hidden>'+docket(data,clock(data.elapsed))+'</div>');
  $('modal').classList.add('cinema');
  $('sheet').scrollTop = 0;
  $('skipFilm').hidden = automatic;
  const video = trailerElement();
  video.id = 'endingTrailer';
  video.setAttribute('aria-label','春班 · 片尾预告片');
  $('sheet').prepend(video);
  filmStop = startTrailer(video, finishFilm);
}
function openEnd() {
  const s = app.sim, m = s.metrics, E = COPY.ending, avg = a => a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : 0;
  const cells = [['用时', clock(s.t)], ['抵御波次', s.wave.n], ['出勤 / 离线', `${m.raids.length} / ${m.deaths}`], ['平均每趟', avg(m.raids.map(r => r.dur)) + ' 秒'], ['手动搜刮 / 自动拆解', `${['core', 'data', 'scrap', 'catalyst'].reduce((n, k) => n + (s.stats.manual[k] || 0), 0)} / ${s.lootAuto()}`], ['击毁 / 损失建筑', `${s.stats.kills} / ${s.stats.lostBuildings}`]];
  const stats = `<div class="tally">${cells.map(([k, v]) => `<div><b class="num">${v}</b><span>${k}</span></div>`).join('')}</div>`;
  if(s.won) playFilm();
  else show('end', `<h2 class="bad">${COPY.lost.title}</h2>${COPY.lost.text ? `<p class="lead">${COPY.lost.text}</p>` : ''}${stats}<div class="go">${hasSave() ? '<button data-act="continue" class="pri">读取自动存档</button>' : ''}<button data-act="log">复制试玩记录</button><button data-act="menu">回到开场</button></div>`);
}

// Playtest record as plain text, one line per trip into frozen land.
export function playLog() {
  const s = app.sim, m = s.metrics, L = m.raids, first = m.first || {};
  return [`春班 v0.4.4 试玩记录　用时 ${clock(s.played())}　种子 ${s.seed}`, `滤芯 ${s.maxAir()} 秒 + ${s.tune.filterSpare} 秒 × 备用　枪声 ${s.tune.gunNoise} 格　浮机 ${s.tune.crew} 架　出勤规模 ${s.squad} 人档　紧急重启 ${s.stats.rescues || 0} 次`, `出勤 ${L.length}，离线 ${m.deaths}，波次 ${s.wave.n}，损失建筑 ${s.stats.lostBuildings}，首次接管 ${first.claim === undefined ? '无' : clock(first.claim)}`,
    ...L.map((r, i) => `${i + 1}. [${clock(r.at)}] ${s.Z[r.zone].n} ${r.dur} 秒，` + (r.died ? `离线于 ${r.where}，背包 ${r.load}` : `背包带回 ${r.load}，剩余滤芯 ${r.air} 秒`) + (r.trips ? `，浮机送回 ${r.sent}（${r.trips} 趟）` : ''))].join('\n');
}
function copyText(t) {
  const old = () => { const e = document.createElement('textarea'); e.value = t; document.body.append(e); e.select(); const ok = document.execCommand('copy'); e.remove(); flash(ok ? '已复制试玩记录' : '浏览器不允许复制', ok ? 'good' : 'bad'); };
  if (navigator.clipboard) navigator.clipboard.writeText(t).then(() => flash('已复制试玩记录', 'good'), old); else old();
}

// ---------- boot ----------
async function boot() {
  // The bar follows the work that is really done; after each part the page gets the chance to paint.
  const box = $('boot'), step = async (k, i) => { box.querySelector('i').style.width = k * 100 + '%'; box.querySelector('span').textContent = COPY.opening.stages[i]; await new Promise(r => { requestAnimationFrame(() => setTimeout(r)); setTimeout(r, 80); }); };
  box.querySelector('b').textContent = COPY.opening.loading; await step(0.04, 0);
  primeArrival();
  await loadArt(k => step(0.04 + 0.5 * k, 0)); await step(0.68, 1); await loadOpening($('opening')); await step(0.8, 2);
  dbg = DEV && Debug ? new Debug(app, { openEnd, finishFilm, closeModal, cue, hush, setSim, startScenario, save, loadSave, flash, setTool, stepOnce, setHTML }) : null;
  const q = DEV ? new URLSearchParams(location.search) : null, st = q ? q.get('state') : null; // ?state=0..2 opens straight into one state
  if (DEV && st !== null && +st >= 0 && +st <= 2) { bindInput(); startYard(+st); } else { app.modal = 'boot'; bindInput(); startYard(0); openStart(); }
  $('build').addEventListener('pointerover', e => { const el = e.target.closest('[data-hover]'); app.hoverB = el ? el.dataset.hover : null; hudDirty = true; });
  $('build').addEventListener('pointerleave', () => { app.hoverB = null; hudDirty = true; }); $('bag').addEventListener('pointerdown', e => { if (e.button === 0 && !e.target.closest('button')) { e.preventDefault(); doAct('bag'); } });
  $('frost').style.backgroundImage = `url(${frostPicture()})`;
  app.frame = frame; app.opening = opening; app.demo = startScenario; app.quality = quality; await step(1, 3); box.classList.add('done'); setTimeout(() => box.remove(), 900); if (DEV) window.FL = app; requestAnimationFrame(frame);
}
boot();
