import { DX, DY } from './data.js';
import { isTurret } from './sight.js';

export function hudRatio(percent, width, height) {
  const min = width < 1600 || height < 900 ? 90 : 80;
  return Math.max(min, Math.min(110, percent)) / 100;
}

// A single perpendicular feed draws a quarter circle. Merges use the actual incoming lane.
export function cargoOffset(mask, entry, exit, p) {
  if (mask && !(mask & (mask - 1))) {
    const k = Math.log2(mask);
    if ((k ^ exit) & 1) {
      const a = p * Math.PI / 2, x = (1 - Math.cos(a)) / 2, y = (Math.sin(a) - 1) / 2;
      return [DX[exit]*x + DX[k]*y, DY[exit]*x + DY[k]*y];
    }
  }
  const d = p < .5 ? entry : exit;
  return [DX[d]*(p-.5), DY[d]*(p-.5)];
}

export function dragPath(s, drag, end) {
  return s.routeVia([[drag.x, drag.y], ...drag.anchors, end]);
}

// Resolve IDs on every frame. A demolished obstruction may still be in tg.
export function targetLinks(s, line) {
  const live = new Map();
  for (const e of s.enemies) {
    if (e.hp <= 0 || !s.sighted(e)) continue;
    live.set(e.id, e);
    if (e.mode === 'sleep') continue;
    const from = [e.x,e.y], current = s.buildings.get(e.tg), goal = s.buildings.get(e.pick);
    if (goal && goal !== current) line(from, s.mid(goal), 'goal');
    if (current) line(from, s.mid(current), s.wrecking(e) ? 'damage' : 'building');
    else if (!goal && e.locked && e.mode === 'hunt' && e.phase !== 'search'
        && Number.isFinite(e.lastX) && Number.isFinite(e.lastY)) {
      line(from, [e.lastX,e.lastY], 'hunt');
    }
  }
  for (const b of s.buildings.values()) {
    if (!b.tg || !isTurret(b.type)) continue;
    const e = live.get(b.tg);
    if (e) line(s.mid(b), [e.x,e.y], 'turret');
  }
}
