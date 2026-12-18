import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tryReport, tryCallMeeting, castVote, tallyVotes } from '../game/meeting.js';
import { tick, tryFreeze } from '../game/round.js';
import { addPlayer, removeSocket } from '../game/state.js';
import { MAP } from '../shared/map.js';
import { DISCUSSION_MS, VOTING_MS, EJECT_MS, FREEZE_COOLDOWN_MS } from '../shared/constants.js';
import { startedGame, saboteurs, crew } from './helpers.js';

const atTable = (p) => { p.x = MAP.table.x - 1.5; p.y = MAP.table.y + MAP.table.h / 2; };

// Started game with one crew frozen at (60, 27); returns { g, s, frozen, others }.
function withFrozen(n = 5) {
  const g = startedGame(n);
  const [s] = saboteurs(g); const [frozen, ...others] = crew(g);
  for (const p of others) p.x = 10;
  s.x = 60; s.y = 27; frozen.x = 61; frozen.y = 27;
  assert.equal(tryFreeze(g, s.id, FREEZE_COOLDOWN_MS), true);
  return { g, s, frozen, others };
}

// Game in the voting phase.
function voting(n = 5) {
  const g = startedGame(n);
  const [caller] = crew(g); atTable(caller);
  assert.equal(tryCallMeeting(g, caller.id, 0), true);
  tick(g, DISCUSSION_MS, 50);
  assert.equal(g.phase, 'voting');
  return g;
}

test('report needs a nearby frozen block', () => {
  const { g, others } = withFrozen();
  const r = others[0];
  r.x = 61 + 3.1; r.y = 27; assert.equal(tryReport(g, r.id, 1), false);
  r.x = 61 + 2.9; assert.equal(tryReport(g, r.id, 1), true);
  assert.equal(g.meeting.callerId, r.id);
  assert.equal(g.meeting.foundId, crew(g)[0].id);
});

test('ghost cannot report', () => {
  const { g, frozen } = withFrozen();
  assert.equal(tryReport(g, frozen.id, 1), false);
});

test('call meeting once per round, only at the table', () => {
  const g = startedGame(4); const p = g.players.get('p1');
  p.x = 60; p.y = 27; assert.equal(tryCallMeeting(g, 'p1', 0), false);
  atTable(p); assert.equal(tryCallMeeting(g, 'p1', 0), true);
  assert.equal(g.meeting.foundId, null);
  Object.assign(g, { phase: 'play', meeting: null }); atTable(p);
  assert.equal(tryCallMeeting(g, 'p1', 1), false);
});

test('meeting seats everyone and clears blocks', () => {
  const { g, others } = withFrozen();
  others[0].x = 62; others[0].y = 27;
  tryReport(g, others[0].id, 500);
  assert.deepEqual([g.phase, g.phaseEndsAt, g.frozenBlocks.length], ['discussion', 500 + DISCUSSION_MS, 0]);
  const seats = MAP.seats.map((s) => `${s.x},${s.y}`);
  for (const p of g.players.values()) {
    assert.ok(seats.includes(`${p.x},${p.y}`), `${p.id} at ${p.x},${p.y}`);
    assert.deepEqual(p.dir, { x: 0, y: 0 });
  }
});

test('actions ignored during meetings', () => {
  const g = voting();
  const [s] = saboteurs(g); const [c] = crew(g);
  c.x = s.x + 1; c.y = s.y;
  assert.equal(tryFreeze(g, s.id, 999999), false);
  atTable(c); assert.equal(tryCallMeeting(g, c.id, 1), false);
});

test('no voting during discussion', () => {
  const g = startedGame(4); atTable(g.players.get('p1')); tryCallMeeting(g, 'p1', 0);
  assert.equal(castVote(g, 'p2', 'skip', 1), false);
});

test('tally', () => {
  assert.equal(tallyVotes(new Map([['a', 'x'], ['b', 'x'], ['c', 'y']])), 'x');
  assert.equal(tallyVotes(new Map([['a', 'x'], ['b', 'y']])), null); // tie
  assert.equal(tallyVotes(new Map([['a', 'skip'], ['b', 'skip'], ['c', 'x']])), null);
  assert.equal(tallyVotes(new Map([['a', 'skip'], ['b', 'x']])), null); // skip ties top
  assert.equal(tallyVotes(new Map()), null);
});

test('vote rules', () => {
  const g = voting(6);
  const [ghost, voter, target] = crew(g);
  ghost.alive = false;
  addPlayer(g, 'late', 'sl', 1);
  assert.equal(castVote(g, ghost.id, 'skip', 1), false); // ghost voter
  assert.equal(castVote(g, 'late', 'skip', 1), false); // spectator voter
  assert.equal(castVote(g, voter.id, ghost.id, 1), false); // vote for ghost
  assert.equal(castVote(g, voter.id, 'late', 1), false); // vote for spectator
  assert.equal(castVote(g, voter.id, 'nobody', 1), false); // unknown id
  assert.equal(castVote(g, voter.id, target.id, 1), true);
  assert.equal(castVote(g, voter.id, 'skip', 1), false); // second vote
});

test('voting ends early when all connected alive voted', () => {
  const g = voting(5);
  const [away] = crew(g);
  removeSocket(g, away.socketId);
  const voters = [...g.players.values()].filter((p) => p.connected);
  voters.forEach((p, i) => {
    castVote(g, p.id, 'skip', 10);
    assert.equal(g.phase, i < voters.length - 1 ? 'voting' : 'eject');
  });
  assert.deepEqual(g.ejected, { playerId: null, wasSaboteur: false });
});

test('ejection then back to play with freeze cooldown reset', () => {
  const g = voting(5);
  const [target] = crew(g); const [s] = saboteurs(g);
  const t0 = DISCUSSION_MS;
  for (const p of g.players.values()) castVote(g, p.id, target.id, t0 + 1);
  assert.deepEqual([g.phase, g.ejected], ['eject', { playerId: target.id, wasSaboteur: false }]);
  assert.equal(target.alive, false);
  tick(g, t0 + 1 + EJECT_MS, 50);
  assert.deepEqual([g.phase, g.meeting], ['play', null]);
  assert.equal(s.freezeReadyAt, t0 + 1 + EJECT_MS + FREEZE_COOLDOWN_MS);
});

test('ejecting the last saboteur ends the game for crew', () => {
  const g = voting(5);
  const [s] = saboteurs(g);
  for (const p of g.players.values()) castVote(g, p.id, s.id, DISCUSSION_MS + 1);
  assert.equal(g.ejected.wasSaboteur, true);
  tick(g, DISCUSSION_MS + 1 + EJECT_MS, 50);
  assert.deepEqual([g.phase, g.winner], ['end', 'crew']);
});

test('voting timeout counts the votes cast so far', () => {
  const g = voting(5);
  const [x, voter] = crew(g);
  castVote(g, voter.id, x.id, DISCUSSION_MS + 1);
  tick(g, DISCUSSION_MS + VOTING_MS - 1, 50); assert.equal(g.phase, 'voting');
  tick(g, DISCUSSION_MS + VOTING_MS, 50);
  assert.deepEqual([g.phase, g.ejected.playerId], ['eject', x.id]);
});
