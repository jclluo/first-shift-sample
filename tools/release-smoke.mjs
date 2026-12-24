// End-to-end browser smoke test for the release build (output/First-Shift-v0.4.4.html).
// Does not rely on window.FL or ?state= because both are stripped in --release.
import assert from 'node:assert/strict';
import { open, sleep } from './browser.mjs';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Sim } from '../src/sim.js';
import { TUNE_DEF } from '../src/data.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const htmlPath = join(root, 'output', 'First-Shift-v0.4.4.html');

assert.ok(existsSync(htmlPath), 'Missing release build: run `node build.mjs --release` first');
const html = readFileSync(htmlPath, 'utf8');
assert.ok(html.includes('const DEV = false;'), 'release bundle must set DEV = false');
assert.ok(html.includes('__m.debug={Debug:null};'), 'release bundle must stub debug module');
assert.ok(!html.includes('class Debug'), 'release bundle must not bundle Debug class');
assert.ok(!html.includes('d_killall') && !html.includes('d_treset'), 'release bundle must not bundle debug.js');

const url = pathToFileURL(htmlPath).href;
const b = await open(url + '?state=2', { waitForGame: false });
try {
  await b.waitFor('document.getElementById("modal")?.hidden === false && document.getElementById("modal").classList.contains("start")', 'start modal');
  // 1. No window.FL and ?state=2 ignored
  assert.equal(await b.js('typeof window.FL'), 'undefined', 'window.FL must not exist in release');
  assert.equal(await b.js('document.getElementById("modal").classList.contains("start")'), true, '?state=2 must be ignored');
  // 2. Title page has no jump-to-stage section
  assert.equal(await b.js('document.querySelectorAll("#modal details").length'), 0, 'jump-to-stage details must be hidden');
  assert.equal(await b.js('document.querySelectorAll("[data-act=scenario]").length'), 1, 'only scenario 0 button on start page');
  // 3. ~ / F2 do not open debug menu
  await b.press('Backquote'); await b.press('F2'); await sleep(100);
  assert.equal(await b.js('document.getElementById("dbg").hidden && document.getElementById("dbg").innerHTML === ""'), true, 'debug menu must stay hidden and empty');

  // 4. Enter quick play -> check dive cursor:none -> wait for dive -> verify Shift+0..3 do not switch yard state
  await b.js('document.querySelector("[data-act=begin]").click()');
  await b.waitFor('document.body.classList.contains("dive") || document.getElementById("modal").hidden', 'dive start');
  if (await b.js('document.body.classList.contains("dive")')) {
    assert.equal(await b.js('getComputedStyle(document.getElementById("opening")).cursor'), 'none', 'cursor hidden during dive');
    await b.press('KeyZ');
  }
  await b.waitFor('document.getElementById("modal").hidden', 'quick play active');
  await sleep(250);
  const initialYard = await b.js('document.querySelector("#strip .seg button.on")?.dataset.v');
  assert.equal(initialYard, '0', 'quick play starts at state 0');
  for (const code of ['Digit2', 'Digit3', 'Digit0']) { await b.press(code, 8); await sleep(100); }
  assert.equal(await b.js('document.querySelector("#strip .seg button.on")?.dataset.v'), '0', 'Shift+0..3 must be disabled in release');
  assert.equal(await b.js('[...document.querySelectorAll("#strip button")].some(el => (el.title || "").includes("Shift"))'), false, 'strip tooltips must not mention Shift shortcuts');

  // 5. Open Help -> verify no debug / Shift shortcut text, and test all music/effects volume buttons
  await b.press('KeyH');
  await b.waitFor('!document.getElementById("modal").hidden && document.getElementById("modal").classList.contains("help")', 'help modal');
  const helpText = await b.js('document.getElementById("sheet").textContent');
  assert.ok(!helpText.includes('Debug 菜单') && !helpText.includes('~ / F2'), 'help must not mention Debug menu');
  assert.ok(!helpText.includes('Shift 1–3') && !helpText.includes('Shift 0'), 'help must not mention Shift 0-3');
  assert.ok(await b.js('!!document.querySelector("#sheet [data-act=log]")'), 'playtest log button must stay available');

  for (const kind of ['music', 'effects']) {
    for (const val of ['0', '0.35', '0.7', '1']) {
      await b.js(`document.querySelector('#sheet [data-act="${kind}"][data-v="${val}"]').click()`);
      await sleep(80);
      assert.equal(await b.js(`localStorage.getItem("fs40-${kind}")`), val, `${kind} volume ${val} persisted`);
      assert.equal(await b.js(`document.querySelector('#sheet [data-act="${kind}"][data-v="${val}"]').classList.contains("on")`), true, `${kind} button ${val} active`);
    }
  }
  await b.press('KeyH');
  await b.waitFor('document.getElementById("modal").hidden', 'help closed');

  // 6. Verify old dev save with cheats & tweaked tune is sanitized on load in release
  const dirty = new Sim(1337);
  dirty.cheat.god = dirty.cheat.free = dirty.cheat.reveal = dirty.cheat.air = true;
  dirty.tune.minerRate = 8; dirty.tune.filterTank = 180; dirty.tune.waveInterval = 300;
  dirty.player.air = 175;
  const dirtyJson = dirty.serialize();
  await b.js(`localStorage.setItem("first-shift-save-v037-study", ${JSON.stringify(dirtyJson)})`);
  await b.send('Page.navigate', { url });
  await b.waitFor('document.getElementById("modal")?.hidden === false && !!document.querySelector("[data-act=continue]")', 'start modal with continue');
  await b.js('document.querySelector("[data-act=continue]").click()');
  await b.waitFor('document.body.classList.contains("dive") || document.getElementById("modal").hidden', 'continue dive');
  if (await b.js('document.body.classList.contains("dive")')) await b.press('KeyZ');
  await b.waitFor('document.getElementById("modal").hidden', 'loaded save active');
  await sleep(250);
  // Returning to menu saves the sanitized state back to localStorage
  await b.js('document.querySelector("#corner [data-act=menu]").click()');
  await b.waitFor('!document.getElementById("modal").hidden && document.getElementById("modal").classList.contains("start")', 'back to menu');
  const cleaned = JSON.parse(await b.js('localStorage.getItem("first-shift-save-v037-study")'));
  for (const [k, v] of Object.entries(cleaned.cheat)) assert.equal(v, false, `cheat.${k} must be cleared on release load`);
  for (const k in TUNE_DEF) assert.equal(cleaned.tune[k], TUNE_DEF[k][0], `tune.${k} must reset to default on release load`);
  assert.ok(cleaned.players[0].air <= TUNE_DEF.filterTank[0] + 1e-6, 'player air clamped to default tank');

  // 7. Start main shift -> verify cursor hidden during ride -> wait for control
  await b.js('document.querySelector("[data-act=scenario][data-v=\\"0\\"]").click()');
  await b.waitFor('document.body.classList.contains("dive") || document.body.classList.contains("ride")', 'main shift start');
  if (await b.js('document.body.classList.contains("dive")')) await b.press('KeyZ');
  await b.waitFor('document.getElementById("modal").hidden', 'main shift entered');
  if (await b.js('document.body.classList.contains("ride") || document.body.classList.contains("disembark")')) {
    assert.equal(await b.js('getComputedStyle(document.getElementById("game")).cursor'), 'none', 'cursor hidden during ride/disembark');
    await b.press('KeyZ');
    assert.ok(await b.js('document.body.classList.contains("ride")'), 'key cannot skip truck');
    await b.waitFor('!document.body.classList.contains("ride") && !document.body.classList.contains("disembark")', 'ride finished',600);
  }
  await sleep(200);
  assert.deepEqual(b.errors, [], 'zero runtime errors in release smoke test');
  console.log('release-smoke ok');
} finally {
  await b.close();
}
