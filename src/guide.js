// First-belt tutorial, building status wording and hover descriptions.
// Reads Sim state only and has no DOM access, so it can be tested headlessly.
import { DX, DY, ITEMS, BUILD, ENEMY, TECH } from './data.js';
import { zoneAt } from './sim.js';
import { COPY } from './copy.js';

const isBelt = b => !!b && !!b.items;
export const fill = (t, o) => t.replace(/\{(\w+)\}/g, (_, k) => o[k]);

// ---------- tutorial ----------
// The starting ore line stops short of HQ. Closing that gap is the only thing the game teaches step by step.
const GAP = [[12, 35], [15, 35]];
const STEPS = COPY.steps.belt;

function ironArrives(s) {
  for (const b of s.buildings.values()) if (b.type === 'smelter') for (const c of s.perim(b)) {
    const t = s.at(c[0], c[1]); if (!isBelt(t) || (t.x + DX[t.dir] === c[2] && t.y + DY[t.dir] === c[3])) continue;
    const e = s.beltEnd(t); if (e && e.type === 'hq') return true;
  }
  return false;
}
// c: { tool } from the UI. Returns null as soon as the first line is connected, and for the rest of the game.
export function guide(s, c = {}) {
  if (s.guided) return staged(s, c);
  if (s.obj > 0 || ironArrives(s)) return null;
  return firstBelt(s, c);
}
function firstBelt(s, c) {
  let [a, b] = GAP; const ghosts = [];
  const lane = t => !!t && (t.type === 'belt' || t.type === 'fastbelt');
  for (let t = s.look(...a), i = 0; lane(t) && i < 20; i++) { a = [t.x, t.y]; t = s.look(t.x + DX[t.dir], t.y + DY[t.dir]); } // resume a half-built line
  const path = s.route(...a, ...b);
  for (const q of path ? s.planBelt(path, 'belt') : []) { const o = s.look(q.x, q.y); if (!q.why && (!o || o.type !== q.type || o.dir !== q.dir)) ghosts.push({ type: q.type, x: q.x, y: q.y, dir: q.dir }); }
  const cur = c.tool === 'belt' ? 1 : 0, g = ghosts[0] || { x: a[0], y: a[1] };
  return { steps: STEPS, cur, at: [g.x, g.y, 1, 1], label: COPY.marks.belt[cur], ghosts, drop: cur && ghosts.length ? b : null, ui: 'belt' };
}

// Guided run: six stages, tied to the first six objectives. Steps are read from the state of the factory, so any order works.
export const stageOf = s => (!s.guided || s.obj > 5 ? -1 : s.obj ? [0, 2, 3, 3, 4, 5][s.obj] : ironArrives(s) || (s.learn.picked && s.learn.bag) ? 1 : 0);
export function staged(s, c = {}) {
  const st = stageOf(s); if (st < 0) return null;
  // What is planned counts as placed, so that the next hint does not wait for the drones.
  const planned = s.plans.map(q => ({ ...q, ...q.opt, ore: q.type === 'miner' ? s.oreUnder(q.x, q.y).type : 0, nr: 1, ar: 0 }));
  const list = f => [...s.buildings.values(), ...planned].filter(f), box = b => [b.x, b.y, BUILD[b.type].size, BUILD[b.type].size], p = s.player;
  const out = (id, cur, at, ui, extra) => ({ stage: st, steps: COPY.steps[id], cur, at, label: at ? COPY.marks[id][cur] : '', ghosts: [], ui, ...extra });
  const near = L => L.reduce((a, o) => (!a || Math.hypot(o.x - p.x, o.y - p.y) < Math.hypot(a.x - p.x, a.y - p.y) ? o : a), null);
  if (st === 0) { const d = near(s.drops.filter(d => d.first)); return s.learn.picked || !d ? out('pack', 1, null, 'bag') : out('pack', 0, [d.x - 0.5, d.y - 0.5, 1, 1]); }
  if (s.obj === 0) return ironArrives(s) ? null : { stage: st, ...firstBelt(s, c) };
  if (s.obj === 1) {
    const m = list(b => b.type === 'miner' && b.ore === 2)[0], f = list(b => b.type === 'smelter').length > 1;
    return !m ? out('copper', 0, [7, 44, 4, 4], 'miner') : !f ? out('copper', 1, box(m), 'smelter') : out('copper', 2, null, 'belt');
  }
  if (s.obj === 2) { const m = list(b => b.type === 'miner' && b.ore === 3)[0]; return m ? out('power', 1, box(m), 'generator') : out('power', 0, [22, 19, 4, 4], 'miner'); }
  if (s.obj === 3) {
    const u = list(b => b.type === 'unloader' && b.filter === 'iron')[0], a = list(b => b.type === 'assembler' && b.recipe === 'ammo')[0];
    return a ? out('ammo', 2, null, 'belt') : u ? out('ammo', 1, box(u), 'assembler') : out('ammo', 0, box(s.hq()), 'unloader');
  }
  if (s.obj === 4) { const g = list(b => b.type === 'gun'), dry = near(g.filter(b => b.nr + b.ar <= 0)); return g.length < 2 ? out('defence', 0, [38, 17, 2, 4], 'gun') : out('defence', 1, dry && box(dry)); }
  if (s.stats.crates > 0) return out('raid', 2, null);
  if (s.clean(p.x, p.y)) return out('raid', 0, [40, 15, 5, 8]);
  const k = near(s.crates); return out('raid', 1, k && [k.x - 0.5, k.y - 0.5, 1, 1]);
}

// Three steps for the sample yard: install the relay, hold the ring, watch the thaw.
export function yardGuide(s) {
  if (!s.Y) return null; const z = s.zones[1], Z = s.Z[1], steps = [`走到信标旁，按住 E 装入${ITEMS[Z.kit].n}`, `守住融雪圈 ${Z.dur} 秒，可造${BUILD.gun.n}（7）`, '积雪退开，路灯和电车重新亮起'];
  if (z.claimed) return z.stab >= 100 ? null : { steps, cur: 2, at: null, ghosts: [] };
  if (z.deploy) return { steps, cur: 1, at: null, ghosts: [] };
  if (!s.player.bag[Z.kit]) return { steps, cur: 0, at: [15, 34, 3, 3], label: s.stock[Z.kit] >= 1 ? `回来取${ITEMS[Z.kit].n}` : `等装配机造好${ITEMS[Z.kit].n}`, ghosts: [] };
  return { steps, cur: 0, at: [Z.pad[0], Z.pad[1] - 0.6, 2, 2.6], label: '按住 E 启用信标', ghosts: [] };
}

// ---------- status wording shared by the inspector and the hover card ----------
export function statusOf(s, b) {
  const miss = b.miss ? ITEMS[b.miss].n : '原料', T = b.type;
  if (T === 'wall' || T === 'hq') return null;
  if (T === 'gun') return b.nr + b.ar > 0 ? [`弹药 ${b.nr + b.ar} 发`, 'good'] : ['弹药打空了：让弹药传送带贴着它经过，或站到旁边自动补', 'bad'];
  if (isBelt(b)) { const e = s.beltEnd(b); return e ? [`通向${BUILD[e.type].n}`, 'good'] : ['末端没有接上任何东西', 'bad']; }
  if (b.st === 'inert') return ['这片区域仍在封冬，机器停机', 'bad'];
  if (T === 'relay') return s.zones[b.zone].deploy ? ['上线中，守住它', 'warn'] : ['供暖中，别让它被拆', 'good'];
  if (T === 'junction' || T === 'router') return null;
  if (T === 'sorter') return b.filter ? [`${ITEMS[b.filter].n}直行，其余走两侧`, 'good'] : ['还没选物品，点它设置', 'warn'];
  switch (b.st) {
    case 'noin':
      if (T === 'generator') return [`没有${ITEMS.coal.n}：紧贴${BUILD.miner.n}，或用${BUILD.belt.n}送来`, 'bad'];
      if (b.jam && s.locked(b, b.jam.block)) return [fill(COPY.machine.lockedIn, { item: ITEMS[b.jam.block].n, tech: TECH[s.locked(b, b.jam.block)].n }), 'bad'];
      if (b.jam && b.jam.n > 1) return [fill(b.jam.full && b.jam.need ? COPY.machine.jamFull : COPY.machine.jamWrong, { block: ITEMS[b.jam.block].n, need: miss }) + '。' + COPY.machine.jamTip, 'bad'];
      if (T === 'smelter' && !b.miss) return [COPY.hints.smelterIdle, 'warn'];
      if (T === 'unloader') return [`维修站里没有${miss}了`, 'warn'];
      return [`缺少${miss}`, 'warn'];
    case 'full': return ['产物运不走：接一条传送带', 'warn'];
    case 'nopower': return [`电力不足：再建一台${BUILD.generator.n}`, 'bad'];
    case 'norecipe': return [T === 'assembler' ? '还没选配方，点它设置' : '还没选物品，点它设置', 'warn'];
    case 'nohq': return ['必须紧贴维修站才能取货', 'bad'];
    case 'stocked': return ['维修站里已备好一套，用掉后再造', 'good'];
    case 'keep': return ['库存降到保留线，暂停取货', 'warn'];
  }
  return ['运转中', 'good'];
}

// What is under the cursor: { ic sprite, t title, d description, st [text, kind], a action }, or null.
export function describe(s, x, y) {
  const p = s.player, tx = Math.floor(x), ty = Math.floor(y); if (tx < 0 || ty < 0 || tx >= 120 || ty >= 72) return null;
  const z = zoneAt(tx, ty), lit = s.isKnown(x, y);
  for (const e of s.enemies) { const E = ENEMY[e.k]; if (Math.hypot(e.x - x, e.y - y) < E.r + 0.35 && s.sighted(e)) return { ic: e.k, t: E.n, d: E.wants, st: [e.mode === 'sleep' ? '开枪或靠太近会惊动它' : `机身 ${Math.ceil(e.hp)}/${Math.round(e.max)}`, e.mode === 'sleep' ? 'warn' : 'bad'], a: '左键射击' }; }
  if (lit) {
    for (const c of s.crates) if (s.spots(c) && Math.hypot(c.x - x, c.y - y) < 0.7) return { ic: c.safe ? 'safe' : 'crate', t: c.safe ? '保险柜' : '物资箱', d: c.safe ? '更值钱，但开得慢、动静大' : `可能有：${Object.keys(s.Z[c.z].loot.crate).map(k => ITEMS[k].n).join('、')}`, a: '走近后按住 E' };
    for (const d of s.drops) if (d.n > 0 && (d.bag || s.spots(d)) && Math.hypot(d.x - x, d.y - y) < 0.6) return { ic: 'item_' + d.i, t: `${ITEMS[d.i].n} ×${d.n}`, d: `每个占 ${ITEMS[d.i].w} 负重`, a: '走过去自动拾取' };
  }
  const q = s.planAt(tx, ty);
  if (q) { const [k, n] = s.planState(q); return { ic: q.type, t: BUILD[q.type].n, d: BUILD[q.type].desc, st: [fill(COPY.crew[k], { n: k === 'building' ? n.toFixed(1) : n }), k === 'building' ? 'good' : k === 'noMaterial' || k === 'blocked' ? 'warn' : 'dim'], a: `左键设置 · X ${COPY.crew.cancel}` }; }
  const b = s.at(tx, ty);
  if (b && (lit || s.zones[z].claimed)) return { ic: b.type, t: BUILD[b.type].n, d: BUILD[b.type].desc, st: statusOf(s, b), a: ['assembler', 'unloader', 'sorter'].includes(b.type) ? '左键设置' : isBelt(b) ? '左键查看、取放货物' : BUILD[b.type].hidden ? '' : '左键查看' };
  for (let k = 1; k < 4; k++) {
    const Z = s.Z[k], nest=s.zones[k].nest;
    if (s.zones[k].claimed) {
      if (nest && !nest.delay && nest.state!=='razed' && Math.hypot(Z.nests[0][0]-x,Z.nests[0][1]-y)<1.9)
        return {ic:'nest',t:COPY.landmarks.nest,d:'耐久 '+Math.ceil(nest.hp)+' / 300 · 失守后将重建',a:'左键射击'};
      continue;
    }
    if (Math.hypot(Z.pad[0] + 1 - x, Z.pad[1] + 1 - y) < 1.7) return { ic: 'pad', t: `${Z.n} · ${COPY.landmarks.pad}`, d: `在这里部署${ITEMS[Z.kit].n}并守住 ${Z.dur} 秒，即可接管整片区域`, a: p.bag[Z.kit] ? '走近后按住 E' : `需要背包里有${ITEMS[Z.kit].n}` };
    if (lit) for (const n of Z.nests) if (Math.hypot(n[0] - x, n[1] - y) < 1.9) return { ic: 'nest', t: COPY.landmarks.nest, d: '厚雪保护着旧闸口，接管后积雪消融' };
  }
  if (lit) for (const n of s.N) if (tx >= n.x && tx < n.x + 2 && ty >= n.y && ty < n.y + 2) return { ic: 'item_' + n.item, t: `${COPY.landmarks.node} · ${ITEMS[n.item].n}`, d: `装上${BUILD.salvager.n}，就会持续产出它`, a: s.zones[n.zone].claimed ? `按 9 放置${BUILD.salvager.n}` : '先接管这片区域' };
  const o = s.ore[ty * 120 + tx];
  if (o && !s.isRock(tx, ty) && lit) return { ic: ['', 'item_iron_ore', 'item_copper_ore', 'item_coal'][o], t: ['', ITEMS.iron_ore.n, ITEMS.copper_ore.n, ITEMS.coal.n][o], d: ['', `熔炼成${ITEMS.iron.n}`, `熔炼成${ITEMS.copper.n}`, `供${BUILD.generator.n}发电，也用来做${ITEMS.filter.n}和${ITEMS.alloy.n}`][o], a: `按 2 放置${BUILD.miner.n}` };
  if (!s.clean(x, y)) return { ic: 'ic_air', t: s.Z[z].n + ' · 封冬区', d: '进入后滤芯余量开始倒计时，且不能建造', quiet: true };
  return null;
}
