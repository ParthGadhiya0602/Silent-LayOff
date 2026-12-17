// The team's real office floor, from the user's sketch and room-by-room descriptions.
// World units; (0, 0) is the top-left corner. See docs/superpowers/specs/2026-12-17-night-shift-design.md.

const T = 0.4; // wall thickness
const walls = [];
const doors = [];

function hWall(x1, x2, y, gaps = [], extra = {}) {
  let from = x1;
  for (const [a, b] of gaps) {
    if (a > from) walls.push({ x: from, y: y - T / 2, w: a - from, h: T, ...extra });
    doors.push({ x: a, y: y - T / 2, w: b - a, h: T });
    from = b;
  }
  if (x2 > from) walls.push({ x: from, y: y - T / 2, w: x2 - from, h: T, ...extra });
}

function vWall(x, y1, y2, gaps = [], extra = {}) {
  let from = y1;
  for (const [a, b] of gaps) {
    if (a > from) walls.push({ x: x - T / 2, y: from, w: T, h: a - from, ...extra });
    doors.push({ x: x - T / 2, y: a, w: T, h: b - a });
    from = b;
  }
  if (y2 > from) walls.push({ x: x - T / 2, y: from, w: T, h: y2 - from, ...extra });
}

// Outer walls. The entrance (left wall) stays closed in game; a glass door is drawn on it.
hWall(0, 182.5, 0);
hWall(0, 182.5, 68);
vWall(0, 0, 68);
vWall(182.5, 0, 30, [], { glass: true }); // Arena's glass wall facing the main road
vWall(182.5, 30, 68);
// 3 HR office
vWall(26, 0, 21);
vWall(39, 0, 21);
hWall(26, 39, 21, [[29, 35]]);
// Divider between the reception side and walking/workstations; HR-side opening is y 21-24
vWall(39, 24, 68, [[37, 43], [57, 63]]);
// 9 server room
hWall(0, 39, 54);
// 10 Suites, 11 Khusro, 12 War (5 Snacks + 6 Chill are one open area: no walls)
vWall(54, 0, 20);
vWall(74, 0, 20);
vWall(94, 0, 20);
hWall(54, 74, 20, [[61, 67]]);
hWall(74, 94, 20, [[81, 87]]);
hWall(94, 134, 20, [[111, 117]]);
// 13 Arena: door on the left wall, bottom wall solid
vWall(134, 0, 30, [[22, 28]]);
hWall(134, 182.5, 30);
// 14 Meeting room, 15 Kitchen
vWall(132, 34, 68);
vWall(157, 34, 68);
hWall(132, 157, 34, [[141.5, 147.5]]);
vWall(160, 34, 68);
hWall(160, 182.5, 34, [[168, 174]]);

const furniture = [];
const decor = [];
const f = (kind, x, y, w, h) => furniture.push({ id: `${kind}-${furniture.length}`, kind, x, y, w, h });
const d = (kind, x, y, w = 0.6, h = 0.6) => decor.push({ kind, x, y, w, h });
const chair = (cx, cy) => f('chair', cx - 0.5, cy - 0.5, 1, 1);
function chairsAround(x1, y1, x2, y2, perSide) {
  for (let i = 0; i < perSide; i++) {
    const cx = x1 + ((i + 0.5) * (x2 - x1)) / perSide;
    chair(cx, y1 - 1.2);
    chair(cx, y2 + 1.2);
  }
  chair(x1 - 1.4, (y1 + y2) / 2);
  chair(x2 + 1.4, (y1 + y2) / 2);
}

// 1 Entrance + 2 Reception
d('glass-door', -0.3, 24, 0.6, 6);
f('reception-desk', 6, 8, 16, 3);
d('monitor', 13.7, 8.6);
chair(10, 14.5);
chair(18, 14.5);
d('plant', 1.5, 1.5, 1, 1);
d('plant', 23.5, 1.5, 1, 1);
// 3 HR: cupboard on the top wall, a table with a chair on each side of the door
f('cupboard', 27.5, 1.5, 10, 1);
f('table', 27.5, 13, 2.5, 4);
chair(28.75, 11);
f('table', 35, 13, 2.5, 4);
chair(36.25, 11);
// 4 Waiting: L of two sofas, slideshow screen above the bottom sofa, small table, card reader
f('sofa', 1.5, 34, 1.5, 14);
f('sofa', 6, 51.5, 20, 1);
d('wall-screen', 9, 53.4, 13, 0.3);
f('small-table', 11, 40, 5, 3);
d('card-reader', 38.4, 35.5, 0.4, 1);
// 5 Snacks: counter with drawers, coffee and tea machine, water purifier
f('counter', 40.5, 1.5, 12, 1);
d('coffee-machine', 44.5, 1.5, 1, 0.8);
d('coffee-machine', 46.5, 1.5, 1, 0.8);
f('water-purifier', 52.6, 6, 1.2, 1.2);
// 6 Chill: two separate sofas in an L, table with cards and puzzles
f('sofa', 40, 9, 1.5, 7);
f('sofa', 43.5, 19, 6.5, 1);
f('small-table', 45, 12, 4, 2);
d('card-deck', 46.8, 12.5);
d('puzzle-box', 45.5, 12.6);
// 8 Workstations: 8 tables, 6 chairs each, a monitor per seat, a plant per table
for (const ty of [41, 55]) {
  for (const tx of [46, 68, 90, 112]) {
    f('desk', tx, ty, 8, 3);
    for (let i = 0; i < 3; i++) {
      const cx = tx + 1.5 + i * 2.5;
      chair(cx, ty - 1.5);
      chair(cx, ty + 4.5);
      d('monitor', cx - 0.3, ty + 0.1);
      d('monitor', cx - 0.3, ty + 2.3);
    }
    d('plant', tx + 7.2, ty + 1.2);
  }
}
// Beside meeting room 14's outer wall: beanbags (upper), first-aid box, fridge (lower)
f('beanbag', 128.5, 36.5, 1.5, 1.5);
f('beanbag', 128.5, 40.5, 1.5, 1.5);
f('beanbag', 128.5, 46.5, 1.5, 1.5);
d('first-aid', 131.4, 43.5, 0.4, 1);
f('fridge', 129.5, 57, 1.5, 7);
// 9 Server room: rack rows, UPS, AC unit
for (const ry of [57.5, 62.5]) {
  f('server-rack', 4, ry, 11, 1);
  f('server-rack', 19, ry, 11, 1);
}
f('ups', 33, 64, 3, 2);
f('ac-unit', 2, 66.6, 4, 1);
// 10 Suites: table two rows deep, 3-seat sofa on the right, TV on the left wall
f('table', 57, 8, 8, 2);
for (const cx of [58.5, 61, 63.5]) {
  chair(cx, 6.5);
  chair(cx, 11.8);
}
f('sofa', 69.5, 5, 2, 8);
d('tv', 54.2, 6, 0.3, 8);
// 11 Khusro: centre table, 8 chairs, TV on the right wall
f('table', 79, 7, 10, 5);
chairsAround(79, 7, 89, 12, 3);
d('tv', 93.5, 6, 0.3, 8);
// 12 War: long centre table, chairs all around, TV on the top wall
f('table', 104, 7, 20, 5);
chairsAround(104, 7, 124, 12, 6);
d('tv', 108, 0.2, 12, 0.3);
// 13 Arena: meeting table along the glass wall, foosball on the left, TV on the top wall
const table = { x: 168, y: 5, w: 4, h: 19 };
f('table', table.x, table.y, table.w, table.h);
for (const cy of [7, 11, 15, 19, 23]) {
  chair(166.2, cy);
  chair(173.8, cy);
}
f('foosball', 137, 12, 5, 5);
d('tv', 150, 0.2, 10, 0.3);
// 14 Meeting room: centre table, chairs around, TV on the bottom wall
f('table', 139, 47, 11, 9);
chairsAround(139, 47, 150, 56, 3);
d('tv', 140, 67.5, 9, 0.3);
// 15 Kitchen: counter with sink along the right wall, oven, shelves with plates on the bottom wall
f('counter', 180, 38, 1.5, 24);
d('sink', 180.2, 41.5, 1.1, 1.5);
f('oven', 180, 62.5, 1.5, 2);
f('shelf', 163, 66.2, 14, 1.2);
d('plates', 165, 66.3, 10, 0.8);

export const MAP = {
  width: 182.5,
  height: 68,
  rooms: [
    { id: 'entrance', name: 'Entrance', x: 0, y: 23, w: 3, h: 8 },
    { id: 'reception', name: 'Reception', x: 0, y: 0, w: 26, h: 24 },
    { id: 'hr', name: 'HR Office', x: 26, y: 0, w: 13, h: 21 },
    { id: 'waiting', name: 'Waiting Area', x: 0, y: 24, w: 39, h: 30 },
    { id: 'snacks', name: 'Snacks', x: 39, y: 0, w: 15, h: 10 },
    { id: 'chill', name: 'Chill Area', x: 39, y: 10, w: 15, h: 11 },
    { id: 'walking', name: 'Walking Area', x: 39, y: 20, w: 143.5, h: 14 },
    { id: 'workstations', name: 'Production', x: 39, y: 34, w: 93, h: 34 },
    { id: 'server', name: 'Server Room', x: 0, y: 54, w: 39, h: 14 },
    { id: 'suites', name: 'Suites', x: 54, y: 0, w: 20, h: 20 },
    { id: 'khusro', name: 'Khusro', x: 74, y: 0, w: 20, h: 20 },
    { id: 'war', name: 'War Room', x: 94, y: 0, w: 40, h: 20 },
    { id: 'arena', name: 'Arena', x: 134, y: 0, w: 48.5, h: 30 },
    { id: 'meeting14', name: 'Meeting Room', x: 132, y: 34, w: 25, h: 34 },
    { id: 'kitchen', name: 'Kitchen', x: 160, y: 34, w: 22.5, h: 34 },
  ],
  walls,
  doors,
  furniture,
  decor,
  spawns: [60, 65, 70, 75, 80, 85, 90, 95, 100, 105].map((x) => ({ x, y: 27 })),
  table,
  seats: [7, 11, 15, 19, 23].flatMap((y) => [{ x: 164.8, y }, { x: 175.2, y }]),
};

// Everything that blocks movement.
export const SOLIDS = [...walls, ...furniture];
