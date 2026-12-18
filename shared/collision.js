// Circle-vs-rectangle collision. Rects are { x, y, w, h } with (x, y) the top-left corner.

export function circleRectOverlap(cx, cy, r, rect) {
  const nx = Math.max(rect.x, Math.min(cx, rect.x + rect.w));
  const ny = Math.max(rect.y, Math.min(cy, rect.y + rect.h));
  const dx = cx - nx;
  const dy = cy - ny;
  return dx * dx + dy * dy < r * r;
}

const EPS = 1e-6;

// How deep (as a share of the radius) a player may clip a corner and still be steered around it.
const CORNER = 0.6;

// Moves like sweep(), but a player walking straight into the end of an object they only clip
// is steered sideways around it instead of stopping dead on the corner.
export function moveWithWalls(x, y, dx, dy, r, walls) {
  const n = sweep(x, y, dx, dy, r, walls);
  if ((dx && dy) || (n.x !== x && dx) || (n.y !== y && dy)) return n; // diagonal, or moved freely
  const step = Math.abs(dx || dy);
  // Probe a fixed distance ahead, so the server's 50 ms steps and the browser's frame steps steer the same way.
  const hit = walls.find((w) => circleRectOverlap(x + Math.sign(dx) * 0.1, y + Math.sign(dy) * 0.1, r, w));
  if (!hit) return n;
  let side = 0; // the way around: -1 toward smaller y (or x), +1 toward larger
  if (dx) {
    if (y < hit.y + r * CORNER) side = -1;
    else if (y > hit.y + hit.h - r * CORNER) side = 1;
  } else if (x < hit.x + r * CORNER) side = -1;
  else if (x > hit.x + hit.w - r * CORNER) side = 1;
  if (!side) return n;
  return dx ? sweep(x, y, 0, side * step, r, walls) : sweep(x, y, side * step, 0, r, walls);
}

// Moves X then Y separately so a blocked axis doesn't stop the other one (players slide along walls).
// Swept per axis, so a long step can't tunnel through a thin wall; a blocked move stops flush at the face.
function sweep(x, y, dx, dy, r, walls) {
  let nx = x + dx;
  for (const w of walls) {
    if (y + r <= w.y || y - r >= w.y + w.h) continue; // not level with this wall
    if (dx > 0 && w.x >= x + r - EPS && w.x < nx + r) nx = w.x - r - EPS;
    if (dx < 0 && w.x + w.w <= x - r + EPS && w.x + w.w > nx - r) nx = w.x + w.w + r + EPS;
  }
  if (walls.some((w) => circleRectOverlap(nx, y, r, w))) nx = x;
  let ny = y + dy;
  for (const w of walls) {
    if (nx + r <= w.x || nx - r >= w.x + w.w) continue;
    if (dy > 0 && w.y >= y + r - EPS && w.y < ny + r) ny = w.y - r - EPS;
    if (dy < 0 && w.y + w.h <= y - r + EPS && w.y + w.h > ny - r) ny = w.y + w.h + r + EPS;
  }
  if (walls.some((w) => circleRectOverlap(nx, ny, r, w))) ny = y;
  return { x: nx, y: ny };
}
