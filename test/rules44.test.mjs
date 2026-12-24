import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {Sim,DT} from '../src/sim.js';
import {lay} from '../src/scenario.js';

function quiet(seed=42) {
  const s=new Sim(seed);
  s.cheat.noWaves=true;
  s.enemies=[]; s.crates=[];
  return s;
}

test('gate safety holds at map creation and after a blocked landing is corrected',()=>{
  for(let seed=1;seed<=50;seed++) {
    const s=new Sim(seed);
    for(const e of s.enemies) assert.ok(s.awayFromGate(e.x,e.y,8),String(seed));
  }
  const s=quiet();
  s.rock.fill(0);s.player.x=74.5;s.player.y=21.5;
  s.rock[21*120+60]=1;
  assert.equal(s.spawnEnemy('runner',60.5,21.5,'hunt',false,'hunt'),null);
  s.claim(1);s.zones[1].tide=0;s.updZones(DT);
  assert.equal(s.crates.length,1);assert.ok(!s.crates[0].safe);
  assert.equal(s.enemies.length,0);
});

test('three beacon groups at 5, 12.5 and 20 seconds, including after save',()=>{
  for(const z of [1,2,3]) for(let seed=1;seed<=24;seed++) {
    let s=quiet(seed);
    const [x,y]=s.Z[z].pad;
    Object.assign(s.player,{x:x+1,y:y+1});
    s.startDeploy(z);s.updZones(3);
    s=Sim.load(s.serialize());
    s.updZones(1.99);
    assert.equal(s.enemies.length,0);
    for(const dt of [.01,7.5,7.5]) {
      s.updZones(dt);assert.ok(s.enemies.length>0,'missing group in '+z+' seed '+seed);
      for(const e of s.enemies) assert.ok(Math.hypot(e.x-s.player.x,e.y-s.player.y)>=14);
      s.enemies=[];
    }
    assert.ok(s.sighted({x:x-4,y:y+1}));
  }
});

test('thaw, blackout, expiry, physical bullet, queue cleanup and relapse',()=>{
  const s=quiet();
  s.claim(1);s.power.sat=0;
  const n=s.zones[1].nest;
  s.updZones(4.2);assert.equal(n.left,120);
  s.updZones(119);assert.equal(n.state,'thawed');assert.equal(n.left,1);
  s.updZones(1);assert.equal(n.state,'active');assert.equal(s.zones[1].stab,0);
  s.wave.queue=[['runner',79,6],['runner',79,66]];
  const [x,y]=s.Z[1].nests[0];
  for(let i=0;i<24;i++) {
    s.bullets.push({x:x-1.5,y,vx:24,vy:0,t:.5,fromRig:true,dmg:13,ap:0});
    s.updBullets(DT);
  }
  assert.equal(n.state,'razed');assert.deepEqual(s.wave.queue,[['runner',79,66]]);
  const loaded=Sim.load(s.serialize());
  loaded.hurtBuilding(loaded.at(...s.Z[1].pad),1e6);
  assert.equal(loaded.zones[1].nest.state,'sealed');
  assert.equal(loaded.zones[1].nest.hp,300);
  assert.equal(loaded.hitNest(1,300),false);
});

test('unloaders alternate across saves and preserve the legacy mode on a blueprint',()=>{
  const s=quiet();
  for(const y of [34,36]) {
    s.put('unloader',18,y,s.outlet(18,y),{filter:'coal',keep:0});
    s.put('belt',19,y,0);
  }
  let game=s;
  const counts=[0,0];
  for(let i=0;i<100;i++){
    game.stock.coal=1;
    for(let t=0;t<15;t++)game.step();
    for(const [j,y] of [34,36].entries()){
      const b=game.at(19,y);counts[j]+=b.items.length;b.items=[];
    }
    if(i===42)game=Sim.load(game.serialize());
  }
  assert.deepEqual(counts,[50,50]);
  const obj=JSON.parse(game.serialize());obj.rules=34;
  for (const b of obj.b) delete b.one;
  game=Sim.load(JSON.stringify(obj));
  const u=game.at(18,34);
  assert.equal(game.copyOf([u.id]).items[0].opt.one,false);
  game.cmdRotate(u.id);
  assert.equal(game.copyOf([u.id]).items[0].opt.one,true);
});

test('mixed feed logs coal on its actual exit and can stop returning it',()=>{
  const s=quiet();s.tech.metallurgy=true;s.cheat.free=true;
  lay(s,[[24,30],[29,30]]);const b=s.put('smelter',30,30);
  lay(s,[[32,30],[33,30],[33,34],[16,34],[16,33]]);
  let fed=0;
  function feed(){
    for(let i=0;i<1200;i++){
      if(i%15===0 && s.offer(s.at(24,30),fed%5===4?'scrap':'coal',23,30))fed++;
      s.step();
    }
  }
  feed();assert.ok(b.returns.some(q=>q.i==='coal' && q.dx===1));
  const n=b.returns.length;b.returnOff=true;feed();assert.equal(b.returns.length,n);
  assert.equal(s.copyOf([b.id]).items[0].opt.returnOff,true);
});

test('a routing preview cannot reverse an existing intermediate belt',()=>{
  const s=quiet(),b=s.put('belt',24,30,2);
  const path=s.planBelt([[23,30],[24,30],[25,30]],'belt');
  assert.ok(path[1].why);s.cmdBelt(path);assert.equal(b.dir,2);
});

test('attacks trigger a distinct warning with a per-building cooldown',()=>{
  const s=quiet();s.claim(1);
  for(const b of [s.hq(),s.at(...s.Z[1].pad)]) {s.hurtBuilding(b,1);s.hurtBuilding(b,1);}
  assert.equal(s.cues.filter(q=>q[0]==='underAttack').length,2);
});

test('a small target recoils once during a burst, with no push through a wall',()=>{
  const s=quiet();s.rock.fill(0);
  const e=s.spawnEnemy('runner',25,30,'hunt');e.hp=500;
  function shoot(){
    s.bullets.push({fromRig:true,x:e.x-.4,y:30,vx:24,vy:0,t:1,dmg:1,ap:0});s.updBullets(DT);
  }
  shoot();shoot();assert.equal(e.x,25.25);
  s.t=1;s.rock[30*120+26]=1;e.x=25.75;shoot();assert.equal(e.x,25.75);
});

test('auto quality recovers and stops reducing pixels under a fixed frame cap',()=>{
  const src=readFileSync(new URL('../src/ui.js',import.meta.url),'utf8');
  const {quality:q,pace,setQuality}=runInNewContext(src.slice(src.indexOf('const GRADES'),src.indexOf('// Optical evidence'))+'\n({quality,pace,setQuality})',{app:{},document:{},riding:()=>false});
  const run=(fps,seconds)=>{for(let i=0;i<fps*seconds;i++)pace(1/fps)};
  setQuality('auto');run(30,60);assert.equal(q.now,'high');assert.ok(q.limited);
  setQuality('auto');run(36,12);assert.equal(q.now,'mid');
  run(60,16);assert.equal(q.now,'high');run(38,12);assert.equal(q.retry,6);
  setQuality('native');run(30,35);assert.equal(q.pixels,Infinity);
});

test('400 matched 30-minute wave budgets with no industrial heat',t=>{
  const s=quiet();s.heat=0;
  const totals=[0,0];
  for(let seed=1;seed<=400;seed++) {
    for(const i of [0,1]) {
      s.rs=seed;s.wave.n=0;s.owe=0;
      let at=240;
      for(let n=1;at<=1800;n++) {
        const budget=i?s.waveBudget(n):4+2.4*n;
        totals[i]+=budget;
        at+=(i?s.tune.waveInterval:120)*(.75+.5*s.rand());
      }
    }
  }
  const reduction=1-totals[1]/totals[0];
  t.diagnostic('Mean budget '+totals.map(x=>(x/400).toFixed(2)).join(' -> ')+', reduction '+(reduction*100).toFixed(1)+'%');
  assert.ok(reduction>.18&&reduction<.30);
});
