// Terrain in two painted states (thawed and frozen), cached in chunks, plus the melt mask that blends them.
import { MAP_W, MAP_H } from './data.js';
import { C, grainTile } from './paint.js';

const N = 8; // tiles per chunk side
const hash = (x, y, s = 0) => { let h = (x * 374761393 + y * 668265263 + s * 974711) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function noise(x, y, s) { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v); return (hash(i, j, s) * (1 - a) + hash(i + 1, j, s) * a) * (1 - b) + (hash(i, j + 1, s) * (1 - a) + hash(i + 1, j + 1, s) * a) * b; }
const fbm = (x, y, s) => noise(x, y, s) * 0.66 + noise(x * 2.7, y * 2.7, s + 1) * 0.34;
const ORE = [null, ['#6f8592', '#8ba0ab', '#c9d6dc'], ['#9c5526', '#c9773c', '#f2a873'], ['#2d333a', '#434c55', '#8b959d']];
const M = 14; // melt mask samples per tile

export class Ground {
  // m: { rock, ore, zone(x, y), pads: [null, [x, y], ...], rects, rails: [x], lines: [{ kind, p: [[x, y], ...] }], beds: [[x, y, w, h]], well: [x, y] }
  constructor(m) {
    this.m = { lines: [], beds: [], well: null, ...m }; this.cache = new Map(); this.tick = 0; this.budget = 0;
    this.R = [999, -3, -3, -3]; // melt radius around each zone's relay
    const w = this.w = MAP_W * M, h = this.h = MAP_H * M;
    this.snow = document.createElement('canvas'); this.snow.width = w; this.snow.height = h; this.sg = this.snow.getContext('2d');
    this.wet = document.createElement('canvas'); this.wet.width = w; this.wet.height = h; this.wg = this.wet.getContext('2d');
    this.zn = new Uint8Array(w * h); this.dn = new Float32Array(w * h);
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
      const X = (x + 0.5) / M, Y = (y + 0.5) / M; if (X < 39) { i += 39 * M - x - 1; x = 39 * M - 1; continue; } const a = fbm(X / 1.9, Y / 1.9, 61) - 0.5, b = fbm(X / 1.9, Y / 1.9, 71) - 0.5, z = m.zone(Math.floor(X + a * 2.2), Math.floor(Y + b * 2.2));
      this.zn[i] = z; if (z) { const p = m.pads[z]; this.dn[i] = Math.hypot(X - p[0] - 1, Y - p[1] - 1) + a * 2.4 + (noise(X * 3, Y * 3, 81) - 0.5) * 0.5 - (m.gate && X > m.gate[0] - 1 && X < m.gate[0] + m.gate[2] && Y > m.gate[1] - 0.5 && Y < m.gate[1] + m.gate[3] + 0.3 ? 2.6 * Math.min(1, Math.max(0, (m.gate[0] + m.gate[2] + 0.5 - X) / 3.5)) : 0); }
    }
    this.small = new Map();
    this.remask([0, 0, MAP_W, MAP_H]);
  }
  rock(x, y) { return x < 0 || y < 0 || x >= MAP_W || y >= MAP_H || this.m.rock[y * MAP_W + x] === 1; }
  // Recomputes snow cover inside a tile rectangle.
  remask([x0, y0, tw, th]) {
    x0 = Math.max(0, x0 - 2); y0 = Math.max(0, y0 - 2); tw = Math.min(MAP_W - x0, tw + 4); th = Math.min(MAP_H - y0, th + 4);
    const w = Math.round(tw * M), h = Math.round(th * M), X = Math.round(x0 * M), Y = Math.round(y0 * M), a = this.sg.createImageData(w, h), b = this.wg.createImageData(w, h);
    for (let y = 0, o = 0; y < h; y++) for (let x = 0, i = (Y + y) * this.w + X; x < w; x++, i++, o += 4) {
      const z = this.zn[i]; if (!z) continue; const d = this.dn[i] - this.R[z], s = d <= -0.03 ? 0 : d >= 0.09 ? 1 : (d + 0.03) / 0.12;
      a.data[o] = a.data[o + 1] = a.data[o + 2] = 255; a.data[o + 3] = s * 255;
      const e = d > 0 ? 1 : d > -0.26 ? 1 + d / 0.26 : 0; b.data[o] = 24; b.data[o + 1] = 46; b.data[o + 2] = 60; b.data[o + 3] = e * 96;
    }
    // Soften by one sample so that enlarged edges show no stair steps.
    const A = new Uint8Array(w * h); for (let i = 0; i < A.length; i++) A[i] = a.data[i * 4 + 3];
    for (let y = 1; y < h - 1; y++) for (let x = 1, i = y * w + 1; x < w - 1; x++, i++) a.data[i * 4 + 3] = (A[i] * 4 + (A[i - 1] + A[i + 1] + A[i - w] + A[i + w]) * 2 + A[i - w - 1] + A[i - w + 1] + A[i + w - 1] + A[i + w + 1]) >> 4, a.data[i * 4] = a.data[i * 4 + 1] = a.data[i * 4 + 2] = 255;
    this.sg.putImageData(a, X, Y); this.wg.putImageData(b, X, Y);
  }
  // Snow cover 0..1 at a map position.
  cover(x, y) { const i = Math.floor(y * M) * this.w + Math.floor(x * M); if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) return 1; const z = this.zn[i]; return z && this.dn[i] - this.R[z] > 0 ? 1 : 0; }
  // Moves the melt radii towards the simulated state. Returns true while something is changing.
  update(s, dt, snap) {
    let busy = false;
    for (let z = 1; z < 4; z++) {
      const Z = s.zones[z], goal = Z.claimed ? 90 : Z.deploy ? 8 : -3, r = this.R[z]; if (r === goal) continue;
      const v = goal > r ? (goal > 20 ? 4 + Math.max(0, r) * 0.24 : Math.max(1.2, (goal - r) * 1.5)) : -Math.max(9, r * 1.1), n = r + v * dt;
      this.R[z] = snap || (v > 0 ? n >= goal : n <= goal) ? goal : n; this.remask(this.m.rects[z]); busy = true;
    }
    return busy;
  }

  // ---------- chunk painting ----------
  chunk(cx, cy, P, frozen, force) {
    const k = ((cy * 32 + cx) * 128 + P) * 2 + (frozen ? 1 : 0); let c = this.cache.get(k);
    if (!c) {
      if (!force && this.budget <= 0) return null; this.budget--;
      const e = document.createElement('canvas'); e.width = e.height = N * P; const g = e.getContext('2d');
      g.scale(P, P); g.translate(-cx * N, -cy * N); g.lineJoin = g.lineCap = 'round'; this.paint(g, cx * N, cy * N, frozen);
      if (P >= 32) { g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = g.createPattern(grainTile(), 'repeat'); g.globalAlpha = 0.42; g.fillRect(0, 0, e.width, e.height); }
      this.cache.set(k, (c = { e, t: 0 }));
      if (this.cache.size > 420) { const old = [...this.cache].filter(q => q[0] >> 1 & 32).sort((a, b) => a[1].t - b[1].t).slice(0, 60); for (const q of old) this.cache.delete(q[0]); }
    }
    c.t = this.tick; return c.e;
  }
  // Paints the visible part. S: CSS pixels per tile.
  layer(g, frozen, ox, oy, S, W, H, dpr, first) {
    const P = S * dpr > 26 ? 48 : 16, x0 = Math.max(0, Math.floor(-ox / S / N)), y0 = Math.max(0, Math.floor(-oy / S / N)), x1 = Math.min(MAP_W / N - 1, Math.floor((W - ox) / S / N)), y1 = Math.min(MAP_H / N - 1, Math.floor((H - oy) / S / N));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const e = this.chunk(x, y, P, frozen, first) || this.chunk(x, y, 16, frozen, true), a = Math.round((ox + x * N * S) * dpr) / dpr, b = Math.round((oy + y * N * S) * dpr) / dpr, c = Math.round((ox + (x + 1) * N * S) * dpr) / dpr, d = Math.round((oy + (y + 1) * N * S) * dpr) / dpr;
      g.drawImage(e, a, b, c - a, d - b);
    }
    // Paint one off-screen neighbour per frame so that scrolling stays smooth.
    if (P === 48) for (const [x, y] of [[x1 + 1, y0], [x0 - 1, y0], [x1 + 1, y1], [x0 - 1, y1], [x0, y0 - 1], [x1, y1 + 1], [x0 + 1, y0 - 1], [x0 + 1, y1 + 1]]) if (x >= 0 && y >= 0 && x < MAP_W / N && y < MAP_H / N && this.budget > 0) this.chunk(x, y, P, frozen);
  }
  // Distance to the nearest buried pipe, so that puddles stay clear of it.
  pipe(x, y) {
    let r = 9; for (const { p } of this.m.lines) for (let i = 1; i < p.length; i++) { const [ax, ay] = p[i - 1], dx = p[i][0] - ax, dy = p[i][1] - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy))); r = Math.min(r, Math.hypot(x - ax - dx * t, y - ay - dy * t)); }
    return r;
  }
  // Floors that nothing grows on: heat-well plates, planting beds and the heavier pipes.
  paved(x, y) { const { well: w, beds, lines } = this.m; return (!!w && Math.hypot(x - w[0], y - w[1]) < 9.8) || beds.some(b => x > b[0] - 0.7 && x < b[0] + b[2] + 0.7 && y > b[1] - 0.7 && y < b[1] + b[3] + 0.7) || (lines.some(l => l.kind !== 'brass') && this.pipe(x, y) < 0.9); }
  begin() { this.tick++; this.budget = 1; }
  // Union of small discs wherever test() holds; reads as a brush-painted patch.
  blob(g, X, Y, test, fill, r = 0.3, dx = 0, dy = 0) {
    g.beginPath(); for (let y = Y - 1; y < Y + N + 1; y += 0.25) for (let x = X - 1; x < X + N + 1; x += 0.25) if (test(x, y)) { const u = x + dx + (hash(x * 4, y * 4, 5) - 0.5) * 0.2, v = y + dy + (hash(x * 4, y * 4, 6) - 0.5) * 0.2, q = r * (0.75 + hash(x * 4, y * 4, 7) * 0.5); g.moveTo(u + q, v); g.arc(u, v, q, 0, 7); }
    g.fillStyle = fill; g.fill();
  }
  paint(g, X, Y, frozen) {
    const m = this.m, cells = (f, a = 1) => { for (let y = Y - a; y < Y + N + a; y++) for (let x = X - a; x < X + N + a; x++) f(x, y); }, flat = (x, y) => !this.rock(Math.floor(x), Math.floor(y));
    const line = (p, w, c) => { g.beginPath(); p.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]))); g.lineWidth = w; g.strokeStyle = c; g.stroke(); };
    // Ground cover per sector: the greenhouse is overgrown, the heat well is almost bare.
    const zone = (x, y) => m.zone(Math.floor(x), Math.floor(y)), soil = (x, y) => fbm(x / 5.5, y / 5.5, 21) + [0, 0, 0.035, -0.12][zone(x, y)], yard = (x, y) => (m.yard ? Math.max(0, 1 - Math.max(Math.abs(x - m.yard[0]) / m.yard[2], Math.abs(y - m.yard[1]) / m.yard[3])) * 0.5 : 0);
    // Pavement slabs, two tiles wide.
    const slabs = frozen ? [['#7e95aa', '#869db1', '#8ea4b7'], ['#7e95aa', '#869db1', '#8ea4b7'], ['#7799a5', '#80a2ad', '#89aab4'], ['#71849c', '#788ba2', '#8093a9']]
      : [['#b0a797', '#b8af9f', '#c0b7a7'], ['#b0a797', '#b8af9f', '#c0b7a7'], ['#a3ad9b', '#abb5a3', '#b3bdaa'], ['#988c82', '#a0948a', '#a79c91']];
    for (let y = Y - (Y & 1); y < Y + N; y += 2) for (let x = X - (X & 1); x < X + N; x += 2) {
      const z = zone(x + 1, y + 1), G = slabs[z], plate = z === 3 && hash(x, y, 8) < 0.2; g.fillStyle = plate ? (frozen ? '#64788f' : '#867b72') : G[Math.floor(hash(x, y, 1) * 3)]; g.fillRect(x, y, 2.02, 2.02);
      line([[x + 0.05, y + 1.96], [x + 0.05, y + 0.05], [x + 1.96, y + 0.05]], 0.05, frozen ? 'rgba(210,226,238,.35)' : 'rgba(255,248,230,.32)');
      line([[x, y + 2], [x, y], [x + 2, y]], 0.05, frozen ? 'rgba(52,78,99,.5)' : 'rgba(62,56,46,.5)');
      if (plate) { g.fillStyle = frozen ? '#4c6077' : '#5f564f'; for (const [a, b] of [[0.25, 0.25], [1.75, 0.25], [0.25, 1.75], [1.75, 1.75]]) { g.beginPath(); g.arc(x + a, y + b, 0.075, 0, 7); g.fill(); } }
      else if (hash(x, y, 2) < 0.3) { const a = x + hash(x, y, 3) * 1.4, b = y + hash(x, y, 4) * 1.2; line([[a, b], [a + 0.25, b + 0.2], [a + 0.2, b + 0.5], [a + 0.5, b + 0.75]], 0.035, frozen ? 'rgba(52,78,99,.55)' : 'rgba(62,56,46,.5)'); }
    }
    if (!frozen) {
      this.blob(g, X, Y, (x, y) => soil(x, y) - yard(x, y) > 0.6, '#8b7a5c', 0.34); this.blob(g, X, Y, (x, y) => soil(x, y) - yard(x, y) > 0.655, '#75803f', 0.3); this.blob(g, X, Y, (x, y) => soil(x, y) - yard(x, y) > 0.71, '#8c9a4c', 0.24, -0.03, -0.05);
      const pud = (x, y) => fbm(x / 3.1, y / 2.2, 33), wet = q => (x, y) => pud(x, y) > q && soil(x, y) < 0.56 && this.pipe(x, y) > 0.9 && !this.paved(x, y) && !m.ore[Math.floor(y) * MAP_W + Math.floor(x)];
      // Translucent, so that the slabs show through and the patch reads as shallow water.
      this.blob(g, X, Y, wet(0.7), 'rgba(78,72,62,.3)', 0.4); this.blob(g, X, Y, wet(0.72), 'rgba(72,98,112,.55)', 0.36); this.blob(g, X, Y, wet(0.755), 'rgba(168,196,206,.4)', 0.36, -0.04, -0.05);
      cells((x, y) => { if (wet(0.745)(x + 0.5, y + 0.5) && hash(x, y, 34) < 0.6) line([[x + 0.25, y + 0.6], [x + 0.6, y + 0.45]], 0.07, 'rgba(255,240,205,.8)'); });
    }
    this.beds(g, X, Y, frozen); this.well(g, X, Y, frozen);
    // Tram rails, inside the depot only.
    const y1 = Math.min(Y + N + 1, 36); for (const rx of m.rails) if (rx > X - 3 && rx < X + N + 1 && y1 > Y) {
      for (let y = Y - 1; y < Math.min(y1, Y + N); y++) if (flat(rx, y) || this.rock(rx, y)) for (const q of [0.2, 0.7]) { g.fillStyle = frozen ? '#5b6d7c' : '#6d5a45'; g.fillRect(rx - 0.25, y + q, 2.5, 0.2); g.fillStyle = 'rgba(20,34,42,.55)'; g.fillRect(rx - 0.25, y + q + 0.18, 2.5, 0.05); }
      for (const q of [0.25, 1.65]) { g.fillStyle = C.ink; g.fillRect(rx + q - 0.05, Y - 1, 0.22, y1 - Y + 1); g.fillStyle = frozen ? '#a5b7c4' : '#b9bdba'; g.fillRect(rx + q, Y - 1, 0.09, y1 - Y + 1); }
    }
    // Municipal grid set into the floor. Dead and dull under the frost, metal once the ground is clear.
    for (const { kind, p } of m.lines) {
      if (frozen) { line(p, kind === 'core' ? 0.66 : 0.3, 'rgba(44,66,84,.55)'); line(p, kind === 'core' ? 0.44 : 0.16, '#6f8799'); continue; }
      if (kind === 'teal') for (const o of [0.2, -0.2]) { const q = p.map(([x, y]) => [x + o, y + o]); line(q, 0.32, C.ink); line(q, 0.2, o > 0 ? '#2f7f7c' : '#4fa8a0'); line(q.map(([x, y]) => [x, y - 0.04]), 0.045, o > 0 ? '#7cc9bf' : '#c4efe4'); }
      else if (kind === 'core') { line(p, 0.86, C.ink); line(p, 0.7, C.brassD); line(p, 0.48, C.brass); line(p.map(([x, y]) => [x, y - 0.1]), 0.1, C.brassL); }
      else { line(p, 0.34, C.ink); line(p, 0.2, C.brass); line(p.map(q => [q[0], q[1] - 0.04]), 0.05, C.brassL); }
      // Clamps hold the heavier pipes down.
      if (kind !== 'brass') for (let i = 1; i < p.length; i++) { const [ax, ay] = p[i - 1], [bx, by] = p[i], L = Math.hypot(bx - ax, by - ay), h = ay === by, k = kind === 'core' ? 0.56 : 0.44, c = kind === 'core' ? C.red : C.ivory; for (let d = 1.5; d < L - 0.6; d += 3) { const x = ax + (bx - ax) * d / L, y = ay + (by - ay) * d / L; if (x < X - 1 || x > X + N + 1 || y < Y - 1 || y > Y + N + 1) continue; g.fillStyle = C.ink; g.fillRect(x - (h ? 0.2 : k + 0.06), y - (h ? k + 0.06 : 0.2), h ? 0.4 : 2 * k + 0.12, h ? 2 * k + 0.12 : 0.4); g.fillStyle = c; g.fillRect(x - (h ? 0.14 : k), y - (h ? k : 0.14), h ? 0.28 : 2 * k, h ? 2 * k : 0.28); } }
    }
    // Ore.
    cells((x, y) => {
      const o = m.ore[y * MAP_W + x]; if (!o || x < 0 || x >= MAP_W || this.rock(x, y)) return; g.beginPath(); g.ellipse(x + 0.5, y + 0.55, 0.6, 0.54, 0, 0, 7); g.fillStyle = frozen ? 'rgba(48,68,84,.5)' : 'rgba(74,58,42,.55)'; g.fill();
    });
    cells((x, y) => {
      const o = m.ore[y * MAP_W + x]; if (!o || x < 0 || x >= MAP_W || this.rock(x, y)) return;
      [[0.27, 0.32, 0.2], [0.72, 0.26, 0.17], [0.5, 0.64, 0.23], [0.84, 0.74, 0.14], [0.17, 0.77, 0.14]].forEach(([a, b, r], i) => { if (hash(x, y, 20 + i) < 0.15) return; const u = x + a + (hash(x, y, 30 + i) - 0.5) * 0.12, v = y + b + (hash(x, y, 40 + i) - 0.5) * 0.12; g.beginPath(); for (let k = 0; k < 6; k++) { const t = k * 1.047 + hash(x, y, 50 + i), q = r * (0.85 + hash(x + k, y, 60 + i) * 0.3); g.lineTo(u + Math.cos(t) * q, v + Math.sin(t) * q * 0.9); } g.closePath(); g.fillStyle = ORE[o][1]; g.fill(); g.lineWidth = 0.055; g.strokeStyle = C.ink; g.stroke(); g.beginPath(); g.ellipse(u - r * 0.25, v - r * 0.3, r * 0.4, r * 0.26, -0.5, 0, 7); g.fillStyle = frozen ? '#eaf1f5' : ORE[o][2]; g.fill(); });
    });
    if (frozen) {
      const sn = (x, y) => fbm(x / 2.7, y / 2.1, 91) + (this.rock(Math.floor(x), Math.floor(y) - 1) ? 0.08 : 0) - (m.ore[Math.floor(y) * MAP_W + Math.floor(x)] ? 0.16 : 0) - (m.rails.some(r => x > r - 0.3 && x < r + 2.2) ? 0.1 : 0);
      this.blob(g, X, Y, (x, y) => sn(x, y) > 0.44, '#6d869d', 0.27, 0.03, 0.09); this.blob(g, X, Y, (x, y) => sn(x, y) > 0.45, '#bccddb', 0.3); this.blob(g, X, Y, (x, y) => sn(x, y) > 0.52, '#d3dfe8', 0.28, -0.03, -0.05); this.blob(g, X, Y, (x, y) => sn(x, y) > 0.62, '#e9f0f5', 0.27, -0.04, -0.07);
      cells((x, y) => { if (hash(x, y, 95) < 0.035 && flat(x, y) && !m.ore[y * MAP_W + x]) for (const [a, b] of [[-0.3, -0.45], [0.02, -0.62], [0.32, -0.4], [-0.14, -0.3]]) line([[x + 0.5, y + 0.8], [x + 0.5 + a * 0.5, y + 0.8 + b * 0.6], [x + 0.5 + a, y + 0.8 + b]], 0.05, '#4d5358'); });
    } else {
      cells((x, y) => { // grass tufts and sprouts
        const h = hash(x, y, 96), s = soil(x, y) - yard(x, y); if (!flat(x, y) || this.paved(x + 0.5, y + 0.5) || m.ore[y * MAP_W + x] || h > (s > 0.6 ? 0.5 : 0.07)) return; const u = x + 0.2 + hash(x, y, 97) * 0.6, v = y + 0.4 + hash(x, y, 98) * 0.5;
        for (const [a, b] of [[-0.2, -0.2], [-0.1, -0.33], [0.03, -0.38], [0.14, -0.28], [0.22, -0.16]]) { g.beginPath(); g.moveTo(u, v); g.quadraticCurveTo(u + a * 0.3, v + b * 0.8, u + a, v + b); g.lineWidth = 0.1; g.strokeStyle = '#3f5428'; g.stroke(); g.lineWidth = 0.055; g.strokeStyle = a < 0 ? C.greenL : C.green; g.stroke(); }
      });
      // Leftover snow in the lee of walls.
      this.blob(g, X, Y, (x, y) => this.rock(Math.floor(x), Math.floor(y - 0.45)) && flat(x, y) && fbm(x / 1.7, y / 1.7, 44) > 0.56, 'rgba(70,86,96,.4)', 0.2, 0.03, 0.08); this.blob(g, X, Y, (x, y) => this.rock(Math.floor(x), Math.floor(y - 0.45)) && flat(x, y) && fbm(x / 1.7, y / 1.7, 44) > 0.56, '#eaf0f2', 0.19);
    }
    // Walls: concrete blockwork, lit top and shaded front face.
    const F = 0.62, own = (x, y) => this.rock(x, y);
    g.fillStyle = frozen ? 'rgba(40,62,82,.38)' : 'rgba(48,42,34,.36)'; cells((x, y) => { if (own(x, y)) { if (!own(x + 1, y)) g.fillRect(x + 1, y + 0.1, 0.32, 1.1); if (!own(x, y + 1)) g.fillRect(x + 0.1, y + 1, 1.2, 0.3); } });
    cells((x, y) => {
      if (!own(x, y)) return; const s = !own(x, y + 1), n = !own(x, y - 1), w = !own(x - 1, y), e = !own(x + 1, y), t = hash(x, y, 70);
      g.fillStyle = frozen ? ['#97aaba', '#9fb1c0', '#a7b8c6'][Math.floor(t * 3)] : ['#cdc3ae', '#d3cab6', '#c7bca6'][Math.floor(t * 3)]; g.fillRect(x, y, 1.02, 1.02);
      line([[x, y + 1], [x, y], [x + 1, y]], 0.04, frozen ? 'rgba(50,74,94,.45)' : 'rgba(80,70,54,.5)');
      if (s) { g.fillStyle = frozen ? '#5b7386' : '#8f8571'; g.fillRect(x, y + 1 - F, 1.02, F); g.fillStyle = frozen ? '#4d6578' : '#7f7562'; g.fillRect(x, y + 1 - F * 0.42, 1.02, F * 0.42); line([[x + (y & 1 ? 0.5 : 0), y + 1 - F], [x + (y & 1 ? 0.5 : 0), y + 1]], 0.04, 'rgba(22,38,46,.45)'); line([[x, y + 1 - F], [x + 1, y + 1 - F]], 0.07, C.ink); if (!frozen && t > 0.86) { g.fillStyle = C.red; g.fillRect(x + 0.2, y + 1 - F * 0.75, 0.6, 0.12); } }
      if (n) line([[x, y], [x + 1, y]], 0.09, C.ink); if (s) line([[x, y + 1], [x + 1, y + 1]], 0.1, C.ink); if (w) line([[x, y], [x, y + 1]], 0.09, C.ink); if (e) line([[x + 1, y], [x + 1, y + 1]], 0.09, C.ink);
    });
    const top = (x, y) => { const i = Math.floor(x), j = Math.floor(y); return own(i, j) && (own(i, j + 1) || y - j < 1 - F + 0.06) && (own(i, j - 1) || y - j > 0.1) && (own(i - 1, j) || x - i > 0.1) && (own(i + 1, j) || x - i < 0.85); };
    if (frozen) { this.blob(g, X, Y, (x, y) => top(x, y) && fbm(x / 2.2, y / 2.2, 46) > 0.3, '#8aa1b4', 0.24, 0.02, 0.07); this.blob(g, X, Y, (x, y) => top(x, y) && fbm(x / 2.2, y / 2.2, 46) > 0.31, '#d5e0e9', 0.23); this.blob(g, X, Y, (x, y) => top(x, y) && fbm(x / 2.2, y / 2.2, 46) > 0.5, '#eaf1f5', 0.27, -0.03, -0.05); }
    else { this.blob(g, X, Y, (x, y) => top(x, y) && fbm(x / 2.2, y / 2.2, 46) > 0.66, '#8f9a5a', 0.16); this.blob(g, X, Y, (x, y) => top(x, y) && fbm(x / 1.6, y / 1.6, 48) > 0.7, '#f0f3f1', 0.18); }
  }
  // Planting beds of the greenhouse sector: concrete kerb, soil, seedlings and the ribs of the old glass roof.
  beds(g, X, Y, frozen) {
    for (const [x, y, w, h] of this.m.beds) {
      if (x > X + N + 1 || x + w < X - 1 || y > Y + N + 1 || y + h < Y - 1) continue;
      const box = (d, r, c) => { g.beginPath(); g.roundRect(x - d, y - d, w + 2 * d, h + 2 * d, r); g.fillStyle = c; g.fill(); };
      box(0.3, 0.3, frozen ? '#40586b' : C.ink); box(0.22, 0.26, frozen ? '#8fa9b6' : '#d5ccb6'); box(0.02, 0.14, frozen ? '#40586b' : C.ink); box(-0.04, 0.1, frozen ? '#647f8b' : '#6a5238');
      for (let v = y + 0.45, r = 0; v < y + h - 0.2; v += 0.72, r++) {
        g.fillStyle = frozen ? 'rgba(48,72,88,.5)' : '#523e2a'; g.fillRect(x + 0.2, v + 0.1, w - 0.4, 0.16); g.fillStyle = frozen ? '#7f9ba4' : '#4fa8a0'; g.fillRect(x + 0.2, v + 0.18, w - 0.4, 0.06);
        for (let u = x + 0.45; u < x + w - 0.3; u += 0.62) { const q = hash(u * 10, v * 10, 88); if (q < 0.12) continue; for (const s of [-1, 1]) { g.beginPath(); g.moveTo(u, v + 0.16); g.quadraticCurveTo(u + s * 0.08, v - 0.2 * q, u + s * 0.24, v - 0.08 - 0.18 * q); g.lineWidth = 0.15; g.strokeStyle = frozen ? '#4f6571' : '#34481f'; g.stroke(); g.lineWidth = 0.08; g.strokeStyle = frozen ? '#8a9ea3' : s < 0 ? C.greenL : C.green; g.stroke(); } }
      }
      for (let u = x + 1; u < x + w; u += 2) { g.fillStyle = 'rgba(22,38,46,.55)'; g.fillRect(u - 0.06, y - 0.26, 0.16, h + 0.52); g.fillStyle = frozen ? '#a9c3cb' : '#a9dcd2'; g.fillRect(u - 0.04, y - 0.26, 0.08, h + 0.52); }
    }
  }
  // Floor of the central heat well: stacked iron rings, warning band and vent slots around the control station.
  well(g, X, Y, frozen) {
    if (!this.m.well) return; const [x, y] = this.m.well; if (Math.hypot(Math.max(X - x, 0, x - X - N), Math.max(Y - y, 0, y - Y - N)) > 10) return;
    const disc = (r, c) => { g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = c; g.fill(); }, ring = (r, w, c) => { g.beginPath(); g.arc(x, y, r, 0, 7); g.lineWidth = w; g.strokeStyle = c; g.stroke(); }, ink = frozen ? '#3a5166' : C.ink;
    disc(9.3, ink); disc(9.15, frozen ? '#7288a0' : '#7d736a'); disc(8.05, ink); disc(7.95, frozen ? '#62788f' : '#6a615a');
    for (let i = 0; i < 24; i++) { const a = i * Math.PI / 12; g.beginPath(); g.moveTo(x + Math.cos(a) * 8.05, y + Math.sin(a) * 8.05); g.lineTo(x + Math.cos(a) * 9.15, y + Math.sin(a) * 9.15); g.lineWidth = 0.07; g.strokeStyle = ink; g.stroke(); g.beginPath(); g.arc(x + Math.cos(a + 0.13) * 8.6, y + Math.sin(a + 0.13) * 8.6, 0.11, 0, 7); g.fillStyle = frozen ? '#a3b6c6' : C.brass; g.fill(); }
    ring(7.1, 0.86, ink); ring(7.1, 0.7, frozen ? '#74899c' : C.brassD); ring(7.1, 0.46, frozen ? '#8499ab' : C.brass); ring(7.02, 0.1, frozen ? '#b3c4d1' : C.brassL);
    for (let i = 0; i < 40; i++) { const a = i * Math.PI / 20; g.beginPath(); g.arc(x, y, 5.9, a, a + Math.PI / 40); g.lineWidth = 0.42; g.strokeStyle = frozen ? '#8a9aa8' : C.amber; g.stroke(); }
    disc(5.3, ink); disc(5.2, frozen ? '#6b8198' : '#7a6f66');
    for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6 + 0.26; g.beginPath(); g.moveTo(x + Math.cos(a) * 3.1, y + Math.sin(a) * 3.1); g.lineTo(x + Math.cos(a) * 4.7, y + Math.sin(a) * 4.7); g.lineWidth = 0.42; g.strokeStyle = ink; g.stroke(); g.lineWidth = 0.2; g.strokeStyle = frozen ? '#4a6076' : '#b5521f'; g.stroke(); }
    ring(2.5, 0.2, ink); ring(2.5, 0.1, frozen ? '#8ea3b5' : C.brass);
  }
  // Whole map at a few pixels per tile, for the minimap.
  overview(frozen, k = 8) {
    const key = (frozen ? 'f' : 't') + k; if (this.small.has(key)) return this.small.get(key); const c = document.createElement('canvas'); c.width = MAP_W * k; c.height = MAP_H * k; const g = c.getContext('2d'), m = this.m;
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) { const o = m.ore[y * MAP_W + x]; const z = m.zone(x, y); g.fillStyle = this.rock(x, y) ? (frozen ? '#dbe5ec' : '#d3cab6') : o ? (frozen ? '#7f95a8' : ORE[o][1]) : frozen ? ['', '#a9bccb', '#a3c2c6', '#99abc0'][z] : z < 3 && fbm(x / 5.5, y / 5.5, 21) > 0.63 ? '#8f9560' : ['#a99e8b', '#a99e8b', '#9da78f', '#8f847a'][z]; g.fillRect(x * k, y * k, k, k); }
    this.small.set(key, c); return c;
  }
}
