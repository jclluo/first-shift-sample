// Read-only empirical measurement of Zone 2 & Zone 3 90-second filter route critical points
// Includes exact 2-decimal retreat margins for 3/2/1/0 spares and dynamic return-warning vs 25% disturbance comparison.
import { writeFileSync } from 'node:fs';
import { Sim } from '../src/sim.js';
import { MAP_W, MAP_H, ZONES, TUNE_DEF } from '../src/data.js';

const SEEDS = [1337, 42, 7, 101, 2026];
const walker = new Sim(SEEDS[0]);
const SPEED_EMPTY = walker.walkSpeed(0), SPEED_FULL = walker.walkSpeed(1);
const SPEED_RELAY = walker.walkSpeed(6/20), SPEED_PURIF = walker.walkSpeed(8/20);

const TANK = TUNE_DEF.filterTank[0];   // 45
const SPARE = TUNE_DEF.filterSpare[0]; // 15
const DRAIN_Z2 = ZONES[2].drain;       // 1.3
const DRAIN_Z3 = ZONES[3].drain;       // 1.8

function bfsDist(sim, sx, sy, gx, gy) {
  const N = MAP_W * MAP_H;
  const dist = new Int32Array(N).fill(-1);
  const start = sy * MAP_W + sx, goal = gy * MAP_W + gx;
  const B = [[start]]; dist[start] = 0;
  for (let v = 0; v < B.length; v++) {
    for (const k of B[v] || []) {
      if (dist[k] !== v) continue;
      if (k === goal) return +(v / 10).toFixed(2);
      const x = k % MAP_W, y = (k / MAP_W) | 0;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        if (!i && !j) continue;
        const nx = x + i, ny = y + j;
        if (sim.isRock(nx, ny)) continue;
        if (i && j && (sim.isRock(x + i, y) || sim.isRock(x, y + j))) continue;
        const nk = ny * MAP_W + nx, nv = v + (i && j ? 14 : 10);
        if (dist[nk] < 0 || nv < dist[nk]) { dist[nk] = nv; (B[nv] || (B[nv] = [])).push(nk); }
      }
    }
  }
  return -1;
}

function distFieldToThawed(sim, claimedFlags) {
  const N = MAP_W * MAP_H, d = new Int32Array(N).fill(-1), B = [[]];
  const zoneOf = (x, y) => (x < 42 ? 0 : x >= 85 ? 3 : y < 36 ? 1 : 2);
  for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
    const k = y * MAP_W + x;
    if (!sim.rock[k] && claimedFlags[zoneOf(x, y)]) { d[k] = 0; B[0].push(k); }
  }
  for (let v = 0; v < B.length; v++) for (const k of B[v] || []) {
    if (d[k] !== v) continue;
    const x = k % MAP_W, y = (k / MAP_W) | 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      if (!i && !j) continue;
      const nx = x + i, ny = y + j;
      if (sim.isRock(nx, ny)) continue;
      if (i && j && (sim.isRock(x + i, y) || sim.isRock(x, y + j))) continue;
      const nk = ny * MAP_W + nx, nv = v + (i && j ? 14 : 10);
      if (d[nk] < 0 || nv < d[nk]) { d[nk] = nv; (B[nv] || (B[nv] = [])).push(nk); }
    }
  }
  return d;
}

function findOpenNear(sim, x0, y0) {
  if (!sim.isRock(x0, y0)) return [x0, y0];
  for (let r = 1; r <= 4; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    if (!sim.isRock(x0 + dx, y0 + dy)) return [x0 + dx, y0 + dy];
  }
  return [x0, y0];
}

function spareMargins(dist, drain) {
  const backFull = dist / SPEED_FULL;
  const out = {};
  for (const sp of [3, 2, 1, 0]) {
    const eff = (TANK + sp * SPARE) / drain;
    const at25 = eff * 0.25;
    out[`sp${sp}`] = {
      effSec: +eff.toFixed(2),
      at25Sec: +at25.toFixed(2),
      marginAt25: +(at25 - backFull).toFixed(2),
      // Dynamic warning triggers from sim.js:1108 (back = full-bag return)
      warn2TriggerSec: +Math.max(at25, backFull * 1.6 + 5).toFixed(2),
      warn3TriggerSec: +Math.max(eff * 0.10, backFull + 2).toFixed(2),
      warn2Before25: backFull * 1.6 + 5 > at25,
    };
  }
  return { backFullSec: +backFull.toFixed(2), bySpares: out };
}

const ROUTES = [
  { id: 'z2_s_pad',   zone: 2, gate: '南闸(42,54)',   target: 'Z2 信标位(62,59)',       sx: 42, sy: 54, gx: 62, gy: 59, outSpd: SPEED_RELAY },
  { id: 'z2_s_cat1',  zone: 2, gate: '南闸(42,54)',   target: 'Z2 催化剂西(53,64)',     sx: 42, sy: 54, gx: 53, gy: 64, outSpd: SPEED_EMPTY },
  { id: 'z2_s_core2', zone: 2, gate: '南闸(42,54)',   target: 'Z2 机芯点(55,44)',       sx: 42, sy: 54, gx: 55, gy: 44, outSpd: SPEED_EMPTY },
  { id: 'z2_s_data2', zone: 2, gate: '南闸(42,54)',   target: 'Z2 档案点(72,61)',       sx: 42, sy: 54, gx: 72, gy: 61, outSpd: SPEED_EMPTY },
  { id: 'z2_s_cat2',  zone: 2, gate: '南闸(42,54)',   target: 'Z2 催化剂东(74,45)',     sx: 42, sy: 54, gx: 74, gy: 45, outSpd: SPEED_EMPTY },
  { id: 'z2_s_nest',  zone: 2, gate: '南闸(42,54)',   target: 'Z2 拆除机库(79,66)',     sx: 42, sy: 54, gx: 79, gy: 66, outSpd: SPEED_EMPTY },
  { id: 'z2_m_pad',   zone: 2, gate: '中闸(63,36)',   target: 'Z2 信标位(62,59)',       sx: 63, sy: 36, gx: 62, gy: 59, outSpd: SPEED_RELAY },
  { id: 'z2_m_core2', zone: 2, gate: '中闸(63,36)',   target: 'Z2 机芯点(55,44)',       sx: 63, sy: 36, gx: 55, gy: 44, outSpd: SPEED_EMPTY },
  { id: 'z2_m_cat2',  zone: 2, gate: '中闸(63,36)',   target: 'Z2 催化剂东(74,45)',     sx: 63, sy: 36, gx: 74, gy: 45, outSpd: SPEED_EMPTY },
  { id: 'z2_m_data2', zone: 2, gate: '中闸(63,36)',   target: 'Z2 档案点(72,61)',       sx: 63, sy: 36, gx: 72, gy: 61, outSpd: SPEED_EMPTY },
  { id: 'z3_n_pad',   zone: 3, gate: '东北闸(85,18)', target: 'Z3 热井信标(104,35)',    sx: 85, sy: 18, gx: 104, gy: 35, outSpd: SPEED_PURIF },
  { id: 'z3_s_pad',   zone: 3, gate: '东南闸(85,55)', target: 'Z3 热井信标(104,35)',    sx: 85, sy: 55, gx: 104, gy: 35, outSpd: SPEED_PURIF },
  { id: 'z3_n_nest',  zone: 3, gate: '东北闸(85,18)', target: 'Z3 东北机库(114,9)',     sx: 85, sy: 18, gx: 114, gy: 9,  outSpd: SPEED_EMPTY },
  { id: 'z3_s_nest',  zone: 3, gate: '东南闸(85,55)', target: 'Z3 东南机库(114,62)',    sx: 85, sy: 55, gx: 114, gy: 62, outSpd: SPEED_EMPTY },
  { id: 'z3_n_deepE', zone: 3, gate: '东北闸(85,18)', target: 'Z3 东侧极深点(~115,36)', sx: 85, sy: 18, gx: 115, gy: 36, outSpd: SPEED_EMPTY, nearestOpen: true },
];

const routeResults = ROUTES.map(r => {
  const dists = [];
  for (const seed of SEEDS) {
    const sim = new Sim(seed, '', 1);
    const [gx, gy] = r.nearestOpen ? findOpenNear(sim, r.gx, r.gy) : [r.gx, r.gy];
    const d = bfsDist(sim, r.sx, r.sy, gx, gy);
    if (d >= 0) dists.push(d);
  }
  const avg = dists.reduce((a, b) => a + b, 0) / dists.length;
  const max = Math.max(...dists);
  const drain = r.zone === 2 ? DRAIN_Z2 : DRAIN_Z3;
  const rtLightFull = avg / r.outSpd + avg / SPEED_FULL;
  const sm = spareMargins(avg, drain);
  return {
    ...r,
    avgDist: +avg.toFixed(1),
    maxDist: +max.toFixed(1),
    rtLightFullSec: +rtLightFull.toFixed(2),
    backFullSec: sm.backFullSec,
    stayBefore0_90s: +((TANK + 3 * SPARE) / drain - rtLightFull).toFixed(2),
    stayBefore0_45s: +(TANK / drain - rtLightFull).toFixed(2),
    bySpares: sm.bySpares,
  };
});

const crateStats = { z2_onlyZ0: { all: [], safes: [] }, z2_withZ1: { all: [], safes: [] }, z3_withZ1Z2: { all: [], safes: [] } };
for (const seed of SEEDS) {
  const sim = new Sim(seed, '', 1);
  const dZ0 = distFieldToThawed(sim, [true, false, false, false]);
  const dZ01 = distFieldToThawed(sim, [true, true, false, false]);
  const dZ012 = distFieldToThawed(sim, [true, true, true, false]);
  for (const c of sim.crates) {
    const k = Math.floor(c.y) * MAP_W + Math.floor(c.x);
    if (c.z === 2) {
      const dist0 = +(dZ0[k] / 10).toFixed(1), dist1 = +(dZ01[k] / 10).toFixed(1);
      crateStats.z2_onlyZ0.all.push({ seed, x: +c.x.toFixed(1), y: +c.y.toFixed(1), safe: c.safe, dist: dist0 });
      crateStats.z2_withZ1.all.push({ seed, x: +c.x.toFixed(1), y: +c.y.toFixed(1), safe: c.safe, dist: dist1 });
      if (c.safe) {
        crateStats.z2_onlyZ0.safes.push({ seed, x: +c.x.toFixed(1), y: +c.y.toFixed(1), dist: dist0 });
        crateStats.z2_withZ1.safes.push({ seed, x: +c.x.toFixed(1), y: +c.y.toFixed(1), dist: dist1 });
      }
    } else if (c.z === 3) {
      const dist12 = +(dZ012[k] / 10).toFixed(1);
      crateStats.z3_withZ1Z2.all.push({ seed, x: +c.x.toFixed(1), y: +c.y.toFixed(1), safe: c.safe, dist: dist12 });
      if (c.safe) crateStats.z3_withZ1Z2.safes.push({ seed, x: +c.x.toFixed(1), y: +c.y.toFixed(1), dist: dist12 });
    }
  }
}

function summarize(arr, drain) {
  const s = arr.map(o => o.dist).sort((a, b) => a - b);
  const pct = p => s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))];
  const farthest = arr.reduce((a, b) => (b.dist > a.dist ? b : a), arr[0]);
  const sm = spareMargins(farthest.dist, drain);
  const beyondAt25 = {};
  for (const sp of [3, 2, 1, 0]) {
    const rLimit = +((TANK + sp * SPARE) / drain * 0.25 * SPEED_FULL).toFixed(2);
    beyondAt25[`sp${sp}`] = { radiusTiles: rLimit, beyondCount: arr.filter(o => o.dist > rLimit).length, total: arr.length };
  }
  return {
    count: s.length, min: s[0], median: pct(0.5), p90: pct(0.9), max: farthest.dist, farthest,
    maxRtLightFullSec: +(farthest.dist / SPEED_EMPTY + farthest.dist / SPEED_FULL).toFixed(2),
    ...sm,
    beyondAt25,
  };
}

const crateSummary = {
  z2_onlyZ0_all: summarize(crateStats.z2_onlyZ0.all, DRAIN_Z2),
  z2_onlyZ0_safes: summarize(crateStats.z2_onlyZ0.safes, DRAIN_Z2),
  z2_withZ1_all: summarize(crateStats.z2_withZ1.all, DRAIN_Z2),
  z2_withZ1_safes: summarize(crateStats.z2_withZ1.safes, DRAIN_Z2),
  z3_withZ1Z2_all: summarize(crateStats.z3_withZ1Z2.all, DRAIN_Z3),
  z3_withZ1Z2_safes: summarize(crateStats.z3_withZ1Z2.safes, DRAIN_Z3),
};

const out = { measuredAt: new Date().toISOString(), seeds: SEEDS, routeResults, crateSummary };
writeFileSync('output/filter-routes-v038.json', JSON.stringify(out, null, 2));

console.log('=== KEY Z2/Z3 ROUTES: MARGIN AT 25% BY SPARE COUNT ===');
for (const r of routeResults) {
  const s = r.bySpares;
  console.log(`${r.id.padEnd(11)} avg=${String(r.avgDist).padStart(4)}t back=${String(r.backFullSec).padStart(5)}s | 3sp=${String(s.sp3.marginAt25).padStart(6)}s | 2sp=${String(s.sp2.marginAt25).padStart(6)}s | 1sp=${String(s.sp1.marginAt25).padStart(6)}s | 0sp=${String(s.sp0.marginAt25).padStart(6)}s | w2@3sp=${s.sp3.warn2TriggerSec}s w2@0sp=${s.sp0.warn2TriggerSec}s`);
}
console.log('\n=== FARTHEST CRATES & SAFES BY SPARE COUNT ===');
for (const [k, v] of Object.entries(crateSummary)) {
  const s = v.bySpares;
  console.log(`${k.padEnd(18)} max=${String(v.max).padStart(4)}t (s${v.farthest.seed} ${v.farthest.x},${v.farthest.y}) back=${v.backFullSec}s | 3sp=${s.sp3.marginAt25}s | 2sp=${s.sp2.marginAt25}s | 1sp=${s.sp1.marginAt25}s | 0sp=${s.sp0.marginAt25}s | beyond25(0sp)=${v.beyondAt25.sp0.beyondCount}/${v.count}`);
}
