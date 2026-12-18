import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAP, SOLIDS } from '../shared/map.js';
import { circleRectOverlap } from '../shared/collision.js';
import { PLAYER_RADIUS, MAX_PLAYERS } from '../shared/constants.js';

const ROOM_IDS = ['operations', 'reception', 'debug', 'server', 'production', 'suits', 'khusro', 'war',
  'corridor', 'corridor-s', 'arena', 'gulzar', 'pantry', 'pantry-nook'];

const inside = (p, r) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
const blocked = (x, y) => SOLIDS.some((s) => circleRectOverlap(x, y, PLAYER_RADIUS, s));
const room = (id) => MAP.rooms.find((r) => r.id === id);

test('size 121 × 41.75 (floor plan at 20 px a unit) and all room ids present', () => {
  assert.equal(MAP.width, 121);
  assert.equal(MAP.height, 41.75);
  assert.deepEqual(MAP.rooms.map((r) => r.id).sort(), [...ROOM_IDS].sort());
});

test('a spawn and a seat for every player, inside the map', () => {
  assert.equal(MAP.spawns.length, MAX_PLAYERS);
  assert.equal(MAP.seats.length, MAX_PLAYERS);
  const bounds = { x: 0, y: 0, w: MAP.width, h: MAP.height };
  for (const p of [...MAP.spawns, ...MAP.seats]) assert.ok(inside(p, bounds), JSON.stringify(p));
});

test('no spawn or seat overlaps a solid', () => {
  for (const p of [...MAP.spawns, ...MAP.seats]) assert.equal(blocked(p.x, p.y), false, JSON.stringify(p));
});

test('stand-up desk, spawns and seats on the production floor; Break Room spawns are clear', () => {
  const prod = room('production');
  assert.ok(inside(MAP.table, prod) && inside({ x: MAP.table.x + MAP.table.w, y: MAP.table.y + MAP.table.h }, prod));
  for (const p of [...MAP.spawns, ...MAP.seats]) assert.ok(inside(p, prod), JSON.stringify(p));
  assert.equal(MAP.lobby.spawns.length, MAX_PLAYERS);
  for (const p of MAP.lobby.spawns) assert.ok(inside(p, MAP.lobby) && !blocked(p.x, p.y), JSON.stringify(p));
});

test('every door from the spec table is a gap at least 3 units wide', () => {
  assert.equal(MAP.doors.length, 10); // Operations, entry, server, debug, Suits, Khusro, War, Arena, Gulzar, Pantry
  for (const d of MAP.doors) {
    assert.ok(Math.max(d.w, d.h) >= 3, JSON.stringify(d));
    // sample along the gap's long axis: the centre line must be free of walls
    const n = 20;
    for (let i = 1; i < n; i++) {
      const x = d.w >= d.h ? d.x + (d.w * i) / n : d.x + d.w / 2;
      const y = d.w >= d.h ? d.y + d.h / 2 : d.y + (d.h * i) / n;
      assert.equal(MAP.walls.some((w) => circleRectOverlap(x, y, 0.01, w)), false, `door ${JSON.stringify(d)} blocked at ${x},${y}`);
    }
  }
});

test('every room reachable from spawns[0]', () => {
  const step = 0.5;
  const cols = Math.floor(MAP.width / step);
  const rows = Math.floor(MAP.height / step);
  const seen = new Uint8Array(cols * rows);
  const start = [Math.round(MAP.spawns[0].x / step), Math.round(MAP.spawns[0].y / step)];
  const queue = [start];
  seen[start[1] * cols + start[0]] = 1;
  while (queue.length) {
    const [c, r] = queue.pop();
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nc = c + dc, nr = r + dr;
      if (nc < 0 || nr < 0 || nc >= cols || nr >= rows || seen[nr * cols + nc]) continue;
      if (blocked(nc * step, nr * step)) continue;
      seen[nr * cols + nc] = 1;
      queue.push([nc, nr]);
    }
  }
  for (const rm of MAP.rooms) {
    let hit = false;
    for (let r = Math.ceil(rm.y / step); r * step <= rm.y + rm.h && !hit; r++)
      for (let c = Math.ceil(rm.x / step); c * step <= rm.x + rm.w && !hit; c++)
        if (c < cols && r < rows && seen[r * cols + c]) hit = true;
    assert.ok(hit, `room ${rm.id} not reachable`);
  }
});
