// Opening: the valley at night seen from above, one lamp at the repair station. Pressing start dives into that lamp.
// The pictures are baked by tools/atlas/bake.mjs; snow, lamp, names and thawed regions are drawn live.
// The lamp then becomes the one over the station gate. The lights of the truck's arrival are at the end of this file.
import { PICTURES } from './sprites.js';
import { COPY } from './copy.js';
import { TRUCK } from './entry.js';

const W = 2048, H = 1280, HQ = [720, 650], PLACES = [HQ, [945, 560], [420, 745], [1775, 540]]; // map positions of the station and the three zones
const CLOSE = 3, DIVE = 1.9, DUSK = 0.84, CLEAR = 0.55; // scale of the close picture, seconds of the dive, when its edges start to sink into dusk, seconds until the game is clear
const pic = {}, flakes = Array.from({ length: 170 }, () => [Math.random(), Math.random(), 0.35 + Math.random() * 0.65, Math.random() * 7]);
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), ease = k => k * k * (3 - 2 * k);
const sheet = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
let mist = null;
// A tile of soft cloud, seamless in both directions.
function cloud() { const n = 512, c = sheet(n, n), g = c.getContext('2d'); let q = 11; const R = () => ((q = (q * 16807) % 2147483647) / 2147483647); for (let i = 0; i < 90; i++) { const x = R() * n, y = R() * n, r = 40 + R() * 130, a = 0.05 + R() * 0.07; for (const dx of [-n, 0, n]) for (const dy of [-n, 0, n]) { const X = x + dx, Y = y + dy; if (X + r < 0 || X - r > n || Y + r < 0 || Y - r > n) continue; const G = g.createRadialGradient(X, Y, 0, X, Y, r); G.addColorStop(0, i % 3 ? `rgba(120,146,176,${a})` : `rgba(8,13,22,${a * 1.7})`); G.addColorStop(1, 'rgba(60,80,110,0)'); g.fillStyle = G; g.fillRect(X - r, Y - r, 2 * r, 2 * r); } } const o = sheet(128, 128), q2 = o.getContext('2d'); q2.imageSmoothingQuality = 'high'; q2.drawImage(c, 0, 0, 128, 128); return o; } // small on purpose: scaling averages the dither of the gradients
let cv, ctx, thaw = null, close = null, shown = false, lit = 0, t = 0, dive = null;

export const opening = { get shown() { return shown; }, get diving() { return !!dive && !dive.done; }, get solid() { return shown && !(dive && dive.done); }, claimed: 0, to: null }; // to: where on the screen the lamp goes while the picture clears

async function loadOpening(canvas) {
  cv = canvas; ctx = cv.getContext('2d');
  await Promise.all(['atlas_night', 'atlas_station', 'atlas_spring', 'atlas_mask'].map(async k => { if (!PICTURES[k]) return; const i = new Image(); i.src = PICTURES[k]; try { await i.decode(); pic[k] = i; } catch { /* the page still works on a plain ground */ } }));
  const s = pic.atlas_station; if (!s) return;
  // The close picture fades out towards its rim, so that it can grow out of the wide one.
  close = sheet(s.width, s.height); const g = close.getContext('2d'); g.drawImage(s, 0, 0); g.globalCompositeOperation = 'destination-in';
  g.translate(s.width / 2, s.height / 2); g.scale(1, s.height / s.width); const f = g.createRadialGradient(0, 0, s.width * 0.22, 0, 0, s.width / 2); f.addColorStop(0, '#000'); f.addColorStop(1, 'transparent'); g.fillStyle = f; g.fillRect(-s.width, -s.width, s.width * 2, s.width * 2);
}
export { loadOpening };
// n: how many zones are claimed. The ground of those zones lies in spring, all of the valley after the last one.
function melt(n) {
  thaw = null; if (!n || !pic.atlas_spring || !pic.atlas_mask) return;
  const c = sheet(pic.atlas_spring.width, pic.atlas_spring.height), g = c.getContext('2d'); g.drawImage(pic.atlas_spring, 0, 0);
  if (n < 3) {
    const m = sheet(pic.atlas_mask.width, pic.atlas_mask.height), q = m.getContext('2d'); q.drawImage(pic.atlas_mask, 0, 0); const im = q.getImageData(0, 0, m.width, m.height), d = im.data;
    for (let i = 0; i < d.length; i += 4) d[i + 3] = clamp(d[i] + d[i + 1] + (n > 1 ? d[i + 2] : 0), 0, 255); q.putImageData(im, 0, 0);
    g.fillStyle = 'rgba(20,34,62,.34)'; g.fillRect(0, 0, c.width, c.height); g.globalCompositeOperation = 'destination-in'; g.imageSmoothingQuality = 'high'; g.drawImage(m, 0, 0, c.width, c.height);
  }
  thaw = c;
}
export function showOpening(claimed = 0) { opening.claimed = claimed; opening.to = null; melt(claimed); shown = true; dive = null; cv.hidden = false; cv.style.opacity = 1; document.body.classList.remove('dive'); }
// Runs `enter` at the end of the dive and clears over the running game. Any key or click cuts it short, from wherever the dive has got to.
export function diveIn(enter) { if (dive) return; dive = { k: 0, out: 0, done: false, enter }; document.body.classList.add('dive'); if (calm()) land(); }
export function skipDive() { if (dive && !dive.done) land(); }
function land() { dive.done = true; dive.enter(); document.body.classList.remove('dive'); }
function hide() { shown = false; dive = null; opening.to = null; cv.hidden = true; document.body.classList.remove('dive'); }

export function drawOpening(dt) {
  if (!shown) return; t += dt; lit = Math.min(1, lit + dt / 1.1);
  if (dive && dive.done) { dive.out += dt / CLEAR; if (dive.out >= 1) { hide(); return; } }
  else if (dive) { dive.k = Math.min(1, dive.k + dt / DIVE); }
  const w = cv.clientWidth, h = cv.clientHeight, r = Math.min(devicePixelRatio || 1, 1.5), pw = Math.round(w * r), ph = Math.round(h * r); if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; }
  const still = calm(), k = dive ? ease(dive.k) : 0, fit = Math.max(w / W, h / H) * 1.05 * (still ? 1 : 1 + 0.012 * Math.sin(t * 0.13)), z = fit * Math.pow(7, k);
  // The lamp rests left of the middle and moves to the centre during the dive; the map always fills the screen.
  const x0 = clamp(w * 0.37, w - (W - HQ[0]) * fit, HQ[0] * fit), y0 = clamp(h * 0.5, h - (H - HQ[1]) * fit, HQ[1] * fit), X = x0 + (w / 2 - x0) * k, Y = y0 + (h / 2 - y0) * k, at = ([x, y]) => [X + (x - HQ[0]) * z, Y + (y - HQ[1]) * z];
  const [ox, oy] = at([0, 0]); ctx.setTransform(r, 0, 0, r, 0, 0); ctx.imageSmoothingQuality = 'high'; ctx.fillStyle = '#1b2433'; ctx.fillRect(0, 0, w, h);
  if (pic.atlas_night) ctx.drawImage(pic.atlas_night, ox, oy, W * z, H * z); if (thaw) ctx.drawImage(thaw, ox, oy, W * z, H * z);
  if (close && k > 0 && !thaw) { ctx.globalAlpha = clamp((z / fit - 1.3) / 1.5, 0, 1); const cw = close.width / CLOSE * z, ch = close.height / CLOSE * z; ctx.drawImage(close, X - cw / 2, Y - ch / 2, cw, ch); ctx.globalAlpha = 1; }
  // Low cloud drifts over the valley in two depths; the lamp shines through it.
  if (!still || t < 1) mist = mist || cloud(); const drift = clamp(1 - k * 1.6, 0, 1); if (mist && drift > 0) for (const [q, v, a] of [[1.15, 5, 0.50], [1.9, 11, 0.34]]) { const mw = 820 * q * fit, mh = 820 * q * fit, px = -((t * v * (still ? 0 : 1) + q * 300) % mw), py = -((t * v * 0.25 * (still ? 0 : 1) + q * 170) % mh); ctx.globalAlpha = a * drift * [1, 0.7, 0.4, 0.2][Math.min(3, opening.claimed)]; for (let i = px; i < w; i += mw) for (let j = py; j < h; j += mh) ctx.drawImage(mist, i, j, mw, mh); ctx.globalAlpha = 1; }
  // Until the lamp is on, the station lies in the dark as well.
  if (lit < 1) { const R = 190 * z, g = ctx.createRadialGradient(X, Y, 0, X, Y, R); g.addColorStop(0, `rgba(27,36,51,${0.96 * (1 - lit)})`); g.addColorStop(0.6, `rgba(27,36,51,${0.9 * (1 - lit)})`); g.addColorStop(1, 'rgba(27,36,51,0)'); ctx.fillStyle = g; ctx.fillRect(X - R, Y - R, R * 2, R * 2); }
  const flick = still ? 1 : 0.93 + 0.07 * Math.sin(t * 6.3) * Math.sin(t * 2.7), glow = (a, R, x = X, y = Y) => { const g = ctx.createRadialGradient(x, y, 0, x, y, R); g.addColorStop(0, `rgba(255,190,96,${a})`); g.addColorStop(0.3, `rgba(255,158,64,${a * 0.34})`); g.addColorStop(1, 'rgba(255,140,50,0)'); ctx.fillStyle = g; ctx.fillRect(x - R, y - R, R * 2, R * 2); };
  ctx.globalCompositeOperation = 'lighter'; glow(0.42 * lit * flick * (thaw ? 0.6 : 1), 118 * z); glow(0.5 * lit * flick, 30 * z); ctx.globalCompositeOperation = 'source-over';
  const v = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.42, w / 2, h / 2, Math.hypot(w, h) * 0.58); v.addColorStop(0, 'rgba(8,13,22,0)'); v.addColorStop(1, 'rgba(8,13,22,.68)'); ctx.fillStyle = v; ctx.fillRect(0, 0, w, h);
  // Snow drifts by, then rushes past on the way down. Claimed ground keeps the last flakes only.
  ctx.fillStyle = '#e4edf5'; const rush = k * 2.6, n = opening.claimed >= 3 ? 24 : opening.claimed ? 90 : flakes.length;
  for (let i = 0; i < n; i++) { const [a, b, s, q] = flakes[i]; let x = (a + t * 0.012 * s + Math.sin(t * 0.5 + q) * 0.004) % 1 * w, y = (b + t * 0.03 * s) % 1 * h; const e = 1 + rush * s * 1.6, L = 1 + s * 1.5; x = X + (x - X) * e; y = Y + (y - Y) * e; ctx.globalAlpha = 0.18 + 0.5 * s; if (k > 0.05) { const m = 1 - 0.09 * s * Math.min(1, k * 2); ctx.strokeStyle = '#e4edf5'; ctx.lineWidth = L * (1 + k); ctx.beginPath(); ctx.moveTo(X + (x - X) * m, Y + (y - Y) * m); ctx.lineTo(x, y); ctx.stroke(); } else { ctx.beginPath(); ctx.arc(x, y, L, 0, 7); ctx.fill(); } }
  ctx.globalAlpha = clamp(1 - k * 5, 0, 1) * lit; if (ctx.globalAlpha > 0) names(at, w); ctx.globalAlpha = 1;
  if (!dive) return;
  // Only the edges sink into dusk, the lamp stays lit. There is no black frame between the map and the gate.
  const dusk = 0.8 * ease(clamp((dive.k - DUSK) / (1 - DUSK), 0, 1));
  if (dusk > 0) { const g = ctx.createRadialGradient(X, Y, 0, X, Y, Math.hypot(w, h) * 0.55); g.addColorStop(0, 'rgba(30,20,14,0)'); g.addColorStop(0.35, `rgba(20,17,18,${dusk * 0.6})`); g.addColorStop(1, `rgba(9,13,21,${dusk})`); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h); }
  if (dive.k > 0) skipHint(ctx, w, h, clamp(dive.k * 5, 0, 1));
  if (dive.done) { // the picture clears; what is left of its lamp shrinks into the lamp over the gate
    const u = ease(clamp(dive.out, 0, 1)), [gx, gy] = opening.to || [X, Y]; ctx.globalCompositeOperation = 'destination-in'; ctx.fillStyle = `rgba(0,0,0,${1 - u})`; ctx.fillRect(0, 0, w, h); ctx.globalCompositeOperation = 'source-over';
    if (k > 0.5) glow(0.5 * flick * (1 - u) * Math.min(1, u * 4), 30 * z * (1 - 0.7 * u),X + (gx - X) * u, Y + (gy - Y) * u);
  } else if (dive.k >= 1) land();
}
// Names of the station and of the ground that has been won back; the next zone is named in the dark.
function names(at, w) {
  const px = clamp(w / 100, 12, 28), a0 = ctx.globalAlpha; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  PLACES.forEach((p, i) => {
    if (i > opening.claimed + 1) return; const [x, y] = at(p), own = i <= opening.claimed, s = COPY.zones[i].n; const Y = y + (i ? 0 : px * 3.4);
    ctx.globalAlpha = a0 * (own ? 1 : 0.62); ctx.font = `700 ${px}px "Microsoft YaHei UI","Microsoft YaHei","PingFang SC","Noto Sans SC",sans-serif`; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(12,20,32,.8)'; ctx.strokeText(s, x, Y); ctx.fillStyle = own ? '#fff1d6' : '#a9bccd'; ctx.fillText(s, x, Y);
    if (i) { ctx.font = `600 ${px * 0.76}px "Microsoft YaHei UI","Microsoft YaHei","PingFang SC","Noto Sans SC",sans-serif`; const n = own ? COPY.opening.claimed : COPY.zoneStates.frozen.label; ctx.strokeText(n, x, Y + px * 1.25); ctx.fillStyle = own ? '#ffc56b' : '#8fa5b8'; ctx.fillText(n, x, Y + px * 1.25); }
  });
}
// "Any key skips", at the same place in the dive and in the ride. w and h in CSS pixels, a: 0 to 1.
export function skipHint(g, w, h, a = 1) {
  if (!(a > 0)) return; const k = clamp(Math.min(w / 1600, h / 900), 1, 2.4);
  g.save(); g.globalAlpha = 0.6 * Math.min(1, a); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.font = `700 ${14 * k}px "Microsoft YaHei UI","Microsoft YaHei","PingFang SC","Noto Sans SC",system-ui,sans-serif`;
  g.lineWidth = 3.5 * k; g.strokeStyle = 'rgba(22,38,46,.92)'; g.strokeText(COPY.opening.skip, w / 2, h - 34); g.fillStyle = '#d6e2ec'; g.fillText(COPY.opening.skip, w / 2, h - 34); g.restore();
}

// ---------- lights of the arrival ----------
// Levels come from entry.js. World positions in tiles; the marker lamps are pixels of the 1280 x 768 truck sprite, 256 to a tile.
const GATE = [2.2, 34.35], MARKS = [[1207, 156], [60, 267]];
// Where the lamp over the gate hangs. The renderer turns it into screen pixels for opening.to.
export const GATE_LAMP = GATE;
// Lamps for stage.js. add, beam and day are the helpers of lamps() in ui.js; colours are linear.
export function arrivalLamps(s, { add, beam, day, t = 0 }) {
  const q = s.arrivalGlow(); if (!q) return; const X = s.truckX(), head = s.truckFan();
  if (q.gate > 0) add(2.4, 37, 6.2, [1, 0.62, 0.28], 0.95 * q.gate * (0.95 + 0.05 * Math.sin(t * 6.3) * Math.sin(t * 2.7)), { z: 2.4, cast: 0, fall: 3, haze: 0.9 });
  if (q.mark > 0) for (const [px, py] of MARKS) { const x = X + px / 256; if (x > TRUCK.gate + 0.25) add(x, TRUCK.y - 0.2, 2.2, [1, 0.42, 0.08], 0.85 * q.mark, { z: (768 - py) / 256, cast: 0, fall: 3, haze: 0.6 }); }
  if (q.cab > 0) { const x = X + TRUCK.door; add(x, TRUCK.y + 0.45, 2.8, [1, 0.62, 0.28], 1.7 * q.cab, { cast: 1 }); beam({ x, y: TRUCK.y - 0.1, a: Math.PI / 2, half: 0.6 * q.cab, r: 4 }, [1, 0.62, 0.28], 2 * q.cab, { cast: 1, lens: 0 }); }
  if (head) { // a filament starts deep orange and whitens as it heats up
    const h = head.k, k = (1 - 0.7 * day(8.5, 36)) * h, c = [1, 0.42 + 0.36 * h, 0.12 + 0.34 * h];
    beam(head, c, 2.9 * k, { fall: 1.4 }); beam({ ...head, y: head.y + 1.35, half: 0.42, r: head.r * 0.94 }, c, 1.7 * k); add(X + 4.4, TRUCK.y + 0.2, 4.6, [1, 0.62, 0.28], 0.8 * k, { cast: 1 }); add(1.6, 36.4, 4.6, [0.62, 0.82, 1], 0.45 * h, { cast: 0, haze: 0.2 });
  }
}
// The glass of the gate lamp and of the marker lamps, on the glow layer. scr: tiles to pixels, S: pixels per tile.
export function arrivalGlints(g, s, scr, S) {
  const q = s.arrivalGlow(); if (!q || !(q.gate > 0 || q.mark > 0)) return;
  const dot = (x, y, r, a, c) => { const G = g.createRadialGradient(x, y, 0, x, y, r); G.addColorStop(0, `rgba(255,236,196,${a})`); G.addColorStop(0.24, `rgba(${c},${a * 0.6})`); G.addColorStop(1, `rgba(${c},0)`); g.fillStyle = G; g.fillRect(x - r, y - r, r * 2, r * 2); };
  g.save(); g.globalCompositeOperation = 'lighter'; if (q.gate > 0) dot(...scr(...GATE), S * 0.55, 0.62 * q.gate, '255,176,84');
  if (q.mark > 0) { const X = s.truckX(), [gx] = scr(TRUCK.gate + 0.25, 0); g.beginPath(); g.rect(gx, -9999, 29999, 29999); g.clip(); for (const [px, py] of MARKS) dot(...scr(X + px / 256, TRUCK.y - (768 - py) / 256), S * 0.42, 0.85 * q.mark, '255,142,36'); }
  g.restore();
}
