// The team's real office floor, traced from the user's floor-plan images (toilets left out on purpose).
// See docs/superpowers/specs/2026-12-17-night-shift-design.md.
// Positions below are written in plan pixels (the two images side by side, top-left at 0, 0);
// S turns them into world units, 20 plan pixels to a unit. Wall thickness is not scaled.
const S = 0.05;
const k = (v) => Math.round(v * S * 1000) / 1000;
const T = 0.4; // wall thickness
const walls = [];
const doors = [];

function hWall(x1, x2, y, gaps = [], extra = {}) {
  [x1, x2, y] = [k(x1), k(x2), k(y)];
  gaps = gaps.map(([a, b]) => [k(a), k(b)]);
  let from = x1;
  for (const [a, b] of gaps) {
    if (a > from) walls.push({ x: from, y: y - T / 2, w: a - from, h: T, ...extra });
    doors.push({ x: a, y: y - T / 2, w: b - a, h: T });
    from = b;
  }
  if (x2 > from) walls.push({ x: from, y: y - T / 2, w: x2 - from, h: T, ...extra });
}

function vWall(x, y1, y2, gaps = [], extra = {}) {
  [x, y1, y2] = [k(x), k(y1), k(y2)];
  gaps = gaps.map(([a, b]) => [k(a), k(b)]);
  let from = y1;
  for (const [a, b] of gaps) {
    if (a > from) walls.push({ x: x - T / 2, y: from, w: T, h: a - from, ...extra });
    doors.push({ x: x - T / 2, y: a, w: T, h: b - a });
    from = b;
  }
  if (y2 > from) walls.push({ x: x - T / 2, y: from, w: T, h: y2 - from, ...extra });
}

// Outer walls. The entrance (left wall) stays closed in game; a glass door is drawn on it.
hWall(0, 2420, 0);
hWall(0, 2070, 835);
vWall(0, 0, 835);
vWall(2420, 0, 625, [], { glass: true }); // Arena's glass wall facing the main road
// Operations: door in its bottom wall to the reception side
hWall(0, 495, 255, [[265, 345]]);
// Reception side | production floor: entry door at the top, server-room door at the bottom
vWall(495, 0, 835, [[285, 365], [745, 825]]);
// Debug space (door in its top wall: the plan shows none, so this is a design call) and server room
vWall(315, 415, 835);
hWall(315, 495, 415, [[370, 440]]);
hWall(315, 495, 600);
// Suits, Khusro and War room along the top, each with a door in its bottom wall
vWall(1157, 0, 292);
vWall(1500, 0, 292);
vWall(1725, 0, 292);
hWall(1157, 2090, 292, [[1270, 1345], [1545, 1620], [1745, 1825]]);
// Arena: door in its left wall from the corridor; below it the corridor is closed off where the toilets were
vWall(2090, 0, 717, [[315, 395]]);
hWall(2090, 2420, 625);
// Gulzar (door in its top wall) and the pantry (door from the corridor, plus a nook with the counter)
vWall(1725, 415, 835);
hWall(1725, 1980, 415, [[1760, 1820]]);
hWall(1725, 1980, 640);
vWall(1980, 415, 717, [[648, 710]]);
hWall(1980, 2090, 717);
vWall(2070, 717, 835);

const furniture = [];
const decor = [];
const f = (kind, x, y, w, h) => furniture.push({ id: `${kind}-${furniture.length}`, kind, x: k(x), y: k(y), w: k(w), h: k(h) });
const d = (kind, x, y, w = 12, h = 12) => decor.push({ kind, x: k(x), y: k(y), w: k(w), h: k(h) });
const pt = (o) => ({ ...o, x: k(o.x), y: k(o.y), ...(o.w === undefined ? {} : { w: k(o.w), h: k(o.h) }) });
const chair = (cx, cy) => f('chair', cx - 8, cy - 8, 16, 16);
// A long desk with a monitor in front of each seat and a plant on one end.
function desk(x, y, w, h, seats) {
  f('desk', x, y, w, h);
  for (const [cx, cy] of seats) {
    chair(cx, cy);
    const mx = Math.min(Math.max(cx, x + 8), x + w - 20);
    const my = Math.min(Math.max(cy, y + 4), y + h - 16);
    d('monitor', mx - 6, my, 12, 12);
  }
}
// Production desks: 2 seats on each long side, 1 on each end.
const pDesk = (x, y) => desk(x, y, 135, 64, [[x + 42, y - 15], [x + 97, y - 15], [x + 42, y + 80], [x + 97, y + 80], [x - 12, y + 33], [x + 150, y + 33]]);
// Double desks along a wall (operations and the lounge).
const wallDesk = (x, y, w, chairY) => { f('desk', x, y, w, 37); chair(x + w / 4, chairY); chair(x + (3 * w) / 4, chairY); };

// Reception: front desk with its chair behind, sofas around an oval table, plants, slideshow screen
d('glass-door', -6, 385, 12, 115);
f('reception-desk', 25, 310, 155, 45);
chair(81, 296);
d('monitor', 95, 318);
f('sofa', 15, 615, 42, 110);
f('sofa', 260, 617, 40, 113);
f('sofa', 85, 767, 135, 50);
f('small-table', 120, 650, 80, 50);
d('wall-screen', 90, 825, 120, 6);
d('plant', 270, 270, 20, 20);
d('plant', 15, 795, 20, 20);
d('card-reader', 488, 370, 8, 20);
// Operations: four double desks on the top wall, three on the bottom wall
for (const x of [8, 128, 249, 370]) wallDesk(x, 13, 112, 68);
for (const x of [8, 120, 380]) wallDesk(x, 210, 102, 195);
// Debug space: a table and a chair
f('table', 360, 505, 87, 35);
chair(405, 553);
d('monitor', 398, 510);
// Server room: two rack rows, UPS and AC unit
for (const y of [660, 720]) f('server-rack', 330, y, 110, 12); // short of the right wall, so the aisle between them is easy to walk into
f('ups', 325, 795, 30, 30);
f('ac-unit', 400, 603, 80, 16);
// Production lounge (top-left of the floor): two double desks, sofas and a table with cards and a puzzle
for (const x of [530, 645]) wallDesk(x, 13, 102, 68);
f('sofa', 513, 88, 39, 105);
f('sofa', 580, 207, 105, 38);
f('small-table', 602, 125, 63, 45);
d('card-deck', 615, 135);
d('puzzle-box', 640, 140);
// Desks 9 and 10: upright desks, 6 seats each
desk(840, 70, 65, 135, [[871, 55], [873, 220], [826, 112], [826, 167], [922, 112], [922, 167]]);
desk(1015, 70, 65, 133, [[1047, 55], [1049, 219], [1000, 110], [1000, 165], [1096, 110], [1096, 165]]);
// Desks 8, 7, 6, 5 (top row) and 1, 2, 3, 4 (bottom row)
for (const x of [585, 830, 1075, 1320]) {
  pDesk(x, 470);
  pDesk(x, 650);
}
for (const x of [585, 830, 1075, 1320]) d('plant', x + 120, 480);
f('cupboard', 1582, 730, 113, 87);
// Suits: table with 4 chairs, cabinet, sofa on the right wall, TV on the left wall
f('table', 1168, 93, 197, 60);
for (const [cx, cy] of [[1242, 80], [1307, 80], [1217, 167], [1287, 167]]) chair(cx, cy);
f('cupboard', 1168, 30, 37, 63);
f('sofa', 1433, 65, 49, 130);
d('tv', 1161, 180, 6, 80);
// Khusro: long table, chairs on both sides, cabinet, TV on the right wall
f('table', 1590, 5, 60, 223);
for (const cy of [50, 117, 185]) chair(1575, cy);
for (const cy of [95, 163]) chair(1665, cy);
f('cupboard', 1650, 5, 60, 42);
d('tv', 1715, 200, 6, 80);
// War room: long table with 8 chairs and one at the end, TV on the top wall
f('table', 1813, 100, 269, 57);
for (const cx of [1860, 1923, 1987, 2045]) {
  chair(cx, 85);
  chair(cx, 170);
}
chair(1795, 128);
d('tv', 1840, 4, 120, 6);
// Arena: two tables with 6 chairs each, foosball, L-sofa with a small table, TV on the top wall
const seatsAround = (x) => [[x + 32, 90], [x + 32, 250], [x - 12, 145], [x - 12, 200], [x + 77, 145], [x + 77, 200]];
const arenaTable = (x) => {
  f('table', x, 100, 65, 135);
  for (const [cx, cy] of seatsAround(x)) chair(cx, cy);
};
arenaTable(2155);
arenaTable(2305);
f('foosball', 2300, 290, 90, 70);
f('sofa', 2110, 460, 55, 120);
f('sofa', 2165, 530, 130, 50);
f('small-table', 2200, 455, 65, 43);
d('tv', 2200, 4, 140, 6);
// Gulzar: table with chairs on both sides, a side cabinet, TV on the left wall
f('table', 1813, 477, 47, 148);
for (const cy of [500, 545, 595]) chair(1795, cy);
for (const cy of [500, 545]) chair(1875, cy);
f('cupboard', 1862, 591, 46, 34);
d('tv', 1729, 480, 6, 80);
// Pantry: fridge, counter with sink and plates on the bottom wall, coffee counter in the nook, water purifier, oven
f('fridge', 1729, 660, 30, 60);
f('counter', 1760, 812, 160, 19);
d('sink', 1810, 814, 30, 15);
d('plates', 1860, 815, 40, 12);
f('counter', 2037, 733, 25, 82);
d('coffee-machine', 2040, 745, 20, 16);
d('coffee-machine', 2040, 775, 20, 16);
f('water-purifier', 1940, 790, 24, 24);
f('oven', 1729, 760, 30, 40);
d('first-aid', 1972, 600, 8, 20);

// Task stations: where a crew member stands to play a mini-game (game: cables | code | hold).
const stations = [
  { id: 'plant', room: 'reception', label: 'Water the plant', game: 'hold', x: 294, y: 296 },
  { id: 'files', room: 'operations', label: 'File the records', game: 'code', x: 430, y: 192 },
  { id: 'coffee', room: 'pantry', label: 'Brew coffee', game: 'hold', x: 2020, y: 770 },
  { id: 'puzzle', room: 'production', label: 'Finish the puzzle', game: 'cables', x: 634, y: 188 },
  { id: 'slides', room: 'reception', label: 'Fix the slideshow', game: 'cables', x: 152, y: 752 },
  { id: 'network', room: 'server', label: 'Patch the network', game: 'cables', x: 400, y: 696 },
  { id: 'update', room: 'production', label: 'Update a PC', game: 'code', x: 652, y: 558 },
  { id: 'reboot', room: 'production', label: 'Reboot a PC', game: 'hold', x: 1388, y: 744 },
  { id: 'suits-tv', room: 'suits', label: 'Connect the TV', game: 'cables', x: 1180, y: 220 },
  { id: 'khusro-tv', room: 'khusro', label: 'Connect the TV', game: 'cables', x: 1698, y: 240 },
  { id: 'projector', room: 'war', label: 'Set up the screen', game: 'code', x: 1900, y: 28 },
  { id: 'foosball', room: 'arena', label: 'Fix the foosball', game: 'hold', x: 2345, y: 380 },
  { id: 'meeting-tv', room: 'gulzar', label: 'Book the room', game: 'code', x: 1750, y: 520 },
  { id: 'debug', room: 'debug', label: 'Fix the bug', game: 'code', x: 450, y: 565 },
  { id: 'dishes', room: 'pantry', label: 'Wash the dishes', game: 'hold', x: 1826, y: 790 },
].map(pt);
// Task kinds. Common tasks go to every player that round, so an imposter faking one nobody else has stands out.
// Long tasks are two stations in different rooms, done in order. Visual tasks light a beam others can see.
const taskKinds = {
  common: ['files', 'plant'],
  short: ['coffee', 'puzzle', 'reboot', 'suits-tv', 'foosball', 'debug', 'dishes'],
  long: [
    { id: 'patch', label: 'Patch the PCs', steps: ['network', 'update'] },
    { id: 'present', label: 'Present the slides', steps: ['slides', 'projector'] },
    { id: 'prep', label: 'Prep the meeting', steps: ['meeting-tv', 'khusro-tv'] },
  ],
  visual: ['reboot', 'foosball', 'coffee'],
};
// Floor hatches; an imposter moves between hatches of the same network.
const hatches = [
  { id: 'h-operations', network: 'west', x: 240, y: 130 },
  { id: 'h-reception', network: 'west', x: 200, y: 560 },
  { id: 'h-server', network: 'west', x: 440, y: 760 },
  { id: 'h-lounge', network: 'middle', x: 740, y: 150 },
  { id: 'h-production', network: 'middle', x: 1020, y: 590 },
  { id: 'h-suits', network: 'middle', x: 1320, y: 230 },
  { id: 'h-war', network: 'east', x: 1900, y: 230 },
  { id: 'h-gulzar', network: 'east', x: 1940, y: 470 },
  { id: 'h-arena', network: 'east', x: 2200, y: 360 },
].map(pt);
// Sabotage fix points: the pantry breaker (blackout) and two server-room panels (overheat).
// x, y is where a player stands; mount is the panel box on the wall (its size isn't scaled).
const panel = (x, y, m) => ({ x: k(x), y: k(y), mount: { x: m.x, y: m.y, w: m.w, h: m.h } });
const panels = {
  breaker: panel(1745, 740, { x: 86.45, y: 36.4, w: 0.3, h: 1.2 }),
  heatA: panel(335, 765, { x: 15.95, y: 37.6, w: 0.3, h: 1.2 }),
  heatB: panel(342, 620, { x: 16.5, y: 30.2, w: 1.2, h: 0.3 }),
};
// The CCTV desk (front of the reception desk). Six cameras each watch one sixth of the office,
// so together the feeds cover the whole floor; `mount` is where the camera hangs on a wall.
const cctvDesk = pt({ x: 102, y: 375 });
// Info screens a player stands at and opens: Admin (people per room), Vitals (who is alive), Door log (sensor hits).
f('admin-table', 130, 115, 60, 30);
d('admin-screen', 136, 119, 48, 22);
d('vitals-screen', 316, 450, 6, 40);
const devices = {
  admin: pt({ x: 160, y: 162 }),
  vitals: pt({ x: 345, y: 470 }),
  doorlog: pt({ x: 465, y: 390 }), // the card reader by the Production door
};
// Door sensors: a zone across a doorway; walking into it adds a line to the door log.
const sensorsPx = [
  { id: 'operations', label: 'Operations door', x: 265, y: 235, w: 80, h: 40 },
  { id: 'production', label: 'Production door', x: 475, y: 285, w: 40, h: 80 },
  { id: 'arena', label: 'Arena door', x: 2070, y: 315, w: 40, h: 80 },
  { id: 'pantry', label: 'Pantry door', x: 1960, y: 648, w: 40, h: 62 },
];
// A small red eye on the wall at one end of each doorway.
for (const s of sensorsPx) s.w > s.h ? d('door-sensor', s.x - 6, s.y + s.h / 2 - 3, 6, 6) : d('door-sensor', s.x + s.w / 2 - 3, s.y - 6, 6, 6);
const sensors = sensorsPx.map(pt);
const cameras = [
  { id: 'cam-1', label: 'Operations · Reception', mount: { x: 24.45, y: 4 } },
  { id: 'cam-2', label: 'Lounge · Desks 9–10 · Suits', mount: { x: 57.6, y: 4 } },
  { id: 'cam-3', label: 'Khusro · War Room · Arena', mount: { x: 100, y: 0.6 } },
  { id: 'cam-4', label: 'Reception · Debug · Server', mount: { x: 15.5, y: 33 } },
  { id: 'cam-5', label: 'Production Floor', mount: { x: 60, y: 41.15 } },
  { id: 'cam-6', label: 'Gulzar · Pantry · Arena', mount: { x: 104.25, y: 24 } },
].map((c, i) => ({ ...c, x: ((i % 3) + 0.5) * k(2420 / 3), y: (i < 3 ? 0.5 : 1.5) * k(835 / 2) }));

// Stand-up desk: the emergency button in the middle of the office, so nobody is much further from it than anyone else.
// Rounds start, and every stand-up ends, with all players in a ring around it.
const table = { x: 1185, y: 350, w: 50, h: 50 };
f('standup-desk', table.x, table.y, table.w, table.h);
d('standup-button', table.x + 14, table.y + 14, 22, 22);
const ring = Array.from({ length: 15 }, (_, i) => {
  const a = (i / 15) * Math.PI * 2 - Math.PI / 2;
  return pt({ x: table.x + table.w / 2 + Math.cos(a) * 130, y: table.y + table.h / 2 + Math.sin(a) * 62 });
});

// Break Room: the common area south of the office where everyone waits between rounds. It has no door into the office:
// the round start moves everyone to the ring above, and the end of a round brings everyone back here.
const lobbyPx = { x: 1000, y: 920, w: 420, h: 240 };
hWall(lobbyPx.x, lobbyPx.x + lobbyPx.w, lobbyPx.y);
hWall(lobbyPx.x, lobbyPx.x + lobbyPx.w, lobbyPx.y + lobbyPx.h);
vWall(lobbyPx.x, lobbyPx.y, lobbyPx.y + lobbyPx.h);
vWall(lobbyPx.x + lobbyPx.w, lobbyPx.y, lobbyPx.y + lobbyPx.h);
f('sofa', 1020, 940, 130, 42);
f('sofa', 1270, 940, 130, 42);
f('small-table', 1180, 1040, 60, 40);
f('counter', 1020, 1110, 120, 36);
d('coffee-machine', 1040, 1115, 20, 16);
f('water-purifier', 1380, 1120, 24, 24);
d('plant', 1160, 935, 20, 20);
d('plant', 1250, 935, 20, 20);
const lobbySpawns = Array.from({ length: 15 }, (_, i) => pt({ x: 1080 + (i % 5) * 65, y: 1010 + Math.floor(i / 5) * 40 }))
  .map((p, i) => (i === 7 ? pt({ x: 1150, y: 1110 }) : p)); // the middle slot sits on the small table, so move it aside

export const MAP = {
  width: k(2420),
  height: k(835),
  // Later rooms draw their floor on top of earlier ones. Rooms with no name are floor patches without a label.
  rooms: [
    { id: 'operations', name: 'Operations', x: 0, y: 0, w: 495, h: 255 },
    { id: 'reception', name: 'Reception', x: 0, y: 255, w: 495, h: 580 },
    { id: 'debug', name: 'Debug Space', x: 315, y: 415, w: 180, h: 185 },
    { id: 'server', name: 'Server Room', x: 315, y: 600, w: 180, h: 235 },
    { id: 'production', name: 'Production Floor', x: 495, y: 0, w: 1230, h: 835 },
    { id: 'suits', name: 'Suits', x: 1157, y: 0, w: 343, h: 292 },
    { id: 'khusro', name: 'Khusro', x: 1500, y: 0, w: 225, h: 292 },
    { id: 'war', name: 'War Room', x: 1725, y: 0, w: 365, h: 292 },
    { id: 'corridor', name: 'Corridor', x: 1725, y: 292, w: 365, h: 123 },
    { id: 'corridor-s', name: '', x: 1980, y: 415, w: 110, h: 302 },
    { id: 'arena', name: 'Arena', x: 2090, y: 0, w: 330, h: 625 },
    { id: 'gulzar', name: 'Gulzar', x: 1725, y: 415, w: 255, h: 225 },
    { id: 'pantry', name: 'Pantry', x: 1725, y: 640, w: 255, h: 195 },
    { id: 'pantry-nook', name: '', x: 1980, y: 717, w: 90, h: 118 },
  ].map(pt),
  walls,
  doors,
  furniture,
  decor,
  spawns: ring,
  table: pt(table),
  lobby: { ...pt(lobbyPx), name: 'Break Room', spawns: lobbySpawns },
  stations,
  taskKinds,
  hatches,
  panels,
  cctvDesk,
  devices,
  sensors,
  cameras,
  seats: ring,
};
// Rooms an imposter can lock: every doorway touching the room shuts.
MAP.lockable = ['operations', 'server', 'debug', 'suits', 'khusro', 'war', 'arena', 'gulzar', 'pantry'].map((id) => {
  const r = MAP.rooms.find((q) => q.id === id);
  return { id, name: r.name, doors: doors.filter((d) => d.x < r.x + r.w && d.x + d.w > r.x && d.y < r.y + r.h && d.y + d.h > r.y) };
});

// Everything that blocks movement, chairs included: players walk around furniture, never over it.
export const SOLIDS = [...walls, ...furniture];
