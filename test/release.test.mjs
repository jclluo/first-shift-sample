// Release-mode flag, bugfix contracts, and save sanitization checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEV } from '../src/flags.js';
import { Sim } from '../src/sim.js';
import { TUNE_DEF } from '../src/data.js';

test('flags.js defaults DEV to true for dev build and unit tests', () => {
  assert.equal(DEV, true);
});

test('ui.js fixes settings volume handler and guards developer hooks behind DEV', () => {
  const ui = readFileSync(new URL('../src/ui.js', import.meta.url), 'utf8');
  assert.ok(!ui.includes('volume(act,'), 'volume bug must be fixed');
  assert.ok(ui.includes('volume(a, +v)'), 'volume handler uses action parameter a');
  assert.ok(ui.includes("import { DEV, ADMIN } from './flags.js'"), 'ui.js imports DEV flag');
  assert.ok(ui.includes('if (DEV) window.FL = app;'), 'window.FL guarded by DEV');
});

test('style.css hides cursor during dive, ride, and disembark', () => {
  const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
  for (const sel of ['body.dive', 'body.ride', 'body.disembark']) {
    assert.ok(css.includes(sel) && /body\.dive[\s\S]*cursor:none/.test(css), sel + ' hides cursor');
  }
});

test('Sim.load preserves cheat/tune in dev mode and guards release cleanup behind !DEV', () => {
  const s = new Sim(42);
  s.cheat.god = true;
  s.tune.minerRate = 4;
  const loaded = Sim.load(s.serialize());
  assert.equal(loaded.cheat.god, true);
  assert.equal(loaded.tune.minerRate, 4);
  const src = readFileSync(new URL('../src/sim.js', import.meta.url), 'utf8');
  assert.match(src, /if \(!DEV\) \{[\s\S]*s\.cheat = \{[\s\S]*for \(const k in TUNE_DEF\) s\.tune\[k\] = TUNE_DEF\[k\]\[0\];/);
  assert.equal(TUNE_DEF.minerRate[0], 1);
});

import { cargoOffset, dragPath, hudRatio, targetLinks } from '../src/placement.js';
import { DX, DY } from '../src/data.js';
import { ADMIN } from '../src/flags.js';

test('HUD ratio is independent of zoom, with a small window floor', () => {
  assert.equal(ADMIN,false);
  assert.equal(hudRatio(85,1600,900),.85);
  assert.equal(hudRatio(80,1920,1080),.8);
  assert.equal(hudRatio(85,1366,768),.9);
  assert.equal(hudRatio(80,1920,899),.9);
  assert.equal(hudRatio(110,1366,768),1.1);
});
test('all eight belt turns follow the painted quarter circle, merges keep their lane', () => {
  for(let i=0;i<4;i++) for(const d of [(i+1)%4,(i+3)%4]) {
    const cx=(DX[d]-DX[i])/2, cy=(DY[d]-DY[i])/2;
    for(let j=0;j<=100;j++) {
      const p=j/100,[x,y]=cargoOffset(1<<i,i,d,p);
      assert.ok(Math.abs(Math.hypot(x-cx,y-cy)-.5)<1e-10);
      if(j===0) assert.ok(Math.hypot(x+DX[i]/2,y+DY[i]/2)<1e-10);
      if(j===100) assert.ok(Math.hypot(x-DX[d]/2,y-DY[d]/2)<1e-10);
      const lane=p<.5?i:d;
      assert.deepEqual(cargoOffset((1<<i)|(1<<d),i,d,p),[DX[lane]*(p-.5),DY[lane]*(p-.5)]);
    }
  }
});
test('anchor adapter sends ordered points to the simulator and respects rejection', () => {
  const d={x:1,y:2,anchors:[[5,2],[5,4],[9,4]]};
  const s={routeVia(points){assert.deepEqual(points,[[1,2],[5,2],[5,4],[9,4],[9,8]]);return null;}};
  assert.equal(dragPath(s,d,[9,8]),null);
});
test('belt preview and placement require routeVia even without anchors', () => {
  const drag = {x:4,y:2,anchors:[]}, path = [[4,2],[5,2]];
  assert.throws(() => dragPath({route:()=>path}, drag, [5,2]), /routeVia/);
  assert.equal(dragPath({routeVia:()=>path}, drag, [5,2]), path);
});

function overlayFixture() {
  const e = {id:10, hp:1, x:6, y:3, mode:'wave', tg:1, pick:2};
  const wall = {type:'wall', x:5,y:3}, gun = {type:'gun', x:2,y:3,tg:10};
  const s = {enemies:[e], buildings:new Map([[1,wall],[2,gun]]), mid:b=>[b.x+.5,b.y+.5],
    sighted:q=>!q.hidden, wrecking:q=>q.tg===1};
  const links = () => {
    const result = [];
    targetLinks(s, (...args)=>result.push(args));
    return result;
  };
  return {s,e,gun,links};
}
test('target overlay distinguishes an obstruction from the goal and drops stale IDs', () => {
  const {s,e,links} = overlayFixture();
  const goal = [[6,3],[2.5,3.5],'goal'], turret = [[2.5,3.5],[6,3],'turret'];
  assert.deepEqual(links(), [goal, [[6,3],[5.5,3.5],'damage'], turret]);
  s.buildings.delete(1);
  assert.deepEqual(links(), [goal,turret]);
  e.tg = e.pick;
  assert.deepEqual(links(), [[[6,3],[2.5,3.5],'building'],turret]);
  s.buildings.delete(2);
  assert.deepEqual(links(), []);
});
test('both turret types ignore zero, dead, absent and unseen targets', () => {
  const {s,e,gun,links} = overlayFixture();
  s.buildings.set(3,{type:'arc',x:1,y:1,tg:e.id});
  e.tg = e.pick = 0;
  assert.equal(links().length,2);
  e.hidden = true; assert.deepEqual(links(), []);
  e.hidden = false; e.hp = 0; assert.deepEqual(links(), []);
  e.hp = 1; gun.tg = 0; s.buildings.get(3).tg = 99;
  assert.deepEqual(links(), []);
});
test('hunt lines stop at the last sighting and disappear during search', () => {
  const {e,gun,links} = overlayFixture();
  gun.tg = 0;
  Object.assign(e,{mode:'hunt',locked:true,tg:0,pick:0,lastX:7,lastY:8,phase:'stalk'});
  assert.deepEqual(links(), [[[6,3],[7,8],'hunt']]);
  e.phase = 'search'; assert.deepEqual(links(), []);
});
