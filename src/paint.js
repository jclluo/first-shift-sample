// Vector sprites for First Shift, drawn on canvas in "art units" (16 per map tile) and rasterised at K pixels per unit.
// Convention for animated sprites: frame 0 is idle, frames 1..n loop while working.
// player, runner, smelter, relay and rifle here are fallbacks: a file in assets/sprites replaces them.
export const K = 6;
export const C = {
  ink: '#16262e', ivory: '#ece3cd', ivoryD: '#cbbfa3', ivoryL: '#fbf6e8', red: '#d94f2b', redD: '#a93519', redL: '#f07c50',
  brass: '#c9943a', brassD: '#8a5f20', brassL: '#f3d083', amber: '#f7b63f', amberL: '#ffeab0', petrol: '#24485a', petrolL: '#3f7086',
  iron: '#56595c', ironD: '#363b40', ironL: '#8b9194', slate: '#5f7a8a', slateD: '#3d5563', slateL: '#9db4c0', frost: '#dce7ee', warn: '#e2383a', green: '#7da63c', greenL: '#b4d25c',
};
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.round(w * K); c.height = Math.round(h * K); return c; };
const LW = 1.05;

class Pen {
  constructor(w, h) { this.c = mk(w, h); this.g = this.c.getContext('2d'); this.g.scale(K, K); this.g.lineJoin = 'round'; this.g.lineCap = 'round'; }
  path(f) { this.g.beginPath(); f(this.g); return this; }
  ink(w = LW, c = C.ink) { this.g.lineWidth = w; this.g.strokeStyle = c; this.g.stroke(); return this; }
  fill(c) { this.g.fillStyle = c; this.g.fill(); return this; }
  rr(x, y, w, h, r, fill, lw = LW, stroke = C.ink) { this.g.beginPath(); this.g.roundRect(x, y, w, h, r); if (fill) this.fill(fill); if (lw) this.ink(lw, stroke); return this; }
  // Flat rectangle without outline.
  r(x, y, w, h, c) { this.g.fillStyle = c; this.g.fillRect(x, y, w, h); return this; }
  o(x, y, rx, ry, fill, lw = LW, stroke = C.ink) { this.g.beginPath(); this.g.ellipse(x, y, rx, ry, 0, 0, 7); if (fill) this.fill(fill); if (lw) this.ink(lw, stroke); return this; }
  poly(p, fill, lw = LW, stroke = C.ink) { this.g.beginPath(); p.forEach((q, i) => (i ? this.g.lineTo(q[0], q[1]) : this.g.moveTo(q[0], q[1]))); this.g.closePath(); if (fill) this.fill(fill); if (lw) this.ink(lw, stroke); return this; }
  l(p, c, w = LW) { this.g.beginPath(); p.forEach((q, i) => (i ? this.g.lineTo(q[0], q[1]) : this.g.moveTo(q[0], q[1]))); return this.ink(w, c); }
  tube(p, w, s = [C.brassD, C.brass, C.brassL]) { this.l(p, C.ink, w + 1.7); this.l(p, s[1], w); this.g.save(); this.g.translate(-w * 0.16, -w * 0.18); this.l(p, s[2], w * 0.28); this.g.restore(); return this; }
  rivet(x, y, c = C.brassL) { return this.o(x, y, 0.75, 0.75, c, 0.4); }
  // Body seen from above and in front: roof area on top, front face of height f below it.
  block(x, y, w, h, f, top, face, r = 1.6) { this.rr(x, y, w, h, r, face); this.rr(x, y, w, h - f, r, top); this.g.save(); this.path(g => g.roundRect(x, y, w, h - f, r)); this.g.clip(); this.l([[x + 1.2, y + h - f - 1], [x + 1.2, y + 1.4], [x + w - 2, y + 1.4]], 'rgba(255,255,255,.55)', 0.9); this.g.restore(); return this; }
  // Municipal emblem: half sun above three lines.
  sun(x, y, s, c = C.red) { this.g.beginPath(); this.g.arc(x, y, s, Math.PI, 0); this.g.closePath(); this.fill(c); for (let i = 0; i < 2; i++) this.r(x - s, y + s * (0.22 + i * 0.36), s * 2, s * 0.18, c); return this; }
  gear(x, y, r, n, a, c, cl) { this.g.beginPath(); for (let i = 0; i < n * 4; i++) { const t = a + i / (n * 4) * Math.PI * 2, q = i % 4 < 2 ? r : r * 0.76; this.g.lineTo(x + Math.cos(t) * q, y + Math.sin(t) * q); } this.g.closePath(); this.fill(c).ink(); this.o(x, y, r * 0.45, r * 0.45, cl, 0.8); this.o(x, y, r * 0.16, r * 0.16, C.ink, 0); return this; }
  haz(x, y, w, h) { this.g.save(); this.g.beginPath(); this.g.rect(x, y, w, h); this.g.clip(); this.r(x, y, w, h, C.amber); for (let i = -h; i < w; i += 4) this.poly([[x + i, y + h], [x + i + h, y], [x + i + h + 2, y], [x + i + 2, y + h]], C.ink, 0); this.g.restore(); this.g.beginPath(); this.g.rect(x, y, w, h); return this.ink(0.8); }
  snow(x, y, w, d = 2) { this.g.beginPath(); this.g.moveTo(x, y + d * 0.6); const n = Math.max(2, Math.round(w / 3)); for (let i = 0; i < n; i++) this.g.quadraticCurveTo(x + (i + 0.5) * w / n, y - d * (0.5 + (i * 7 % 3) * 0.25), x + (i + 1) * w / n, y + d * 0.4); this.g.lineTo(x + w, y + d); for (let i = n; i > 0; i--) this.g.quadraticCurveTo(x + (i - 0.5) * w / n, y + d * (1.4 + (i * 5 % 3) * 0.4), x + (i - 1) * w / n, y + d); this.g.closePath(); this.fill('#f1f6f9').ink(0.7, '#5d7688'); return this; }
}
// Matte paper tooth and paint wear, applied inside the sprite only.
let grain = null;
export function grainTile() {
  if (grain) return grain; grain = document.createElement('canvas'); grain.width = grain.height = 128; const g = grain.getContext('2d'), d = g.createImageData(128, 128); let s = 7;
  for (let i = 0; i < d.data.length; i += 4) { s = (s * 16807) % 2147483647; const v = s / 2147483647; d.data[i] = d.data[i + 1] = d.data[i + 2] = v < 0.5 ? 20 : 255; d.data[i + 3] = Math.abs(v - 0.5) * 34; }
  g.putImageData(d, 0, 0); return grain;
}
function finish(p) { const g = p.g; g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-atop'; g.fillStyle = g.createPattern(grainTile(), 'repeat'); g.fillRect(0, 0, p.c.width, p.c.height); g.restore(); return p.c; }
const frames = (n, w, h, f) => ({ w, h, f: Array.from({ length: n }, (_, i) => { const p = new Pen(w, h); f(p, i); return finish(p); }) });
const one = (w, h, f) => frames(1, w, h, f);

// ---------- items ----------
function items() {
  const A = {}, it = (k, f) => { A['item_' + k] = one(12, 12, f); };
  const ore = (a, b, c) => p => { p.poly([[1.2, 8], [2.6, 4.6], [5.4, 3.6], [7, 6.4], [6, 10], [2.6, 10.6]], a); p.poly([[6, 9.6], [6.6, 4], [9, 2.2], [11, 5], [10.6, 9.6], [8, 10.8]], b); p.poly([[7.4, 5], [9, 3.4], [9.8, 5.2]], c, 0); p.poly([[2.6, 7], [3.6, 5.2], [5, 5.2]], c, 0); };
  const bar = (a, b, c) => p => { p.poly([[0.9, 9.6], [2.6, 4], [9.4, 4], [11.1, 9.6]], b); p.poly([[2.6, 4], [9.4, 4], [8.6, 6.6], [3.4, 6.6]], c, 0.8); p.l([[3.4, 8.4], [6, 8.4]], a, 0.7); };
  it('iron_ore', ore('#6f8592', '#8ba0ab', '#c9d6dc')); it('copper_ore', ore('#9c5526', '#bf6e35', '#f2a873')); it('coal', ore('#2d333a', '#3d454d', '#7d8790'));
  it('iron', p => { p.poly([[1, 9.4], [2.8, 3.4], [11, 3.4], [9.4, 9.4]], '#aebac0'); p.poly([[2.4, 7.2], [3.4, 4.4], [9.6, 4.4], [8.8, 7.2]], '#dbe3e6', 0.7); p.l([[1.2, 10.4], [9.2, 10.4]], C.ink, 1.2); });
  it('copper', bar('#8f4a1f', '#cb7239', '#f5ab74')); it('alloy', bar('#33505f', '#5f8ca0', '#b9dbe6'));
  const shell = (x, a, b) => p => { p.rr(x, 4.4, 3.8, 6.4, 0.6, a, 0.9); p.path(g => { g.moveTo(x, 4.4); g.quadraticCurveTo(x + 1.9, -0.6, x + 3.8, 4.4); g.closePath(); }).fill(b).ink(0.9); };
  it('ammo', p => { shell(1.4, C.brass, C.brassL)(p); shell(6.6, C.brass, C.brassL)(p); }); it('ap', p => { shell(1.4, C.red, C.ironL)(p); shell(6.6, C.red, C.ironL)(p); });
  it('circuit', p => { p.rr(1, 2, 10, 8, 1, '#3e7f63'); p.rr(4, 4, 4, 4, 0.5, C.ink, 0); for (const x of [2.4, 9]) for (const y of [3.4, 5.6, 7.8]) p.r(x, y, 1, 1, C.brassL); });
  it('filter', p => { p.rr(3, 1.4, 6, 9.4, 1, C.brass); for (const y of [4, 6, 8]) for (const x of [4.6, 6, 7.4]) p.o(x, y, 0.5, 0.5, C.ink, 0); p.r(3.4, 1.8, 5.2, 0.9, C.brassL); });
  it('scrap', p => { p.poly([[1, 9.6], [3.6, 2], [6, 3], [4.6, 10.4]], '#7f93a0'); p.poly([[5, 9.8], [6.4, 5], [11, 4], [10.4, 8]], '#5f7480'); p.o(8, 6.8, 0.9, 0.9, C.ink, 0); });
  it('core', p => { p.gear(6, 6, 5, 7, 0.2, C.red, C.amberL); });
  it('data', p => { p.rr(1.4, 2, 9.2, 8, 0.8, C.ivory); p.r(3, 3.6, 6, 1, C.petrol); p.r(3, 5.4, 4.6, 0.8, C.petrolL); p.r(3, 7, 5.4, 0.8, C.petrolL); p.o(9, 8.4, 1, 1, C.red, 0); });
  it('catalyst', p => { p.rr(4.4, 1, 3.2, 3, 0.4, C.brass, 0.8); p.path(g => { g.moveTo(4.6, 4); g.lineTo(1.8, 9); g.quadraticCurveTo(2, 11, 4, 11); g.lineTo(8, 11); g.quadraticCurveTo(10, 11, 10.2, 9); g.lineTo(7.4, 4); g.closePath(); }).fill('#58aeb0').ink(); p.l([[4.4, 6.6], [3.4, 8.8]], '#d6f3ee', 0.9); });
  it('relay_kit', p => { p.rr(1, 5.4, 10, 5.4, 0.8, C.ivory); p.r(1.6, 7.4, 8.8, 1.3, C.red); p.rr(4.2, 0.9, 3.6, 4.6, 1.4, C.amber); p.l([[5.4, 2], [5.4, 4]], C.amberL, 0.9); });
  it('purifier', p => { p.rr(1, 1, 10, 10, 1.4, C.ivory); p.o(6, 6, 3.6, 3.6, C.brass); p.o(6, 6, 2.1, 2.1, C.amberL, 0.7); });
  return A;
}
function glyphs() {
  const A = {}, it = (k, f) => { A['ic_' + k] = one(12, 12, f); };
  it('hp', p => { p.gear(6, 6, 5, 6, 0, C.red, C.ivory); });
  it('air', p => { p.rr(3, 2.6, 6, 8, 1, C.brass); p.rr(4.4, 0.9, 3.2, 1.9, 0.4, C.ironL, 0.8); for (const y of [5, 7, 9]) for (const x of [4.6, 6, 7.4]) p.o(x, y, 0.5, 0.5, C.ink, 0); });
  it('alert', p => { p.poly([[6, 1.2], [11, 10.4], [1, 10.4]], C.amber); p.l([[6, 4.6], [6, 7]], C.ink, 1.4); p.o(6, 8.9, 0.8, 0.8, C.ink, 0); });
  it('bag', p => { p.rr(3.6, 1.2, 4.8, 3, 1, null, 1.2); p.rr(1.4, 3.2, 9.2, 7.6, 1.2, C.red); p.rr(1.4, 3.2, 9.2, 3, 1, C.redL, 0.8); p.r(5.2, 5.2, 1.6, 2.4, C.brassL); });
  it('power', p => { p.poly([[7.4, 0.9], [2, 7], [5.4, 7], [4.4, 11.2], [10, 4.8], [6.6, 4.8]], C.amber); });
  it('skull', p => { p.rr(1.4, 3, 9.2, 6.4, 1.6, C.slate); p.r(2.8, 5, 6.4, 1.8, C.ink); p.r(4.6, 5.3, 2.8, 1.2, C.warn); p.l([[3, 10.6], [9, 10.6]], C.ink, 1.4); });
  it('lock', p => { p.path(g => g.arc(6, 5, 2.6, Math.PI, 0)).ink(1.5); p.rr(2.4, 5, 7.2, 5.8, 1, C.brass); p.r(5.4, 7, 1.2, 2, C.ink); });
  it('flag', p => { p.l([[3, 1.2], [3, 11]], C.ink, 1.4); p.poly([[3, 1.6], [10.6, 3.4], [3, 6.8]], C.red); });
  it('del', p => { p.l([[2.4, 2.4], [9.6, 9.6]], C.ink, 3.6); p.l([[9.6, 2.4], [2.4, 9.6]], C.ink, 3.6); p.l([[2.4, 2.4], [9.6, 9.6]], C.red, 1.9); p.l([[9.6, 2.4], [2.4, 9.6]], C.red, 1.9); });
  return A;
}

// ---------- machines ----------
const foot = (p, w, h) => p.rr(1, h - 5, w - 2, 4.4, 0.8, C.iron);
function machines() {
  const A = {};
  A.miner = frames(5, 32, 34, (p, f) => {
    foot(p, 32, 34); p.block(1, 2, 30, 30, 5, C.ivory, C.ivoryD); p.haz(3, 27.6, 26, 3); p.o(16, 14.6, 10.4, 10, C.ironD); p.o(16, 15.6, 8.6, 8, '#22201d', 0);
    const a0 = f * Math.PI / 6; for (let b = 0; b < 3; b++) { const a = a0 + b * Math.PI * 2 / 3, x = Math.cos(a), y = Math.sin(a); p.poly([[16 + y * 1.8, 14.6 - x * 1.8], [16 + x * 8.6 + y, 14.6 + y * 8.2 - x], [16 + x * 8.6 - y * 2, 14.6 + y * 8.2 + x * 2], [16 - y * 1.8, 14.6 + x * 1.8]], C.brass, 0.8); }
    p.o(16, 14.6, 3.2, 3.1, C.red); p.o(15.2, 13.8, 1, 0.9, C.redL, 0); for (const x of [3.6, 28.4]) for (const y of [4.6, 24.4]) p.rivet(x, y);
  });
  A.smelter = frames(3, 34, 42, (p, f) => {
    foot(p, 34, 42); p.block(2, 14, 30, 26, 14, C.ivory, C.ivoryD); p.r(2.6, 34, 28.8, 5.4, C.red); p.rr(5, 3, 9, 16, 1.6, C.iron); p.o(9.5, 4, 4.5, 2, C.ink); for (const y of [9, 13]) p.r(5.6, y, 7.8, 1.2, C.brass);
    p.path(g => { g.moveTo(13, 39.4); g.lineTo(13, 31); g.quadraticCurveTo(18.5, 25.6, 24, 31); g.lineTo(24, 39.4); g.closePath(); }).fill(f ? '#f08a2c' : '#2c211c').ink(1.3); if (f) p.path(g => { g.moveTo(14.4, 39); g.quadraticCurveTo(15, 32 + f, 18.4, 31 - f); g.quadraticCurveTo(22, 34, 22.6, 39); g.closePath(); }).fill(C.amberL);
    for (let i = 0; i < 4; i++) p.l([[20 + i * 2.4, 17], [20 + i * 2.4, 22]], C.ink, 0.9); p.sun(8.4, 32.4, 2.8); p.tube([[29, 17], [29, 9], [24, 9], [24, 14]], 2.2);
  });
  A.generator = frames(5, 32, 36, (p, f) => {
    foot(p, 32, 36); p.block(1, 6, 30, 28, 7, C.ivory, C.ivoryD); p.rr(3, 3, 13, 24, 5.4, C.red); p.rr(4.6, 4.6, 3, 20, 1.5, C.redL, 0); for (const y of [9, 15, 21]) p.r(3.4, y, 12.2, 1.4, C.brass);
    p.gear(23.4, 14.6, 6.6, 6, f * Math.PI / 12, C.iron, C.brass); p.rr(18, 23.6, 11, 7.4, 1, f ? '#5a3a10' : C.ironD); p.poly([[24.6, 24], [21, 28], [23.4, 28], [22.6, 30.6], [26.4, 26.8], [24, 26.8]], f ? (f % 2 ? C.amberL : C.amber) : C.iron, 0); p.tube([[9.5, 27], [9.5, 31], [16, 31]], 1.8);
  });
  A.assembler = frames(5, 32, 40, (p, f) => {
    const d = [0, 0, 2, 4, 2][f]; foot(p, 32, 40); p.block(1, 14, 30, 24, 6, C.ivory, C.ivoryD); p.rr(6, 16, 20, 15, 1, C.ironD); p.rr(9, 12 + d, 14, 6, 1, C.brass); for (const x of [3, 24]) p.rr(x, 9, 5, 20, 1, C.brass);
    p.block(2, 1.4, 28, 13, 4.4, C.ivory, C.red); p.sun(8, 7.6, 2.6); p.o(24.6, 5.8, 1.7, 1.6, f ? C.amber : C.ironD, 0.8); p.haz(6, 33.4, 20, 2.8); p.tube([[13, 5], [13, 0.8], [19, 0.8], [19, 5]], 1.6);
  });
  A.salvager = frames(5, 32, 40, (p, f) => {
    const y = 12 + [0, 1, 4, 7, 4][f], o = [2, 2, 1, 0, 0][f]; for (const x of [1, 26]) { p.rr(x, 8, 5, 30, 1, C.red); p.r(x + 0.8, 9, 1, 26, C.redL); p.rr(x - 0.4, 35, 5.8, 4, 0.8, C.iron); } p.l([[4, 30], [28, 30]], C.ink, 2.6); p.l([[4, 30], [28, 30]], C.iron, 1.2);
    p.l([[16, 10], [16, y + 4]], C.ink, 2.6); p.l([[16, 10], [16, y + 4]], C.ironL, 1.2); p.rr(10.4, y + 3, 11.2, 5, 1, C.brass); for (const s of [-1, 1]) p.poly([[16 + s * 5, y + 8], [16 + s * (7 + o), y + 12], [16 + s * (3 + o), y + 17], [16 + s * (4.4 + o), y + 12]], C.ironL, 0.9);
    p.block(0.8, 2, 30.4, 10, 4, C.ivory, C.red); p.haz(4, 9, 24, 2.4); p.o(16, 5, 1.7, 1.5, C.amber, 0.8);
  });
  A.drone = frames(5, 32, 34, (p, f) => { foot(p, 32, 34); p.block(1, 2, 30, 30, 4.4, C.ivory, C.ivoryD); p.o(16, 14.6, 11, 10.4, C.petrol); p.o(16, 14.6, 9, 8.4, null, 0.9, C.ivory); p.sun(16, 16, 4.6, C.ivory); [[4, 5], [28, 5], [28, 25], [4, 25]].forEach(([x, y], i) => p.o(x, y, 1.5, 1.4, f && (f - 1) === i ? C.amber : C.ironD, 0.7)); });
  A.relay = frames(2, 32, 58, (p, f) => {
    for (const [x, y] of [[4, 50], [28, 50], [8, 55], [24, 55]]) { p.tube([[16, 44], [x, y]], 2.2); p.rr(x - 3, y - 1, 6, 3.4, 0.8, C.brassD); }
    p.tube([[16, 46], [16, 22]], 3.4); p.rr(12, 40, 8, 7, 1, C.brass); p.rr(18, 28, 6, 7, 0.8, C.ivory); p.rr(12, 20, 8, 3, 0.8, C.brass); p.rr(10, 6, 12, 14, 4, f ? C.amber : '#6d6a58'); if (f) p.rr(12, 8, 5, 9, 2.4, C.amberL, 0); for (const x of [13, 16, 19]) p.l([[x, 6.4], [x, 19.6]], C.ink, 0.7); p.l([[10, 13], [22, 13]], C.brass, 1.3); p.rr(11, 3, 10, 4, 1.6, C.brass); p.o(16, 2, 1.4, 1.2, C.brass, 0.8);
  });
  A.junction = one(16, 16, p => { p.rr(0.6, 0.6, 14.8, 14.8, 1.6, C.ivory); p.r(1.1, 5, 13.8, 6, C.ironD); p.r(5, 1.1, 6, 13.8, C.ironD); p.rr(5.4, 5.4, 5.2, 5.2, 1, C.brass, 0.8); });
  A.router = one(16, 16, p => { p.rr(0.6, 0.6, 14.8, 14.8, 1.6, C.ivory); p.o(8, 8, 5.6, 5.6, C.ironD); p.o(8, 8, 3.4, 3.4, C.brass, 0.8); for (const [x, y] of [[8, 2], [14, 8], [8, 14], [2, 8]]) p.o(x, y, 0.9, 0.9, C.red, 0); });
  A.sorter = one(16, 16, p => { p.rr(0.6, 0.6, 14.8, 14.8, 1.6, C.ivory); p.rr(2.4, 2.4, 11.2, 11.2, 1, C.petrol); p.poly([[4, 4.4], [12, 4.4], [9, 9], [9, 12.4], [7, 12.4], [7, 9]], C.brassL, 0.7); });
  A.unloader = one(16, 16, p => { p.rr(0.6, 0.6, 14.8, 14.8, 1.6, C.red); p.rr(2.6, 2.6, 10.8, 10.8, 1, C.ironD); p.l([[4, 14.2], [12, 14.2]], C.brassL, 0.9); });
  A.gun = one(16, 18, p => { p.rr(1, 12, 14, 5.4, 1, C.iron); p.block(1, 2, 14, 14, 3.4, C.ivory, C.red); p.o(8, 7.4, 5.4, 4.8, C.ironD); });
  A.gun_barrel = one(20, 10, p => { p.rr(8, 1.8, 10.4, 2.6, 0.6, C.ironL, 0.9); p.rr(8, 5.6, 10.4, 2.6, 0.6, C.iron, 0.9); p.rr(1, 1, 9, 8, 2, C.red); p.rr(2.4, 2, 5, 2, 1, C.redL, 0); p.r(16, 1.6, 1.4, 6.8, C.brass); });
  A.arc = frames(3, 16, 26, (p, f) => { p.block(1, 14, 14, 11, 4, C.ivory, C.ivoryD); for (const [y, w] of [[15, 9], [11.6, 8], [8.2, 7]]) p.rr(8 - w / 2, y, w, 3, 1.4, C.brass, 0.9); p.o(8, 5, 3.8, 3.6, '#4f9ca6'); p.o(7, 4, 1.4, 1.2, '#d9f6f4', 0); if (f) { p.l(f === 1 ? [[1.4, 2], [4, 4], [2.6, 5.6], [5.4, 6]] : [[14.6, 1.6], [12.4, 4], [13.8, 5.6], [10.6, 6]], '#c8fbf6', 0.9); } });
  A.repair = frames(3, 16, 18, (p, f) => { p.block(1, 2, 14, 15, 4, C.ivory, C.petrol); p.o(8, 7.4, 4.6, 4.2, f === 2 ? C.amber : C.brass); p.r(7, 4.6, 2, 5.6, C.ink); p.r(5.2, 6.4, 5.6, 2, C.ink); });
  A.wall = one(16, 20, p => { p.block(0.6, 1.4, 14.8, 18, 6, '#c9c0ad', '#8d8676', 1); p.l([[3, 16.4], [13, 16.4]], '#6e685b', 0.8); p.rivet(3, 4.4, C.ironL); p.rivet(13, 4.4, C.ironL); });
  A.hq = one(52, 62, p => {
    p.rr(2, 54, 48, 6, 1, C.iron); p.block(2, 12, 48, 46, 22, C.ivory, C.ivoryD); p.rr(6, 40, 20, 17, 1, C.ironD); for (let i = 0; i < 3; i++) p.r(6.6, 40.6 + i * 2.4, 18.8, 1.7, i % 2 ? C.redD : C.red); p.rr(8, 50, 7, 6, 0.4, '#cb7239', 0.8); p.rr(16.4, 51, 7, 5, 0.4, '#c3ced2', 0.8);
    for (const x of [30, 39.6]) { p.rr(x, 40, 7.6, 9, 0.6, C.amber); p.l([[x + 3.8, 40], [x + 3.8, 49]], C.ink, 0.8); p.l([[x, 44.4], [x + 7.6, 44.4]], C.ink, 0.8); } p.r(29.4, 52, 18.6, 2.6, C.red);
    p.sun(16, 27, 6.6); p.o(38, 24, 6, 5.4, C.iron); p.o(38, 23.4, 3.8, 3.2, C.ink, 0); p.l([[34.4, 21], [41.4, 26]], C.ironL, 1); p.l([[41.4, 21], [34.4, 26]], C.ironL, 1);
    p.tube([[49, 50], [49, 8], [28, 8], [28, 14]], 2.8); p.rr(5, 3, 8, 14, 1.4, C.iron); p.o(9, 4, 4, 1.7, C.ink); p.r(5.6, 9, 6.8, 1.4, C.red); p.l([[21, 16], [21, 3]], C.ink, 1.3); p.o(21, 2.6, 1.6, 1.4, C.red, 0.8);
  });
  return A;
}

// ---------- characters and props ----------
function actors() {
  const A = {};
  A.runner = frames(3, 30, 18, (p, f) => { for (let i = 0; i < 1; i++) { p.rr(2, 10, 17, 7, 3.4, C.ironD); for (let k = 0; k < 4; k++) p.o(4.8 + k * 3.9, 13.6, 1.5, 1.5, C.ironL, 0.7); } p.block(2.6, 2, 16.6, 10, 4, C.slateL, C.slate); p.r(13.4, 8.4, 4.6, 1.7, C.warn); for (const s of [0, 1]) p.poly([[19, 8 + s * 2], [24, 5 + s * 6 - f], [29, 8 + s * 2.4], [24, 8 + s * 3 - f * 0.4], [20, 10 + s * 2]], C.ironL, 0.9); p.snow(4, 2, 9, 1.4); });
  A.spitter = frames(3, 26, 24, (p, f) => { p.rr(2, 16, 21, 7, 3.4, C.ironD); for (let k = 0; k < 4; k++) p.o(5.4 + k * 4.8, 19.6, 1.7, 1.7, C.ironL, 0.7); p.rr(3, 9, 18, 9, 1.6, C.slate); p.o(9, 7.4 + (f === 1 ? 0.5 : 0), 6.4, 6, C.frost); p.o(7, 5.4, 1.9, 1.4, '#fff', 0); p.r(3.2, 7.4, 11.6, 1.2, C.slateD); p.rr(16, 6, 8.6, 4.4, 1.2, C.ironL); p.r(22, 5.6, 1.6, 5.2, '#4f9ca6'); p.r(14.4, 12.4, 4.6, 1.7, C.warn); });
  A.brute = frames(3, 40, 34, (p, f) => { p.rr(2, 23, 32, 10, 5, C.ironD); for (let k = 0; k < 5; k++) p.o(7 + k * 5.6, 28.2, 2.3, 2.3, C.ironL, 0.8); p.block(3, 5, 28, 21, 8, C.slateL, C.slate); p.r(5, 20, 8, 3, C.ivory); p.l([[7, 23], [9.4, 20]], C.slateD, 1.2); p.l([[10, 23], [12.4, 20]], C.slateD, 1.2); p.r(20, 20, 8, 2.4, C.warn); for (const x of [8, 22]) p.o(x, 4.6, 1.7, 1.9, C.warn, 0.8); p.tube([[26, 12], [33, 9 + f * 0.5], [35, 14]], 3, [C.slateD, C.slate, C.slateL]); p.rr(31, 13 + f * 0.6, 8, 10, 1, C.iron); p.poly([[33, 23 + f * 0.6], [37, 23 + f * 0.6], [35, 30 + f * 0.4]], C.ironL, 0.9); p.snow(6, 5, 14, 2); });
  A.boss = frames(3, 60, 60, (p, f) => { for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + f * 0.05; p.tube([[30 + Math.cos(a) * 18, 30 + Math.sin(a) * 17], [30 + Math.cos(a) * 26, 30 + Math.sin(a) * 25]], 4, [C.slateD, C.slate, C.slateL]); } p.o(30, 31, 22, 21, C.slateD); p.o(30, 28, 21, 19, C.slateL); p.o(30, 29, 14, 12.4, C.ironD); p.o(30, 29, 9 + f * 0.7, 8 + f * 0.6, C.warn); p.o(27, 26, 2.6, 2, '#ffb5a8', 0); for (let i = 0; i < 4; i++) p.r(21 + i * 5, 44, 2.6, 4, C.warn); p.snow(16, 11, 28, 3); });
  A.player = frames(3, 20, 26, (p, f) => { const o = f === 1 ? 1.4 : f === 2 ? -1.4 : 0; p.rr(4, 21 - Math.max(0, o), 5.6, 4.4, 1.4, '#7a5a3a'); p.rr(10.6, 21 - Math.max(0, -o), 5.6, 4.4, 1.4, '#7a5a3a'); p.rr(1, 11, 4, 7, 1, C.red); p.rr(4.4, 11, 9, 9, 1.6, C.petrol); p.rr(3, 2, 14, 10, 3, C.ivory); p.path(g => { g.moveTo(3, 6); g.quadraticCurveTo(4, 0.8, 10, 0.8); g.quadraticCurveTo(16, 1, 17, 5); g.lineTo(19.4, 6.4); g.closePath(); }).fill(C.red).ink(); p.o(14, 8.4, 2.8, 2.8, C.amber); });
  // Rivet carbine: grip at 27 % of the length, muzzle to the right.
  A.rifle = one(26, 10, p => {
    p.poly([[0.8, 3], [7, 2.6], [8, 5.8], [6, 7], [1.4, 8]], '#9a6438'); p.l([[2, 4.2], [6.4, 3.8]], '#c98f57', 0.8);
    p.rr(17, 3.4, 8, 2.4, 0.6, C.ironL); p.rr(16, 2.6, 2.4, 4, 0.5, C.brass, 0.9); p.rr(22.6, 2.6, 2.6, 4, 0.6, C.iron, 0.9); p.rr(7, 2, 10, 4.8, 0.9, C.iron); p.r(8, 2.8, 8, 0.9, C.ironL); p.rr(11, 6, 4.6, 3.4, 1.2, C.red, 0.9); p.rr(10, 0.7, 3.6, 1.7, 0.4, C.brass, 0.8); for (const x of [8.6, 15.4]) p.rivet(x, 5.2);
  });
  A.crate = one(20, 20, p => { p.block(1, 2, 18, 17, 8, '#b98a55', '#8f6639', 1); p.l([[1.6, 15], [18.4, 15]], C.ink, 0.8); p.r(3, 11.4, 2, 7, C.ironL); p.r(15, 11.4, 2, 7, C.ironL); p.sun(10, 7.6, 2.8, C.redD); });
  A.safe = one(24, 26, p => { p.rr(3, 22, 4, 3.4, 0.6, C.iron); p.rr(17, 22, 4, 3.4, 0.6, C.iron); p.block(1, 2, 22, 21, 14, C.slateL, C.slate); p.o(12, 15.6, 4.6, 4.6, C.brass); p.l([[12, 12], [12, 19]], C.ink, 1); p.l([[8.6, 15.6], [15.4, 15.6]], C.ink, 1); });
  A.lostbag = one(18, 18, p => { p.tube([[3, 16], [3, 3], [15, 3], [15, 16]], 1.5); p.rr(3.6, 5, 10.8, 11, 1.6, C.red); p.rr(3.6, 5, 10.8, 4, 1.4, C.redL, 0.8); p.r(8, 8, 2, 3.4, C.brassL); });
  A.nest = frames(3, 56, 48, (p, f) => { p.rr(3, 38, 50, 8, 1.4, C.slateD); p.block(4, 6, 48, 36, 20, C.slateL, C.slate); p.rr(14, 24, 28, 17, 1, C.ink); for (let i = 0; i < 4; i++) p.r(14.8, 25 + i * 2.6, 26.4, 1.7, C.slateD); p.haz(14, 38.4, 28, 2.6); for (const x of [9, 47]) p.o(x, 27, 2.6, 2.6, f ? C.warn : '#7a2426'); p.tube([[8, 14], [8, 3], [22, 3], [22, 10]], 3, [C.slateD, C.slate, C.slateL]); p.snow(26, 7, 22, 3); });
  A.pad = frames(3, 40, 40, (p, f) => { p.o(20, 21.4, 18.6, 17, C.ironD); p.o(20, 19.6, 18.4, 16.8, '#8d979c'); p.o(20, 19.6, 13.6, 12.2, '#6c777d'); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + 0.39; p.o(20 + Math.cos(a) * 16, 19.6 + Math.sin(a) * 14.4, 1.1, 1, f === i % 3 ? C.amber : C.brassD, 0.5); } p.sun(20, 21, 6, '#a9583f'); });
  A.dronelet = frames(2, 18, 14, (p, f) => { for (const x of [3.4, 14.6]) p.o(x, 4, f ? 3 : 2, 0.9, 'rgba(240,246,248,.75)', 0.5); p.l([[3.4, 5], [14.6, 5]], C.ink, 1.6); p.rr(5, 4, 8, 6.4, 1.6, C.ivory); p.r(5.6, 7, 6.8, 1.4, C.red); p.o(9, 11.4, 1.3, 1, C.amber, 0.6); });
  A.lamp = frames(2, 16, 48, (p, f) => { p.rr(5, 43, 6, 4, 0.8, C.iron); p.tube([[8, 44], [8, 12]], 1.6, [C.ironD, C.iron, C.ironL]); p.rr(3, 4, 10, 8.4, 2, f ? C.amber : '#77878f'); if (f) p.rr(4.6, 5.4, 3.4, 5.4, 1.4, C.amberL, 0); p.poly([[1.4, 5], [8, 0.8], [14.6, 5]], C.red); });
  A.bush = one(16, 16, p => { const q = [[8, 15, 8, 5], [8, 11, 3, 6], [8, 10, 13, 5], [5.4, 8.6, 3.4, 3], [10.8, 7.4, 11, 2.4], [8, 8, 6.4, 2.4]]; for (const [a, b, c, d] of q) p.l([[a, b], [c, d]], '#4a4a48', 0.8); });
  // Abandoned municipal tram, 3 tiles wide and 6 deep. Frame 1 is the powered version.
  A.tram = frames(2, 50, 108, (p, f) => {
    p.rr(3, 96, 44, 9, 2, C.ironD); p.rr(2, 5, 46, 96, 7, C.red); p.rr(5, 7, 40, 72, 5, C.ivory); p.rr(9, 11, 32, 64, 3, '#d8ccb1', 0.8); for (const y of [22, 38, 54, 68]) p.l([[9, y], [41, y]], '#a99c80', 0.8);
    p.poly([[13, 26], [37, 26], [30, 44], [20, 44]], null, 1.8); p.l([[10, 26], [40, 26]], C.ink, 2.4); p.l([[10, 26], [40, 26]], C.brass, 1.1); p.rr(19, 40, 12, 9, 1, C.iron);
    p.rr(5, 80, 40, 11, 1.6, f ? C.amber : '#5b7482'); if (f) p.r(7, 81.4, 36, 3, C.amberL); for (const x of [18.3, 31.7]) p.l([[x, 80], [x, 91]], C.ink, 1.3); p.rr(17, 76, 16, 5, 1, C.petrol); p.r(20, 77.8, 10, 1.4, f ? C.amberL : '#8fa3ad'); for (const x of [8.4, 41.6]) p.o(x, 95.6, 2.2, 2, f ? C.amberL : '#93a3aa', 0.9); p.sun(25, 97.4, 2.8, C.ivory);
  });
  A.tramsnow = one(50, 108, p => { p.g.globalAlpha = 0.97; p.path(g => { g.moveTo(5, 12); g.quadraticCurveTo(8, 4, 20, 5); g.quadraticCurveTo(38, 2, 45, 10); g.quadraticCurveTo(47, 30, 44, 48); g.quadraticCurveTo(47, 66, 43, 76); for (let x = 43; x > 7; x -= 6) g.quadraticCurveTo(x - 3, 80 + (x * 7 % 5), x - 6, 74); g.quadraticCurveTo(3, 50, 6, 34); g.closePath(); }).fill('#edf3f7').ink(0.9, '#5d7688'); p.path(g => { g.moveTo(9, 18); g.quadraticCurveTo(20, 10, 36, 14); g.quadraticCurveTo(28, 20, 12, 40); g.closePath(); }).fill('#ffffff'); p.path(g => { g.moveTo(41, 30); g.quadraticCurveTo(38, 60, 20, 72); g.quadraticCurveTo(38, 74, 42, 66); g.closePath(); }).fill('#c9d8e3'); p.snow(3, 93, 13, 2.6); });
  return A;
}

export function buildSprites() { return { ...items(), ...glyphs(), ...machines(), ...actors() }; }

// ---------- belts ----------
// One tile: exit direction d, entry mask (bit k = fed from the neighbour behind direction k), animation phase 0..7.
const DIR = [[1, 0], [0, 1], [-1, 0], [0, -1]];
export function beltCanvas(fast, d, mask, f) {
  const p = new Pen(16, 16), g = p.g, bed = '#3a4145', slat = '#596167', rail = fast ? C.brass : C.ivory, railD = fast ? C.brassD : C.red;
  const ins = [0, 1, 2, 3].filter(k => mask & (1 << k)); if (!ins.length) ins.push(d);
  p.r(0, 0, 16, 16, bed);
  const lane = k => { // slats of the half tile (or full tile when straight) moving in direction k
    g.save(); g.translate(8, 8); g.rotate(k * Math.PI / 2); g.beginPath(); g.rect(-8, -8, k === d ? 16 : 8, 16); g.clip();
    for (let x = -12 + f / 8 * 4; x < 12; x += 4) { g.fillStyle = slat; g.fillRect(x, -8, 2.3, 16); g.fillStyle = 'rgba(255,255,255,.14)'; g.fillRect(x, -8, 0.6, 16); }
    if (f >= 0 && k === d) { const x = ((f / 8 * 4 + 4) % 8) - 4; g.strokeStyle = fast ? C.brassL : '#a7b0b3'; g.lineWidth = 1; g.beginPath(); g.moveTo(x - 1.4, -2.6); g.lineTo(x + 1.2, 0); g.lineTo(x - 1.4, 2.6); g.stroke(); }
    g.restore();
  };
  const curve = ins.length === 1 && ins[0] !== d;
  if (curve) { // rotate the slats around the inner corner
    const k = ins[0], cx = 8 + (DIR[d][0] - DIR[k][0]) * 8, cy = 8 + (DIR[d][1] - DIR[k][1]) * 8, a0 = Math.atan2(-DIR[d][1], -DIR[d][0]), a1 = Math.atan2(DIR[k][1], DIR[k][0]); let da = a1 - a0; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
    for (let i = -1; i < 5; i++) { const t = a0 + da * ((i + f / 8) / 4); g.save(); g.translate(cx, cy); g.rotate(t); g.fillStyle = slat; g.beginPath(); g.moveTo(2, -0.3); g.lineTo(24, -2.6); g.lineTo(24, 2.6); g.lineTo(2, 0.3); g.fill(); g.restore(); }
  } else { for (const k of ins) if (k !== d) lane(k); if (ins.includes(d) || ins.length > 1) lane(d); }
  const open = new Set([d, ...ins.map(k => (k + 2) % 4)]);
  for (let k = 0; k < 4; k++) if (!open.has(k)) { g.save(); g.translate(8, 8); g.rotate(k * Math.PI / 2); g.fillStyle = C.ink; g.fillRect(4.1, -8, 4, 16); g.fillStyle = k === 1 ? railD : rail; g.fillRect(5, -8, 2.3, 16); if (k !== 1) { g.fillStyle = 'rgba(255,255,255,.5)'; g.fillRect(k === 3 || k === 0 ? 6.5 : 6.5, -8, 0.6, 16); } g.fillStyle = C.brass; g.fillRect(5.4, -0.8, 1.6, 1.6); g.restore(); }
  for (const [x, y, a, b] of [[0, 0, 2, 3], [1, 0, 0, 3], [0, 1, 2, 1], [1, 1, 0, 1]]) if (open.has(a) && open.has(b)) { p.r(x ? 11.6 : 0, y ? 11.6 : 0, 4.4, 4.4, C.ink); p.r(x ? 12.6 : 0, y ? 12.6 : 0, 3.4, 3.4, rail); }
  return finish(p);
}
