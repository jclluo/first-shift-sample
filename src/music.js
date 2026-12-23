// The opening theme, takeover cue and danger percussion share one clock.
// Field songs have their own tempos. All music and reverb pass through a common fade.
import { createShiftScore } from './tracks.js';
const BEAT = 60 / 66, HALF = 2 * BEAT, TAU = 2 * Math.PI, RATE = 32000;
const hz = m => 440 * Math.pow(2, (m - 69) / 12);

// ---------- instruments ----------
const bank = { piano: [], strings: [], bell: null, bass: null, drum: null, tick: null, clang: null, heart: null, hall: null, ready: false };
let rs = 90210; const rnd = () => (rs = (rs * 16807) % 2147483647) / 2147483647;

// Inverse FFT of a spectrum with random phases: a wide, slowly moving tone that loops without a seam.
function ifft(re, im) {
  const n = re.length; for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let len = 2; len <= n; len <<= 1) {
    const h = len >> 1, c = Math.cos(TAU / len), s = Math.sin(TAU / len), wr = new Float64Array(h), wi = new Float64Array(h); wr[0] = 1; for (let k = 1; k < h; k++) { wr[k] = wr[k - 1] * c - wi[k - 1] * s; wi[k] = wr[k - 1] * s + wi[k - 1] * c; }
    for (let i = 0; i < n; i += len) for (let k = 0; k < h; k++) { const a = i + k, b = a + h, x = re[b] * wr[k] - im[b] * wi[k], y = re[b] * wi[k] + im[b] * wr[k]; re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y; }
  }
}
const level = (d, peak) => { let m = 1e-9; for (const v of d) m = Math.max(m, Math.abs(v)); for (let i = 0; i < d.length; i++) d[i] *= peak / m; return d; };
function strings(m) {
  const n = 1 << 17, re = new Float64Array(n), im = new Float64Array(n), f0 = hz(m);
  for (let h = 1; h * f0 < 9000 && h < 48; h++) {
    const f = h * f0, body = 1 + 0.9 * Math.exp(-Math.pow((f - 480) / 190, 2)) + 0.7 * Math.exp(-Math.pow((f - 1150) / 330, 2)), a = body * Math.pow(h, -1.25) * (h % 2 ? 1 : 0.82), bw = (Math.pow(2, 26 / 1200) - 1) * f0 * Math.pow(h, 0.92), c = f / RATE * n, w = Math.max(1.2, bw / RATE * n), from = Math.max(1, Math.floor(c - 3 * w)), to = Math.min(n / 2 - 1, Math.ceil(c + 3 * w));
    for (let i = from; i <= to; i++) { const g = a / Math.sqrt(w) * Math.exp(-Math.pow((i - c) / w, 2)), p = rnd() * TAU; re[i] += g * Math.cos(p); im[i] += g * Math.sin(p); }
  }
  ifft(re, im); return level(Float32Array.from(re), 0.5);
}
function partials(len, list) { // [frequency, level, decay in s, attack in s]
  const n = Math.round(len * RATE), d = new Float32Array(n);
  for (const [f, a, t60, atk = 0.002] of list) { if (f > RATE * 0.45) continue; const w = TAU * f / RATE, k = 2 * Math.cos(w), fall = Math.pow(0.001, 1 / (t60 * RATE)); let y1 = 0, y2 = -Math.sin(w), e = a; const rise = atk * RATE; for (let i = 0; i < n; i++) { const y = k * y1 - y2; y2 = y1; y1 = y; d[i] += y * e * (i < rise ? i / rise : 1); e *= fall; } }
  return d;
}
// A felt piano: three strings to a note, stiff enough to stretch their partials, struck softly and heard through a wooden board from two sides.
const knots = Array.from({ length: 12 }, () => rnd() * TAU), board = (f, side) => { const x = Math.log2(f); return Math.pow(10, (2.6 * Math.sin(x * 2.3 + knots[0]) + 2.2 * Math.sin(x * 5.1 + knots[1]) + 2.4 * Math.sin(x * 9.7 + knots[2 + side]) + 1.8 * Math.sin(x * 17 + knots[4 + side])) / 20); };
const wood = Array.from({ length: 18 }, () => [75 * Math.pow(20, rnd()), 0.3 + 0.7 * rnd(), 0.05 + 0.15 * rnd()]);
function* piano(m) {
  const f0 = hz(m), n = Math.round(RATE * Math.min(6, 3 + 3 * Math.pow(131 / f0, 0.4))), out = [new Float32Array(n), new Float32Array(n)], fc = Math.max(1050, 2.1 * f0), tune3 = [0, 0.8 + 0.5 * rnd(), -0.7 - 0.5 * rnd()];
  for (let h = 1; h < 44; h++) {
    const f = h * f0 * Math.sqrt(1 + 0.00038 * h * h); if (f > 9000) break;
    const a = (0.06 + Math.abs(Math.sin(Math.PI * h / 8.3))) * Math.pow(h, -0.55) / Math.pow(1 + (f / fc) * (f / fc), 1.15) * f * f / (f * f + 8100) * (0.7 + 0.6 * rnd()), t = 11 * Math.pow(131 / f0, 0.5) / (1 + Math.pow(f / 900, 1.2)) * (0.75 + 0.5 * rnd()), rise = RATE * (0.0045 + 0.006 / h);
    for (const c of tune3) for (const side of [0, 1]) {
      const w = TAU * f * Math.pow(2, c / 1200) / RATE, k = 2 * Math.cos(w), p = (rnd() - 0.5) * 1.6, fast = Math.pow(0.001, 1 / (t * 0.26 * RATE)), slow = Math.pow(0.001, 1 / (t * RATE)), d = out[side]; let y1 = Math.sin(p), y2 = Math.sin(p - w), e1 = a * board(f, side) * 0.72, e2 = e1 * 0.36;
      for (let i = 0; i < n && e2 > 2e-5; i++) { const y = k * y1 - y2; y2 = y1; y1 = y; d[i] += y * (e1 + e2) * (i < rise ? 0.5 - 0.5 * Math.cos(Math.PI * i / rise) : 1); e1 *= fast; e2 *= slow; }
      yield;
    }
  }
  // The key, the felt and the board answer the stroke.
  for (const side of [0, 1]) { const d = out[side]; for (const [f, a, t] of wood) { const w = TAU * f / RATE, fall = Math.pow(0.001, 1 / (t * RATE)), p = rnd() * TAU; let e = a * (m < 60 ? 0.047 : 0.041); for (let i = 0; i < RATE * 0.2; i++) { d[i] += Math.sin(w * i + p) * e * Math.min(1, i / 90); e *= fall; } } let lp = 0, l2 = 0; for (let i = 0; i < RATE * 0.12; i++) { lp += (rnd() * 2 - 1 - lp) * 0.16; l2 += (lp - l2) * 0.16; d[i] += l2 * (m < 60 ? 1.3 : 1.1) * Math.min(1, i / 120) * Math.exp(-i / (RATE * 0.014)); } }
  const peak = Math.max(...out.map(d => d.reduce((q, v) => Math.max(q, Math.abs(v)), 0))); for (const d of out) { for (let i = 0; i < n; i++) d[i] *= 0.8 / peak * Math.min(1, (n - i) / 5000); } return out;
}
const bell = () => level(partials(4.5, [[hz(84), 1, 3.4, 0.014], [hz(84) * 1.0025, 0.6, 4.2, 0.03], [hz(84) * 2.0, 0.16, 2.2, 0.012], [hz(84) * 2.756, 0.10, 0.9, 0.008], [hz(84) * 5.404, 0.03, 0.35], [hz(72), 0.20, 3.0, 0.05]]), 0.6); // struck glass, more breath than strike
function bass() { // a saw closing its own filter, driven a little, with the scrape of a relay on top
  const n = Math.round(RATE * 0.40), d = new Float32Array(n), f = hz(38); let p = 0, q = 0.5, a = 0, b = 0, c = 0, r = 0; for (let i = 0; i < n; i++) { p = (p + f / RATE) % 1; q = (q + f * 1.007 / RATE) % 1; const t = i / RATE, x = (p + q - 1) * 0.9 + Math.sin(TAU * f * t) * 0.35 - r * 0.9, k = 1 - Math.exp(-TAU * (110 + 1900 * Math.exp(-t * 22)) / RATE); a += (x - a) * k; b += (a - b) * k; c += (b - c) * k; r = b - c; d[i] = (Math.tanh(c * 2.6) + (rnd() * 2 - 1) * 0.10 * Math.exp(-t * 130)) * Math.min(1, t * 500) * Math.exp(-t * 7.6) * Math.min(1, (n - i) / 1200); } return level(d, 0.8);
}
function drum() { const n = Math.round(RATE * 1.3), d = new Float32Array(n); let p = 0, lp = 0; for (let i = 0; i < n; i++) { const t = i / RATE; p += (46 + 62 * Math.exp(-t * 24)) / RATE; lp += (rnd() * 2 - 1 - lp) * 0.09; d[i] = Math.sin(TAU * p) * Math.exp(-t * 4.6) * Math.min(1, t * 420) + lp * 1.15 * Math.min(1, t * 420) * Math.exp(-t * 26) + Math.sin(TAU * p * 1.59) * 0.22 * Math.exp(-t * 11); } return level(d, 0.9); }
function tick() { const n = Math.round(RATE * 0.12), d = new Float32Array(n); let a = 0, b = 0; for (let i = 0; i < n; i++) { const t = i / RATE, x = rnd() * 2 - 1; a += (x - a) * 0.62; b += (a - b) * 0.30; d[i] = (a - b) * Math.exp(-t * 62) + Math.sin(TAU * 3170 * t) * 0.16 * Math.exp(-t * 80); } return level(d, 0.5); }
const clang = () => level(partials(2.2, [[311, 0.6, 1.5], [466, 0.5, 1.1], [743, 0.7, 0.9], [1187, 0.45, 0.6], [1723, 0.3, 0.4], [2411, 0.2, 0.25]]), 0.5);
function heart() { const n = Math.round(RATE * 0.5), d = new Float32Array(n); for (const [at, v, f] of [[0, 1, 58], [0.17, 0.62, 49]]) for (let i = 0; i < RATE * 0.24; i++) { const t = i / RATE; d[Math.round(at * RATE) + i] += v * Math.sin(TAU * (f * t + 0.55 * (1 - Math.exp(-t * 40)))) * Math.min(1, t * 160) * Math.exp(-t * 19) * Math.min(1, (0.24 - t) * 40); } return level(d, 0.8); }
function hall() { const n = Math.round(RATE * 3.6), out = []; for (let ch = 0; ch < 2; ch++) { const d = new Float32Array(n); let lp = 0, hp = 0; for (let i = 0; i < n; i++) { const t = i / RATE, x = rnd() * 2 - 1; lp += (x - lp) * (0.10 + 0.62 * Math.exp(-t * 2.3)); hp += (lp - hp) * 0.012; d[i] = (lp - hp) * Math.pow(10, -3 * t / 3.4) * Math.min(1, t / 0.018); } for (let k = 0; k < 9; k++) d[Math.round(RATE * (0.011 + 0.071 * rnd()))] += (rnd() - 0.5) * 0.9; let e = 0; for (const v of d) e += v * v; for (let i = 0; i < n; i++) d[i] *= 1 / Math.sqrt(e); out.push(d); } return out; }

// Worked out a piece at a time while the title is up, so that no frame waits for it.
const PIANO = [43, 48, 53, 58, 63, 68, 73, 78, 83], STRINGS = [33, 39, 45, 51, 57, 63, 69, 75, 81];
function* forge() { bank.hall = hall(); yield; for (const m of STRINGS) { bank.strings.push([m, strings(m)]); yield; } for (const m of PIANO) bank.piano.push([m, yield* piano(m)]); for (const [k, m, make] of [['bell', 84, bell], ['bass', 38, bass], ['drum', 0, drum], ['tick', 0, tick], ['clang', 0, clang], ['heart', 0, heart]]) { bank[k] = [[m, make()]]; yield; } bank.ready = true; }
const work = forge(); let begun = false;
export function tune(all) { if (all) { while (!work.next().done); return; } if (begun) return; begun = true; const next = () => { const t = performance.now(); while (performance.now() - t < 5) if (work.next().done) return; setTimeout(next, 12); }; setTimeout(next, 300); }
export const tuned = () => bank.ready;

// ---------- the notes ----------
// Chords: bass, then the upper voices. The winter chords keep their upper voices while the ground under them moves.
const HOME = [[41, 57, 60, 64, 67], [40, 55, 60, 64], [38, 57, 60, 65], [34, 57, 62, 65], [43, 58, 62, 65], [45, 57, 60, 65], [34, 57, 62, 65], [36, 55, 60, 65]];
const HUNT = [[38, 53, 57, 62], [38, 53, 57, 62], [34, 53, 58, 62], [36, 52, 55, 60]];
const THAW = [[41, 60, 65, 69, 72], [34, 58, 62, 65, 69], [36, 60, 64, 67, 72], [41, 60, 65, 67, 72], [34, 58, 62, 69, 74], [36, 60, 64, 67, 74], [41, 57, 65, 69, 72], [41, 57, 60, 65, 72]];
// The theme: beat, note, weight. Its first three notes, A G A, return in every scene.
const THEME = [[0, 69, 1], [3, 67, 0.6], [3.5, 69, 0.7], [4, 72, 0.95], [6, 67, 0.75], [8, 65, 0.7], [9, 69, 0.75], [10, 74, 1], [12, 72, 0.85], [13.5, 69, 0.6], [14, 65, 0.7], [16, 70, 0.95], [19, 69, 0.6], [19.5, 70, 0.7], [20, 72, 0.9], [22, 77, 1], [24, 76, 0.9], [25, 74, 0.75], [26, 69, 0.8], [28, 67, 0.75]];
const COLD = [[[0, 69, 0.8], [3, 67, 0.45], [3.5, 69, 0.5], [8, 65, 0.6]], [[16, 70, 0.7], [19, 69, 0.45], [19.5, 67, 0.45], [24, 64, 0.6]], [[8, 76, 0.5], [9, 74, 0.45], [10, 69, 0.6]], [[2, 57, 0.6], [3, 64, 0.5], [4, 69, 0.55], [22, 62, 0.5], [24, 57, 0.5]]];
const BLOOM = [[0, 72, 0.9], [1, 77, 0.95], [2, 81, 1], [4, 81, 0.85], [5.5, 79, 0.65], [6, 81, 0.8], [8, 84, 1], [10, 79, 0.8], [12, 77, 0.85], [13, 81, 0.75], [14, 72, 0.7], [16, 82, 0.8], [18, 81, 0.75], [19, 77, 0.7], [20, 79, 0.85], [22, 76, 0.7], [24, 77, 0.95], [26, 72, 0.6], [28, 69, 0.7]];

let M = null;
function engine(ctx, out) {
  const g = v => { const n = ctx.createGain(); n.gain.value = v; return n; }, buf = d => { const two = Array.isArray(d) ? d : [d], b = ctx.createBuffer(two.length, two[0].length, RATE); two.forEach((c, i) => b.getChannelData(i).set(c)); return b; };
  const tone = ctx.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 16000; tone.Q.value = 0.4;
  const room = ctx.createConvolver(), sr = ctx.sampleRate, k = RATE / sr, ir = ctx.createBuffer(2, Math.floor((bank.hall[0].length - 1) / k), sr); room.normalize = false; // a convolver takes only the rate of the device
  for (const c of [0, 1]) { const d = ir.getChannelData(c), h = bank.hall[c]; for (let i = 0; i < d.length; i++) { const x = i * k, j = Math.floor(x), f = x - j; d[i] = (h[j] * (1 - f) + (h[j + 1] || 0) * f) * Math.sqrt(k); } } room.buffer = ir; const wet = g(1); wet.connect(room); room.connect(tone);
  const shift = createShiftScore(ctx, out, tone, wet, 16 * HALF);
  // name: [dry, share of the hall]
  const lay = {}; for (const [k, dry, send] of [['drone', 0.9, 0.12], ['pad', 0.55, 0.42], ['high', 0.35, 0.55], ['keys', 0.80, 0.34], ['left', 0.80, 0.30], ['bells', 0.42, 0.55], ['pulse', 0.95, 0.07], ['drums', 1, 0.16], ['heart', 1, 0]]) { const n = g(0), a = g(dry), b = g(send); n.connect(a); a.connect(k === 'heart' ? out : tone); n.connect(b); b.connect(wet); lay[k] = n; }
  const set = {}; for (const k of ['piano', 'strings', 'bell', 'bass', 'drum', 'tick', 'clang', 'heart']) set[k] = bank[k].map(([m, d]) => [m, buf(d)]);
  return { ctx, tone, lay, set, shift, at: 0, n: 0, mode: '', heat: 0 };
}
function note(kind, layer, m, t, v, { len = 0, atk = 0.004, rel = 0.3, pan = 0 } = {}) {
  const c = M.ctx, set = M.set[kind]; let q = set[0]; for (const e of set) if (Math.abs(e[0] - m) < Math.abs(q[0] - m)) q = e;
  const s = c.createBufferSource(), g = c.createGain(); s.buffer = q[1]; s.playbackRate.value = set.length > 1 || kind === 'bell' || kind === 'bass' ? Math.pow(2, (m - q[0]) / 12) : m || 1; g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + atk);
  if (len) { g.gain.setValueAtTime(v, t + Math.max(atk, len)); g.gain.setTargetAtTime(0, t + Math.max(atk, len), rel / 3); }
  let end = g; if (pan && c.createStereoPanner) { end = c.createStereoPanner(); end.pan.value = pan; g.connect(end); }
  if (kind === 'piano') { const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.2; lp.frequency.value = 900 + 8200 * v; s.connect(lp); lp.connect(g); } else s.connect(g);
  end.connect(M.lay[layer]); if (kind === 'strings') { s.loop = true; s.start(t, Math.random() * 3.5); } else s.start(t); if (len) s.stop(t + Math.max(atk, len) + rel * 2.2); s.onended = () => { s.disconnect(); g.disconnect(); end.disconnect(); };
}
const bow = (layer, m, t, v, len, atk = 1.3, rel = 2.2) => { for (const p of [-0.6, 0.6]) note('strings', layer, m, t, v, { len, atk, rel, pan: p }); };
const hum = () => (Math.random() - 0.5) * 0.030, weigh = () => 0.85 + Math.random() * 0.30;

// Half a bar at a time. h counts half bars since the scene began, b is the beat within the eight-bar phrase.
function play(t, st) {
  const mode = M.mode, h = M.n++, phrase = Math.floor(h / 16), i = h % 16, bar = i >> 1, b = i * 2, even = !(i & 1), hot = M.heat;
  const keys = (list, v, layer = 'keys', up = 0, kind = 'piano') => { for (const [q, m, w] of list) if (q >= b && q < b + 2) note(kind, layer, m + up, t + (q - b) * BEAT + Math.abs(hum()), v * w * weigh() * (m > 75 ? 0.80 : 1), { pan: (m - 68) / 55 }); };
  const chord = (c, v, len = 4 * BEAT, layer = 'pad') => { for (const m of c.slice(1)) bow(layer, m, t, v, len * 0.92); }, deep = (m, v) => bow('drone', m, t, v, 4 * BEAT * 0.95, 1.0, 2.4);
  const figure = [[[1, 0], [1.5, 1], [2.5, 2], [3, 1], [3.5, 0]], [[1, 0], [2, 2], [3, 1]], [[0.5, 0], [1, 1], [1.5, 2], [3, 0]], [[1.5, 1], [2, 2], [3.5, 0]]][(bar * 5 + phrase * 3) % 4];
  const broken = (c, v) => { const u = c.slice(1), lo = c[0] + 12 > 52 ? c[0] : c[0] + 12; if (even) note('piano', 'left', lo, t + Math.abs(hum()), v * 1.1, { pan: -0.22 }); for (const [q, k] of figure) if (q >= (even ? 0 : 2) && q < (even ? 2 : 4)) note('piano', 'left', u[k % u.length], t + (q - (even ? 0 : 2)) * BEAT + Math.abs(hum()), v * 0.70 * weigh(), { pan: -0.10 }); };
  if (mode === 'thaw') {
    const c = THAW[bar]; if (even) { bow('pad', c[c.length - 1], t, 0.17, 4 * BEAT * 0.92, bar ? 1.2 : 0.16); for (const m of c.slice(1, -1)) bow('pad', m, t, bar < 6 ? 0.19 : 0.15, 4 * BEAT * 0.92, bar ? 1.2 : 0.30); deep(c[0], 0.38); deep(c[0] + 12, 0.18); bow('high', c[c.length - 1] + 12, t, bar < 6 ? 0.115 : 0.08, 4 * BEAT * 0.9, bar ? 1.4 : 0.22, 2.6); }
    if (!i) { [[0, 96, 0.33], [0.10, 101, 0.27], [0.22, 105, 0.24], [0.38, 108, 0.19]].forEach(([q, m, v], k) => note('bell', 'bells', m, t + q, v, { atk: 0.012, pan: (k - 1.5) / 3 })); note('drum', 'drums', 0.8, t, 0.75); note('drum', 'drums', 0.5, t, 0.45); }
    broken(c, 0.34); keys(BLOOM, 0.58); if (i && Math.random() < 0.8) note('bell', 'bells', c[1 + (i * 3 % (c.length - 1))] + 24, t + 1.25 * BEAT, 0.15 * weigh(), { pan: Math.random() - 0.5 });
    return;
  }
  if (mode === 'title' || mode === 'end') {
    const c = HOME[bar], turn = mode === 'end' ? 0 : phrase % 4, sun = st.spring || 0;
    if (even) { chord(c, [0.115, 0.125, 0.155, 0.17][turn]); deep(c[0] < 36 ? c[0] + 12 : c[0], 0.20); if ((sun > 0.5 && turn !== 3 || mode === 'end')) bow('high', c[c.length - 1] + 12, t, 0.055, 4 * BEAT * 0.9, 1.6, 2.4); }
    if (turn === 0 || turn === 1 && mode === 'title') { keys(THEME, 0.47); if (turn || mode !== 'title') broken(c, 0.20); } else if (turn === 1) broken(c, 0.25); else if (turn === 2 && mode === 'title') keys(COLD[3], 0.45);
    if ((turn === 1 || turn === 2 && sun > 0 || mode === 'end') && Math.random() < 0.55 + sun * 0.4) note('bell', 'bells', c[1 + (h % (c.length - 1))] + 12, t + (even ? 1.75 : 0.75) * BEAT, 0.12 * weigh(), { pan: Math.random() - 0.5 });
  }
  // Pulse and drums sit on the same grid and open with the danger.
  if (hot > 0.06 && mode === 'home') {
    const c = HUNT[bar % 4], r = c[0] < 36 ? c[0] + 12 : c[0];
    const on = (kind, layer, m, q, v, o) => note(kind, layer, m, t + q * BEAT, v * weigh(), o);
    // Danger adds an offbeat pulse over the field song.
    const beat3 = even ? [0, 0.75, 1.5] : [0.25, 1, 1.75], tail = Math.random() < 0.5 ? r + 1 : r + 3; beat3.forEach((q, k) => on('bass', 'pulse', k === 2 ? tail : r, q, k ? 0.34 : 0.52)); if (hot > 0.55 && Math.random() < 0.7) on('bass', 'pulse', r + 12, even ? 1.25 : 0.5, 0.24);
      on('drum', 'drums', even ? 0.95 : 1.06, beat3[0], even ? 1 : 0.62); on('drum', 'drums', 1.2, beat3[2], 0.45 + 0.2 * Math.random()); if (hot > 0.55) { on('drum', 'drums', 1.42, beat3[1], 0.34); if (Math.random() < 0.4) { on('drum', 'drums', 1.6, 1.625, 0.2); on('drum', 'drums', 1.7, 1.75, 0.28); } }
      if (hot > 0.5 && even) for (const m of [r + 36, r + 37]) for (let k = 0; k < 16; k++) if (Math.random() < 0.9) note('strings', 'high', m, t + k * BEAT / 4, 0.10 * (0.6 + 0.4 * hot) * weigh(), { len: 0.07, atk: 0.03, rel: 0.12, pan: m & 1 ? 0.5 : -0.5 }); // bowed tremor
    for (let k = 0; k < 8; k++) if (k % 2 === 0 || hot > 0.5 && Math.random() < 0.75) on('tick', 'drums', 0.9 + (k % 4 ? 0 : 0.15), k / 4, k % 4 ? 0.12 : 0.22, { pan: k % 2 ? 0.3 : -0.2 });
    if (even && bar % 4 === 3 && hot > 0.45) on('clang', 'drums', 0.8, 1, 0.20, { pan: 0.4 });
  }
}
const LEVELS = {
  title: [0.7, 0.8, 0.5, 1, 0.8, 0.9],
  home: [0, 0, 0, 0, 0, 0],
  end: [0.7, 0.9, 0.9, 1, 0.9, 1],
  thaw: [1, 1.05, 1, 1.05, 0.95, 1],
};
const ORDER = ['drone', 'pad', 'high', 'keys', 'left', 'bells'];

export function music(ctx, out, st) {
  if (!bank.ready) return tune();
  if (!M || M.ctx !== ctx) M = engine(ctx, out);
  const t = ctx.currentTime, dt = Math.min(1, Math.max(0, t - (M.t ?? t)));
  M.t = t;
  // Audition changes the score only. Low-air alarms still follow the actual player.
  const audition = st.zoneMode && (st.mode === 'home' || st.mode === 'frozen');
  const scene = M.shift(audition ? { ...st, mode: st.zoneMode==='home'?'home':'frozen', claimed: st.zoneMode==='home' } : st);
  if (scene !== M.mode || st.world !== M.world) {
    M.world = st.world;
    M.mode = scene;
    M.at = t + 0.02;
    M.n = 0;
    M.heat = 0;
  }

  // The low-air heartbeat is an effect. Its dry route bypasses the music fade.
  const go = (p, v, tau) => p.setTargetAtTime(v, t, tau);
  const warning = st.air > 1 && !st.halt && st.mode === 'frozen';
  go(M.lay.heart.gain, warning ? 1 : 0, 0.04);
  if (warning && (M.beat ?? 0) < t + 0.2) {
    M.beat = Math.max(M.beat ?? 0, t + 0.02);
    note('heart', 'heart', 1, M.beat, (st.air > 2 ? 0.36 : 0.22) * weigh());
    M.beat += (st.air > 2 ? 0.74 : 0.98) * (0.94 + 0.12 * Math.random());
  }
  if (scene === 'quiet') return;

  const h = scene === 'home' ? st.heat || 0 : 0;
  M.heat = h > M.heat ? Math.min(h, M.heat + dt * 0.9) : Math.max(h, M.heat - dt * 0.13);
  const quiet = st.halt && scene !== 'title' && scene !== 'end' ? 0.6 : 1;
  ORDER.forEach((k, i) => go(M.lay[k].gain, LEVELS[scene][i] * quiet, scene === 'thaw' ? 0.04 : 0.7));
  go(M.lay.pulse.gain, Math.min(1, M.heat * 1.25) * 0.50 * quiet, 0.35);
  go(M.lay.drums.gain, scene === 'thaw' ? 0.8 : Math.min(1, M.heat * 1.2) * 0.72 * quiet, scene === 'thaw' ? 0.04 : 0.35);
  go(M.tone.frequency, quiet < 1 ? 700 : 16000, 0.25);
  if (M.at < t) M.at = t + 0.06;
  while (M.at < t + 0.3 && (scene !== 'thaw' || M.n < 16)) {
    play(M.at, st);
    M.at += HALF;
  }
}
