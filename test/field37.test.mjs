import test from 'node:test';
import assert from 'node:assert/strict';
import {Sim,DT} from '../src/sim.js';
import {MAP_W,SQUAD} from '../src/data.js';
function field(){
 const s=new Sim(1337);s.rock.fill(0);s.enemies=[];s.crates=[];s.drops=[];s.cheat.noWaves=true;s.cheat.god=true;
 Object.assign(s.player,{x:60,y:50,ang:0});Object.assign(s.in,{ax:1,ay:0});
 return s;
}
function pass(s,n){for(let i=0;i<n;i++)s.step(DT)}
test('aperture: core, penumbra, rear disc, wall, flood, blind',()=>{
 const s=field(),p=s.player,at=(x,y=50)=>s.grade({x,y});
 assert.deepEqual([at(66),at(68),at(66,52.5),at(66,54),at(58.5),at(58.49)],[2,1,1,0,1,0]);
 s.rock[50*MAP_W+59]=1;assert.equal(at(58.5),0);p.flood=true;assert.equal(at(68),0);assert.equal(at(63,52.8),1);p.blackout=true;assert.equal(at(63,52),0);
});
test('burst has no knowledge or targeting permission, even on rapid fire',()=>{
 const s=field(),p=s.player;p.blackout=true;s.in.fire=true;pass(s,1); const e={x:56,y:50};
 assert.equal(s.grade(e),1);assert.equal(s.sighted(e),false);assert.equal(s.isKnown(e.x,e.y),false);
 s.rock[50*MAP_W+58]=1;assert.equal(s.grade(e),0);s.rock.fill(0);pass(s,12);assert.equal(s.grade(e),0);assert.equal(s.isKnown(e.x,e.y),false);
});
test('work locks light and release restores aim, with interrupted progress cleared',()=>{
 const s=field();s.crates=[{id:777,z:2,x:60,y:51}];s.in.use=true;s.player.blackout=true;pass(s,30);
 assert.equal(s.player.ang,Math.PI/2);assert.ok(s.torch());assert.ok(s.player.use>0);s.in.use=false;pass(s,1);assert.equal(s.player.ang,0);assert.equal(s.torch(),null);assert.equal(s.player.use,0)
});
test('brute charge requires sustained direct beam, heavy well contracts light',()=>{
 const s=field(),e=s.spawnEnemy('brute',66,50,'hunt');pass(s,31);assert.ok(!e.lockEnd);pass(s,32);assert.ok(e.lockEnd>s.t);
 const t=field();t.spawnEnemy('boss',70,50,'hunt');pass(t,3);assert.ok(t.torch().r<=8.25)
});
test('jam warned, temporary, never blocks emergency restart',()=>{
 const s=field(),h=s.helper;Object.assign(h,{on:true,x:60,y:49});s.cmdHelper(57,50);pass(s,65);assert.ok(s.helperFan());
 h.risk=20;pass(s,1);assert.ok(h.warn>s.t);pass(s,39);assert.ok(h.jam>s.t);assert.equal(s.helperState(),"jammed");assert.equal(s.helperFan(),null);
 const b=Sim.load(s.serialize());pass(b,95);assert.ok(b.helperFan());assert.ok(s.saveRig(s.player));assert.equal(h.jam,0)
});
test('fractional loot maintains average for single-item crates for all shifts',()=>{
 for(let n=1;n<=4;n++){const s=field();s.squad=n;let a=0;for(let i=0;i<20000;i++) a+=s.lootRoll(1);assert.ok(Math.abs(a/20000-SQUAD[n].loot)<.015)}
});
test('report freezes accounting before free play and survives reload',()=>{
 const s=field();s.stats.manual.core=4;s.stats.auto.core=3;s.t+=340; s.claim(1);s.claim(2);s.claim(3);
 const initial={...s.stats.handover};assert.equal(initial.sectors,4);assert.equal(initial.cores,7);
 s.stats.auto.core++;s.t+=180;assert.deepEqual(Sim.load(s.serialize()).stats.handover,initial);
})