// Local headless checks for the admin build.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { open, sleep } from './browser.mjs';

const GAME_OUT = 'output';
const SHOT_DIR = 'output/screenshots-game';
mkdirSync(SHOT_DIR, { recursive: true });

async function startMain(b) {
  await sleep(700);
  for (let i = 0; i < 80 && !(await b.js('!!document.querySelector("[data-act=scenario][data-v=\\"0\\"]")')); i++) await sleep(50);
  await b.js('document.querySelector("[data-act=scenario][data-v=\\"0\\"]").click()');
  await b.waitFor('!FL.opening.shown && !FL.modal && !FL.sim.player.enter','arrival',600);
}

async function auditCore(htmlName) {
  const url = pathToFileURL(join(GAME_OUT, htmlName)).href;
  const tag = 'v044';
  const report = { testedAt: new Date().toISOString(), file: join(GAME_OUT, htmlName), checks: [], errors: [] };
  const rec = (name, pass, detail) => {
    report.checks.push({ name, pass, detail });
    console.log(`[${tag}][${pass ? 'PASS' : 'FAIL'}] ${name}: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`);
  };

  const b = await open(url, { w: 1600, h: 900, dpr: 1 });
  await startMain(b);
  await b.js('FL.paused = true; FL.sim.cheat.noWaves = true; FL.sim.guided = false;');

  // 1. Default tune parameters (50/11 spot, 90/6.5 flood, 1.5 footGlow, 4/6 helper)
  const tune = await b.js(`(()=>{
    const s = FL.sim, p = s.player, t = s.tune;
    p.flood = false; p.blackout = false; p.bossUntil = 0; p.heavyUntil = 0; p.hitT = -99; p.air = 45; p.filter = 3; p.airRef = 90;
    const deg = r => +(r * 360 / Math.PI).toFixed(2);
    const spotO = s.torch(p), spotC = s.core(spotO);
    p.flood = true;
    const floodO = s.torch(p), floodC = s.core(floodO);
    p.blackout = true; p.use = 0;
    const offO = s.torch(p);
    p.use = 0.5;
    const offDuringUse = s.torch(p);
    p.flood = false; p.blackout = false; p.use = 0;
    return {
      torchArc: t.torchArc, torchRange: t.torchRange, footGlow: t.footGlow, windUp: t.windUp,
      helperLight: t.helperLight, helperReach: t.helperReach, helperRescue: t.helperRescue,
      spot: { arc: deg(spotO.half), r: +spotO.r.toFixed(2), coreArc: deg(spotC.half), coreR: +spotC.r.toFixed(2) },
      flood: { arc: deg(floodO.half), r: +floodO.r.toFixed(2), coreArc: deg(floodC.half), coreR: +floodC.r.toFixed(2) },
      offNull: offO === null,
      offTurnsOnDuringE: offDuringUse !== null,
    };
  })()`);
  const tuneOk = tune.spot.arc === 50 && tune.spot.r === 11 &&
    Math.abs(tune.spot.coreArc - 32) < 0.1 && Math.abs(tune.spot.coreR - 7.7) < 0.05 &&
    tune.flood.arc === 90 && tune.flood.r === 6.5 &&
    Math.abs(tune.flood.coreArc - 57.6) < 0.1 && Math.abs(tune.flood.coreR - 4.55) < 0.05 &&
    tune.footGlow === 1.5 && tune.offNull === true;
  rec('torch-geometry-and-tune', tuneOk, tune);

  // 2. Keybindings: C (spot/flood), V (off/on), Ctrl+C / Ctrl+V non-interference
  const keys = await b.js(`(()=>{
    const p = FL.sim.player;
    const fireKey = (code, ctrl=false) => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code, ctrlKey: ctrl, bubbles: true, cancelable: true }));
      window.dispatchEvent(new KeyboardEvent('keyup', { code, ctrlKey: ctrl, bubbles: true }));
    };
    const st = () => ({ flood: !!p.flood, blackout: !!p.blackout });
    p.flood = false; p.blackout = false;
    const seq = [{ step: 'init', ...st() }];
    fireKey('KeyC'); seq.push({ step: 'C1', ...st() });
    fireKey('KeyC'); seq.push({ step: 'C2', ...st() });
    fireKey('KeyV'); seq.push({ step: 'V1_off', ...st() });
    fireKey('KeyV'); seq.push({ step: 'V2_on', ...st() });
    fireKey('KeyV'); seq.push({ step: 'V3_off', ...st() });
    fireKey('KeyC'); seq.push({ step: 'C_from_off', ...st() });
    p.flood = false; p.blackout = false;
    const b0 = [...FL.sim.buildings.values()].find(x => x.type === 'smelter');
    if (b0) FL.pick.add(b0.id);
    const clipsBefore = FL.clips.length;
    fireKey('KeyC', true);
    const afterCtrlC = { ...st(), copied: FL.clips.length > clipsBefore };
    fireKey('KeyV', true);
    const afterCtrlV = { ...st(), tool: FL.tool };
    FL.tool = null; FL.pick.clear();
    return { seq, afterCtrlC, afterCtrlV };
  })()`);
  const keysOk = keys.seq[1].flood === true && keys.seq[2].flood === false &&
    keys.seq[3].blackout === true && keys.seq[4].blackout === false &&
    keys.seq[6].blackout === false && keys.seq[6].flood === true &&
    keys.afterCtrlC.copied && !keys.afterCtrlC.flood && !keys.afterCtrlC.blackout &&
    keys.afterCtrlV.tool === 'paste' && !keys.afterCtrlV.blackout;
  rec('keybindings-C-V-CtrlCV', keysOk, keys);

  // 3. Four-layer grade(), muzzle flash non-memory & non-helper-targeting, throttle, wall occlusion
  const sightCheck = await b.js(`(()=>{
    const s = FL.sim, p = s.player;
    s.enemies = []; s.bullets = []; s.drops = [];
    let px = 60.5, py = 56.5;
    for (let y = 48; y <= 62; y++) for (let x = 50; x <= 70; x++) {
      let ok = true;
      for (let dy = -3; dy <= 3 && ok; dy++) for (let dx = -3; dx <= 8 && ok; dx++) if (s.isRock(x+dx, y+dy)) ok = false;
      if (ok) { px = x + 0.5; py = y + 0.5; y = 99; break; }
    }
    p.x = px; p.y = py; p.ang = 0; p.flood = false; p.blackout = false; p.bossUntil = 0; p.heavyUntil = 0; p.hitT = -99;
    s.in.ax = 1; s.in.ay = 0; p.dead = 0; p.saved = false; p.mag = 24; p.ammo = 6; p.air = 45; p.filter = 3; p.airRef = 90;
    s.known.fill(0);
    const eCore = s.spawnEnemy('runner', px + 4, py, 'hunt');
    const eRimFar = s.spawnEnemy('runner', px + 9.5, py, 'hunt');
    const eRimEdge = s.spawnEnemy('runner', px + 5, py + 1.8, 'hunt');
    const eClose = s.spawnEnemy('runner', px - 1.2, py, 'hunt');
    const eDark = s.spawnEnemy('runner', px - 3.2, py, 'hunt');
    const gradesSpot = {
      core: s.grade(eCore), rimFar: s.grade(eRimFar), rimEdge: s.grade(eRimEdge),
      close: s.grade(eClose), dark: s.grade(eDark),
      sightedCore: s.sighted(eCore), sightedRim: s.sighted(eRimFar), sightedClose: s.sighted(eClose),
    };
    // Helper auto-target test: helper hot, only eRimFar & eClose & eDark present -> must NOT fire
    s.squad = 1; s.lamps = 1; s.helper.on = true; s.helper.x = px; s.helper.y = py; s.helper.order = null;
    s.helper.hot = s.t; s.helper.jam = 0; s.helper.warn = 0; s.helper.scan = 0; s.helper.cd = 0;
    s.enemies = [eRimFar, eRimEdge, eClose, eDark];
    s.updHelper(1/60);
    const helperTgOnRim = s.helper.tg;
    // Turn off flashlight and fire -> muzzle flash at 3.2 tiles behind
    p.blackout = true; s.known.fill(0);
    const knownBefore = s.known[Math.floor(py) * 120 + Math.floor(px - 3.2)];
    p.burstAt = -99; p.cd = 0; p.reload = 0;
    s.in.fire = true; s.step(1/60); s.in.fire = false;
    const burst = s.muzzle(p);
    const darkGradeDuringFlash = s.grade(eDark);
    s.helper.hot = s.t; s.helper.scan = 0; s.helper.cd = 0;
    s.updHelper(1/60);
    const helperTgDuringFlash = s.helper.tg;
    for (let i = 0; i < 8; i++) s.step(1/60);
    const knownAfter = s.known[Math.floor(py) * 120 + Math.floor(px - 3.2)];
    const flashExpired = s.muzzle(p) === null;

    // Continuous fire throttle check over 1.2s
    const burstTimes = [];
    p.burstAt = -99; p.mag = 24; p.cd = 0; p.reload = 0;
    let lastAt = -99;
    s.in.fire = true;
    for (let i = 0; i < 72; i++) {
      s.step(1/60);
      if (p.burstAt !== lastAt) { lastAt = p.burstAt; burstTimes.push(+p.burstAt.toFixed(3)); }
    }
    s.in.fire = false;
    const intervals = [];
    for (let i = 1; i < burstTimes.length; i++) intervals.push(+(burstTimes[i] - burstTimes[i - 1]).toFixed(3));

    // Wall occlusion at ~1.3 tiles behind rock wall
    let wallTest = null;
    for (let y = 45; y < 65 && !wallTest; y++) for (let x = 45; x < 75 && !wallTest; x++) {
      if (s.isRock(x, y) && !s.isRock(x - 1, y) && !s.isRock(x + 1, y)) {
        p.x = x - 0.3; p.y = y + 0.5; p.blackout = false; p.flood = false; p.ang = 0;
        const ew = s.spawnEnemy('runner', x + 1.0, y + 0.5, 'hunt');
        wallTest = { dist: +(ew.x - p.x).toFixed(2), grade: s.grade(ew), canSee: s.canSee(ew.x, ew.y, 0, true) };
      }
    }
    return { gradesSpot, helperTgOnRim, burstR: burst?.r, darkGradeDuringFlash, helperTgDuringFlash, knownBefore, knownAfter, flashExpired, burstCount: burstTimes.length, intervals, wallTest };
  })()`);
  const sightOk = sightCheck.gradesSpot.core === 2 && sightCheck.gradesSpot.rimFar === 1 &&
    sightCheck.gradesSpot.rimEdge === 1 && sightCheck.gradesSpot.close === 1 && sightCheck.gradesSpot.dark === 0 &&
    sightCheck.helperTgOnRim === 0 && sightCheck.burstR === 4.5 &&
    sightCheck.darkGradeDuringFlash === 1 && sightCheck.helperTgDuringFlash === 0 &&
    sightCheck.knownBefore === 0 && sightCheck.knownAfter === 0 && sightCheck.flashExpired &&
    sightCheck.intervals.every(iv => iv >= 0.39) &&
    sightCheck.wallTest && sightCheck.wallTest.grade === 0 && !sightCheck.wallTest.canSee;
  rec('sight-4layer-muzzle-nonleak', sightOk, sightCheck);

  // 4. Low-filter <=25% total disturbance scope (main tank + spares + bag spares)
  const lowFilter = await b.js(`(()=>{
    const s = FL.sim, p = s.player;
    s.enemies = []; p.x = 55; p.y = 55; p.hitT = -99; p.bossUntil = 0; p.heavyUntil = 0; p.flood = false; p.blackout = false;
    // Check if torch sags when t aligns with cos(t*2.1)=1 -> t = 0
    const saveT = s.t;
    s.t = 0;
    p.air = 10; p.filter = 3; p.bag = {}; p.airRef = 90; // 55/90 = 61.1%
    const rWithSpares = +s.torch(p).r.toFixed(3);
    p.air = 10; p.filter = 0; p.bag = {}; p.airRef = 90; // 10/90 = 11.1%
    const rTrulyLow = +s.torch(p).r.toFixed(3);
    p.air = 45; p.filter = 3; p.airRef = 90; // 100%
    const rFull = +s.torch(p).r.toFixed(3);
    s.t = saveT;
    return { rFull, rWithSpares, rTrulyLow };
  })()`);
  const lowFilterOk = lowFilter.rWithSpares === lowFilter.rFull && lowFilter.rTrulyLow < lowFilter.rFull;
  rec('filter-25pct-total-scope', lowFilterOk, lowFilter);

  // 5. v0.3.6 preserved AI: Runner flank around torch cone & Spitter side-slide after shot + Boss torch compression + Brute glare lock
  const aiCheck = await b.js(`(()=>{
    const s = FL.sim, p = s.player;
    s.enemies = []; s.bullets = []; s.cheat.god = true; s.cheat.freeze = false;
    let px = 60.5, py = 56.5;
    for (let y = 48; y <= 62; y++) for (let x = 50; x <= 70; x++) {
      let ok = true;
      for (let dy = -5; dy <= 5 && ok; dy++) for (let dx = -3; dx <= 10 && ok; dx++) if (s.isRock(x+dx, y+dy)) ok = false;
      if (ok) { px = x + 0.5; py = y + 0.5; y = 99; break; }
    }
    p.x = px; p.y = py; p.ang = 0; s.in.ax = 1; s.in.ay = 0; p.flood = false; p.blackout = false; p.air = 45; p.filter = 3; p.airRef = 90; p.dead = 0; p.saved = false;
    // Runner at dx=7, dy=0 (lit, pd>5) -> should move laterally off y=py
    const r = s.spawnEnemy('runner', px + 7, py, 'hunt');
    for (let i = 0; i < 40; i++) s.step(1/60);
    const runnerLat = +Math.abs(r.y - py).toFixed(2);

    // Spitter at dx=7, dy=0 -> fires after 1.5s wind-up, then slides sideways
    s.enemies = []; s.bullets = [];
    const sp = s.spawnEnemy('spitter', px + 7, py, 'hunt'); sp.cd = 0; sp.wind = 0; sp.slide = 0;
    let spFired = false, spSlideAfter = 0;
    const yBeforeSlide = sp.y;
    for (let i = 0; i < 160; i++) {
      s.step(1/60);
      if (!spFired && sp.slide > 0) { spFired = true; spSlideAfter = +sp.slide.toFixed(2); }
    }
    const spitterLat = +Math.abs(sp.y - yBeforeSlide).toFixed(2);

    // Boss torch range suppression (<12 tiles)
    s.enemies = [];
    const bs = s.spawnEnemy('boss', px + 8, py, 'hunt'); bs.mode = 'hunt';
    s.step(1/60);
    const bossTorchR = +s.torch(p).r.toFixed(2);

    // Brute spot glare lock (0.9s)
    s.enemies = []; p.bossUntil = 0; p.heavyUntil = 0;
    const br = s.spawnEnemy('brute', px + 5, py, 'hunt');
    let lockedAt = null; const bt0 = s.t;
    for (let i = 0; i < 100; i++) {
      br.x = px + 5; br.y = py; s.step(1/60);
      if (lockedAt === null && br.lockEnd > s.t) lockedAt = +(s.t - bt0).toFixed(2);
    }
    return { runnerLat, spFired, spSlideAfter, spitterLat, bossTorchR, bruteLockedAt: lockedAt };
  })()`);
  const aiOk = aiCheck.runnerLat > 0.5 && aiCheck.spFired && aiCheck.spSlideAfter > 0.5 && aiCheck.spitterLat > 0.5 && aiCheck.bossTorchR <= 8.5 && aiCheck.bruteLockedAt !== null;
  rec('v036-ai-and-v037-pressure', aiOk, aiCheck);

  // 6. Escort lamp jamming, rescue immunity, 25s HQ recharge
  const helperTest = await b.js(`(()=>{
    const s = FL.sim, p = s.player, h = s.helper;
    s.squad = 1; s.lamps = 1; h.on = true; h.left = 1; h.warn = 0; h.jam = 0; h.nextJam = 0; h.risk = 0; h.jams = 0;
    s.enemies = []; p.dead = 0; p.saved = false; p.hp = 100; p.air = 45; p.filter = 3; p.hurt = 0;
    p.x = 60.5; p.y = 56.5; h.x = 60.5; h.y = 56.5; h.order = { x: 63.5, y: 56.5 };
    for (let i = 0; i < 60; i++) s.step(1/60);
    const litBefore = !!s.helperFan();
    const br = s.spawnEnemy('brute', p.x + 5.5, p.y, 'hunt');
    s.cheat.freeze = false; s.cheat.god = true;
    let warnAt = null, jamAt = null, stateDuringJam = null, fanDuringJam = null, recovAt = null, coolSet = null;
    const t0 = s.t;
    for (let i = 0; i < 700; i++) {
      br.x = p.x + 5.5; br.y = p.y; s.step(1/60);
      if (warnAt === null && h.warn > s.t) { warnAt = +(s.t - t0).toFixed(2); coolSet = +(h.nextJam - s.t).toFixed(2); }
      if (jamAt === null && h.jam > s.t) { jamAt = +(s.t - t0).toFixed(2); stateDuringJam = s.helperState(); fanDuringJam = !!s.helperFan(); }
      if (jamAt !== null && recovAt === null && !(h.jam > s.t)) { recovAt = +(s.t - t0).toFixed(2); break; }
    }
    // Check HUD label during jam
    h.jam = s.t + 1.0; FL.frame(performance.now());
    const hudEscort = document.querySelector('#escort, .esc')?.innerText?.replace(/\\s+/g, ' ').trim() || '';
    h.jam = 0;
    // Rescue immunity
    h.nextJam = 0; h.risk = 99; h.left = 1; s.cheat.god = false; p.guard = 0;
    s.hurtPlayer(999, false, p, 0);
    const savedActive = p.saved === true;
    let jammedDuringRescue = false, fanDuringRescue = false;
    for (let i = 0; i < 90; i++) {
      br.x = p.x + 5; br.y = p.y; s.step(1/60);
      if (h.jam > s.t || h.warn > s.t) jammedDuringRescue = true;
      if (s.helperFan()) fanDuringRescue = true;
    }
    for (let i = 0; i < 180 && p.saved; i++) s.step(1/60);
    const leftAfterRescue = h.left;
    // 25s recharge at HQ
    s.enemies = []; p.x = 16.5; p.y = 35.5; p.hurt = 0; p.shotT = -99; p.dead = 0; p.saved = false; p.air = 45;
    let rechargeSec = null; const rt0 = s.t;
    for (let i = 0; i < 30 * 60; i++) {
      s.step(1/60);
      if (h.left >= 1) { rechargeSec = +(s.t - rt0).toFixed(2); break; }
    }
    return { litBefore, warnAt, jamAt, jamDur: jamAt !== null && recovAt !== null ? +(recovAt - jamAt).toFixed(2) : null, stateDuringJam, hudEscort, fanDuringJam, coolSet, savedActive, jammedDuringRescue, fanDuringRescue, leftAfterRescue, rechargeSec };
  })()`);
  const helperOk = helperTest.litBefore && helperTest.warnAt !== null && helperTest.jamAt !== null &&
    helperTest.fanDuringJam === false && helperTest.savedActive && !helperTest.jammedDuringRescue &&
    helperTest.fanDuringRescue && helperTest.rechargeSec !== null && Math.abs(helperTest.rechargeSec - 25) < 0.25;
  rec('helper-jam-rescue-recharge25s', helperOk, helperTest);

  // 7. E interaction times (2 / 3 / 2.4s) & torch lock/release
  const interactTest = await b.js(`(()=>{
    const s = FL.sim, p = s.player;
    s.enemies = []; p.dead = 0; p.saved = false; p.x = 60; p.y = 56; p.flood = false; p.blackout = false;
    s.crates = [
      { id: 9001, x: 60.9, y: 56, z: 2, safe: false },
      { id: 9002, x: 65, y: 56, z: 2, safe: true },
    ];
    const crateT = s.useTarget();
    s.in.ax = 0; s.in.ay = 1; s.in.use = true; s.step(1/60);
    const angLocked = +p.ang.toFixed(3);
    s.in.use = false; s.step(1/60);
    const angReleased = +p.ang.toFixed(3);
    p.x = 64.1; p.y = 56;
    const safeT = s.useTarget();
    p.x = s.Z[2].pad[0] + 1; p.y = s.Z[2].pad[1] + 2;
    p.bag.relay_kit = 1;
    const padT = s.useTarget();
    return { crateTime: crateT?.time, safeTime: safeT?.time, padTime: padT?.time, angLocked, angReleased };
  })()`);
  const interactOk = interactTest.crateTime === 2 && interactTest.safeTime === 3 && interactTest.padTime === 2.4 &&
    Math.abs(interactTest.angLocked) < 0.05 && Math.abs(interactTest.angReleased - Math.PI / 2) < 0.05;
  rec('interact-E-2-3-2.4s-and-lock', interactOk, interactTest);

  // 8. Brute lock live screenshot + Help modal & 3 sensory switches
  await b.js(`(()=>{
    const s = FL.sim, p = s.player;
    s.enemies = []; p.x = 58; p.y = 56; p.ang = 0; s.in.ax = 1; s.in.ay = 0; p.air = 45; p.filter = 3; p.flood = false; p.blackout = false;
    const br = s.spawnEnemy('brute', p.x + 4.5, p.y, 'hunt');
    s.cheat.god = true; s.cheat.freeze = false;
    for (let i = 0; i < 80; i++) { br.x = p.x + 4.5; br.y = p.y; s.step(1/60); }
    FL.cam.x = p.x + 2; FL.cam.y = p.y; FL.cam.z = 1.25;
    FL.frame(performance.now());
  })()`);
  await sleep(80);
  await b.shot(join(SHOT_DIR, `${tag}-01-brute-lock.png`));

  const helpInfo = await b.js(`(()=>{
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyH', bubbles: true }));
    const m = document.getElementById('modal');
    const text = m ? m.innerText : '';
    const easeBtns = [...m.querySelectorAll('[data-act="ease"]')].map(el => ({ v: el.dataset.v, text: el.innerText.trim() }));
    // Toggle all 3 sensory switches once and verify state updates
    for (const v of ['flash', 'shake', 'bass']) {
      m.querySelector('[data-act="ease"][data-v="' + v + '"]')?.click();
    }
    const easeAfter = [...m.querySelectorAll('[data-act="ease"]')].map(el => ({ v: el.dataset.v, text: el.innerText.trim() }));
    // Restore to off
    for (const v of ['flash', 'shake', 'bass']) {
      m.querySelector('[data-act="ease"][data-v="' + v + '"]')?.click();
    }
    const keysHtml = m.querySelector('.keys')?.innerText || '';
    return {
      open: !m.hidden, easeCount: easeBtns.length, easeBtns, easeAfter,
      keysHasC: keysHtml.includes('手电'), keysHasG: keysHtml.includes('送货'),
      keysHasShift13InMain: keysHtml.includes('Shift 1'),
      has25s: text.includes('25 秒'), has1_5: text.includes('1.5 格'),
      has50_90: text.includes('50°') && text.includes('90°'),
      has0001: text.includes('#0001'),
    };
  })()`);
  await sleep(80);
  await b.shot(join(SHOT_DIR, `${tag}-02-help-modal.png`));
  await b.js('window.dispatchEvent(new KeyboardEvent("keydown", { code: "Escape", bubbles: true }));');
  const helpOk = helpInfo.open && helpInfo.easeCount === 3 &&
    helpInfo.easeAfter.every(x => x.text.includes('开')) &&
    helpInfo.has25s && helpInfo.has1_5 && helpInfo.has50_90 && !helpInfo.has0001;
  rec('help-modal-and-3-sensory-switches', helpOk, helpInfo);

  // 9. Locked PV, docket and optional replay.
  await b.js('FL.paused=false;FL.endShown=false;FL.endAt=0;FL.sim.claim(3)');
  await sleep(1500);
  const delay = await b.js('!FL.modal');
  await b.waitFor('document.querySelector("#endingTrailer")?.currentTime>0','automatic PV',500);
  await b.press('Space');
  const locked = await b.js('skipFilm.hidden && handoff.hidden');
  await b.js('endingTrailer.currentTime=endingTrailer.duration-1');
  await b.waitFor('!handoff.hidden','docket');
  await b.js('document.querySelector("#handoff [data-act=replay]").click()');
  await b.waitFor('!skipFilm.hidden && endingTrailer.currentTime>0','replay');
  await b.press('Escape');
  rec('v044-ending',delay && locked && await b.js('!handoff.hidden && skipFilm.hidden'),{delay,locked});

  report.errors = b.errors || [];
  rec('zero-runtime-errors', report.errors.length === 0, { count: report.errors.length, errors: report.errors });

  await b.close();
  return report;
}

async function main() {
  const report = await auditCore('First-Shift-v0.4.4-admin.html');
  const outPath = 'output/game-v044-qa-report.json';
  writeFileSync(outPath, JSON.stringify(report,null,2));
  console.log('Saved', outPath);
}

main().catch(e => { console.error(e); process.exit(1); });
