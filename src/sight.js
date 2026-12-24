// What can be seen. Drawing, sound, the pointer, the minimap and the turrets all ask here, so that
// nothing else can give away what stands in the dark. No DOM access.
import { MAP_W, MAP_H, BUILD, ENEMY, GATES, ARRIVAL } from './data.js';

const RAD = Math.PI / 180, SIZE = MAP_W * MAP_H;
const turn = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
export const isTurret = t => t === 'gun' || t === 'arc';

// Distance along a ray until it enters a wall, at most r.
export function cast(rock, x, y, a, r) {
  const dx = Math.cos(a), dy = Math.sin(a), sx = dx < 0 ? -1 : 1, sy = dy < 0 ? -1 : 1, ex = Math.abs(1 / dx), ey = Math.abs(1 / dy);
  let cx = Math.floor(x), cy = Math.floor(y), tx = dx===0?Infinity:(dx < 0 ? x - cx : cx + 1 - x) * ex, ty = dy===0?Infinity:(dy < 0 ? y - cy : cy + 1 - y) * ey;
  for (;;) {
    const t = Math.min(tx, ty); if (!(t < r)) return r;
    if (Math.abs(tx-ty)<1e-9 && (rock[cy*MAP_W+cx+sx] || rock[(cy+sy)*MAP_W+cx])) return t;
    if (tx < ty) { cx += sx; tx += ex; } else { cy += sy; ty += ey; }
    if (cx < 0 || cy < 0 || cx >= MAP_W || cy >= MAP_H || rock[cy * MAP_W + cx]) return t;
  }
}
// Ray lengths across a fan, edge to edge.
export function outline(rock, f, step = 2) {
  const n = Math.max(2, Math.ceil(f.half * 2 / RAD / step)), L = new Array(n + 1);
  for (let i = 0; i <= n; i++) L[i] = cast(rock, f.x, f.y, f.a - f.half + f.half * 2 * i / n, f.r);
  return L;
}
// Run lengths of the explored map, starting with a run of zeros.
export function packKnown(k) { const o = []; let v = 0, n = 0; for (let i = 0; i < k.length; i++) { if ((k[i] ? 1 : 0) !== v) { o.push(n); n = 0; v ^= 1; } n++; } o.push(n); return o.join(); }
export function unpackKnown(s) { const k = new Uint8Array(SIZE); let v = 0, i = 0; for (const n of String(s).split(',')) { if (v) k.fill(1, i, i + +n); i += +n; v ^= 1; } return k; }

export const sightMethods = {
  // The flashlight, or null while the rig is down. On arrival the rig switches it on once its boots are on the ground.
  torch(p = this.player) {
    if(p.dead>0 || this.inside(p) || (p.blackout && !p.use))return null;
    if(p.enter?.k==='truck' && p.enter.t+1e-8<ARRIVAL.land)return null;
    const wide=p.flood, boss=p.bossUntil>this.t, heavy=p.heavyUntil>this.t;
    const low=!this.cheat.air&&p.air+(p.filter+(p.bag.filter||0))*this.tune.filterSpare<=.25*p.airRef, t=this.t, shock=Math.max(0,1-(t-p.hitT)/.30);
    const sag=low||heavy||boss?Math.max(0,Math.cos(t*(boss?4.4:heavy?3.45:2.1)))**14:0;
    const strength=1-Math.max(.23*shock,.13*sag);
    return { x:p.x,y:p.y,a:p.ang,half:(wide?90:this.tune.torchArc)*RAD/2*strength,
      r:(wide?6.5:this.tune.torchRange)*(boss?.75:1)*strength, lamp:true };
  },
  core(f=this.torch()){return f?{...f,half:f.half*.64,r:f.r*.70,lamp:false}:null},
  muzzle(p=this.player){return this.t-p.burstAt<.08?{x:p.bx,y:p.by,r:4.5,a:0,half:Math.PI}:null},
  // A fleeting hint cannot grant automatic targeting, hover details or permanent map knowledge.
  relayLight(x,y) {
    const b = this._bub;
    return !!b && Math.hypot(x-b.x,y-b.y) <= b.r;
  },
  grade(e) {
    const {x,y}=e;
    if(this.cheat.reveal||this.relayLight(x,y)||this.litZone(this.zoneOf(x,y)))return 2;
    let faint=0;
    for(const p of this.players){
      const f=this.torch(p);
      if(this.inFan(f,x,y)){if(this.inFan(this.core(f),x,y))return 2;faint=1}
      else if(this.inFan(this.closeFan(p),x,y)||this.inFan(this.muzzle(p),x,y))faint=1;
    }
    if(this.inFan(this.helperFan(),x,y)||this.inFan(this.truckFan(),x,y)) return 2;
    for(const f of this.turretFans())if(this.inFan(f,x,y))return 2;
    return faint;
  },
  // Field of view and of fire of a turret type placed at a cell.
  fanAt(type, x, y, dir) { return { x: x + 0.5, y: y + 0.5, a: dir * Math.PI / 2, half: this.tune.turretArc * RAD / 2, r: BUILD[type].range }; },
  fanOf(b) { return this.fanAt(b.type, b.x, b.y, b.dir); },
  // A machine gun runs without power but goes dark once it is empty; the arc tower needs the grid.
  watching(b) { return isTurret(b.type) && this.active(b) && (b.type === 'gun' ? b.nr + b.ar > 0 : this.power.sat >= 0.2 && this.power.supply > 0); },
  turretFans() {
    const k = Math.floor(this.t * 10); if (this._fans && this._fansAt === k && this._fansN === this.nextId) return this._fans;
    this._fansAt = k; this._fansN = this.nextId; this._fans = [];
    for (const b of this.buildings.values()) if (this.watching(b)) this._fans.push({ ...this.fanOf(b), id: b.id });
    return this._fans;
  },
  // Useful default for a new turret: towards the nearest gate into frozen land, or away from a relay that is being held.
  facing(x, y) {
    const at = (tx, ty) => { const dx = tx - x - 0.5, dy = ty - y - 0.5; return Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 0 : 2) : dy > 0 ? 1 : 3; };
    if (this._bub && !this.zones[this._bub.z].claimed && Math.hypot(this._bub.x - x - 0.5, this._bub.y - y - 0.5) <= this._bub.r + 1) {
      const e = this.enemies.find(q => q.k === 'boss' && Math.hypot(q.x - this._bub.x, q.y - this._bub.y) < 6); if (e) return at(e.x, e.y); // it is standing right there
      return at(2 * x + 1 - this._bub.x, 2 * y + 1 - this._bub.y);
    }
    let best = 0, bd = 1e9;
    for (const [gx, gy, w, h] of GATES) {
      const cx = gx + w / 2, cy = gy + h / 2, wide = w >= h, a = wide ? [cx, gy - 1] : [gx - 1, cy], b = wide ? [cx, gy + h + 1] : [gx + w + 1, cy], za = this.zones[this.zoneOf(...a)].claimed, zb = this.zones[this.zoneOf(...b)].claimed;
      const d = Math.hypot(cx - x, cy - y); if (za === zb || d >= bd) continue; bd = d; best = at(...(za ? b : a));
    }
    return best;
  },
  // Station lamps follow the generators; claimed sectors are lit by the heat grid.
  litZone(z) { return z ? this.zones[z].claimed : this.lamps > 0.5; },
  clearLine(x, y, x2, y2) { const d = Math.hypot(x2 - x, y2 - y); return d < 0.05 || cast(this.rock, x, y, Math.atan2(y2 - y, x2 - x), d) >= d - 0.02; },
  inFan(f, x, y, r = 0) {
    if(!f)return false;
    const dx = x - f.x, dy = y - f.y, d = Math.hypot(dx, dy); if (d > f.r + r) return false; if (d < 0.5) return this.clearLine(f.x,f.y,x,y);
    if (turn(Math.atan2(dy, dx), f.a) > f.half + (r ? Math.asin(Math.min(1, r / d)) * 0.8 : 0)) return false;
    if (this.clearLine(f.x, f.y, x, y)) return true; if (!r) return false;
    const u = -dy / d * r * 0.8, v = dx / d * r * 0.8; return this.clearLine(f.x, f.y, x + u, y + v) || this.clearLine(f.x, f.y, x - u, y - v);
  },
  // Close awareness, including the blind side. A wall always blocks the disc.
  closeFan(p = this.player) {
    return p.dead > 0 || this.inside(p) || !(this.tune.footGlow>0) ? null : { x:p.x,y:p.y,a:0,half:Math.PI,r:this.tune.footGlow, near:true };
  },
  canSee(x, y, r = 0, close = true) {
    if (this.cheat.reveal || this.relayLight(x,y) || this.litZone(this.zoneOf(x, y))) return true;
    for (const p of this.players) { const t = this.torch(p); if (this.inFan(t,x,y,r) || close && this.inFan(this.closeFan(p),x,y)) return true; }
    const h = this.helperFan(), q = this.truckFan(); if (h && this.inFan(h, x, y, r) || q && this.inFan(q, x, y, r)) return true;
    for (const f of this.turretFans()) if (this.inFan(f, x, y, r)) return true;
    return false;
  },
  sighted(e, close = true) { return this.grade(e)===2; },
  // Goods show only in the light or within arm's reach. Explored ground keeps its shape, not what lay on it.
  spots(o) { return this.cheat.reveal || this.players.some(p => !p.dead && Math.hypot(o.x - p.x, o.y - p.y) < 2.2 && this.clearLine(p.x,p.y,o.x,o.y)) || this.canSee(o.x, o.y, 0.4); },
  // Ground that has been seen at some point.
  isKnown(x, y) { const X = Math.floor(x), Y = Math.floor(y); return this.cheat.reveal || (X >= 0 && Y >= 0 && X < MAP_W && Y < MAP_H && this.known[Y * MAP_W + X] === 1); },
  learnDisc(x, y, r) { for (let j = Math.floor(y - r); j <= y + r; j++) for (let i = Math.floor(x - r); i <= x + r; i++) if (i >= 0 && j >= 0 && i < MAP_W && j < MAP_H && Math.hypot(i + 0.5 - x, j + 0.5 - y) <= r) this.known[j * MAP_W + i] = 1; },
  learnFan(f) {
    const L = outline(this.rock, f), n = L.length - 1;
    for (let i = 0; i <= n; i++) { const a = f.a - f.half + f.half * 2 * i / n, c = Math.cos(a), s = Math.sin(a), e = L[i] < f.r ? L[i] + 0.00001 : L[i]; for (let d = 0; d <= e+0.3999; d += 0.4) { const X = Math.floor(f.x + c * Math.min(d,e)), Y = Math.floor(f.y + s * Math.min(d,e)); if (X >= 0 && Y >= 0 && X < MAP_W && Y < MAP_H) this.known[Y * MAP_W + X] = 1; } }
  },
  updSight(dt) {
    // Lamps take a moment to come on and bridge a short gap in the coal supply.
    const on = this.power.supply > 0, was = this.lamps > 0.5; this.lampHold = on ? 2.5 : Math.max(0, (this.lampHold || 0) - dt);
    this.lamps = on ? Math.min(1, this.lamps + dt / 1.4) : this.lampHold > 0 ? this.lamps : Math.max(0, this.lamps - dt / 0.6);
    if (on && this.truck && this.lamps > 0.5) this.truck.lit = false;
    if (was !== this.lamps > 0.5) { const h = this.hq(); if (!was && h) this.cueAt('lampOn', h.x + 1.5, h.y + 1.5); this.lightsChanged(!was); }
    if ((this._learn = (this._learn || 0) - dt) > 0) return; this._learn = 0.1;
    let key = ''; for (let z = 0; z < 4; z++) key += this.litZone(z) ? 1 : 0;
    if (key !== this._litKey) { this._litKey = key; for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) if (key[this.zoneOf(x, y)] === '1') this.known[y * MAP_W + x] = 1; }
    if (this._bub) this.learnDisc(this._bub.x,this._bub.y,this._bub.r);
    for (const p of this.players) { const t = this.torch(p); const near=this.closeFan(p); if(near)this.learnFan(near);if(t)this.learnFan(t); }
    const h = this.helperFan(), q = this.truckFan(); if (h) this.learnFan(h); if (q) { this.learnFan(q); this.learnDisc(this.truckX() + 3, 36, 2.8); this.learnDisc(1.5,35.5,4); }
    for (const f of this.turretFans()) { const k = f.a + ',' + f.half + ',' + f.r, q = this._learnt || (this._learnt = {}); if (q[f.id] !== k) { q[f.id] = k; this.learnFan(f); } }
    const near = o => this.players.some(p => !p.dead && Math.hypot(o.x - p.x, o.y - p.y) < 2.6 && this.clearLine(p.x,p.y,o.x,o.y));
    for (const c of this.crates) if (!c.seen && (near(c) || this.canSee(c.x, c.y, 0.4))) c.seen = true;
    for (const d of this.drops) { if (d.bag) this.learnDisc(d.x, d.y, 2); if (!d.seen && (d.bag || near(d) || this.canSee(d.x, d.y, 0.3))) d.seen = true; }
  },
};
