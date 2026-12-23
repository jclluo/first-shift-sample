// Impact of things: sparks, wreckage, shell cases, scorch marks, pressure waves, camera weight. Visual only, never read by the rules.
import { SPR, mip } from './gfx.js';

const R = (a = 1, b = 0) => b + Math.random() * (a - b), TAU = Math.PI * 2;
export const juice = { sparks: [], bits: [], scars: [], flashes: [], waves: [], trauma: 0, kx: 0, ky: 0, stop: 0, still: false, dim: false };
const J = juice;
export function clearJuice() { for (const k of ['sparks', 'bits', 'scars', 'flashes', 'waves']) J[k].length = 0; J.trauma = J.kx = J.ky = J.stop = 0; }

export function sparks(x, y, n, o = {}) {
  for (let i = 0; i < n && J.sparks.length < 420; i++) { const a = (o.a ?? R(TAU)) + (R(1) - 0.5) * (o.spread ?? TAU), v = (o.v || 6) * R(1, 0.25); J.sparks.push({ x, y, z: o.z ?? 0.4, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.8, vz: R(o.up ?? 3), t: 0, life: (o.life || 0.45) * R(1.2, 0.5), c: o.c || '#ffc46a', w: o.w || 0.035 }); }
}
// Pieces that fly, bounce and stay for a while. k: plate, gear, shell, ice, chip.
export function wreck(x, y, n, k, o = {}) {
  for (let i = 0; i < n && J.bits.length < 260; i++) { const a = (o.a ?? R(TAU)) + (R(1) - 0.5) * (o.spread ?? TAU), v = (o.v || 4) * R(1, 0.3); J.bits.push({ k, x, y, z: o.z ?? 0.45, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.8, vz: R(o.up ?? 4.5, 1.2), a: R(TAU), va: (R(1) - 0.5) * 22, s: (o.s || 0.2) * R(1.25, 0.6), t: 0, life: (o.life || 26) * R(1.2, 0.7), c: o.c, hot: o.hot || 0 }); }
}
// Marks on the ground: scorch, oil.
export function scar(x, y, r, k = 'scorch') { J.scars.push({ x, y, r, k, a: R(TAU), t: 0, life: k === 'oil' ? 90 : 70 }); if (J.scars.length > 90) J.scars.shift(); }
export function flare(x, y, r, c, life = 0.12, i = 3) { if (J.flashes.length < 40) J.flashes.push({ x, y, r, c, life, i: J.dim ? i * 0.25 : i, t: 0 }); }
export function wave(x, y, k = 1, v = 22, life = 0.7) { if (!J.still) J.waves.push({ x, y, k, v, life, t: 0 }); if (J.waves.length > 3) J.waves.shift(); }
export function shake(k) { if (!J.still) J.trauma = Math.min(1, J.trauma + k); }
export function punch(a, k) { if (!J.still) { J.kx += Math.cos(a) * k; J.ky += Math.sin(a) * k; } }
export function hold(s) { if (!J.still) J.stop = Math.max(J.stop, s); }

export function boom(x, y, size = 1, wet = false) {
  flare(x, y, 5.5 * size, [1, 0.62, 0.28], 0.26, 5); sparks(x, y, Math.round(26 * size), { v: 9 * size, up: 5, life: 0.6 }); wreck(x, y, Math.round(7 * size), 'plate', { v: 4.6, s: 0.2 * size, hot: 0.8 }); wreck(x, y, Math.round(4 * size), 'gear', { v: 3.8, s: 0.17 * size, hot: 0.5 });
  scar(x, y + 0.25, 0.95 * size); if (!wet) scar(x + R(0.5) - 0.25, y + 0.4, 0.5 * size, 'oil'); wave(x, y, 0.7 * size, 15, 0.35); shake(0.22 * size);
}

export function stepJuice(dt, rdt) {
  for (const q of J.sparks) { q.t += dt; q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt; q.vz -= 15 * dt; const f = Math.exp(-2.4 * dt); q.vx *= f; q.vy *= f; if (q.z < 0) { q.z = 0; q.vz *= -0.4; } }
  J.sparks = J.sparks.filter(q => q.t < q.life);
  for (const q of J.bits) {
    q.t += dt; if (q.rest) continue; q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt; q.a += q.va * dt; q.vz -= 18 * dt;
    if (q.z <= 0) { q.z = 0; q.vz *= -0.38; q.vx *= 0.55; q.vy *= 0.55; q.va *= 0.5; if (Math.abs(q.vz) < 0.7) { q.rest = true; q.vz = 0; } }
  }
  J.bits = J.bits.filter(q => q.t < q.life); for (const q of J.scars) q.t += dt; J.scars = J.scars.filter(q => q.t < q.life);
  for (const q of J.flashes) q.t += rdt; J.flashes = J.flashes.filter(q => q.t < q.life); for (const q of J.waves) q.t += rdt; J.waves = J.waves.filter(q => q.t < q.life);
  J.trauma = Math.max(0, J.trauma - rdt * 1.7); const f = Math.exp(-rdt * 14); J.kx *= f; J.ky *= f;
}
// Offset of the camera in tiles.
export function jolt(t) { const k = J.trauma * J.trauma * 0.34; return [J.kx + k * (Math.sin(t * 51.3) + Math.sin(t * 83.1 + 1.7) * 0.6), J.ky + k * (Math.sin(t * 47.7 + 4) + Math.sin(t * 91.9) * 0.6)]; }

const soft = new Map();
function blot(k) {
  if (soft.has(k)) return soft.get(k); const n = 128, c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d'); let s = k === 'oil' ? 11 : 5; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < (k === 'oil' ? 9 : 46); i++) { const a = r() * TAU, d = (k === 'oil' ? 0.26 : 0.34) * Math.sqrt(r()) * n, w = (k === 'oil' ? 0.1 + 0.13 * r() : 0.05 + 0.15 * r()) * n, X = n / 2 + Math.cos(a) * d, Y = n / 2 + Math.sin(a) * d, G = g.createRadialGradient(X, Y, 0, X, Y, w); G.addColorStop(0, k === 'oil' ? 'rgba(8,10,14,.8)' : 'rgba(10,9,9,.30)'); G.addColorStop(k === 'oil' ? 0.75 : 0.3, k === 'oil' ? 'rgba(8,10,14,.75)' : 'rgba(12,10,9,.2)'); G.addColorStop(1, 'rgba(10,9,9,0)'); g.fillStyle = G; g.fillRect(0, 0, n, n); }
  if (k !== 'oil') { g.lineCap = 'round'; for (let i = 0; i < 22; i++) { const a = r() * TAU, d = (0.2 + r() * 0.28) * n; g.strokeStyle = `rgba(9,8,8,${0.1 + r() * 0.2})`; g.lineWidth = 1 + r() * 4; g.beginPath(); g.moveTo(n / 2 + Math.cos(a) * n * 0.1, n / 2 + Math.sin(a) * n * 0.1); g.lineTo(n / 2 + Math.cos(a) * d, n / 2 + Math.sin(a) * d); g.stroke(); } }
  soft.set(k, c); return c;
}
const fade = q => Math.min(1, (q.life - q.t) / 5);
export function drawScars(g, S, scr, vis) { for (const q of J.scars) if (vis(q.x, q.y)) { const [x, y] = scr(q.x, q.y), r = q.r * S * 1.25; g.save(); g.globalAlpha = fade(q) * 0.85; g.translate(x, y); g.scale(1, 0.72); g.rotate(q.a); g.drawImage(blot(q.k), -r, -r, r * 2, r * 2); g.restore(); } }
// Resting and flying pieces. at: 'ground' for what lies still, 'stand' for what is in the air.
export function drawBits(g, S, scr, vis, resting, dpr) {
  for (const q of J.bits) {
    if (!!q.rest !== resting || !vis(q.x, q.y)) continue; const [x, y0] = scr(q.x, q.y), y = y0 - q.z * S, s = q.s * S; g.globalAlpha = fade(q);
    if (!resting) { g.fillStyle = 'rgba(6,10,14,.35)'; g.beginPath(); g.ellipse(x, y0, s * 0.5, s * 0.25, 0, 0, 7); g.fill(); }
    g.save(); g.translate(x, y); g.rotate(q.a);
    if (q.k === 'shell') { g.fillStyle = '#6b4a1c'; g.fillRect(-s * 0.5, -s * 0.2, s, s * 0.4); g.fillStyle = '#d9a648'; g.fillRect(-s * 0.5, -s * 0.2, s * 0.9, s * 0.2); }
    else if (q.k === 'ice') { g.fillStyle = q.c || '#dfeaf3'; g.beginPath(); g.moveTo(-s * 0.5, s * 0.1); g.lineTo(-s * 0.1, -s * 0.4); g.lineTo(s * 0.5, -s * 0.05); g.lineTo(s * 0.15, s * 0.4); g.fill(); }
    else if (q.k === 'gear') { g.fillStyle = '#4c5257'; for (let i = 0; i < 4; i++) { g.rotate(TAU / 8); g.fillRect(-s * 0.55, -s * 0.13, s * 1.1, s * 0.26); } g.beginPath(); g.arc(0, 0, s * 0.4, 0, 7); g.fill(); g.fillStyle = '#7d858a'; g.beginPath(); g.arc(-s * 0.05, -s * 0.05, s * 0.28, 0, 7); g.fill(); g.fillStyle = '#23282c'; g.beginPath(); g.arc(0, 0, s * 0.13, 0, 7); g.fill(); }
    else { g.fillStyle = '#2b3136'; g.beginPath(); g.moveTo(-s * 0.55, -s * 0.3); g.lineTo(s * 0.4, -s * 0.42); g.lineTo(s * 0.58, s * 0.24); g.lineTo(-s * 0.3, s * 0.42); g.fill(); g.fillStyle = q.c || '#737b80'; g.beginPath(); g.moveTo(-s * 0.5, -s * 0.3); g.lineTo(s * 0.38, -s * 0.4); g.lineTo(s * 0.46, s * 0.12); g.lineTo(-s * 0.32, s * 0.28); g.fill(); }
    g.restore();
  } g.globalAlpha = 1;
}
export function drawSparks(g, S, scr, vis) {
  g.lineCap = 'round'; for (const q of J.sparks) if (vis(q.x, q.y)) { const [x, y0] = scr(q.x, q.y), y = y0 - q.z * S, k = 1 - q.t / q.life; g.globalAlpha = k; g.strokeStyle = k > 0.7 ? '#fff4d2' : q.c; g.lineWidth = Math.max(0.8, q.w * S * (0.4 + k)); g.beginPath(); g.moveTo(x, y); g.lineTo(x - q.vx * S * 0.028, y - (q.vy - q.vz) * S * 0.028); g.stroke(); }
  for (const q of J.bits) if (q.hot && q.t < q.hot && vis(q.x, q.y)) { const [x, y] = scr(q.x, q.y); g.globalAlpha = (1 - q.t / q.hot) * 0.7; g.fillStyle = '#ff7a2a'; g.beginPath(); g.arc(x, y - q.z * S, q.s * S * 0.4, 0, 7); g.fill(); } g.globalAlpha = 1; g.lineCap = 'butt';
}

// ---------- what grows once the snow is gone ----------
const hash = (x, y, s = 0) => { let h = (x * 374761393 + y * 668265263 + s * 974711) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const KINDS = ['tuft', 'tuft2', 'moss', 'fern', 'white', 'yellow', 'blue', 'shrub']; const plants = {};
function plant(k) {
  if (plants[k]) return plants[k]; const n = 96, c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d'); let s = KINDS.indexOf(k) * 977 + 13; const r = (a = 1, b = 0) => { s = (s * 16807) % 2147483647; return b + s / 2147483647 * (a - b); };
  g.lineCap = 'round'; g.lineJoin = 'round';
  const blade = (x, y, len, lean, w, a, b) => { const X = x + lean * len, Y = y - len, G = g.createLinearGradient(x, y, X, Y); G.addColorStop(0, a); G.addColorStop(1, b); g.fillStyle = G; g.beginPath(); g.moveTo(x - w, y); g.quadraticCurveTo(x + lean * len * 0.25 - w * 0.6, y - len * 0.6, X, Y); g.quadraticCurveTo(x + lean * len * 0.25 + w * 0.8, y - len * 0.55, x + w, y); g.fill(); };
  const DARK = '#1b2616', greens = ['#4f6630', '#66793a', '#7d8a4a', '#42592c'], pick = () => greens[Math.floor(r(4))];
  const grass = (m, h, w, x0 = 48, sp = 20) => { for (let i = 0; i < m; i++) { const u = r(1) - 0.5; blade(x0 + u * sp, 88 + r(4), h * r(1.05, 0.45), u * 1.5 + (r(1) - 0.5) * 0.5, w * r(1.2, 0.7), DARK, pick()); } };
  if (k === 'tuft') grass(26, 48, 2.6); else if (k === 'tuft2') { grass(20, 34, 2.2, 34, 22); grass(18, 44, 2.4, 60, 20); }
  else if (k === 'moss') { for (let i = 0; i < 90; i++) { const a = r(TAU), d = Math.sqrt(r(1)) * 38, x = 48 + Math.cos(a) * d, y = 66 + Math.sin(a) * d * 0.55; g.fillStyle = i < 40 ? '#2c3c1c' : pick(); g.globalAlpha = i < 40 ? 0.8 : 0.75; g.beginPath(); g.ellipse(x, y - (i < 40 ? 0 : 1.5), r(4.6, 1.6), r(3, 1.2), r(3), 0, 7); g.fill(); } g.globalAlpha = 1; }
  else if (k === 'fern') { for (let i = 0; i < 7; i++) { const u = (i - 3) / 3, len = 46 - Math.abs(u) * 8, tx = 48 + u * 34, ty = 88 - len + Math.abs(u) * 16; g.strokeStyle = '#2f4a1d'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(48, 88); g.quadraticCurveTo(48 + u * 14, 88 - len * 0.8, tx, ty); g.stroke(); for (let j = 2; j < 10; j++) { const q = j / 10, x = (1 - q) * (1 - q) * 48 + 2 * q * (1 - q) * (48 + u * 14) + q * q * tx, y = (1 - q) * (1 - q) * 88 + 2 * q * (1 - q) * (88 - len * 0.8) + q * q * ty, w = 7.5 * (1 - q * 0.75); g.fillStyle = j % 2 ? '#5d7538' : '#486230'; for (const e of [-1, 1]) { g.beginPath(); g.ellipse(x + e * w * 0.6, y + 1.5, w * 0.75, 1.9, e * 0.5, 0, 7); g.fill(); } } } }
  else if (k === 'shrub') { for (let i = 0; i < 70; i++) { const a = r(TAU), d = Math.sqrt(r(1)), x = 48 + Math.cos(a) * d * 34, y = 60 + Math.sin(a) * d * 24, up = (84 - y) / 48; g.fillStyle = i < 26 ? '#1e2a17' : up > 0.62 ? '#8b9850' : up > 0.35 ? '#5c7236' : '#3c5226'; g.beginPath(); g.ellipse(x, y, r(6.5, 3), r(4.6, 2.4), r(3), 0, 7); g.fill(); } }
  else {
    grass(12, 26, 2); const pet = { white: ['#f3f1e6', '#c9cfd6', '#e8b83c'], yellow: ['#f6c537', '#c98916', '#8a5a12'], blue: ['#7f9be8', '#4a62b4', '#e6ecff'] }[k];
    for (let i = 0; i < 6; i++) { const u = (i - 2.5) / 2.5, x = 48 + u * 30 + r(6) - 3, y = 88 - r(58, 32); g.strokeStyle = '#4c6a2a'; g.lineWidth = 1.7; g.beginPath(); g.moveTo(48 + u * 9, 88); g.quadraticCurveTo(48 + u * 13, y + 16, x, y); g.stroke(); const m = k === 'yellow' ? 9 : 6, q = k === 'yellow' ? 5.4 : 6.2; for (const [z, o] of [[pet[1], 1.2], [pet[0], 0]]) for (let j = 0; j < m; j++) { const a = j / m * TAU + i; g.fillStyle = z; g.beginPath(); g.ellipse(x + Math.cos(a) * q * 0.62, y + o + Math.sin(a) * q * 0.44, q * 0.56, q * 0.36, a, 0, 7); g.fill(); } g.fillStyle = pet[2]; g.beginPath(); g.ellipse(x, y, 2.1, 1.6, 0, 0, 7); g.fill(); }
  }
  return (plants[k] = c);
}
// One list per map. free(x, y): whether anything may grow there; share: density per zone.
export function sow(W, H, free, zone, near) {
  const L = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!free(x, y)) continue; const z = zone(x, y), patch = hash(x >> 2, y >> 2, 401) * 0.6 + hash(x >> 1, y >> 1, 402) * 0.4, edge = near(x, y), want = [0.05, 0.42, 1.25, 0.34][z] * (0.25 + 1.6 * patch * patch) + (edge ? [0.35, 0.8, 1, 0.5][z] : 0), n = Math.floor(want + hash(x, y, 403));
    for (let i = 0; i < n; i++) { const h = hash(x, y, 410 + i), f = hash(x >> 2, y >> 2, 404), k = h < 0.16 ? 'moss' : h < 0.44 ? 'tuft' : h < 0.66 ? 'tuft2' : h < 0.72 ? (z === 2 || edge ? 'fern' : 'tuft') : h < 0.76 && edge ? 'shrub' : h < 0.94 ? (z ? ['white', 'yellow', 'blue'][Math.floor(f * 3)] : 'tuft') : 'moss'; L.push({ x: x + 0.12 + hash(x, y, 420 + i) * 0.76, y: y + 0.2 + hash(x, y, 430 + i) * 0.78, k, s: (k === 'shrub' ? 1.15 : k === 'moss' ? 1.0 : 0.78) * (0.75 + 0.5 * hash(x, y, 440 + i)), f: hash(x, y, 450 + i) < 0.5, d: hash(x, y, 460 + i) }); }
  }
  return L.sort((a, b) => a.y - b.y);
}
export function drawPlant(g, q, S, scr, grown, t, dpr) {
  const [x, y] = scr(q.x, q.y), k = grown < 1 ? 1 - Math.pow(1 - grown, 3) : 1, over = grown < 1 ? 1 + 0.18 * Math.sin(Math.min(1, grown) * Math.PI) : 1, w = q.s * S * k * over, c = plant(q.k); if (w < 3) return;
  g.save(); g.translate(x, y); if (q.k !== 'moss') g.transform(1, 0, Math.sin(t * 1.3 + q.x * 0.8 + q.y * 0.5) * 0.06 + Math.sin(t * 3.1 + q.d * 9) * 0.025, 1, 0, 0); if (q.f) g.scale(-1, 1); g.drawImage(mip(c, w * dpr), -w / 2, -w * 0.93, w, w); g.restore();
}
