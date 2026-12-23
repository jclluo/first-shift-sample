import {Sim,DT} from '../src/sim.js';
import {MAP_W,ENEMY,SQUAD} from '../src/data.js';
import test from 'node:test';
import assert from 'node:assert/strict';
function field(){
 const s=new Sim(42);s.rock.fill(0);s.enemies=[];s.cheat.god=s.cheat.air=s.cheat.noWaves=true;
 Object.assign(s.player,{x:60.5,y:50.5,ang:0,vx:0,vy:0});s.in.ax=1;s.in.ay=0;
 return s;
}
function run(s,n){for(let i=0;i<Math.round(n/DT);i++){s.t+=DT;s.updEnemies(DT)}}
test('beam dwell, initial relay, flank and loss of contact do not track through walls',()=>{
 const s=field(),e=s.spawnEnemy('runner',68.5,50.5,'sleep');
 run(s,.35);assert.equal(e.phase,'dormant');run(s,.12);assert.equal(e.phase,'investigate');
 run(s,.65);assert.equal(e.phase,'stalk');assert.ok(Math.abs(e.y-50.5)>.25);
 assert.equal(s.cues.filter(c=>c[0]==='lock').length,1);
 for(let i=2;i<70;i++)s.rock[MAP_W*i+64]=1;
 const x=e.lastX;s.player.x=56;s.player.y=55;
 run(s,7.2);assert.equal(e.phase,'search');assert.equal(e.lastX,x);
 assert.equal(s.cues.filter(c=>c[0]==='vent').length,1);
 run(s,10);assert.equal(e.phase,'dormant');
});
test('a sound behind a wall gives a fixed position only',()=>{
 const s=field();for(let i=2;i<70;i++)s.rock[MAP_W*i+63]=1;
 const e=s.spawnEnemy('runner',64.5,50.5,'sleep');run(s,1);assert.equal(e.phase,'dormant');
 s.noise(60,50,false,6);s.player.x=55;run(s,2);
 assert.deepEqual([e.lastX,e.lastY,e.phase],[60,50,'investigate']);assert.ok(e.x>=64);
});
test('a spitter telegraphs for 1.5 s then moves laterally',()=>{
 const s=field(),e=s.spawnEnemy('spitter',69,50.5,'hunt');e.cd=0;
 run(s,1.46);assert.equal(s.bullets.length,0);run(s,.12);assert.equal(s.bullets.length,1);
 assert.equal(s.bullets[0].dmg,ENEMY.spitter.dmg);run(s,1.68);assert.ok(Math.abs(e.y-50.5)>3);
});
test('exposed belts and powered guns can divert a hunt',()=>{
 const s=field(),b=s.put('belt',65,51),r=s.spawnEnemy('runner',65.5,50.5,'hunt');
 const bldHP=b.hp;s.player.vx=-3;r.cd=0;run(s,.05);assert.ok(b.hp< bldHP||!s.buildings.has(b.id));
 const g=s.put('gun',64,50);g.nr=20;s.cheat.anywhere=true;s.enemies=[];
 const e=s.spawnEnemy('brute',65.5,50.5,'hunt');e.cd=0;run(s,.05);
 assert.equal(e.tg,g.id);assert.equal(g.hp,220-ENEMY.brute.dmg);
});
test('well gates release once at both thresholds, even over a save',()=>{
 let s=field();Object.assign(s.player,{x:105,y:36});let e=s.spawnEnemy('boss',110,36,'hunt');
 e.hp=e.max*.69;run(s,.15);assert.equal(e.opened,1);assert.equal(s.enemies.length,4);
 s=Sim.load(s.serialize());e=s.enemies.find(o=>o.k==='boss');e.hp=e.max*.33;run(s,.2);
 assert.equal(e.opened,2);assert.equal(s.enemies.length,7);assert.equal(s.cues.filter(c=>c[0]==='shutter').length,1);
});
test('both greenhouse routes, well service ring and salvage sites remain accessible',()=>{
 for(const seed of [1,7,42,1337,2026]){
  const s=new Sim(seed),reach=s.floodFrom(20,38);
  const points=[[43,56],[58,46],[55,62],[76,47],[62,59],[94,27],[94,44],[105,36],[112,48],...s.N.map(n=>[n.x,n.y])];
  for(const [x,y] of points)assert.ok(reach[MAP_W*y+x],seed+' '+x+','+y);
  for(const [x,y] of [[100,31],[108,31],[100,39],[108,39],[104,26],[104,44],[95,35],[112,35]])assert.ok(s.isRock(x,y));
  assert.equal(s.crates.filter(c=>c.z===2&&c.safe).length,3);
  assert.deepEqual(s.Z.slice(1).map(z=>Math.round(90/z.drain)),[90,69,50]);
  assert.equal(s.Z[3].dur,60);assert.equal(s.tune.filterFill,5);
 }
 assert.deepEqual(Object.values(SQUAD).map(q=>[q.foes,q.loot]),[[1,1],[1.55,1.4],[2.05,1.8],[2.45,2.2]]);
});
