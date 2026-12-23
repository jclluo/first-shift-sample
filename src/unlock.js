// What a guided run shows, and from which objective on. The simulation itself does not enforce this.
import { BUILD } from './data.js';

export const UNLOCK_AT = { belt: 0, miner: 1, smelter: 1, junction: 1, router: 1, generator: 2, unloader: 3, assembler: 3, sorter: 3, gun: 4, wall: 4 };
const ITEM_AT = { copper: 1, copper_ore: 1, coal: 2, ammo: 3, core: 3, filter: 5 };
const PANEL_AT = { map: 1, power: 2, wave: 4, tech: 5 };
const open = (s, at) => !s.guided || s.obj >= (at || 0);

export const showBuild = (s, k) => !BUILD[k].hidden && s.hasTech(BUILD[k].tech) && open(s, UNLOCK_AT[k]);
export const showItem = (s, k) => open(s, ITEM_AT[k]);
export const showPanel = (s, k) => open(s, PANEL_AT[k]);
// Buildings that became available between two objectives of a guided run.
export const newlyOpen = (from, to) => Object.keys(UNLOCK_AT).filter(k => UNLOCK_AT[k] > from && UNLOCK_AT[k] <= to);
