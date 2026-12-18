// Line-of-sight vision: walls block what living players see (glass walls and furniture don't).
import { MAP } from '/shared/map.js';

// A rectangle as its four edges [x1, y1, x2, y2].
const edges = (w) => [
  [w.x, w.y, w.x + w.w, w.y], [w.x + w.w, w.y, w.x + w.w, w.y + w.h],
  [w.x + w.w, w.y + w.h, w.x, w.y + w.h], [w.x, w.y + w.h, w.x, w.y],
];
const WALL_SEGS = MAP.walls.filter((w) => !w.glass).flatMap(edges);
let SEGS = WALL_SEGS;
// Doorways an imposter has locked block sight until they open.
export const setClosedDoors = (doors) => { SEGS = doors.length ? [...WALL_SEGS, ...doors.flatMap(edges)] : WALL_SEGS; };

const near = (ox, oy, r) => SEGS.filter(([x1, y1, x2, y2]) =>
  Math.max(x1, x2) >= ox - r && Math.min(x1, x2) <= ox + r && Math.max(y1, y2) >= oy - r && Math.min(y1, y2) <= oy + r);

// Distance along the unit ray (dx, dy) from (ox, oy) to the first wall edge, or max if none is closer.
function rayHit(ox, oy, dx, dy, max, segs) {
  let best = max;
  for (const [x1, y1, x2, y2] of segs) {
    const ex = x2 - x1;
    const ey = y2 - y1;
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((x1 - ox) * ey - (y1 - oy) * ex) / den;
    const u = ((x1 - ox) * dy - (y1 - oy) * dx) / den;
    if (t > 0 && t < best && u >= 0 && u <= 1) best = t;
  }
  return best;
}

// The floor area visible from (ox, oy) within radius r, as a flat [x0, y0, x1, y1, …] outline.
// Rays run a little past the wall they hit so the wall itself stays lit; walls further north
// (up the screen) get more, because their front face covers faceDepth of floor behind them anyway.
export function visibleOutline(ox, oy, r, faceDepth, rays = 540) {
  const segs = near(ox, oy, r);
  const out = new Float32Array(rays * 2);
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * Math.PI * 2;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    const hit = rayHit(ox, oy, dx, dy, r, segs);
    const d = hit < r ? Math.min(r, hit + 0.5 + (dy < 0 ? -dy * faceDepth : 0)) : r;
    out[i * 2] = ox + dx * d;
    out[i * 2 + 1] = oy + dy * d;
  }
  return out;
}

// True when (x, y) is within r of (ox, oy) with no wall in between.
export function canSee(ox, oy, x, y, r) {
  const d = Math.hypot(x - ox, y - oy);
  if (d > r) return false;
  if (d < 1e-6) return true;
  return rayHit(ox, oy, (x - ox) / d, (y - oy) / d, d, near(ox, oy, r)) >= d;
}
