import { ARMS, ARRIVAL } from './data.js';
// How a rig comes onto the map: out of the engineering truck when a shift starts, through the door of the repair
// station after it was wrecked. Mixed into Sim, so everything here stays headless, deterministic and serializable.

const DRIVE = ARRIVAL.off, DOOR = ARRIVAL.door, STEP = ARRIVAL.step, READY = ARRIVAL.ready; // seconds: the truck stands, its door opens, the rig steps out, the player takes over
const FROM = -5.6;                      // left edge of the truck when it sets off, in tiles
const CUES = [[0, 'truckDrive'], [ARRIVAL.brake, 'truckBrake'], [ARRIVAL.off, 'truckOff'], [DOOR, 'truckDoor']];
const OUT = 0.4, FREE = 1.15;           // the same for the station door
export const TRUCK = { x: 3, y: 37, w: 5, h: 768 / 256, gate: 2, door: 923 / 256, lamp: [1225 / 256, (768 - 331) / 256], cells: [3, 35, 5, 2], out: [6.6, 38.2] }; // tiles; y is the ground line
export const HATCH = [16.5, 37];        // threshold of the station door
const smooth = k => { const v = Math.max(0, Math.min(1, k)); return v * v * (3 - 2 * v); };

export const entryMethods = {
  // The truck of a new shift stays where it stopped. With `ride` it is still on its way, otherwise the rig stands beside it.
  bringTruck(ride) {
    const p = this.player; this.truck = { lit: true }; [p.x, p.y] = TRUCK.out; p.ang = 0;
    const n = Math.min(7, this.stock.ammo || 0); p.ammo += n * ARMS.box; this.stock.ammo -= n; // taken along for the drive
    // Reveal the lane before the gate lamp warms up so fog cannot cover the arrival.
    if (ride) { p.enter = { k: 'truck', t: 0, n: 0 }; this.learnDisc(1.5, 35.5, 4); this.learnDisc(5.8, 36.2, 3.8); }
  },
  // Aboard or still behind the door: nothing to see, to hit or to steer.
  inside(p = this.player) { return !!p.enter && p.enter.t < (p.enter.k === 'truck' ? STEP : OUT); },
  truckX() {
    const e = this.player.enter;
    if (!e || e.still || e.k !== 'truck' || e.t >= DRIVE) return TRUCK.x;
    const k = Math.max(0, e.t - ARRIVAL.approach) / (DRIVE - ARRIVAL.approach);
    return FROM + (TRUCK.x - FROM) * (1 - Math.pow(1 - k, 1.7));
  },
  // 0 closed, 1 open.
  truckDoor() { const e = this.player.enter; return e && e.k === 'truck' ? smooth((e.t-DOOR)/.34) : this.cabClose ? 1-smooth((this.t-this.cabClose)/ARRIVAL.shut) : 0; },
  stationDoor() { const e = this.player.enter; if (e && e.k === 'door') return smooth(e.t / 0.35); return this.shutAt ? 1 - smooth((this.t - this.shutAt) / 0.4) : 0; },
  // How far the rig has come out, 0 to 1.
  steppedOut(p = this.player) { const e = p.enter; return !e ? 1 : e.k === 'truck' ? smooth((e.t - STEP) / (READY - STEP)) : smooth((e.t - OUT) / (FREE - OUT)); },
  // Headlights: lit until the station has power of its own, then switched off for good. On arrival the filaments warm up and the
  // beam reaches out from the bumper to the broken line. k is their brightness, 0 to 1.
  headUp() { if (!this.truck || !this.truck.lit) return 0; const e = this.player.enter; return e && e.k === 'truck' ? smooth((e.t - ARRIVAL.light) / (ARRIVAL.lit - ARRIVAL.light)) : 1; },
  truckFan() {
    const k = this.headUp(), x = this.truckX() + TRUCK.lamp[0]; if (k <= 0 || x < 0.4) return null;
    return { x: Math.max(2.05, x), y: TRUCK.y - TRUCK.lamp[1], a: 0, half: 0.54, r: k < 1 ? 11 * (0.3 + 0.7 * k) : 11, k };
  },
  // The small lights of the arrival, 0 to 1: the lamp over the gate, the marker lamps of the running truck, the open cab. Only for the picture.
  arrivalGlow() {
    if (!this.truck) return null; const e = this.player.enter, ride = !!e && e.k === 'truck', cab = this.truckDoor();
    const gate = ride ? smooth((e.t - ARRIVAL.gateOn) / (ARRIVAL.gateLit - ARRIVAL.gateOn)) : 0.35 + 0.65 * cab;
    return { gate: this.truck.lit ? gate : 0, mark: ride ? 1 - smooth((e.t - ARRIVAL.off) / 0.14) : 0, cab };
  },
  // How far the panels have come up after the ride, 0 to 1. They wait until the rig stands on its own; `late` seconds hold one back behind the others.
  hudReveal(late = 0) { const e = this.player.enter; if (e && e.k === 'truck') return 0; return this.cabClose ? smooth((this.t - this.cabClose - late) / 0.5) : 1; },
  truckAt(x, y) { const [X, Y, w, h] = TRUCK.cells; return !!this.truck && x >= X && y >= Y && x < X + w && y < Y + h; },
  skipEntry() { const p = this.player, e = p.enter; if (!e || e.k !== 'truck') return false; if (e.t > DOOR) this.cabClose = this.t; [p.x, p.y] = TRUCK.out; p.ang = 0; p.enter = null; return true; }, // an open cab still closes behind the rig
  comeOut(p) { p.enter = { k: 'door', t: 0 }; [p.x, p.y] = HATCH; p.ang = Math.PI / 2; this.cueAt('stationDoor', ...HATCH); },
  updEntry(p, dt) {
    const e = p.enter, was = this.steppedOut(p); e.t += dt; p.vx = p.vy = 0; p.use = 0;
    if (e.k === 'truck') {
      while (e.n < CUES.length && e.t >= CUES[e.n][0]) { this.cueAt(CUES[e.n][1], this.truckX() + 3, TRUCK.y); e.n++; }
      const k = this.steppedOut(p), x = TRUCK.x + TRUCK.door;
      p.x = x + (TRUCK.out[0]-x)*k;
      p.y = TRUCK.y-.92 + (TRUCK.out[1]-TRUCK.y+.92)*k;
      p.vy = k > was && k < .98 ? 3 : 0;
      p.ang = Math.PI/2*(1-smooth((k-.86)/.14));
      if (!e.tread && e.t+1e-8 >= ARRIVAL.land) { e.tread=1; this.cueAt('stepHard', p.x,p.y); }
      if (e.t+1e-8 >= READY) { this.cabClose=this.t+.06; p.enter = null; p.vy = 0; }
    } else {
      const k = this.steppedOut(p); p.x = HATCH[0]; p.y = HATCH[1] - 0.1 + 1.5 * k; p.vy = k > was && k < 0.97 ? 3 : 0; p.ang = Math.PI / 2;
      if (e.t >= FREE) { p.enter = null; p.vy = 0; this.shutAt = this.t + 0.35; }
    }
  },
};
