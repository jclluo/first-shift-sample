// Local sample bank and Web Audio synthesis. No network access.
import { SOUNDS } from './sounds.js';
import { ARMS, ARRIVAL, BOOT } from './data.js';
const KEY = 'first-shift-muted';
const MAX_VOICES = 20;

let ctx = null, noise = null, pink = null, next = 0, ducked = false, duckFrom = 1, duckLv = 1, duckStart = 0, duckAtk = 0, duckHold = 0, duckEnd = 0;
let masterBus = null, limiter = null, duckBus = null, sfxBus = null, ambBus = null, alarmBus = null, musicBus = null;
let amb = null;
const voices = new Set(), alarmVoices = new Set(), lastAt = Object.create(null);

const stored = (k, d) => { try { const v = localStorage.getItem(k); return v === null || !(v >= 0 && v <= 1) ? d : +v; } catch { return d; } };
export const sound = { muted: (() => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } })(), music: stored('fs40-music', 0.7), effects: stored('fs40-effects', 1) };
// Loudness of the score and of everything else, 0..1.
export function volume(kind, v) { sound[kind] = Math.max(0, Math.min(1, v)); try { localStorage.setItem('fs40-' + kind, String(sound[kind])); } catch { /* storage may be blocked */ } if (!ctx) return; const t = ctx.currentTime; for (const [b, k] of [[musicBus, 'music'], [sfxBus, 'effects'], [ambBus, 'effects'], [alarmBus, 'effects']]) if (b && k === kind) smooth(b.gain, sound[k], t, 0.03); }
// Where the score is played: nothing while muted or before the first key press.
export const stand = () => ctx && musicBus && !sound.muted && ctx.state === 'running' ? [ctx, musicBus] : null;
const FIELD = {
  signal:[1,.61,5,.065,1],
  chain:[1,1.27,2,.083,1], vent:[1,1.08,2,.069,2], lock:[1,.49,5,.089,2],
  shutter: [1, 2.23, 6, 0.076, 1],
  gnaw: [3, 0.55, 4, 0.084, 2],
  lampOn: [1, 1.16, 5, 0.094, 1],
};
for (const [k, duration, level] of [['runner', 0.29, 0.059], ['spitter', 0.43, 0.061], ['brute', 0.66, 0.078], ['boss', 0.82, 0.076]]) {
  // Takes, duration, base priority, dry peak, simultaneous voices per cue.
  FIELD[k + 'Idle'] = [1, 1.06, 1, 0.071, 1];
  FIELD[k + 'Move'] = [4, duration, 2, level*1.31, 2];
  FIELD[k + 'Wind'] = [1, 1.50, 11, 0.153, 4];
  FIELD[k + 'Strike'] = [1, 0.83, 6, 0.118, 2];
  FIELD[k + 'Rouse'] = [1, 0.61, 4, 0.091, 1];
}
// Arrival by truck, the station door and blows against the rig.
Object.assign(FIELD, { truckDrive: [1, 2.5, 7, 0.087, 1], truckBrake: [1, 0.7, 7, 0.099, 1], truckOff: [1, 1.05, 7, 0.055, 1], truckDoor: [1, 0.6, 7, 0.09, 1], stationDoor: [1, 1.2, 6, 0.081, 1], hurt: [3, 0.26, 9, 0.15, 2] });
FIELD.bossIdle[1] = 1.16; FIELD.bossStrike[3] = 0.108;
export const CUES = ['stepSnow', 'snowBrush', 'stepHard', 'dash', 'shot', 'turret', 'reload', 'dry', 'hit', 'boom', 'pickup', 'crate', 'place', 'remove', 'deny', 'research', 'enemyNear', 'underAttack', 'wave', 'claim', 'relayLost', 'search', 'searchSafe', 'weld', 'send', 'deliver', 'filter', ...Object.keys(FIELD)];

function clamp(v, lo, hi, fb) { return typeof v === 'number' && !Number.isNaN(v) ? Math.max(lo, Math.min(hi, v)) : fb; }
function rnd(lo, hi) { return lo + Math.random() * (hi - lo); }
function smooth(param, val, t, tau) {
  if (typeof param.setTargetAtTime === 'function') param.setTargetAtTime(val, t, tau);
  else if (typeof param.linearRampToValueAtTime === 'function') param.linearRampToValueAtTime(val, t + tau * 3);
  else param.value = val;
}

// Build reusable white and loop-safe pink noise buffers once on context creation.
function makeBuffers(c) {
  const sr = c.sampleRate || 44100;
  const wb = c.createBuffer(1, sr * 2, sr), wd = wb.getChannelData(0);
  for (let i = 0; i < wd.length; i++) wd[i] = Math.random() * 2 - 1;
  const len = sr * 3, pb = c.createBuffer(1, len, sr), pd = pb.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, peak = 0.001;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.96900 * b2 + w * 0.1538520;
    b3 = 0.86650 * b3 + w * 0.3104856; b4 = 0.55000 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.0168980;
    const s = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362; b6 = w * 0.115926;
    pd[i] = s; if (Math.abs(s) > peak) peak = Math.abs(s);
  }
  const scale = 0.85 / peak, fade = Math.min(Math.floor(sr * 0.06), Math.floor(len * 0.1));
  for (let i = 0; i < len; i++) pd[i] *= scale;
  for (let i = 0; i < fade; i++) { const a = i / fade; pd[i] = pd[i] * a + pd[len - fade + i] * (1 - a); }
  noise = wb; pink = pb;
}

// Master routing: sfx + ambience -> duckBus -> masterBus -> limiter -> destination; alarms, attack warnings and filter changes bypass duckBus.
function setupBuses(c) {
  masterBus = c.createGain(); masterBus.gain.value = sound.muted ? 0 : 1;
  duckBus = c.createGain(); duckBus.gain.value = 1;
  sfxBus = c.createGain(); sfxBus.gain.value = sound.effects;
  ambBus = c.createGain(); ambBus.gain.value = sound.effects;
  alarmBus = c.createGain(); alarmBus.gain.value = sound.effects;
  musicBus = c.createGain(); musicBus.gain.value = sound.music; musicBus.connect(duckBus);
  if (typeof c.createDynamicsCompressor === 'function') {
    limiter = c.createDynamicsCompressor();
    limiter.threshold.value = -3; limiter.knee.value = 6; limiter.ratio.value = 12;
    limiter.attack.value = 0.003; limiter.release.value = 0.08;
  } else {
    limiter = c.createGain(); limiter.gain.value = 1;
  }
  sfxBus.connect(duckBus); ambBus.connect(duckBus); duckBus.connect(masterBus);
  alarmBus.connect(masterBus); masterBus.connect(limiter);
  // A compressor's attack alone cannot bound synchronous transients.
  if (typeof c.createWaveShaper === 'function') {
    const ceiling = c.createWaveShaper();
    ceiling.curve = Float32Array.from({ length: 4097 }, (_, i) => {
      const a = i / 2048 - 1;
      return Math.abs(a) <= 0.76 ? a : Math.sign(a) * (0.76 + 0.12 * Math.tanh((Math.abs(a) - 0.76) / 0.12));
    });
    limiter.connect(ceiling); ceiling.connect(c.destination);
  } else limiter.connect(c.destination);
}

// Track nodes per logical voice so finished or stolen voices always stop and disconnect cleanly.
function makeVoice(endAt, priority, pool) {
  if (pool === alarmVoices && voices.size + alarmVoices.size >= MAX_VOICES) {
    const candidates = voices.size ? voices : alarmVoices;
    let oldest;
    for (const v of candidates) if (!oldest || v.priority < oldest.priority) oldest = v;
    oldest.cleanup();
  }
  const nodes = [], srcs = [];
  const v = {
    endAt, priority, bornAt: ctx ? ctx.currentTime : 0, done: false,
    node(n) { nodes.push(n); return n; },
    src(s) { nodes.push(s); srcs.push(s); return s; },
    bindEnd(s) { s.onended = () => v.cleanup(); },
    cleanup() {
      if (v.done) return;
      v.done = true; pool.delete(v);
      for (const s of srcs) { try { s.onended = null; s.stop(); } catch { /* already stopped */ } }
      for (const n of nodes) { try { n.disconnect(); } catch { /* already disconnected */ } }
    },
  };
  pool.add(v);
  return v;
}

function prunePool(pool, t) {
  for (const v of [...pool]) if (v.endAt <= t) v.cleanup();
}

function acquireVoice(t, dur, priority, key, cap, pan) {
  prunePool(voices, t);
  prunePool(alarmVoices, t);
  if (cap) {
    // Merge simultaneous warnings only within a narrow stereo sector.
    const same = [...voices].filter(v => v.key === key);
    const warning = key.endsWith('Wind');
    const recent = same.find(v => t - v.bornAt < 0.045 && (!warning || Math.abs(v.pan - pan) < 0.25));
    const victim = recent || (same.length >= cap && same.reduce((a, b) => a.priority <= b.priority ? a : b));
    if (victim) {
      if (victim.priority >= priority) return null;
      victim.cleanup();
    }
  }
  if (voices.size + alarmVoices.size >= MAX_VOICES) {
    let victim = null;
    for (const v of voices) {
      if (!victim || v.priority < victim.priority || (v.priority === victim.priority && v.bornAt < victim.bornAt)) victim = v;
    }
    if (!victim || victim.priority >= priority) return null;
    victim.cleanup();
  }
  const v = makeVoice(t + dur + 0.02, priority, voices);
  v.key = key;
  v.pan = pan;
  return v;
}

function panOut(v, pan, bus) {
  if (Math.abs(pan) > 0.001 && typeof ctx.createStereoPanner === 'function') {
    const p = v.node(ctx.createStereoPanner()); p.pan.value = pan;
    // Mono panning attenuates both channels at centre. Match the unpanned path.
    const trim = v.node(ctx.createGain());
    trim.gain.value = 1 / Math.cos((1 - Math.abs(pan)) * Math.PI / 4);
    p.connect(trim); trim.connect(bus); return p;
  }
  return bus;
}

function stopAmbience() {
  if (!amb) return;
  const a = amb; amb = null;
  for (const layer of a.layers.values()) retire(layer);
  for (const s of a.srcs) { try { s.onended = null; s.stop(); } catch { /* already stopped */ } }
  for (const n of a.nodes) { try { n.disconnect(); } catch { /* already disconnected */ } }
}

function currentDuck(t) {
  if (t >= duckEnd) return 1;
  if (t <= duckStart) return duckFrom;
  if (t < duckAtk) return duckFrom + (duckLv - duckFrom) * ((t - duckStart) / Math.max(0.001, duckAtk - duckStart));
  if (t <= duckHold) return duckLv;
  return duckLv + (1 - duckLv) * ((t - duckHold) / Math.max(0.001, duckEnd - duckHold));
}

function holdParam(g, t, fallback) {
  if (typeof g.cancelScheduledValues === 'function') g.cancelScheduledValues(t);
  g.setValueAtTime(fallback, t);
}

function releaseDuck(t) {
  if (!ducked || !duckBus) return;
  const g = duckBus.gain;
  const cur = currentDuck(t);
  holdParam(g, t, cur);
  duckFrom = cur; duckLv = cur; duckStart = t; duckAtk = t; duckHold = t; duckEnd = t + 0.3; ducked = false;
  g.linearRampToValueAtTime(1, duckEnd);
}

function applyDuck(t, level, hold, release) {
  if (!duckBus) return;
  const g = duckBus.gain;
  const cur = currentDuck(t);
  holdParam(g, t, cur);
  const atk = t + 0.035;
  g.linearRampToValueAtTime(level, atk);
  g.setValueAtTime(level, t + hold);
  g.linearRampToValueAtTime(1, t + hold + release);
  ducked = true; duckFrom = cur; duckLv = level; duckStart = t; duckAtk = atk; duckHold = t + hold; duckEnd = t + hold + release;
}

export function wake() {
  const g = typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : null);
  const A = g && (g.AudioContext || g.webkitAudioContext);
  if (!A) return;
  if (!ctx) { ctx = new A(); makeBuffers(ctx); setupBuses(ctx); loadSamples(); }
  if (ctx.state === 'suspended' && typeof ctx.resume === 'function') ctx.resume();
}

// Cuts off every running cue whose name starts like this.
export function hush(start) { for (const v of [...voices]) if (v.key && v.key.startsWith(start)) v.cleanup(); }
export function mute(on) {
  const muted = !!on;
  sound.muted = muted;
  try { localStorage.setItem(KEY, muted ? '1' : '0'); } catch { /* storage may be blocked */ }
  if (!ctx) return;
  const t = ctx.currentTime;
  if (masterBus) {
    const g = masterBus.gain;
    if (typeof g.cancelScheduledValues === 'function') g.cancelScheduledValues(t);
    g.setValueAtTime(muted ? 0 : 1, t);
  }
  if (muted) {
    next = 0;
    for (const key of Object.keys(lastAt)) delete lastAt[key];
    stopAmbience();
    for (const v of [...voices]) v.cleanup();
    for (const v of [...alarmVoices]) v.cleanup();
    if (duckBus) holdParam(duckBus.gain, t, 1);
    ducked = false; duckFrom = 1; duckLv = 1; duckStart = 0; duckAtk = 0; duckHold = 0; duckEnd = 0;
  } else if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
    ctx.resume();
  }
}

// A cooling fan running too fast: two detuned saws through a band-pass, with some air on top.
function strain(t, len, f0, f1, vol) {
  const v = makeVoice(t + len + 0.02, 10, alarmVoices);
  const out = v.node(ctx.createGain()), bp = v.node(ctx.createBiquadFilter());
  bp.type = 'bandpass'; bp.Q.value = 2.2;
  bp.frequency.setValueAtTime(f0 * 4, t); bp.frequency.linearRampToValueAtTime(f1 * 4, t + len);
  out.gain.setValueAtTime(0.0001, t); out.gain.linearRampToValueAtTime(vol, t + len * 0.35); out.gain.linearRampToValueAtTime(0.0001, t + len);
  bp.connect(out); out.connect(alarmBus);
  let last = null;
  for (const k of [1, 1.013]) {
    const o = v.src(ctx.createOscillator()); o.type = 'sawtooth';
    o.frequency.setValueAtTime(f0 * k, t); o.frequency.linearRampToValueAtTime(f1 * k, t + len);
    o.connect(bp); o.start(t); o.stop(t + len); last = o;
  }
  const n = v.src(ctx.createBufferSource()), g = v.node(ctx.createGain());
  n.buffer = noise; g.gain.value = 0.25; n.connect(g); g.connect(bp); n.start(t); n.stop(t + len);
  v.bindEnd(last || n);
}

// A relay clicking twice, so that the last stage is recognisable without the fan.
function clack(t, vol) {
  const v = makeVoice(t + 0.16, 10, alarmVoices);
  let last = null;
  for (const d of [0, 0.09]) {
    const o = v.src(ctx.createOscillator()), g = v.node(ctx.createGain());
    o.type = 'square'; o.frequency.value = 620;
    g.gain.setValueAtTime(vol, t + d); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.05);
    o.connect(g); g.connect(alarmBus); o.start(t + d); o.stop(t + d + 0.06); last = o;
  }
  if (last) v.bindEnd(last);
}

// Called every frame with the filter stage; schedules one signal at a time and ducks non-alarm audio.
export function alarm(stage) {
  if (!ctx || ctx.state !== 'running' || sound.muted || stage < 2) {
    next = 0;
    if (ctx && ducked) releaseDuck(ctx.currentTime);
    return;
  }
  const t = ctx.currentTime;
  prunePool(alarmVoices, t);
  if (t < next) return;
  if (stage === 2) {
    strain(t, 0.9, 88, 128, 0.075);
    applyDuck(t, 0.38, 0.88, 0.36);
    next = t + 2.6;
  } else {
    strain(t, 0.55, 120, 205, 0.095);
    clack(t + 0.05, 0.045);
    applyDuck(t, 0.26, 0.94, 0.32);
    next = t + 0.95;
  }
}

// Helper primitives for one-shot cue synthesis.
function noiseSrc(v, buf, t, dur) {
  const s = v.src(ctx.createBufferSource()); s.buffer = buf;
  const bufDur = buf.duration || (buf.length && buf.sampleRate ? buf.length / buf.sampleRate : 2);
  const maxOff = Math.max(0, bufDur - dur - 0.05);
  s.start(t, maxOff > 0 ? rnd(0, maxOff) : 0);
  s.stop(t + dur + 0.015);
  return s;
}

function tone(v, dest, type, f0, f1, t, dur, vol, atk = 0.004) {
  const o = v.src(ctx.createOscillator()), g = v.node(ctx.createGain());
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  // A source can start one sample before the automation timestamp rounds up.
  g.gain.value = 0.0001;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(Math.max(0.0002, vol), t + Math.min(atk, dur * 0.4));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.01);
  return o;
}

function filteredNoise(v, dest, buf, fType, f0, f1, q, t, dur, vol, atk = 0.005) {
  const s = noiseSrc(v, buf, t, dur), flt = v.node(ctx.createBiquadFilter()), g = v.node(ctx.createGain());
  flt.type = fType; flt.Q.value = q;
  flt.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) flt.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur);
  // A source can start one sample before the automation timestamp rounds up.
  g.gain.value = 0.0001;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(Math.max(0.0002, vol), t + Math.min(atk, dur * 0.4));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(flt); flt.connect(g); g.connect(dest);
  return s;
}

// Each decoded mono take has unit peak. Levels below refer to the dry mix.
const samples = new Map(), loading = new Map();
const arrivalKeys = ['truckDrive_1','truckBrake_1','truckOff_1','truckDoor_1','stationDoor_1'];
export function primeArrival() {
  if (typeof OfflineAudioContext !== 'undefined') loadSamples(new OfflineAudioContext(1,1,44100),true);
}
export function arrivalReady() { return sound.muted || arrivalKeys.every(k=>samples.has(k)); }
function loadSamples(decoder=ctx, early=false) {
  // Submit warning buffers first on cold start.
  const rank = key => arrivalKeys.includes(key) ? 0 : key.endsWith('Wind_1') ? 1 : 2;
  for (const [key, url] of Object.entries(SOUNDS).sort(([a], [b]) => rank(a) - rank(b))) {
    if(samples.has(key)||loading.has(key)||(early && rank(key)!==0)||key==='handover')continue;
    const bytes = Uint8Array.from(atob(url.split(',')[1]), c => c.charCodeAt(0));
    const task = decoder.decodeAudioData(bytes.buffer).then(buf => {
      const x = buf.getChannelData(0);
      let peak = 0.001;
      for (const a of x) peak = Math.max(peak, Math.abs(a));
      for (let i = 0; i < x.length; i++) x[i] /= peak;
      samples.set(key, buf);
    }).catch(() => {}).finally(() => loading.delete(key));
    loading.set(key, task);
  }
}

// Shuffle without replacement, avoiding a repeat across bag boundaries.
function take(name, count, gap, dur, prio, level, repeat = false) {
  const bag = [];
  let last = 0;
  return { gap, dur, prio, play(v, out, t, d, air) {
    if (!bag.length) {
      for (let i = 1; i <= count; i++) bag.push(i);
      for (let i = count - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [bag[i], bag[j]] = [bag[j], bag[i]];
      }
      if (count > 1 && bag[count - 1] === last) [bag[0], bag[count - 1]] = [bag[count - 1], bag[0]];
    }
    last = bag.pop();
    const key = name + '_' + last;
    function playReady() {
      if (v.done) return;
      const buf = samples.get(key), now = Math.max(ctx.currentTime,t);
      if (!buf || sound.muted || now - t > (v.warning ? 0.45 : 0.18)) { v.cleanup(); return; }
      const src = v.src(ctx.createBufferSource()), gain = v.node(ctx.createGain());
      src.buffer = buf;
      const speed = count > 1 ? rnd(0.973, 1.027) : 1;
      src.playbackRate.value = speed;
      gain.gain.value = level * d;
      if (name === 'truckDrive') {
        // A slower, distant engine under the approach, fading into the tracks.
        const far = v.src(ctx.createBufferSource()), swell = v.node(ctx.createGain());
        far.buffer = buf;
        far.playbackRate.value = 0.76;
        swell.gain.setValueAtTime(0, now);
        swell.gain.linearRampToValueAtTime(level * d * 0.62, now + ARRIVAL.gateLit);
        swell.gain.linearRampToValueAtTime(0, now + 1.55);
        far.connect(swell);
        swell.connect(out);
        far.start(now, 0.9);
        far.stop(now + 1.56);
      }
      if (name==='stepSnow' || name==='snowBrush' || name==='truckOff' || name==='truckBrake') {
        const end = now + (name==='truckOff' ? .44 : name==='truckBrake' ? .38 : v.tail - (name==='snowBrush' ? BOOT.overlap : 0));
        gain.gain.setValueAtTime(level*d,end-.09);
        gain.gain.linearRampToValueAtTime(0,end);
      }
      src.connect(gain);
      if (air < 0.96) {
        const lp = v.node(ctx.createBiquadFilter());
        lp.type = 'lowpass'; lp.frequency.value = 9700 * air ** 3;
        gain.connect(lp); lp.connect(out);
      } else gain.connect(out);
      // A delayed warning must still end on the attack frame.
      const offset = v.warning ? Math.max(0, now - t) : 0;
      v.endAt = now + (buf.duration - offset) / src.playbackRate.value + 0.02;
      if (repeat) {
        const echo = v.src(ctx.createBufferSource());
        echo.buffer = buf; echo.playbackRate.value = .88; echo.connect(gain);
        v.endAt = now+.4+buf.duration/.88+.02;
        v.bindEnd(echo); echo.start(now+.4);
      } else v.bindEnd(src);
      src.start(now, offset);
    }
    if (loading.has(key)) loading.get(key).then(playReady);
    else playReady();
  }};
}

// Per-cue metadata (minGap seconds, nominal duration, stealing priority) and synthesisers.
const snow = take('stepSnow', 5, .095, .47, 3, .077);
const brush = take('snowBrush', 5, .095, .261, 3, .00938);
const hard = take('stepHard', 5, .095, .23, 3, .066);
const CUE_DEF = Object.assign(Object.create(null), {
  stepSnow: snow, snowBrush: brush,
  stepHard: hard,
  shot: take('shot', 4, 0.055, 0.71, 2, 0.137),
  turret: take('turret', 4, 0.055, 0.44, 1, 0.084),
  search: take('search', 5, 0.18, 0.34, 2, 0.071),
  searchSafe: take('searchSafe', 3, 0.18, 0.34, 2, 0.085),
  crate: take('crate', 1, 0.15, 0.53, 3, 0.104),
  weld: take('weld', 3, 0.19, 0.28, 1, 0.039),
  send: take('send', 1, 0.24, 0.76, 3, 0.086),
  deliver: take('deliver', 1, 0.20, 0.69, 4, 0.102),
  filter: take('filter', 1, 0.30, 0.64, 9, 0.153),
  // Short pneumatic burst and cold air displacement.
  dash: {
    gap: 0.18, dur: 0.22, prio: 3,
    play(v, out, t, d) {
      const s = filteredNoise(v, out, pink, 'bandpass', 480, 1450, 1.3, t, 0.20, 0.115 * d, 0.018);
      tone(v, out, 'sine', 165, 62, t, 0.11, 0.065 * d, 0.006);
      v.bindEnd(s);
    },
  },
  // Three-step mechanical magazine swap and bolt rack.
  dry: {
    gap:.25,dur:.043,prio:2,
    play(v,out,t,d){
      filteredNoise(v,out,noise,'bandpass',2150,1480,1.7,t,.014,.045*d,.001);
      v.bindEnd(filteredNoise(v,out,pink,'bandpass',805,530,1.4,t+.006,.025,.06*d,.002));
    },
  },
  reload: {
    gap: 0.25, dur: ARMS.reload, prio: 5,
    play(v, out, t, d) {
      tone(v, out, 'triangle', 460, 310, t, 0.03, 0.085 * d, 0.002);
      filteredNoise(v, out, noise, 'bandpass', 1900, 1400, 2.2, t, 0.028, 0.075 * d, 0.002);
      // Latch opens, the empty magazine slides free.
      filteredNoise(v,out,noise,'bandpass',1200,750,1.25,t+.012,.135,.058*d,.029);
      const slide=t+ARMS.insert, seat=slide+.04, rack=t+ARMS.lock-.04, stop=t+ARMS.lock+.06;
      filteredNoise(v,out,noise,'bandpass',850,1850,1.4,slide,.063,.063*d,.026);
      tone(v,out,'sine',160,90,seat,.116,.095*d,.002);
      filteredNoise(v,out,noise,'bandpass',3100,1700,1.9,seat+.005,.068,.075*d,.001);
      filteredNoise(v,out,pink,'bandpass',680,420,1.2,seat,.098,.085*d,.003);
      // Slide return and damped steel impact, without a pitched sweep.
      filteredNoise(v,out,noise,'bandpass',1800,2600,1.45,rack,.066,.075*d,.022);
      filteredNoise(v,out,noise,'highpass',1350,630,.6,stop,.049,.115*d,.001);
      tone(v,out,'sine',136,72,stop,.094,.102*d,.002);
      const end=filteredNoise(v,out,noise,'bandpass',890,470,.74,stop+.008,.112,.074*d,.003);
      v.bindEnd(end);
    },
  },
  // Cold metallic armor impact clink.
  hit: {
    gap: 0.045, dur: 0.075, prio: 2,
    play(v, out, t, d, air) {
      const f = rnd(1420, 1760) * air;
      const a = tone(v, out, 'triangle', f, f * 0.88, t, 0.05, 0.062 * d, 0.001);
      tone(v, out, 'triangle', f * 1.52, f * 1.38, t, 0.038, 0.038 * d, 0.001);
      filteredNoise(v, out, noise, 'highpass', 2600, 2200, 1.0, t, 0.02, 0.025 * d, 0.001);
      v.bindEnd(a);
    },
  },
  // Industrial explosion: sub drop + filtered pink roar + metallic debris burst.
  boom: {
    gap: 0.08, dur: 0.62, prio: 4,
    play(v, out, t, d, air) {
      tone(v, out, 'sine', 112, 32, t, 0.34, 0.19 * d, 0.004);
      const roar = filteredNoise(v, out, pink, 'lowpass', 980 * air, 130, 0.9, t, 0.56, 0.18 * d, 0.006);
      filteredNoise(v, out, noise, 'bandpass', 1650 * air, 620, 1.5, t, 0.10, 0.07 * d, 0.002);
      v.bindEnd(roar);
    },
  },
  // Light two-note enamel/glass pickup chime.
  pickup: {
    gap: 0.05, dur: 0.13, prio: 2,
    play(v, out, t, d) {
      const j = rnd(0.96, 1.04);
      tone(v, out, 'triangle', 587 * j, 587 * j, t, 0.048, 0.068 * d, 0.003);
      const end = tone(v, out, 'triangle', 880 * j, 880 * j, t + 0.042, 0.078, 0.075 * d, 0.003);
      v.bindEnd(end);
    },
  },
  // Heavy steel placement thump + bolt click; short and varied for drag-placing lines.
  place: {
    gap: 0.045, dur: 0.11, prio: 2,
    play(v, out, t, d) {
      const j = rnd(0.94, 1.06);
      const thump = tone(v, out, 'sine', 178 * j, 76 * j, t, 0.068, 0.095 * d, 0.002);
      filteredNoise(v, out, noise, 'bandpass', 2050 * j, 1450 * j, 2.4, t, 0.032, 0.052 * d, 0.002);
      tone(v, out, 'triangle', 540 * j, 420 * j, t, 0.026, 0.038 * d, 0.002);
      v.bindEnd(thump);
    },
  },
  // Dismantle / recycle: hollow downward unbolt and dry metal scrape.
  remove: {
    gap: 0.05, dur: 0.13, prio: 2,
    play(v, out, t, d) {
      const j = rnd(0.95, 1.05);
      const drop = tone(v, out, 'triangle', 375 * j, 142 * j, t, 0.092, 0.08 * d, 0.003);
      filteredNoise(v, out, noise, 'bandpass', 1550 * j, 820 * j, 2.0, t, 0.075, 0.048 * d, 0.004);
      v.bindEnd(drop);
    },
  },
  // Old municipal terminal muted double-buzz rejection.
  deny: {
    gap: 0.16, dur: 0.18, prio: 3,
    play(v, out, t, d) {
      const lp = v.node(ctx.createBiquadFilter()); lp.type = 'lowpass'; lp.frequency.value = 540; lp.connect(out);
      tone(v, lp, 'square', 196, 192, t, 0.055, 0.068 * d, 0.004);
      const end = tone(v, lp, 'square', 155, 148, t + 0.072, 0.088, 0.075 * d, 0.004);
      v.bindEnd(end);
    },
  },
  // Research complete: analog relay click followed by a vintage municipal triad.
  research: {
    gap: 0.3, dur: 0.62, prio: 5,
    play(v, out, t, d) {
      const lp = v.node(ctx.createBiquadFilter()); lp.type = 'lowpass'; lp.frequency.value = 2400; lp.connect(out);
      tone(v, lp, 'square', 820, 820, t, 0.022, 0.04 * d, 0.002);
      const notes = [523.3, 659.3, 784.0, 1046.5];
      let end = null;
      for (let i = 0; i < notes.length; i++) {
        const at = t + 0.04 + i * 0.072, dur = i === 3 ? 0.32 : 0.18;
        end = tone(v, lp, 'triangle', notes[i], notes[i], at, dur, (i === 3 ? 0.075 : 0.065) * d, 0.008);
        tone(v, lp, 'sine', notes[i] * 0.5, notes[i] * 0.5, at, dur, 0.032 * d, 0.01);
      }
      v.bindEnd(end);
    },
  },
  // Frostbound proximity cue: eerie detuned servo pulse + faint metallic ping.
  enemyNear: {
    gap: 0.9, dur: 0.54, prio: 4,
    play(v, out, t, d, air) {
      const bp = v.node(ctx.createBiquadFilter()); bp.type = 'bandpass'; bp.Q.value = 2.6;
      bp.frequency.setValueAtTime(240 * air, t); bp.frequency.linearRampToValueAtTime(420 * air, t + 0.22); bp.frequency.linearRampToValueAtTime(210 * air, t + 0.48);
      bp.connect(out);
      const a = tone(v, bp, 'triangle', 112, 106, t, 0.48, 0.095 * d, 0.08);
      tone(v, bp, 'triangle', 115.8, 109.2, t, 0.48, 0.085 * d, 0.08);
      tone(v, out, 'sine', 910 * air, 860 * air, t + 0.09, 0.18, 0.026 * d, 0.02);
      v.bindEnd(a);
    },
  },
  // Facility reclaimed: heavy breaker throw + warm glowing Fmaj7 heating-up chord swell.
  claim: {
    gap: 0.5, dur: 1.32, prio: 5,
    play(v, out, t, d) {
      tone(v, out, 'sine', 132, 56, t, 0.085, 0.095 * d, 0.003);
      filteredNoise(v, out, noise, 'bandpass', 1800, 1200, 2.2, t, 0.035, 0.045 * d, 0.002);
      const lp = v.node(ctx.createBiquadFilter()); lp.type = 'lowpass'; lp.Q.value = 0.8;
      lp.frequency.setValueAtTime(420, t + 0.06); lp.frequency.linearRampToValueAtTime(1850, t + 0.45); lp.frequency.exponentialRampToValueAtTime(860, t + 1.26);
      lp.connect(out);
      const chord = [174.6, 261.6, 440.0, 659.3];
      let end = null;
      for (let i = 0; i < chord.length; i++) {
        const at = t + 0.06 + i * 0.055, dur = 1.18 - i * 0.055;
        end = tone(v, lp, 'triangle', chord[i], chord[i] * 1.002, at, dur, (i === 0 ? 0.053 : 0.041) * d, 0.16);
        tone(v, lp, 'sine', chord[i] * 1.003, chord[i], at, dur, 0.027 * d, 0.18);
      }
      v.bindEnd(end);
    },
  },
  // Relay lost: trip clack + turbine power-down sag + somber descending fifth.
  // Two short calls from the existing service signal on the alarm bus.
  underAttack: take('signal', 1, .8, 1.1, 11, .13, true),
  relayLost: {
    gap: 0.5, dur: 0.9, prio: 5,
    play(v, out, t, d) {
      tone(v, out, 'square', 520, 260, t, 0.042, 0.058 * d, 0.002);
      const lp = v.node(ctx.createBiquadFilter()); lp.type = 'lowpass';
      lp.frequency.setValueAtTime(760, t + 0.03); lp.frequency.exponentialRampToValueAtTime(170, t + 0.82);
      lp.connect(out);
      const sag = tone(v, lp, 'sawtooth', 220, 66, t + 0.03, 0.80, 0.088 * d, 0.02);
      tone(v, lp, 'triangle', 293.7, 293.7, t + 0.06, 0.24, 0.065 * d, 0.01);
      tone(v, lp, 'triangle', 220.0, 214.0, t + 0.28, 0.48, 0.072 * d, 0.015);
      v.bindEnd(sag);
    },
  },
});

for (const [name, [count, duration, priority, peak, limit]] of Object.entries(FIELD)) {
  CUE_DEF[name] = { ...take(name, count, 0, duration, priority, peak), limit };
}
// The legacy wave call and explicit shutter share one voice and cooldown.
CUE_DEF.shutter.gap = 1; CUE_DEF.hurt.gap = 0.16;

// Interface used by ui.js. Both must be safe to call before wake() and while muted.
// One-shot sound. pan: -1 left .. 1 right, near: 0 far .. 1 at the player, muffle: 0 clear .. 1 occluded.
export function cue(name, { pan = 0, near = 1, muffle = 0, winter = 0, sprint = false, tail = BOOT.tail } = {}) {
  if (typeof name !== 'string' || !CUES.includes(name)) return;
  if (name === 'wave') name = 'shutter';
  const def = CUE_DEF[name];
  if (!def || !ctx || ctx.state !== 'running' || sound.muted) return;
  const isShutter = name === 'shutter', warning = name.endsWith('Wind') || name === 'underAttack';
  const n = isShutter ? 1 : clamp(near, 0, 1, 1);
  if (n <= 0.01) return;
  const t = ctx.currentTime;
  const prev = lastAt[name];
  if (prev !== undefined && t >= prev && t - prev < def.gap) return;
  const priority = def.prio + (def.limit ? 0.9 * n : 0);
  const machine=/^(boss|runner|brute|spitter)/.test(name);
  const p=name==='truckDrive'?-.86:clamp(pan*(machine?1.14:1),-1,1,0);
  const v = acquireVoice(t, def.dur, priority, name, def.limit, p);
  if (!v) return;
  v.warning = warning;
  lastAt[name] = t;
  v.tail = Math.min(.39,tail);
  // Keep first-attack warnings legible behind walls and under filter alarms.
  const m = isShutter ? 0 : clamp(muffle, 0, 1, 0);
  const dist = warning ? 0.72 + 0.28 * n : def.limit ? n : n * (0.35 + 0.65 * n);
  const air = warning ? 1 : 0.58 + 0.42 * n;
  const foot = name==='stepSnow'||name==='stepHard'||name==='snowBrush';
  let out = panOut(v, p, foot || warning || name === 'reload' || name === 'filter' || name === 'hurt' ? alarmBus : sfxBus);
  if (name === 'hurt' || warning) giveWay(t, name === 'hurt' ? 0.45 : 1 - 0.4 * n);
  if (name === 'turret') { const eq = v.node(ctx.createBiquadFilter()); eq.type = 'peaking'; eq.frequency.value = 3200; eq.Q.value = 1.1; eq.gain.value = -1.5; eq.connect(out); out = eq; } // long fire tires the ear here
  if (name==='truckDrive') {
    if(out.pan){out.pan.setValueAtTime(p,t);out.pan.linearRampToValueAtTime(0,t+ARRIVAL.brake)}
    const lp=v.node(ctx.createBiquadFilter());
    lp.type='lowpass'; lp.frequency.setValueAtTime(350,t); lp.frequency.exponentialRampToValueAtTime(9600,t+ARRIVAL.brake);
    lp.connect(out);out=lp;
  }
  if (foot) {
    const target=name==='stepSnow'?BOOT.snow/.077:name==='stepHard'?BOOT.hard/.066:BOOT.brush/.00938;
    const scale=(1+winter*(target-1))*(sprint?BOOT.runGain:1)*Math.max(BOOT.floor,currentDuck(t));
    def.play(v,out,t+(name==='snowBrush'?BOOT.overlap:0),scale,1);
    if (name==='stepSnow') cue('snowBrush',{pan,winter,sprint,tail});
    return;
  }
  if(/^(boss|brute)(Move|Idle|Rouse)/.test(name)){
    const steel=v.node(ctx.createBiquadFilter());
    steel.type='lowshelf';steel.frequency.value=175;steel.gain.value=sound.lightBass?-4:2.8-1.2*n;
    steel.connect(out);out=steel;
  }
  if (m > 0) {
    const lp = v.node(ctx.createBiquadFilter());
    lp.type = 'lowpass'; lp.Q.value = -3;
    lp.frequency.value = 16000 * (warning ? 0.15 : 0.075) ** m;
    lp.connect(out); out = lp;
  }
  const gain = name === 'reload' ? Math.max(0.55, currentDuck(t)) : 1;
  def.play(v, out, t, gain * dist * (1 - (warning ? 0.1 : 0.18) * m), air);
}

// The score steps back for a moment, so that a blow or a warning is not lost in it.
function giveWay(t, k) { if (!musicBus) return; const g = musicBus.gain; smooth(g, sound.music * k, t, 0.012); smooth(g, sound.music, t + 0.28, 0.22); }

function startAmbience(t) {
  const nodes = [], srcs = [];
  const addN = n => (nodes.push(n), n), addS = s => (nodes.push(s), srcs.push(s), s);

  // Cold winter wind: modulated pink noise body + high whistle overtone.
  const windSrc = addS(ctx.createBufferSource()); windSrc.buffer = pink; windSrc.loop = true;
  const windFlt = addN(ctx.createBiquadFilter()); windFlt.type = 'bandpass'; windFlt.Q.value = 2.4; windFlt.frequency.value = 300;
  const windLfo = addS(ctx.createOscillator()), windLfoG = addN(ctx.createGain());
  windLfo.type = 'sine'; windLfo.frequency.value = 0.11; windLfoG.gain.value = 95;
  windLfo.connect(windLfoG); windLfoG.connect(windFlt.frequency);
  const windGain = addN(ctx.createGain()); windGain.gain.setValueAtTime(0, t);
  windSrc.connect(windFlt); windFlt.connect(windGain); windGain.connect(ambBus);

  const whFlt = addN(ctx.createBiquadFilter()); whFlt.type = 'bandpass'; whFlt.Q.value = 7.2; whFlt.frequency.value = 760;
  const whLfo = addS(ctx.createOscillator()), whLfoG = addN(ctx.createGain());
  whLfo.type = 'sine'; whLfo.frequency.value = 0.073; whLfoG.gain.value = 130;
  whLfo.connect(whLfoG); whLfoG.connect(whFlt.frequency);
  const whistleGain = addN(ctx.createGain()); whistleGain.gain.setValueAtTime(0, t);
  windSrc.connect(whFlt); whFlt.connect(whistleGain); whistleGain.connect(ambBus);

  // A low, diffuse bed of distant air without reverb on the boots or alert cues.
  const drift = addN(ctx.createGain()); drift.gain.setValueAtTime(0, t);
  drift.connect(ambBus);
  for (const side of [-1, 1]) {
    const breeze = addS(ctx.createBufferSource()), band = addN(ctx.createBiquadFilter());
    breeze.buffer = pink; breeze.loop = true; breeze.playbackRate.value = 0.69 + side * 0.073;
    band.type = 'bandpass'; band.frequency.value = 355 + side * 36; band.Q.value = 0.75;
    breeze.connect(band);
    if (ctx.createStereoPanner) {
      const pan = addN(ctx.createStereoPanner()); pan.pan.value = side * 0.88;
      band.connect(pan); pan.connect(drift);
    } else band.connect(drift);
    breeze.start(t, side < 0 ? 0.21 : 1.61);
  }
  windSrc.start(t); windLfo.start(t); whLfo.start(t);
  amb = { nodes, srcs, windFlt, windGain, whistleGain, drift, layers: new Map(), quietSince: null, lastW: -1 };
}

// Peaks at full density. One machine at arm's length contributes 0.30 in ui.js.
const LEVELS = {
  miner: 0.077, smelter: 0.072, generator: 0.073, assembler: 0.105,
  salvager: 0.058, drone: 0.036, arc: 0.029, repair: 0.036, hq: 0.019, belt: 0.041,
};

function retire(layer) {
  layer.src.stop();
  layer.src.disconnect(); layer.gain.disconnect(); layer.pan?.disconnect();
}

function machine(kind, level, side, t) {
  let layer = amb.layers.get(kind);
  if (level < 0.002) {
    if (!layer) return;
    if (layer.off == null) {
      layer.off = t; layer.level = 0;
      smooth(layer.gain.gain, 0, t, 0.065);
    } else if (t - layer.off > 0.5) {
      retire(layer); amb.layers.delete(kind);
    }
    return;
  }
  if (!layer) {
    const buf = samples.get('loop_' + kind);
    if (!buf) return;
    const src = ctx.createBufferSource(), gain = ctx.createGain(), pan = ctx.createStereoPanner?.();
    src.buffer = buf; src.loop = true;
    gain.gain.value = 0; src.connect(gain);
    if (pan) { pan.pan.value = side; gain.connect(pan); pan.connect(ambBus); }
    else gain.connect(ambBus);
    src.start(t, rnd(0, buf.duration));
    layer = { src, gain, pan, side, level: -1 };
    amb.layers.set(kind, layer);
  }
  layer.off = null;
  if (Math.abs(layer.level - level) > 0.001) {
    smooth(layer.gain.gain, LEVELS[kind] * Math.sqrt(level), t, 0.095);
    layer.level = level;
  }
  if (layer.pan && Math.abs(layer.side - side) > 0.01) {
    smooth(layer.pan.pan, side, t, 0.08);
    layer.side = side;
  }
}

export function ambience({ wind = 0, kinds = {} } = {}) {
  if (!ctx || ctx.state !== 'running' || sound.muted) { stopAmbience(); return; }
  const t = ctx.currentTime, w = clamp(wind, 0, 1, 0);
  let quiet = w < 0.002;
  for (const k in LEVELS) if (clamp(kinds?.[k]?.[0], 0, 1, 0) >= 0.002) quiet = false;

  if (!amb && quiet) return;
  if (!amb) startAmbience(t);
  if (quiet) {
    if (amb.quietSince == null) amb.quietSince = t;
    else if (t - amb.quietSince > 0.5) { stopAmbience(); return; }
  } else amb.quietSince = null;
  if (Math.abs(w - amb.lastW) > 0.002 || (!w && amb.lastW)) {
    // Home uses 0.18, the cold field 1. Leave the base mix intact.
    const field = clamp((w - 0.18) / 0.82, 0, 1, 0);
    smooth(amb.windFlt.frequency, 300 + w * 210 - 228 * field, t, 0.24);
    smooth(amb.windGain.gain, w ** 0.6 * (0.094 - 0.078 * field), t, w ? 0.2 : 0.065);
    smooth(amb.whistleGain.gain, w * w * (0.019 - 0.017 * field), t, w ? 0.22 : 0.065);
    smooth(amb.drift.gain, 0.011 * field, t, w ? 0.32 : 0.065);
    amb.lastW = w;
  }
  for (const k in LEVELS) {
    const pair = kinds?.[k];
    machine(k, clamp(pair?.[0], 0, 1, 0), clamp(pair?.[1], -1, 1, 0), t);
  }
}

export function cinemaBus(normal){
  if(masterBus&&ctx){
   const gain=masterBus.gain;gain.cancelScheduledValues(ctx.currentTime);
   gain.setTargetAtTime(normal&&!sound.muted?1:0,ctx.currentTime,.025);
  }
}
