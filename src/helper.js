// The escort lamp of a single-player shift. It lights the spot it is sent to, covers the player once they have
// been discovered, and can restart a wrecked rig a limited number of times. It never builds, repairs or carries.
// Mixed into Sim, so everything here stays headless, deterministic and serializable.
import { ENEMY } from './data.js';
import { COPY } from './copy.js';
import { cast } from './sight.js';

const JAM_SECONDS = 1.4;     // duration of a signal dropout
const REACH = 10;     // range of its gun, in tiles
const HOT = 4;        // seconds it keeps covering after the last sign of a fight
const RESTART = 2.5;  // seconds of work on a wrecked rig
const RECHARGE = 25;   // quiet seconds at the station until its restarts are back

export const newHelper = () => ({ x: 0, y: 0, ang: 0, on: false, order: null, left: 1, charge: 0, cd: 0, scan: 0, hot: -99 });

export const helperMethods = {
  // The lamp while it is on duty, otherwise null. It leaves only after a restart that has already begun.
  escort() { const h = this.helper; return h && h.on && (this.squad === 1 || this.player.saved) ? h : null; },
  // Sends the lamp to a point, or back to the player when the point is right next to them. Returns why not, or null.
  // It stops short of walls between the player and the point, so it cannot scout closed rooms.
  cmdHelper(x, y) {
    const h = this.escort(), p = this.player; if (!h) return COPY.helper.away; if (p.dead) return COPY.helper.busy;
    const mark=this.enemies.find(e=>e.mode!=='sleep'&&Math.hypot(e.x-x,e.y-y)<ENEMY[e.k].r+.25&&this.grade(e)===2);
    if(mark){ h.hot=this.t; h.focus=mark.id; h.scan=0; }
    const d = Math.hypot(x - p.x, y - p.y); if (d < 1.8) { h.order = null; return null; }
    const a = Math.atan2(y - p.y, x - p.x), far = Math.min(d, this.tune.helperReach), free = cast(this.rock, p.x, p.y, a, far), l = free < far ? Math.max(0.3, free - 0.6) : far;
    h.order = { x: p.x + Math.cos(a) * l, y: p.y + Math.sin(a) * l }; return null;
  },
  // Its light: a full circle, only at the ordered spot or over the rig it restarts, never on the way.
  helperFan() {
    const h = this.escort(), p = this.player, at = h && (p.saved ? p : h.order); if (!at || !p.saved && h.jam>this.t || Math.hypot(at.x - h.x, at.y - h.y) > 1) return null;
    return { x: h.x, y: h.y, a: 0, half: Math.PI, r: this.tune.helperLight*(h.warn>this.t?.64+.24*Math.sin(18*this.t):1) };
  },
  helperState() { const h = this.escort(); return !h ? 'away' : this.player.saved ? 'rescue' : h.jam>this.t?'jammed':h.warn>this.t?'signal':this.t - h.fired < 1.5 ? 'cover' : h.order ? 'light' : 'idle'; },
  // Called when the rig breaks down. True if the lamp takes over and nothing is lost.
  saveRig(p) {
    const h = this.escort(); if (!h || this.players.length > 1 || h.left < 1) return false;
    h.jam=h.warn=h.risk=0; h.left--; h.charge = 0; h.order = null; p.saved = true; p.dead = RESTART; p.use = 0; p.reload = 0; this.stats.rescues = (this.stats.rescues || 0) + 1; this.mark('rescue'); return true;
  },
  // The wrecked rig waits for the lamp to arrive.
  updSaved(p, dt) {
    const h = this.helper; p.vx = p.vy = 0; if (Math.hypot(h.x - p.x, h.y - p.y) < 1.2) p.dead -= dt; if (p.dead > 0) return;
    p.dead = 0; p.saved = false; p.guard = 2; p.hp = this.maxHp() * 0.4; p.air = Math.max(p.air, this.maxAir() * 0.35); p.hurt = 3; h.hot = -99;h.tg=0;
    this.cueAt('lampOn', p.x, p.y); this.say(h.left ? COPY.helper.restarted : COPY.helper.lastRestart, h.left ? 'good' : 'warn');
  },
  updHelper(dt) {
    const h = this.helper, p = this.player;
    if (!h.on && this.lamps > 0.5) { h.on = true; h.x = p.x; h.y = p.y - 1; h.left = this.tune.helperRescue; if (this.squad === 1) this.say(COPY.helper.ready, 'good'); } // stored at the station until it has power
    if (!this.escort()) { h.x = p.x; h.y = p.y; h.order = null; return; }
    // It keeps within reach: pulled along as the player walks off, called back once a wall comes between.
    if (h.order) { const ox = h.order.x - p.x, oy = h.order.y - p.y, od = Math.hypot(ox, oy), k = this.tune.helperReach / od; if (k < 1) h.order = this.clearLine(p.x, p.y, h.order.x, h.order.y) ? { x: p.x + ox * k, y: p.y + oy * k } : null; }
    const z=this.zoneOf(p.x,p.y), danger=(z>=2&&!this.zones[z].claimed)||p.heavyUntil>this.t||p.bossUntil>this.t;
    if(!p.dead&&danger&&!(h.nextJam>this.t)){
      h.risk=(h.risk||0)+dt*(p.bossUntil>this.t?2.8:p.heavyUntil>this.t?2:1);
      if(h.risk>9+3*Math.sin((h.jams||0)*7+this.seed)){
        h.risk=0; h.jams=(h.jams||0)+1; h.warn=this.t+.6;h.nextJam=this.t+14;
        this.cueAt('signal',h.x,h.y);
      }
    } else h.risk=0;
    if(h.warn&&h.warn<=this.t){ h.warn=0;if(danger&&!p.dead){h.jam=this.t+JAM_SECONDS;h.tg=0;} }
    const busy = p.saved, to = busy ? p : h.order || { x: p.x - Math.cos(p.ang) * 2.1, y: p.y - Math.sin(p.ang) * 1.7 + 0.2 };
    const dx = to.x - h.x, dy = to.y - h.y, d = Math.hypot(dx, dy), m = Math.min(d, Math.min(busy ? 15 : 13, d * 5 + 0.3) * dt); if (d > 0.01) { h.x += dx / d * m; h.y += dy / d * m; }
    if (h.order) { const k = this.tune.helperReach / Math.hypot(h.x - p.x, h.y - p.y); if (k < 1) { h.x = p.x + (h.x - p.x) * k; h.y = p.y + (h.y - p.y) * k; } } // it must not trail behind either: the light ends ten tiles from the player
    if (!p.dead && h.left < this.tune.helperRescue && this.nearHq() && p.hurt <= 0) { if ((h.charge += dt) >= RECHARGE) { h.charge = 0; h.left = this.tune.helperRescue; } } else h.charge = 0;
    if (h.left > this.tune.helperRescue) h.left = this.tune.helperRescue;
    h.cd -= dt; if (busy || p.dead || h.jam>this.t || this.cheat.freeze) return;
    // It holds its fire until the player opened up, was hit, or a clear target was marked.
    if ((h.scan -= dt) <= 0) {
      h.scan = 0.15;
      if (this.t - p.shotT < 1 || this.t - p.hitT < 1) { h.hot = this.t; h.focus=0; }
      h.tg = 0; if (this.t - h.hot < HOT) { let bd = 1e9; for (const e of this.enemies) { const q = e.id===h.focus?-1:Math.hypot(e.x - p.x, e.y - p.y); if (e.mode !== 'sleep' && e.hp > 0 && q < bd && Math.hypot(e.x - h.x, e.y - h.y) < REACH && this.grade(e)===2 && this.clearLine(h.x, h.y, e.x, e.y)) { bd = q; h.tg = e.id; } } }
    }
    const e = h.tg && h.cd <= 0 && this.enemies.find(q => q.id === h.tg && q.hp > 0 && this.grade(q)===2 && this.clearLine(h.x,h.y,q.x,q.y)); if (!e) return; // only what the light is really on, and only as long as it is
    const a = Math.atan2(e.y - h.y, e.x - h.x); h.cd = 0.25; h.ang = a; h.fired = this.t; this.cueAt('turret', h.x, h.y);
    this.bullets.push({ x: h.x + Math.cos(a) * 0.3, y: h.y + Math.sin(a) * 0.3, vx: Math.cos(a) * 24, vy: Math.sin(a) * 24, t: REACH / 24 + 0.05, dmg: this.tune.helperDmg, ap: 0, foe: false });
  },
};
