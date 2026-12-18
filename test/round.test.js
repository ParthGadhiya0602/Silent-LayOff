import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startRound, setInput, tick, tryFreeze, checkWin } from '../game/round.js';
import { addPlayer, removeSocket } from '../game/state.js';
import { lobbyWith, startedGame, saboteurs, crew } from './helpers.js';
import { PLAYER_SPEED, GHOST_SPEED, PLAYER_RADIUS } from '../shared/constants.js';

test('needs host and 4 players', () => {
  assert.equal(startRound(lobbyWith(3), 'p1', 0), false);
  assert.equal(startRound(lobbyWith(4), 'p2', 0), false);
  assert.equal(startRound(lobbyWith(4), 'p1', 0), true);
});

test('only starts from the lobby', () => {
  const g = startedGame(4);
  assert.equal(startRound(g, 'p1', 0), false);
});

test('round start sets roles, cooldown, meeting call and reveal', () => {
  const g = lobbyWith(5); startRound(g, 'p1', 1000);
  assert.equal(g.phase, 'reveal');
  assert.equal(g.phaseEndsAt, 4000);
  for (const p of g.players.values()) {
    assert.ok(['crew', 'saboteur'].includes(p.role));
    assert.deepEqual([p.alive, p.inRound, p.freezeReadyAt, p.meetingCallsLeft], [true, true, 26000, 1]);
  }
});

test('saboteur count by size', () => {
  assert.equal(saboteurs(startedGame(4)).length, 1);
  assert.equal(saboteurs(startedGame(6)).length, 1);
  assert.equal(saboteurs(startedGame(7)).length, 2);
  assert.equal(saboteurs(startedGame(10)).length, 2);
});

test('reveal lasts 3 s then play', () => {
  const g = lobbyWith(4); startRound(g, 'p1', 0);
  tick(g, 2999, 50); assert.equal(g.phase, 'reveal');
  tick(g, 3000, 50); assert.equal(g.phase, 'play');
});

test('movement speed in open floor', () => {
  const g = startedGame(4); const p = g.players.get('p1');
  p.x = 40; p.y = 18.9; setInput(g, 'p1', { x: 1, y: 0 }); // walking area west of the stand-up desk
  tick(g, 1000, 1000);
  assert.ok(Math.abs(p.x - (40 + PLAYER_SPEED)) < 1e-9, `x=${p.x}`);
});

test('wall stops a living player, ghost walks through', () => {
  const g = startedGame(4); const [a, b] = [g.players.get('p1'), g.players.get('p2')];
  a.x = 23.4; a.y = 6; b.x = 23.4; b.y = 6; b.alive = false; // operations, its right wall at x 24.75
  setInput(g, 'p1', { x: 1, y: 0 }); setInput(g, 'p2', { x: 1, y: 0 });
  tick(g, 1000, 1000);
  assert.ok(Math.abs(a.x - (24.75 - 0.2 - PLAYER_RADIUS)) < 1e-3, `living x=${a.x}`); // flush against the wall
  assert.ok(Math.abs(b.x - (23.4 + GHOST_SPEED)) < 1e-9, `ghost x=${b.x}`);
});

test('no movement during reveal; spectators and disconnected players do not move', () => {
  const g = lobbyWith(4); startRound(g, 'p1', 0);
  const p = g.players.get('p1'); const x0 = p.x;
  setInput(g, 'p1', { x: 1, y: 0 }); tick(g, 100, 100);
  assert.equal(p.x, x0);
  g.phase = 'play';
  addPlayer(g, 'late', 'sl', 5);
  assert.equal(setInput(g, 'late', { x: 1, y: 0 }), false);
  removeSocket(g, 's2');
  const q = g.players.get('p2'); q.dir = { x: 1, y: 0 }; const qx = q.x;
  tick(g, 200, 100);
  assert.equal(q.x, qx);
});

test('lobby players can walk around', () => {
  const g = lobbyWith(2); const p = g.players.get('p1'); const x0 = p.x;
  setInput(g, 'p1', { x: 1, y: 0 }); tick(g, 100, 100);
  assert.ok(p.x > x0);
});

test('setInput clamps and rejects NaN', () => {
  const g = startedGame(4);
  setInput(g, 'p1', { x: 3, y: 4 }); assert.deepEqual(g.players.get('p1').dir, { x: 0.6, y: 0.8 });
  assert.equal(setInput(g, 'p1', { x: NaN, y: 0 }), false);
  assert.equal(setInput(g, 'p1', null), false);
  assert.equal(setInput(g, 'nobody', { x: 1, y: 0 }), false);
});

test('freeze: range, cooldown, role', () => {
  const g = startedGame(5); const [s] = saboteurs(g); const [c] = crew(g);
  c.x = s.x + 2; c.y = s.y;
  assert.equal(tryFreeze(g, s.id, 0), false); // cooldown from round start
  assert.equal(tryFreeze(g, c.id, 30000), false); // crew can't freeze
  c.x = s.x + 3; assert.equal(tryFreeze(g, s.id, 30000), false); // out of range
  c.x = s.x + 2; assert.equal(tryFreeze(g, s.id, 30000), true);
  assert.equal(c.alive, false);
  assert.deepEqual(g.frozenBlocks, [{ playerId: c.id, x: c.x, y: c.y }]);
  assert.equal(tryFreeze(g, s.id, 30001), false); // cooldown restarted
});

test('freeze ignored outside play and for ghost saboteurs', () => {
  const g = startedGame(7); const [s, s2] = saboteurs(g); const [c] = crew(g);
  c.x = s.x + 1; c.y = s.y;
  g.phase = 'discussion'; assert.equal(tryFreeze(g, s.id, 30000), false);
  g.phase = 'play'; s.alive = false; assert.equal(tryFreeze(g, s.id, 30000), false);
  s2.x = c.x + 1; s2.y = c.y; s.x = c.x - 1; s.alive = true;
  // a saboteur never freezes its partner
  const crewNear = crew(g).filter((p) => Math.hypot(p.x - s2.x, p.y - s2.y) <= 2.5);
  for (const p of crew(g)) if (p !== c) p.x = 10;
  assert.equal(tryFreeze(g, s2.id, 30000), true);
  assert.equal(s.alive, true);
  assert.ok(crewNear.length >= 1);
});

test('saboteurs win at parity; disconnected crew still count', () => {
  const g = startedGame(4); const cs = crew(g);
  cs[0].alive = false; cs[1].connected = false;
  assert.equal(checkWin(g, 0), null); // 1 sab vs 2 alive crew (one disconnected)
  cs[1].alive = false; assert.equal(checkWin(g, 0), 'saboteurs');
  assert.deepEqual([g.phase, g.winner, g.phaseEndsAt], ['end', 'saboteurs', 6000]);
});

test('freezing down to parity ends the game', () => {
  const g = startedGame(4); const [s] = saboteurs(g); const cs = crew(g);
  cs[0].alive = false;
  cs[1].x = s.x + 1; cs[1].y = s.y; cs[2].x = 10;
  assert.equal(tryFreeze(g, s.id, 30000), true);
  assert.deepEqual([g.phase, g.winner], ['end', 'saboteurs']);
});

test('crew win when no saboteur alive', () => {
  const g = startedGame(5); saboteurs(g)[0].alive = false;
  assert.equal(checkWin(g, 100), 'crew');
  assert.deepEqual([g.phase, g.winner, g.phaseEndsAt], ['end', 'crew', 6100]);
});

test('end → lobby after 6 s, spectators join, disconnected dropped', () => {
  const g = startedGame(5); saboteurs(g)[0].alive = false; checkWin(g, 0);
  addPlayer(g, 'late', 'sl', 1);
  removeSocket(g, 's3');
  tick(g, 5999, 50); assert.equal(g.phase, 'end');
  tick(g, 6000, 50);
  assert.equal(g.phase, 'lobby');
  assert.equal(g.players.has('p3'), false);
  for (const p of g.players.values()) assert.deepEqual([p.inRound, p.role, p.alive], [true, null, true]);
  assert.deepEqual([g.winner, g.frozenBlocks.length], [null, 0]);
});
