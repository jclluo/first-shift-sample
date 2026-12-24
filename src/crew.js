// Construction crew: buildings are planned first, then small drones that follow the player put them up one by one.
// The same drones repair what is damaged within range and carry goods from the backpack home.
// Mixed into Sim, so everything here stays headless, deterministic and serializable.
import { BUILD, ITEMS, LOOT_ITEMS } from './data.js';
import { COPY } from './copy.js';

export const MAX_PLANS = 600;
const SPEED = 18, LEASH = 1.25;   // flight in tiles per second; a started job survives a short step out of range
const URGENT = 0.6;               // share of its strength below which a building is repaired before anything is built
const isBelt = b => b.type === 'belt' || b.type === 'fastbelt';
const half = p => BUILD[p.type].size / 2;
const covers = (p, x, y) => x >= p.x && y >= p.y && x < p.x + BUILD[p.type].size && y < p.y + BUILD[p.type].size;

// A plan: { id, type, x, y, dir, opt, left: seconds of work, paid: materials taken or null, by: drone index or -1, why }.
// The finished building keeps the id of its plan, so that a selection carries over.
export const crewMethods = {
  planAt(x, y) {
    if (!this._plans) { this._plans = new Map(); for (const p of this.plans) for (let j = 0; j < BUILD[p.type].size; j++) for (let i = 0; i < BUILD[p.type].size; i++) this._plans.set((p.y + j) * 1000 + p.x + i, p); }
    return this._plans.get(y * 1000 + x);
  },
  // What will stand here once the plans are carried out. Belt routing works on this.
  look(x, y) { return this.planAt(x, y) || this.at(x, y); },
  planOf(id) { return this.plans.find(p => p.id === id); },
  buildRange() { return this.cheat.anywhere ? Infinity : this.tune.buildRange; },
  // Distance from the player to the centre of a building or plan, against the construction range.
  inRange(p, k = 1) { const q = this.player, h = half(p); return Math.hypot(p.x + h - q.x, p.y + h - q.y) <= this.buildRange() * k; },
  crewReady() { const p = this.player; return !p.dead && (this.cheat.anywhere || this.clean(p.x, p.y)); },
  buildTime(type) { return BUILD[type].time * this.tune.buildTime; },

  // Like whyNot without the cost, but aware of the other plans.
  whyPlan(type, x, y) {
    const w = this.whyNot(type, x, y, true); if (w) return w;
    const D = BUILD[type];
    for (let j = 0; j < D.size; j++) for (let i = 0; i < D.size; i++) {
      const p = this.planAt(x + i, y + j); if (!p) continue;
      if (!BUILD[p.type].logi || (D.logi && p.type === type && !isBelt(p))) return COPY.crew.taken;
    }
    return null;
  },
  // Marks each step of a row or belt path: far (outside the range), short (materials run out before it).
  gauge(steps) {
    const owed = this.owed(), left = {}, have = k => (k in left ? left[k] : (left[k] = (this.stock[k] || 0) + (this.player.bag[k] || 0) - (owed[k] || 0)));
    for (const q of steps) {
      q.far = q.short = false; if (q.why) continue;
      q.far = !this.inRange(q); if (this.cheat.free) continue;
      const c = BUILD[q.type].cost; for (const k in c) if (have(k) < c[k]) q.short = true;
      if (!q.short) for (const k in c) left[k] -= c[k];
    }
    return steps;
  },
  planLine(type, x0, y0, x1, y1) {
    const D = BUILD[type], dx = x1 - x0, dy = y1 - y0, wide = Math.abs(dx) >= Math.abs(dy), d = wide ? dx : dy, n = type === 'salvager' ? 0 : Math.floor(Math.abs(d) / D.size), g = Math.sign(d) * D.size, out = [];
    for (let i = 0; i <= n; i++) { const x = x0 + (wide ? i * g : 0), y = y0 + (wide ? 0 : i * g); out.push({ type, x, y, why: this.whyPlan(type, x, y) }); }
    return this.gauge(out);
  },
  // Materials the unpaid plans will still take.
  owed() { const o = {}; for (const p of this.plans) if (!p.paid) { const c = BUILD[p.type].cost; for (const k in c) o[k] = (o[k] || 0) + c[k]; } return o; },

  cmdPlan(type, x, y, dir = 0, opt) {
    if (this.lost) return '维修站失守了';
    const p = this.planAt(x, y), b = this.at(x, y);
    if (isBelt({ type })) {
      if (p && p.type === type) { p.dir = dir; return null; }
      if (!p && b && b.type === type && b.dir === dir) return null; // already there
    }
    const why = this.whyPlan(type, x, y); if (why) return why;
    if (this.plans.length >= MAX_PLANS) return COPY.crew.tooMany;
    const n = BUILD[type].size; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const q = this.planAt(x + i, y + j); if (q) this.dropPlan(q); }
    const q = { id: this.nextId++, type, x, y, dir, opt: {}, left: this.buildTime(type), paid: null, by: -1, why: null };
    for (const k of ['recipe', 'filter', 'keep', 'one', 'returnOff']) if (opt && opt[k] !== undefined && opt[k] !== null) q.opt[k] = opt[k];
    if (type === 'unloader') q.opt.one = opt?.one !== false;
    this.plans.push(q); this._plans = null; this._scan = 0; return null;
  },
  cmdPlanBelt(steps) { let n = 0; for (const q of steps) if (!q.why && !this.cmdPlan(q.type, q.x, q.y, q.dir)) n++; return n; },
  // Takes a plan off the list. Materials already taken go back to the station in full.
  dropPlan(p, keepPaid) {
    const i = this.plans.indexOf(p); if (i < 0) return;
    if (p.paid && !keepPaid) this.bank(p.paid);
    this.plans.splice(i, 1); this._plans = null; for (const c of this.crew) if (c.job === p.id) c.job = 0;
  },
  cmdCancel(id) { const p = this.planOf(id); if (!p) return COPY.crew.none; this.dropPlan(p); return null; },
  cmdClearPlans() { const n = this.plans.length; for (const p of [...this.plans]) this.dropPlan(p); return n; },
  // Removal by the player: a plan first, then a building within range.
  cmdTear(x, y) {
    const p = this.planAt(x, y); if (p) { this.dropPlan(p); return null; }
    const b = this.at(x, y); if (b && !BUILD[b.type].hidden && !this.inRange(b)) return COPY.crew.tearFar;
    return this.cmdRemove(x, y);
  },
  // Turns the outlines of destroyed buildings into plans. Never tears down logistics laid in the meantime.
  cmdPlanGhosts() {
    const n = this.plans.length;
    for (const g of [...this.ghosts]) if (BUILD[g.type].logi || !this.covers(g.type, g.x, g.y).length) this.cmdPlan(g.type, g.x, g.y, g.dir, g);
    return this.plans.length - n;
  },
  // Settings chosen before the building exists.
  setPlan(id, k, v) { const p = this.planOf(id); if (p) p.opt[k] = v; return !!p; },
  // State of a plan for the interface: [key into COPY.crew, value].
  planState(p) {
    if (p.by >= 0) return ['building', Math.max(0.1, p.left)];
    if (!this.inRange(p)) return ['tooFar', 0];
    if (p.why === 'cost') return ['noMaterial', 0];
    if (p.why) return ['blocked', p.why];
    let n = 0; for (const q of this.plans) { if (q === p) break; if (q.by >= 0 || (!q.why && this.inRange(q))) n++; }
    return n ? ['queued', n] : ['planned', 0];
  },

  // The next plan a drone can start, in the order they were made. Materials are taken when work begins.
  nextPlan() {
    for (const p of [...this.plans]) {
      if (p.by >= 0 || !this.inRange(p)) continue;
      const b = this.at(p.x, p.y);
      if (b && b.type === p.type && b.x === p.x && b.y === p.y) { if (isBelt(b) && b.dir !== p.dir) { b.dir = p.dir; this._dirty = true; } this.dropPlan(p); continue; } // built or only to be turned
      p.why = this.whyNot(p.type, p.x, p.y, true); if (p.why) continue;
      if (p.paid) return p;
      const c = BUILD[p.type].cost; if (!this.afford(c, true)) { p.why = 'cost'; continue; }
      p.paid = this.cheat.free ? {} : { ...c }; this.pay(c, true); return p;
    }
    return null;
  },
  // The building that needs a drone most, within the construction range: [building, share of its strength left].
  worst() {
    let best = null, low = 1;
    for (const b of this.buildings.values()) {
      const k = b.hp / BUILD[b.type].hp; if (k > 0.995 || k >= low || !this.inRange(b)) continue;
      if (!this.crew.some(c => c.fix === b.id)) { low = k; best = b; }
    }
    return [best, low];
  },
  updCrew(dt) {
    const n = Math.round(this.tune.crew), P = this.player, on = this.crewReady();
    while (this.crew.length < n) this.crew.push({ x: P.x, y: P.y, job: 0 });
    while (this.crew.length > n) { const c = this.crew.pop(), p = c.job && this.planOf(c.job); if (p) p.by = -1; if (c.cargo) this.bank(c.cargo); }
    if (this._scan > 0) this._scan -= dt;
    this.crew.forEach((c, i) => {
      if (c.leg) { this.updHaul(c, dt); return; }
      let p = c.job ? this.planOf(c.job) : null, b = c.fix ? this.buildings.get(c.fix) : null;
      if (p && (!on || !this.inRange(p, LEASH))) { p.by = -1; p = null; }
      if (b && (!on || !this.inRange(b, LEASH) || b.hp >= BUILD[b.type].hp)) b = null;
      c.fix = b ? b.id : 0;
      // Something close to breaking comes first, then the plans, then lesser damage.
      if (!p && on && !(this._scan > 0) && (!b || (this.plans.length && b.hp / BUILD[b.type].hp >= URGENT))) {
        const [w, k] = b ? [null, 1] : this.worst(), hurry = w && k < URGENT && !this.crew.some(o => o.fix);
        p = hurry || !this.plans.length ? null : this.nextPlan();
        if (p) { p.by = i; b = null; } else if (!b) { b = w; if (!b) this._scan = 0.2; }
        c.fix = b ? b.id : 0;
      }
      c.job = p ? p.id : 0;
      const o = p || b;
      if (!o) { const a = this.t * 0.7 + i * 6.283 / n, k = Math.min(1, dt * 5); c.x += (P.x + Math.cos(a) * 0.95 - c.x) * k; c.y += (P.y - 0.9 + Math.sin(a) * 0.3 - c.y) * k; return; }
      const h = half(o), logi = BUILD[o.type].logi; if (!this.fly(c, o.x + h, o.y + h, logi ? 2.5 : h + 0.5, SPEED * dt)) return;
      if ((!logi || b) && (c.w = (c.w || 0) - dt) <= 0) { c.w = 0.4; this.cueAt('weld', o.x + h, o.y + h); }
      if (b) b.hp = Math.min(BUILD[b.type].hp, b.hp + this.tune.mendRate * dt);
      else if ((p.left -= dt) <= 0) this.finish(p);
    });
  },
  // Moves a drone towards a point. True once it is within the given distance.
  fly(c, x, y, near, step) {
    const dx = x - c.x, dy = y - c.y, d = Math.hypot(dx, dy); if (d <= near) return true;
    const m = Math.min(d - near + 0.01, step); c.x += dx / d * m; c.y += dy / d * m; return d - m <= near;
  },

  // ---------- goods sent home ----------
  // Where a drone unloads: the station or a drone port at work, whichever is nearer.
  dock(x, y) {
    let best = null, bd = Infinity;
    for (const b of this.buildings.values()) if (b.type === 'hq' || (b.type === 'drone' && this.active(b) && this.power.sat > 0.2)) { const [cx, cy] = this.mid(b), d = Math.hypot(cx - x, cy - y); if (d < bd) { bd = d; best = [cx, cy]; } }
    return best;
  },
  // What one drone would take: the given item, or finds first and then anything else the player has no use for out there.
  // Kits are too bulky. Ammunition, filters and goods picked up by hand only go when asked for.
  cargo(only) {
    const p = this.player, out = {}; let w = 0;
    for (const k of only ? [only] : [...LOOT_ITEMS, ...Object.keys(p.bag).filter(k => !LOOT_ITEMS.includes(k) && k !== 'ammo' && k !== 'filter')]) {
      if (!p.bag[k] || ITEMS[k].kit) continue;
      let n = p.bag[k] - (only ? 0 : p.hand[k] || 0); while (n-- > 0 && w + ITEMS[k].w <= this.tune.haulLoad) { out[k] = (out[k] || 0) + 1; w += ITEMS[k].w; }
    }
    return w ? out : null;
  },
  // Sends one drone home with goods from the backpack. It cannot build or repair until it is back.
  cmdHaul(only) {
    const p = this.player; if (p.dead) return COPY.crew.noDrone;
    const c = this.crew.find(c => !c.leg && !c.job && !c.fix) || this.crew.find(c => !c.leg && !c.job) || this.crew.find(c => !c.leg); if (!c) return COPY.crew.noDrone;
    const g = this.cargo(only); if (!g) return COPY.crew.noCargo;
    const q = c.job && this.planOf(c.job); if (q) q.by = -1; c.job = c.fix = 0;
    c.own = {}; let w = 0; for (const k in g) for (let i = 0; i < g[k]; i++) { if (this.takeBag(k)) c.own[k] = (c.own[k] || 0) + 1; w += ITEMS[k].w; }
    c.cargo = g; c.leg = 1; this.cueAt('send', p.x, p.y);
    if (p.raid) { p.raid.trips++; p.raid.sent += w; } return null;
  },
  updHaul(c, dt) {
    const P = this.player, step = this.tune.haulSpeed * dt;
    if (c.leg === 2) { if (this.fly(c, P.x, P.y - 0.9, 0.6, step)) c.leg = 0; return; }
    const d = this.dock(c.x, c.y); if (!d || !this.fly(c, d[0], d[1], 0.3, step)) return;
    let w = 0; for (const k in c.cargo) { const own = Math.min(c.cargo[k], (c.own || {})[k] || 0), n = c.cargo[k] - own; w += ITEMS[k].w * n; if (n) this.addStock(k, n, 'manual'); if (own) this.addStock(k, own); }
    if (P.raid) P.raid.value += w; else if (this._lastRaid) this._lastRaid.value += w;
    this.cueAt('deliver', c.x, c.y); this.say(COPY.crew.delivered + '：' + Object.keys(c.cargo).map(k => `${ITEMS[k].n} ×${c.cargo[k]}`).join('，'), 'good');
    c.cargo = null; c.own = null; c.leg = 2;
  },
  // For the interface: what a drone is doing and, on the way, for how many more seconds it is gone.
  droneState(c) {
    if (!c.leg) return [c.job ? 'build' : c.fix ? 'mend' : 'idle', 0];
    const P = this.player, v = this.tune.haulSpeed, d = c.leg === 1 && this.dock(c.x, c.y), home = d ? Math.hypot(d[0] - c.x, d[1] - c.y) + Math.hypot(d[0] - P.x, d[1] - P.y) : Math.hypot(P.x - c.x, P.y - c.y);
    return [c.leg === 1 ? 'haul' : 'back', home / v];
  },

  // ---------- selection, copy and paste ----------
  // Ids of everything built or planned that touches the rectangle.
  pickBox(x0, y0, x1, y1) {
    const [l, r] = x0 < x1 ? [x0, x1] : [x1, x0], [t, b] = y0 < y1 ? [y0, y1] : [y1, y0], out = [];
    for (const L of [this.buildings.values(), this.plans]) for (const o of L) { const n = BUILD[o.type].size; if (!BUILD[o.type].hidden && o.x < r && o.x + n > l && o.y < b && o.y + n > t) out.push(o.id); }
    return out;
  },
  thing(id) { return this.buildings.get(id) || this.planOf(id); },
  // A blueprint: { w, h, items: [{ type, x, y, dir, opt }] } relative to its top left corner.
  copyOf(ids) {
    const L = [...ids].map(id => this.thing(id)).filter(o => o && !BUILD[o.type].hidden); if (!L.length) return null;
    const x = Math.min(...L.map(o => o.x)), y = Math.min(...L.map(o => o.y)), size = o => BUILD[o.type].size;
    return { w: Math.max(...L.map(o => o.x + size(o))) - x, h: Math.max(...L.map(o => o.y + size(o))) - y, items: L.map(o => { const s = o.opt || o, opt = o.type === 'unloader' ? {one:!!s.one} : {}; for (const k of ['recipe', 'filter', 'keep', 'one', 'returnOff']) if (s[k] !== undefined && s[k] !== null) opt[k] = s[k]; return { type: o.type, x: o.x - x, y: o.y - y, dir: o.dir || 0, opt }; }) };
  },
  // The steps a pasted blueprint consists of. Anything in the way stays: a paste never replaces what stands or is planned there.
  pasteSteps(clip, x, y) {
    return this.gauge(clip.items.map(q => {
      const o = { type: q.type, x: x + q.x, y: y + q.y, dir: q.dir, opt: q.opt, why: null, same: false }, n = BUILD[q.type].size, there = new Set();
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const t = this.look(o.x + i, o.y + j); if (t) there.add(t); }
      const [t] = there; if (t) { o.same = t.type === o.type && t.x === o.x && t.y === o.y && (!isBelt(o) || t.dir === o.dir); o.why = o.same ? null : COPY.crew.taken; } else o.why = this.whyPlan(o.type, o.x, o.y);
      return o;
    }));
  },
  cmdPaste(steps) { let n = 0; for (const q of steps) if (!q.why && !q.same && !this.cmdPlan(q.type, q.x, q.y, q.dir, q.opt)) n++; return n; },
  // Takes down a whole selection: plans anywhere, buildings within range. Returns [removed, out of reach].
  cmdTearAll(ids) {
    let n = 0, far = 0; const on = this.crewReady();
    for (const id of ids) { const p = this.planOf(id), b = this.buildings.get(id); if (p) { this.dropPlan(p); n++; } else if (b && on && this.inRange(b)) { if (!this.cmdRemove(b.x, b.y)) n++; } else if (b) far++; }
    return [n, far];
  },
  finish(p) {
    if (this.whyNot(p.type, p.x, p.y, true)) { p.left = 0; for (const c of this.crew) if (c.job === p.id) c.job = 0; p.by = -1; return; } // the ground changed meanwhile: back in the queue
    this.dropPlan(p, true); this.raise(p.type, p.x, p.y, p.dir, p.opt, p.id);
    if (!BUILD[p.type].logi || p.id % 3 === 0) this.cueAt('place', p.x + half(p), p.y + half(p));
  },
};

// A blueprint turned by 90 degrees, clockwise.
export function turned(clip) { return { w: clip.h, h: clip.w, items: clip.items.map(q => ({ ...q, x: clip.h - q.y - BUILD[q.type].size, y: q.x, dir: (q.dir + 1) % 4 })) }; }
