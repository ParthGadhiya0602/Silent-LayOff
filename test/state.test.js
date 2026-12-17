import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, addPlayer, removeSocket, setColor } from '../game/state.js';
import { COLORS, MAX_PLAYERS } from '../shared/constants.js';
import { lobbyWith } from './helpers.js';

test('first player is host', () => { const g = lobbyWith(1); assert.equal(g.hostId, 'p1'); });

test('name trimmed, 1–12 chars', () => {
  assert.equal(addPlayer(createGame(), '   ', 's', 0).error, 'name-invalid');
  assert.equal(addPlayer(createGame(), 'x'.repeat(13), 's', 0).error, 'name-invalid');
  assert.equal(addPlayer(createGame(), 42, 's', 0).error, 'name-invalid');
  assert.equal(addPlayer(createGame(), '  Riya ', 's', 0).playerId, 'riya');
  const g = createGame(); addPlayer(g, '  Riya ', 's', 0);
  assert.equal(g.players.get('riya').name, 'Riya');
});

test('same name while connected is rejected', () => {
  const g = lobbyWith(1);
  assert.equal(addPlayer(g, 'P1', 'other', 1).error, 'name-taken');
});

test('player over the limit rejected', () => { assert.equal(addPlayer(lobbyWith(MAX_PLAYERS), 'z', 'sz', 0).error, 'room-full'); });

test('new players get distinct colours and a spawn point', () => {
  const g = lobbyWith(MAX_PLAYERS);
  const colours = new Set([...g.players.values()].map((p) => p.color));
  assert.equal(colours.size, MAX_PLAYERS);
  for (const p of g.players.values()) assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y));
});

test('lobby leave deletes player and moves host', () => {
  const g = lobbyWith(3); removeSocket(g, 's1');
  assert.equal(g.players.has('p1'), false); assert.equal(g.hostId, 'p2');
});

test('host disconnect mid-round passes host to the earliest connected player', () => {
  const g = lobbyWith(4); g.phase = 'play';
  removeSocket(g, 's1');
  assert.equal(g.players.has('p1'), true);
  assert.equal(g.hostId, 'p2');
  addPlayer(g, 'p1', 's1b', 9);
  assert.equal(g.hostId, 'p2', 'old host reconnecting does not take host back');
});

test('mid-round disconnect keeps player and reconnect restores it', () => {
  const g = lobbyWith(4); g.phase = 'play';
  const p = g.players.get('p2'); p.role = 'saboteur'; p.x = 42;
  removeSocket(g, 's2');
  assert.equal(p.connected, false);
  const r = addPlayer(g, 'p2', 'new', 5);
  assert.deepEqual([r.ok, r.reconnected, p.socketId, p.role, p.x, p.connected], [true, true, 'new', 'saboteur', 42, true]);
});

test('joining mid-round is a spectator', () => {
  const g = lobbyWith(4); g.phase = 'play';
  addPlayer(g, 'late', 'sl', 9); assert.equal(g.players.get('late').inRound, false);
});

test('everyone gone resets to empty lobby', () => {
  const g = lobbyWith(2); g.phase = 'play';
  removeSocket(g, 's1'); removeSocket(g, 's2');
  assert.deepEqual([g.phase, g.players.size, g.hostId], ['lobby', 0, null]);
});

test('unknown socket is ignored', () => {
  const g = lobbyWith(2); removeSocket(g, 'nope');
  assert.equal(g.players.size, 2);
});

test('colours unique and lobby-only', () => {
  const g = lobbyWith(2); const c = g.players.get('p1').color;
  assert.equal(setColor(g, 'p2', c), false);
  assert.equal(setColor(g, 'p2', '#000000'), false);
  assert.equal(setColor(g, 'p2', COLORS[9]), true);
  g.phase = 'play'; assert.equal(setColor(g, 'p1', COLORS[8]), false);
});
