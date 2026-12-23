// Terrain in two painted states (thawed and frozen), cached in chunks, plus the melt mask that blends them.
import { MAP_W, MAP_H } from './data.js';
import { SPR, mip } from './gfx.js';

const N = 8; // tiles per chunk side
const hash = (x, y, s = 0) => { let h = (x * 374761393 + y * 668265263 + s * 974711) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function noise(x, y, s) { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v); return (hash(i, j, s) * (1 - a) + hash(i + 1, j, s) * a) * (1 - b) + (hash(i, j + 1, s) * (1 - a) + hash(i + 1, j + 1, s) * a) * b; }
const fbm = (x, y, s) => noise(x, y, s) * 0.66 + noise(x * 2.7, y * 2.7, s + 1) * 0.34;
const ORE = [null, ['#64798a', '#7f9bb3', '#c3d6e4'], ['#8f5132', '#b9704a', '#eba67f'], ['#222d38', '#2f3d4b', '#8195a3']]; // on the overview
// Lumps of ore, tinted once per kind.
const lumps = [];
function lump(o) {
  if (lumps[o]) return lumps[o]; const i = SPR.item_coal.f[0], c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0);
  if (o < 3) { g.globalCompositeOperation = 'color'; g.fillStyle = o === 1 ? '#868d94' : '#86685a'; g.fillRect(0, 0, c.width, c.height); g.globalCompositeOperation = 'color-dodge'; g.fillStyle = o === 1 ? '#5c6166' : '#4d3d35'; g.fillRect(0, 0, c.width, c.height); g.globalCompositeOperation = 'destination-in'; g.drawImage(i, 0, 0); }
  return (lumps[o] = c);
}
// Work canvases for painting one chunk, reused.
const pads = [];
function scratch(i, w, h) { const q = pads[i] || (pads[i] = {}); if (!q.c || q.c.width !== w || q.c.height !== h) { q.c = document.createElement('canvas'); q.c.width = w; q.c.height = h; q.g = q.c.getContext('2d', { willReadFrequently: i === 0 }); } return q; }
const M = 14; // melt mask samples per tile

export class Ground {
  // m: { rock, ore, zone(x, y), pads: [null, [x, y], ...], rects, rails: [x], lines: [{ kind, p: [[x, y], ...] }], beds: [[x, y, w, h]], well: [x, y] }
  constructor(m) {
    this.m = { lines: [], beds: [], well: null, ...m }; this.cache = new Map(); this.tick = 0; this.budget = 0;
    this.fronts = this.dress();
    this.R = [999, -3, -3, -3]; // melt radius around each zone's relay
    this.grown = [999, -3, -3, -3]; // the same for what grows there, some seconds behind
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
    for (let z = 1; z < 4; z++) { const g = this.grown[z], r = this.R[z]; this.grown[z] = snap ? (s.zones[z].claimed ? 90 : -3) : r > g ? Math.min(r, g + (1.6 + Math.max(0, g) * 0.14) * dt) : r; }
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
      g.scale(P, P); g.translate(-cx * N, -cy * N); g.lineJoin = g.lineCap = 'round'; this.paint(g, cx * N, cy * N, frozen, P);
      this.cache.set(k, (c = { e, t: 0 }));
      if (this.cache.size > 260) { const old = [...this.cache].filter(q => (q[0] >> 1) % 128 === 64).sort((a, b) => a[1].t - b[1].t).slice(0, 60); for (const q of old) this.cache.delete(q[0]); }
    }
    c.t = this.tick; return c.e;
  }
  // Paints the visible part. S: CSS pixels per tile.
  layer(g, frozen, ox, oy, S, W, H, dpr, first) {
    const P = S * dpr > 26 ? 64 : 16, x0 = Math.max(0, Math.floor(-ox / S / N)), y0 = Math.max(0, Math.floor(-oy / S / N)), x1 = Math.min(MAP_W / N - 1, Math.floor((W - ox) / S / N)), y1 = Math.min(MAP_H / N - 1, Math.floor((H - oy) / S / N));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const e = this.chunk(x, y, P, frozen, first) || this.chunk(x, y, 16, frozen, true), a = Math.round((ox + x * N * S) * dpr) / dpr, b = Math.round((oy + y * N * S) * dpr) / dpr, c = Math.round((ox + (x + 1) * N * S) * dpr) / dpr, d = Math.round((oy + (y + 1) * N * S) * dpr) / dpr;
      g.drawImage(e, a, b, c - a, d - b);
    }
    // Paint one off-screen neighbour per frame so that scrolling stays smooth.
    if (P === 64) for (const [x, y] of [[x1 + 1, y0], [x0 - 1, y0], [x1 + 1, y1], [x0 - 1, y1], [x0, y0 - 1], [x1, y1 + 1], [x0 + 1, y0 - 1], [x0 + 1, y1 + 1]]) if (x >= 0 && y >= 0 && x < MAP_W / N && y < MAP_H / N && this.budget > 0) this.chunk(x, y, P, frozen);
  }
  // Distance to the nearest buried pipe, so that puddles stay clear of it.
  pipe(x, y) {
    let r = 9; for (const { p } of this.m.lines) for (let i = 1; i < p.length; i++) { const [ax, ay] = p[i - 1], dx = p[i][0] - ax, dy = p[i][1] - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy))); r = Math.min(r, Math.hypot(x - ax - dx * t, y - ay - dy * t)); }
    return r;
  }
  // Floors that nothing grows on: heat-well plates, planting beds and the heavier pipes.
  paved(x, y) { const { well: w, beds, lines } = this.m; return (!!w && Math.hypot(x - w[0], y - w[1]) < 9.8) || beds.some(b => x > b[0] - 0.7 && x < b[0] + b[2] + 0.7 && y > b[1] - 0.7 && y < b[1] + b[3] + 0.7) || (lines.some(l => l.kind !== 'brass') && this.pipe(x, y) < 0.9); }
  begin() { this.tick++; this.budget = 1; }
  // Lays a texture wherever amount() rises above zero. The edge is feathered and crumbles with the noise in amount().
  cover2(g, X, Y, P, amount, fill, alpha, soft = 0.07, dx = 0, dy = 0) {
    const r = 10, n = N * r + 4, a = scratch(0, n, n), d = a.g.createImageData(n, n); let any = false;
    for (let j = 0, i = 3; j < n; j++) for (let k = 0; k < n; k++, i += 4) { const v = amount(X + (k - 1.5) / r, Y + (j - 1.5) / r) / soft; if (v > 0) { any = true; d.data[i] = v >= 1 ? 255 : v * v * (3 - 2 * v) * 255; } }
    if (!any) return; a.g.putImageData(d, 0, 0); const b = scratch(1, N * P, N * P); b.g.setTransform(1, 0, 0, 1, 0, 0); b.g.clearRect(0, 0, N * P, N * P); b.g.globalCompositeOperation = 'source-over'; b.g.imageSmoothingQuality = 'high'; b.g.drawImage(a.c, (dx - 2 / r) * P, (dy - 2 / r) * P, n / r * P, n / r * P);
    b.g.globalCompositeOperation = 'source-in'; b.g.setTransform(P, 0, 0, P, -X * P, -Y * P); b.g.fillStyle = fill; b.g.fillRect(X, Y, N, N); g.globalAlpha = alpha; g.drawImage(b.c, X, Y, N, N); g.globalAlpha = 1;
  }
  // Fronts of buildings set into wall blocks. They stand on wall cells only, so nothing walkable is hidden behind them.
  dress() {
    const { m } = this, R = (x, y) => y < 0 || (x >= 0 && x < MAP_W && y < MAP_H && m.rock[y * MAP_W + x] === 1), out = [], taken = (m.solid || []);
    const KIND = [[['switchgear', 1.4], ['board', 2]], [['shed3', 3], ['dispatch', 2], ['switchgear', 1.4], ['board', 2]], [['chem_tanks', 2], ['chem_pump', 2], ['lab_bench', 2], ['broken_glasshouse', 2]], [['boilers', 3], ['exchanger', 3], ['well_panel', 2], ['pipe_scrap', 2]]];
    for (let y = 1; y < MAP_H - 1; y++) for (let x = 0; x < MAP_W; x++) {
      if (!R(x, y) || R(x, y + 1) || (x && R(x - 1, y) && !R(x - 1, y + 1))) continue; let n = 0, d = 0; while (x + n < MAP_W && R(x + n, y) && !R(x + n, y + 1)) n++;
      for (let ok = true; ok; d += ok) for (let i = 0; i < n && ok; i++) ok = d < 8 && (y - d < 0 ? false : R(x + i, y - d)); if (n < 2 || d < 2 || taken.some(([a, b, w, h]) => x < a + w && x + n > a && y < b + h && y >= b)) continue;
      const list = KIND[m.zone(x + 1, y + 1)]; let last = null;
      for (let u = x + (n > 5 ? 2 + Math.floor(hash(x, y, 201) * 3) : 0); u < x + n; ) {
        const fit = list.filter(([k, w]) => { const p = SPR['d_' + k]; return p && u + w <= x + n + 0.01 && w * p.h / p.w <= d + 0.25 && k !== last; }); if (!fit.length) break;
        const [k, w] = fit[Math.floor(hash(u, y, 202) * fit.length)]; last = k; out.push({ k, w, x: n > 5 ? u : u + (Math.min(n, 3) - w) / 2, y: y + 1 }); if (n <= 5) break; u += Math.ceil(w) + 4 + Math.floor(hash(u, y, 203) * 5);
      }
    }
    return out;
  }
  // Snow stays on walls and wrecks until their zone is thawed; the station waits for the first morning.
  bare(x, y, frozen) { return !frozen && (this.m.zone(Math.floor(x), Math.floor(y)) > 0 || !!this.mild); }
  // Repaints the station once the season has turned there.
  setMild(v) { if (this.mild === v) return; this.mild = v; for (const k of [...this.cache.keys()]) if (!(k & 1) && ((k >> 1) / 128 | 0) % 32 < 6) this.cache.delete(k); }
  // Repeating texture, `tiles` map tiles wide.
  tex(g, k, tiles, bare) { const c = (bare && SPR['n_t_' + k] || SPR['t_' + k]).f[0], p = g.createPattern(c, 'repeat'), s = tiles / c.width; p.setTransform(new DOMMatrix([s, 0, 0, s, 0, 0])); return p; }
  paint(g, X, Y, frozen, P) {
    const m = this.m, cells = (f, a = 1) => { for (let y = Y - a; y < Y + N + a; y++) for (let x = X - a; x < X + N + a; x++) f(x, y); }, flat = (x, y) => !this.rock(Math.floor(x), Math.floor(y)), oreAt = (x, y) => (x >= 0 && y >= 0 && x < MAP_W && y < MAP_H ? m.ore[Math.floor(y) * MAP_W + Math.floor(x)] : 0);
    const line = (p, w, c) => { g.beginPath(); p.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]))); g.lineWidth = w; g.strokeStyle = c; g.stroke(); };
    const put = (k, x, y, w, a = 0, o = 1, flip = false) => { const i = (this.bare(x, y, frozen) && SPR['n_d_' + k] || SPR['d_' + k]).f[0], h = w * i.height / i.width; g.save(); g.globalAlpha = o; g.translate(x, y); if (a) g.rotate(a); if (flip) g.scale(-1, 1); g.drawImage(mip(i, w * 64), -w / 2, -h / 2, w, h); g.restore(); };
    g.imageSmoothingQuality = 'high';
    const zone = (x, y) => m.zone(Math.floor(x), Math.floor(y));
    // Floor of each sector. Every texture repeats seamlessly over whole tiles.
    for (const [k, t, z] of [['station', 3, 0], ['concrete', 8, 1], ['garden', 3, 2], ['well', 4, 3]]) { g.beginPath(); let any = false; cells((x, y) => { if (zone(x, y) === z) { g.rect(x, y, 1, 1); any = true; } }, 0); if (any) { g.fillStyle = this.tex(g, k, t); g.fill(); } }
    // Dirt and old slush lie in patches, thicker away from the station.
    // How little settles there, sampled twice per tile and blended in between.
    const G = N * 2 + 5, bias = new Float32Array(G * G); for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) { const x = X - 1 + i / 2, y = Y - 1 + j / 2; bias[j * G + i] = this.paved(x, y) ? 1 : 0; }
    const paved = (x, y) => { const u = (x - X + 1) * 2, v = (y - Y + 1) * 2, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = j * G + i; return (bias[k] * (1 - a) + bias[k + 1] * a) * (1 - b) + (bias[k + G] * (1 - a) + bias[k + G + 1] * a) * b; };
    this.cover2(g, X, Y, P, (x, y) => fbm(x / 5.5, y / 5.5, 21) - 0.57 + (noise(x * 3.1, y * 3.1, 23) - 0.5) * 0.12 - (zone(x, y) > 1 ? 0.12 : 0) - paved(x, y) * 0.5, this.tex(g, 'dirty', 8, this.bare(X + N / 2, Y + N / 2, frozen)), 0.9);
    // Grass and soil take the thawed floors back, most of all around the greenhouses.
    if (!frozen) this.cover2(g, X, Y, P, (x, y) => { const z = zone(x, y), k = [this.mild ? 0.66 : 9, 0.585, 0.455, 0.63][z]; return k > 1 ? -1 : fbm(x / 4.6, y / 4.6, 131) - k + (noise(x * 2.6, y * 2.6, 133) - 0.5) * 0.17 + (noise(x * 6.1, y * 6.1, 135) - 0.5) * 0.08 - paved(x, y) * 0.5; }, this.tex(g, 'meadow', 5), 0.96, 0.10);
    cells((x, y) => { const h = hash(x, y, 3); if (h > 0.965 && flat(x, y)) put('decal_cracks', x + 0.5, y + 0.5, 1.6 + h * 1.4 % 1, hash(x, y, 4) * 6.28, 0, 0.5); }, 2);
    cells((x, y) => { if (hash(x, y, 14) > 0.988 && flat(x, y) && !this.paved(x, y) && !oreAt(x, y) && zone(x, y) !== 3) put('grate', x + 0.5, y + 0.5, 0.9); }, 1);
    if (!frozen) cells((x, y) => { if (!this.bare(x, y, false) && hash(x, y, 34) > 0.984 && flat(x, y) && !this.paved(x, y) && !oreAt(x, y)) put('decal_ice', x + 0.5, y + 0.5, 1.5 + hash(x, y, 35), 0, 0.34); }, 2);
    if (frozen) { // rime over everything, deep snow where the wind leaves it
      g.globalAlpha = 0.62; g.fillStyle = this.tex(g, 'frost', 4); g.fillRect(X, Y, N, N); g.globalAlpha = 1;
      const near = (x, y) => { const i = Math.floor(x), j = Math.floor(y); return (oreAt(x, y) && x >= 0 && y >= 0 ? 0.24 : 0) + (m.rails.some(r => x > r - 0.3 && x < r + 2.2) ? 0.09 : 0) - (this.rock(i, j - 1) && !this.rock(i, j) ? 0.1 * (1 - (y - j)) : 0); };
      const sn = (x, y) => fbm(x / 3.4, y / 2.5, 91) + (noise(x * 2.3, y * 2.3, 93) - 0.5) * 0.09 + (noise(x * 5.7, y * 5.7, 95) - 0.5) * 0.04 - 0.385 - paved(x, y) * 0.26 - near(x + (noise(x * 2, y * 2, 96) - 0.5) * 0.9, y + (noise(x * 2, y * 2, 97) - 0.5) * 0.9);
      this.cover2(g, X, Y, P, sn, '#1d2c3b', 0.5, 0.08, 0.05, 0.1); this.cover2(g, X, Y, P, sn, this.tex(g, 'snow', 8), 0.9, 0.1);
    }
    this.beds(g, X, Y, frozen, put); this.well(g, X, Y, frozen);
    // Tram rails, inside the depot only.
    const y1 = 36, rail = SPR.d_rail.f[0]; for (const rx of m.rails) if (rx > X - 3 && rx < X + N + 1) for (let y = Math.floor(Y / 4) * 4 - 4; y < Math.min(y1, Y + N); y += 4) { const h = Math.min(4, y1 - y); if (h > 0) g.drawImage(rail, 0, 0, rail.width, rail.height * h / 4, rx - 0.05, y, 2.1, h); }
    // Municipal grid. Brass runs in the floor, the mains of the outer sectors lie on it.
    for (const { kind, p } of m.lines) {
      if (kind === 'brass') { line(p, 0.32, 'rgba(8,12,16,.75)'); line(p, 0.2, frozen ? '#5d6468' : '#8a6a38'); line(p.map(q => [q[0], q[1] - 0.04]), 0.05, frozen ? '#8b959b' : '#caa566'); continue; }
      const k = kind === 'core' ? 'heat_pipe' : 'chem_pipe', img = (!frozen && SPR['n_d_' + k] || SPR['d_' + k]).f[0], L0 = 2, th = L0 * img.height / img.width;
      for (let i = 1; i < p.length; i++) {
        const [ax, ay] = p[i - 1], [bx, by] = p[i], L = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.round(L / L0)), l = L / n, a = Math.atan2(by - ay, bx - ax), up = Math.abs(Math.sin(a)) > 0.5;
        for (let j = 0; j < n; j++) { const x = ax + (bx - ax) * (j + 0.5) / n, y = ay + (by - ay) * (j + 0.5) / n; if (x < X - 2 || x > X + N + 2 || y < Y - 2 || y > Y + N + 2) continue; g.fillStyle = 'rgba(4,8,12,.4)'; g.save(); g.translate(x + 0.06, y + 0.12); g.rotate(up ? Math.PI / 2 : 0); g.fillRect(-l / 2, -th * 0.42, l, th * 0.84); g.restore(); g.save(); g.translate(x, y); g.rotate(up ? Math.PI / 2 : 0); g.drawImage(mip(img, l * 64), -l / 2, -th / 2, l + 0.02, th); g.restore(); }
      }
      for (const [x, y] of p) if (x > X - 1 && x < X + N + 1 && y > Y - 1 && y < Y + N + 1) put('vent', x, y, 1.1);
    }
    // Ore: lumps in the colour of what they yield.
    cells((x, y) => { const o = oreAt(x, y); if (o && !this.rock(x, y)) { const G = g.createRadialGradient(x + 0.5, y + 0.55, 0.1, x + 0.5, y + 0.55, 0.75); G.addColorStop(0, 'rgba(8,12,16,.6)'); G.addColorStop(1, 'rgba(8,12,16,0)'); g.fillStyle = G; g.fillRect(x - 0.3, y - 0.3, 1.6, 1.6); } });
    cells((x, y) => {
      const o = oreAt(x, y); if (!o || this.rock(x, y)) return; const c = lump(o);
      for (const [i, [a, b, r]] of [[0.3, 0.3, 0.34], [0.74, 0.42, 0.28], [0.46, 0.76, 0.38]].entries()) { if (hash(x, y, 20 + i) < 0.12) continue; const q = r * (1.5 + hash(x, y, 50 + i) * 0.5), u = x + a + (hash(x, y, 30 + i) - 0.5) * 0.16, v = y + b + (hash(x, y, 40 + i) - 0.5) * 0.14; g.save(); g.translate(u, v); if (hash(x, y, 60 + i) < 0.5) g.scale(-1, 1); g.rotate((hash(x, y, 65 + i) - 0.5) * 0.9); g.drawImage(mip(c, q * 64), -q / 2, -q * 0.47, q, q * 0.94); g.restore(); }
    });
    // Walls: rubble-covered tops with a brick front where they face the viewer.
    const own = (x, y) => this.rock(x, y);
    cells((x, y) => { if (!own(x, y)) return; const G = (x0, y0, x2, y2, rx, ry, rw, rh) => { const q = g.createLinearGradient(x0, y0, x2, y2); q.addColorStop(0, 'rgba(3,6,10,.62)'); q.addColorStop(1, 'rgba(3,6,10,0)'); g.fillStyle = q; g.fillRect(rx, ry, rw, rh); }; if (!own(x, y + 1)) G(0, y + 1, 0, y + 1.7, x, y + 1, 1.02, 0.7); if (!own(x + 1, y)) G(x + 1, 0, x + 1.45, 0, x + 1, y, 0.45, 1.02); if (!own(x - 1, y)) G(x, 0, x - 0.2, 0, x - 0.2, y, 0.2, 1.02); });
    for (const clean of [false, true]) { g.beginPath(); let wall = false; cells((x, y) => { if (own(x, y) && this.bare(x, y, frozen) === clean) { g.rect(x, y, 1.01, 1.01); wall = true; } }, 0); if (wall) { g.fillStyle = this.tex(g, 'rubble', 8, clean); g.fill(); g.fillStyle = 'rgba(10,15,21,.16)'; g.fill(); } }
    // Broken edges: the tops darken towards the floor.
    cells((x, y) => { if (!own(x, y)) return; const E = (x0, y0, x2, y2) => { const q = g.createLinearGradient(x0, y0, x2, y2); q.addColorStop(0, 'rgba(5,9,13,.75)'); q.addColorStop(0.25, 'rgba(5,9,13,.4)'); q.addColorStop(1, 'rgba(5,9,13,0)'); g.fillStyle = q; g.fillRect(x, y, 1.01, 1.01); }; if (!own(x, y - 1)) E(0, y, 0, y + 0.45); if (!own(x - 1, y)) E(x, 0, x + 0.45, 0); if (!own(x + 1, y)) E(x + 1, 0, x + 0.55, 0); }, 0);
    const faces = [SPR.t_face.f[0], (SPR.n_t_face || SPR.t_face).f[0]], fu = faces[0].width / 3;
    cells((x, y) => {
      if (!own(x, y)) return; const s = !own(x, y + 1), h = own(x, y - 1) ? 1 : 0.72;
      if (s) { const face = faces[+this.bare(x, y, frozen)]; g.drawImage(face, ((x % 3) + 3) % 3 * fu, 0, fu, face.height, x, y + 1 - h, 1.01, h); if (frozen) { g.fillStyle = 'rgba(150,180,205,.16)'; g.fillRect(x, y + 1 - h, 1.01, h); } }
    });
    for (const f of this.fronts) { const i = SPR['d_' + f.k], h = f.w * i.h / i.w; if (f.x + f.w < X || f.x > X + N || f.y < Y || f.y - h > Y + N) continue; put(f.k, f.x + f.w / 2, f.y - h / 2 + 0.06, f.w); }
    // Rubble and drifts break up the straight edges. They lie on the wall or right in front of it.
    cells((x, y) => {
      const q = hash(x, y, 70); if (this.fronts.some(f => x + 1.6 > f.x && x - 0.6 < f.x + f.w && y < f.y + 1 && y > f.y - 5)) return;
      if (own(x, y) && !own(x, y - 1) && q < 0.6) put('rubble_' + (1 + Math.floor(q * 97) % 3), x + 0.5, y + 0.32, 1.2 + hash(x, y, 71) * 1.4, 0, 1, q < 0.2);
      else if (own(x, y) && (!own(x - 1, y) || !own(x + 1, y)) && own(x, y + 1) && q < 0.55) put('rubble_' + (1 + Math.floor(q * 89) % 2), x + (own(x - 1, y) ? 0.72 : 0.28), y + 0.5, 0.9 + hash(x, y, 72) * 1.3, 0, 1, q < 0.2);
      else if (!own(x, y) && own(x, y - 1) && q < (frozen ? 0.5 : this.bare(x, y, false) ? 0 : 0.2)) put('snowdrift_' + (1 + Math.floor(q * 91) % 3), x + 0.5, y + 0.12, 1.4 + hash(x, y, 73) * 1.2, 0, frozen ? 0.95 : 0.7, q < 0.15);
    }, 2);
  }
  // Planting beds of the greenhouse sector, laid out in whole boxes.
  beds(g, X, Y, frozen, put) {
    const i = SPR[frozen ? 'd_bed_frozen' : 'd_bed_thaw'].f[0];
    for (const [x, y, w, h] of this.m.beds) {
      if (x > X + N + 1 || x + w < X - 1 || y > Y + N + 1 || y + h < Y - 1) continue; const nx = Math.max(1, Math.round(w / 2)), ny = Math.max(1, Math.round(h / 1.1)), a = w / nx, b = h / ny;
      g.fillStyle = 'rgba(4,8,12,.45)'; g.fillRect(x - 0.05, y + 0.05, w + 0.2, h + 0.12); for (let r = 0; r < ny; r++) for (let k = 0; k < nx; k++) g.drawImage(mip(i, a * 64), x + k * a, y + r * b, a + 0.02, b + 0.02);
    }
  }
  // Ring of the central heat well, put together from four quarters.
  well(g, X, Y, frozen) {
    if (!this.m.well) return; const [x, y] = this.m.well, i = (!frozen && SPR.n_d_well_quadrant || SPR.d_well_quadrant).f[0]; if (Math.hypot(Math.max(X - x, 0, x - X - N), Math.max(Y - y, 0, y - Y - N)) > 10) return;
    for (let k = 0; k < 4; k++) { g.save(); g.translate(x, y); g.rotate(k * Math.PI / 2); g.drawImage(i, -0.01, -9.3, 9.31, 9.31); g.restore(); }
  }
  // Whole map at a few pixels per tile, for the minimap.
  overview(frozen, k = 8) {
    const key = (frozen ? 'f' : 't') + k; if (this.small.has(key)) return this.small.get(key); const c = document.createElement('canvas'); c.width = MAP_W * k; c.height = MAP_H * k; const g = c.getContext('2d'), m = this.m;
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) { const o = m.ore[y * MAP_W + x]; const z = m.zone(x, y); g.fillStyle = this.rock(x, y) ? (frozen ? '#8fa1b1' : '#7f8b95') : o ? (frozen ? '#4e6275' : ORE[o][1]) : frozen ? ['', '#6a7c8e', '#667f8a', '#5f6f84'][z] : z < 3 && fbm(x / 5.5, y / 5.5, 21) > 0.63 ? '#47524f' : ['#4f5964', '#4f5964', '#4f5d61', '#484f59'][z]; g.fillRect(x * k, y * k, k, k); }
    this.small.set(key, c); return c;
  }
}
