import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moveWithWalls, circleRectOverlap } from '../shared/collision.js';

test('blocked moving into a wall, slides along it', () => {
  const walls = [{ x: 10, y: 0, w: 1, h: 20 }];
  const p = moveWithWalls(9, 5, 1, 1, 0.6, walls); // diagonal into wall
  assert.ok(p.x <= 10 - 0.6 + 1e-9, `x=${p.x}`); // x stopped at wall face
  assert.ok(p.x > 9, 'moves up to the wall face, not stuck short of it');
  assert.equal(p.y, 6); // y still moved
});

test('free move when nothing in the way', () => {
  assert.deepEqual(moveWithWalls(1, 1, 2, 0, 0.6, []), { x: 3, y: 1 });
});

test('blocked moving left and up as well', () => {
  const walls = [{ x: 0, y: 0, w: 1, h: 20 }, { x: 0, y: 0, w: 20, h: 1 }];
  const p = moveWithWalls(3, 3, -5, -5, 0.6, walls);
  assert.ok(p.x >= 1.6 - 1e-9 && p.x < 1.7, `x=${p.x}`);
  assert.ok(p.y >= 1.6 - 1e-9 && p.y < 1.7, `y=${p.y}`);
});

test('circleRectOverlap touches edge', () => {
  assert.equal(circleRectOverlap(0, 0, 1, { x: 0.5, y: -1, w: 1, h: 2 }), true);
  assert.equal(circleRectOverlap(0, 0, 1, { x: 1.5, y: -1, w: 1, h: 2 }), false);
});
