// First-belt tutorial, building status wording and hover descriptions.
// Reads Sim state only and has no DOM access, so it can be tested headlessly.
import { DX, DY, ITEMS, BUILD, ENEMY } from './data.js';
import { zoneAt } from './sim.js';
import { COPY } from './copy.js';

const isBelt = b => !!b && !!b.items;

// ---------- tutorial ----------
// The starting ore line stops short of HQ. Closing that gap is the only thing the game teaches step by step.
const GAP = [[12, 35], [15, 35]];
const STEPS = [`按 1 选「${BUILD.belt.n}」`, '在缺口处按住左键，拖到维修站松开'];

function ironArrives(s) {
  for (const b of s.buildings.values()) if (b.type === 'smelter') for (const c of s.perim(b)) {
    const t = s.at(c[0], c[1]); if (!isBelt(t) || (t.x + DX[t.dir] === c[2] && t.y + DY[t.dir] === c[3])) continue;
    const e = s.beltEnd(t); if (e && e.type === 'hq') return true;
  }
  return false;
}
// c: { tool } from the UI. Returns null as soon as the first line is connected, and for the rest of the game.
export function guide(s, c = {}) {
  if (s.obj > 0 || ironArrives(s)) return null;
  let [a, b] = GAP; const ghosts = [];
  for (let t = s.at(...a), i = 0; isBelt(t) && i < 20; i++) { a = [t.x, t.y]; t = s.at(t.x + DX[t.dir], t.y + DY[t.dir]); } // resume a half-built line
  const path = s.route(...a, ...b);
  for (const q of path ? s.planBelt(path, 'belt') : []) { const o = s.at(q.x, q.y); if (!q.why && (!o || o.type !== q.type || o.dir !== q.dir)) ghosts.push({ type: q.type, x: q.x, y: q.y, dir: q.dir }); }
  const cur = c.tool === 'belt' ? 1 : 0, g = ghosts[0] || { x: a[0], y: a[1] };
  return { steps: STEPS, cur, at: [g.x, g.y, 1, 1], label: cur ? '按住这里拖动' : '断在这里', ghosts, drop: cur && ghosts.length ? b : null, ui: 'belt' };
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
      if (T === 'smelter') return [COPY.hints.smelterIdle, 'warn'];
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
  const z = zoneAt(tx, ty), lit = s.cheat.reveal || s.clean(x, y) || Math.hypot(x - p.x, y - p.y) < 11;
  if (lit) {
    for (const e of s.enemies) { const E = ENEMY[e.k]; if (Math.hypot(e.x - x, e.y - y) < E.r + 0.35) return { ic: e.k, t: E.n, d: E.wants, st: [e.mode === 'sleep' ? '待机中，开枪或靠太近会唤醒它' : `机身 ${Math.ceil(e.hp)}/${Math.round(e.max)}`, e.mode === 'sleep' ? 'warn' : 'bad'], a: '左键射击' }; }
    for (const c of s.crates) if (Math.hypot(c.x - x, c.y - y) < 0.7) return { ic: c.safe ? 'safe' : 'crate', t: c.safe ? '保险柜' : '物资箱', d: c.safe ? '更值钱，但开得慢、动静大' : `可能有：${Object.keys(s.Z[c.z].loot.crate).map(k => ITEMS[k].n).join('、')}`, a: '走近后按住 E' };
    for (const d of s.drops) if (d.n > 0 && Math.hypot(d.x - x, d.y - y) < 0.6) return { ic: 'item_' + d.i, t: `${ITEMS[d.i].n} ×${d.n}`, d: `每个占 ${ITEMS[d.i].w} 负重`, a: '走过去自动拾取' };
  }
  const b = s.at(tx, ty);
  if (b && (lit || s.zones[z].claimed)) return { ic: b.type, t: BUILD[b.type].n, d: BUILD[b.type].desc, st: statusOf(s, b), a: ['assembler', 'unloader', 'sorter'].includes(b.type) ? '左键设置' : BUILD[b.type].hidden ? '' : '左键查看' };
  for (let k = 1; k < 4; k++) {
    const Z = s.Z[k]; if (s.zones[k].claimed) continue;
    if (Math.hypot(Z.pad[0] + 1 - x, Z.pad[1] + 1 - y) < 1.7) return { ic: 'pad', t: `${Z.n} · ${COPY.landmarks.pad}`, d: `在这里部署${ITEMS[Z.kit].n}并守住 ${Z.dur} 秒，即可接管整片区域`, a: p.bag[Z.kit] ? '走近后按住 E' : `需要背包里有${ITEMS[Z.kit].n}` };
    if (lit) for (const n of Z.nests) if (Math.hypot(n[0] - x, n[1] - y) < 1.9) return { ic: 'nest', t: COPY.landmarks.nest, d: '拆除队从这里出发，接管该区域后停用' };
  }
  for (const n of s.N) if (tx >= n.x && tx < n.x + 2 && ty >= n.y && ty < n.y + 2) return { ic: 'item_' + n.item, t: `${COPY.landmarks.node} · ${ITEMS[n.item].n}`, d: `装上${BUILD.salvager.n}，就会持续产出它`, a: s.zones[n.zone].claimed ? `按 9 放置${BUILD.salvager.n}` : '先接管这片区域' };
  const o = s.ore[ty * 120 + tx];
  if (o && !s.isRock(tx, ty) && (lit || s.zones[z].claimed)) return { ic: ['', 'item_iron_ore', 'item_copper_ore', 'item_coal'][o], t: ['', ITEMS.iron_ore.n, ITEMS.copper_ore.n, ITEMS.coal.n][o], d: ['', `熔炼成${ITEMS.iron.n}`, `熔炼成${ITEMS.copper.n}`, `供${BUILD.generator.n}发电，也用来做${ITEMS.filter.n}和${ITEMS.alloy.n}`][o], a: `按 2 放置${BUILD.miner.n}` };
  if (!s.clean(x, y)) return { ic: 'ic_air', t: s.Z[z].n + ' · 封冬区', d: '进入后滤芯余量开始倒计时，且不能建造', quiet: true };
  return null;
}
