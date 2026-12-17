// Reports, meetings, voting and ejection.
import { MAP } from '../shared/map.js';
import { circleRectOverlap } from '../shared/collision.js';
import {
  PLAYER_RADIUS, REPORT_RANGE, TABLE_RANGE, VOTING_MS, EJECT_MS, SABOTAGE_COOLDOWN_MS,
} from '../shared/constants.js';
import { checkWin } from './round.js';

const all = (game) => [...game.players.values()];
const canAct = (game, p) => game.phase === 'play' && p && p.inRound && p.alive && !p.inTunnel;

export function tryReport(game, playerId, now) {
  const p = game.players.get(playerId);
  if (!canAct(game, p)) return false;
  const block = game.frozenBlocks.find((b) => Math.hypot(b.x - p.x, b.y - p.y) <= REPORT_RANGE);
  if (!block) return false;
  startMeeting(game, p.id, block.playerId, now);
  return true;
}

export function tryCallMeeting(game, playerId, now) {
  const p = game.players.get(playerId);
  if (!canAct(game, p) || p.meetingCallsLeft <= 0 || game.sabotage) return false;
  if (!circleRectOverlap(p.x, p.y, PLAYER_RADIUS + TABLE_RANGE, MAP.table)) return false;
  p.meetingCallsLeft -= 1;
  startMeeting(game, p.id, null, now);
  return true;
}

export function startMeeting(game, callerId, foundId, now) {
  game.meeting = { callerId, foundId, votes: new Map(), ready: new Set() };
  Object.assign(game, { frozenBlocks: [], sabotage: null, hatchFlaps: [] }); // a meeting cancels any sabotage
  all(game).filter((p) => p.inRound).forEach((p, i) => {
    const seat = MAP.seats[i % MAP.seats.length];
    Object.assign(p, { x: seat.x, y: seat.y, dir: { x: 0, y: 0 }, inTunnel: null, watching: false });
  });
  Object.assign(game, { phase: 'discussion', phaseEndsAt: now + game.settings.discussionMs });
}

// Discussion ends early once every connected living player says they're ready to vote.
export function readyToVote(game, playerId, now) {
  const p = game.players.get(playerId);
  if (game.phase !== 'discussion' || !p || !p.inRound || !p.alive) return false;
  game.meeting.ready.add(playerId);
  const waiting = all(game).some((q) => q.inRound && q.alive && q.connected && !game.meeting.ready.has(q.id));
  if (!waiting) Object.assign(game, { phase: 'voting', phaseEndsAt: now + VOTING_MS });
  return true;
}

export function castVote(game, voterId, target, now) {
  const v = game.players.get(voterId);
  if (game.phase !== 'voting' || !v || !v.inRound || !v.alive || game.meeting.votes.has(voterId)) return false;
  if (target !== 'skip') {
    const t = game.players.get(target);
    if (!t || !t.inRound || !t.alive) return false;
  }
  game.meeting.votes.set(voterId, target);
  const waiting = all(game).some((p) => p.inRound && p.alive && p.connected && !game.meeting.votes.has(p.id));
  if (!waiting) finishVoting(game, now);
  return true;
}

export function tallyVotes(votes) {
  const counts = new Map();
  for (const t of votes.values()) counts.set(t, (counts.get(t) ?? 0) + 1);
  let top = null;
  let best = 0;
  let tie = false;
  for (const [t, n] of counts) {
    if (n > best) [top, best, tie] = [t, n, false];
    else if (n === best) tie = true;
  }
  return tie || top === 'skip' ? null : top;
}

export function finishVoting(game, now) {
  const id = tallyVotes(game.meeting.votes);
  const p = id ? game.players.get(id) : null;
  if (p) p.alive = false;
  game.ejected = { playerId: id, wasSaboteur: p?.role === 'saboteur' };
  Object.assign(game, { phase: 'eject', phaseEndsAt: now + EJECT_MS });
}

export function meetingTick(game, now) {
  if (game.phase === 'discussion') Object.assign(game, { phase: 'voting', phaseEndsAt: now + VOTING_MS });
  else if (game.phase === 'voting') finishVoting(game, now);
  else if (game.phase === 'eject' && !checkWin(game, now)) {
    Object.assign(game, { phase: 'play', phaseEndsAt: null, meeting: null, sabotageReadyAt: now + SABOTAGE_COOLDOWN_MS });
    for (const p of all(game)) if (p.role === 'saboteur') p.freezeReadyAt = now + game.settings.freezeCooldownMs;
  }
}
