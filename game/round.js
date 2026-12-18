// Round start, movement, freeze and win checks.
import { MAP, SOLIDS } from '../shared/map.js';
import { moveWithWalls } from '../shared/collision.js';
import {
  PLAYER_SPEED, GHOST_SPEED, PLAYER_RADIUS, FREEZE_RANGE,
  REVEAL_MS, END_MS, MIN_PLAYERS, SABOTAGE_COOLDOWN_MS, FREEZE_STUN_MS,
} from '../shared/constants.js';
import { reassignHost } from './state.js';
import { meetingTick } from './meeting.js';
import { pickTasks, pickCommon, taskTotals } from './tasks.js';
import { sabotageTick } from './sabotage.js';
import { devicesTick } from './devices.js';

const all = (game) => [...game.players.values()];

export function startRound(game, byId, now, rng = Math.random) {
  if (game.phase !== 'lobby' || game.hostId !== byId) return false;
  for (const p of all(game)) if (!p.connected) game.players.delete(p.id);
  const players = all(game);
  if (players.length < MIN_PLAYERS) return false;
  // Fisher–Yates shuffle, then the first 1 or 2 are saboteurs.
  const order = [...players];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const wanted = game.settings.saboteurs;
  // Capped so saboteurs never start level with the crew (4 players always get 1).
  const sabCount = Math.max(1, Math.min(wanted === 'auto' ? (players.length >= 11 ? 3 : players.length >= 7 ? 2 : 1) : wanted, Math.floor((players.length - 1) / 2)));
  const common = pickCommon(game.settings, rng);
  order.forEach((p, i) => {
    const spawn = MAP.spawns[Math.floor((i * MAP.spawns.length) / order.length)]; // spread evenly round the stand-up desk
    Object.assign(p, {
      inRound: true, role: i < sabCount ? 'saboteur' : 'crew', alive: true,
      x: spawn.x, y: spawn.y, dir: { x: 0, y: 0 },
      freezeReadyAt: now + game.settings.freezeCooldownMs, meetingCallsLeft: game.settings.meetings,
      tasks: pickTasks(players.length, game.settings, common, rng), inTunnel: null, watching: false, device: null, ejected: false,
    });
  });
  Object.assign(game, {
    frozenBlocks: [], meeting: null, ejected: null, winner: null, phase: 'reveal', phaseEndsAt: now + REVEAL_MS,
    sabotage: null, sabotageReadyAt: now + REVEAL_MS + SABOTAGE_COOLDOWN_MS, hatchFlaps: [], taskFx: [], doorLog: [], doorLocks: [], ghostChat: [],
    doorReadyAt: now + REVEAL_MS + SABOTAGE_COOLDOWN_MS,
    meetingReadyAt: now + REVEAL_MS + game.settings.meetingCooldownMs,
  });
  return true;
}

export function setInput(game, playerId, dir) {
  const p = game.players.get(playerId);
  if (!p || !p.inRound || !dir || !Number.isFinite(dir.x) || !Number.isFinite(dir.y)) return false;
  const len = Math.hypot(dir.x, dir.y);
  p.dir = len > 1 ? { x: dir.x / len, y: dir.y / len } : { x: dir.x, y: dir.y };
  return true;
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function tick(game, now, dtMs) {
  if (game.phase === 'lobby' || game.phase === 'play') {
    const dt = dtMs / 1000;
    game.doorLocks = (game.doorLocks ?? []).filter((l) => l.until > now);
    const solids = game.doorLocks.length ? [...SOLIDS, ...game.doorLocks.flatMap((l) => l.doors)] : SOLIDS;
    for (const p of all(game)) {
      if (!p.inRound || !p.connected || p.inTunnel || now < (p.stunnedUntil ?? 0) || (p.dir.x === 0 && p.dir.y === 0)) continue;
      if (p.alive) {
        const n = moveWithWalls(p.x, p.y, p.dir.x * PLAYER_SPEED * dt, p.dir.y * PLAYER_SPEED * dt, PLAYER_RADIUS, solids);
        p.x = n.x;
        p.y = n.y;
      } else {
        p.x = clamp(p.x + p.dir.x * GHOST_SPEED * dt, PLAYER_RADIUS, MAP.width - PLAYER_RADIUS);
        p.y = clamp(p.y + p.dir.y * GHOST_SPEED * dt, PLAYER_RADIUS, MAP.height - PLAYER_RADIUS);
      }
    }
  }
  if (game.phase === 'play') {
    sabotageTick(game, now, dtMs);
    devicesTick(game, now);
    if (game.phase === 'play') checkWin(game, now); // catches disconnects shrinking the task total
  }
  if (game.phaseEndsAt === null || now < game.phaseEndsAt) return;
  if (game.phase === 'reveal') Object.assign(game, { phase: 'play', phaseEndsAt: null });
  else if (game.phase === 'end') endRound(game);
  else meetingTick(game, now);
}

export function tryFreeze(game, playerId, now) {
  const s = game.players.get(playerId);
  if (game.phase !== 'play' || !s || !s.inRound || !s.alive || s.role !== 'saboteur' || s.inTunnel || now < s.freezeReadyAt) return false;
  let target = null;
  let best = FREEZE_RANGE;
  for (const p of all(game)) {
    if (!p.inRound || !p.alive || p.role !== 'crew') continue;
    const d = Math.hypot(p.x - s.x, p.y - s.y);
    if (d <= best) {
      best = d;
      target = p;
    }
  }
  if (!target) return false;
  target.alive = false; // dir kept: the victim's held key carries on as their ghost
  target.stunnedUntil = now + FREEZE_STUN_MS; // the victim stays put while the freeze screen plays
  target.frozenBy = s.id; // the victim's freeze screen shows who did it
  game.frozenBlocks.push({ playerId: target.id, x: target.x, y: target.y });
  target.watching = false;
  s.freezeReadyAt = now + game.settings.freezeCooldownMs;
  checkWin(game, now);
  return true;
}

export function checkWin(game, now) {
  const alive = all(game).filter((p) => p.inRound && p.alive);
  const sabs = alive.filter((p) => p.role === 'saboteur').length;
  const crew = alive.length - sabs;
  const tasks = taskTotals(game);
  const winner = sabs === 0 || (tasks.total > 0 && tasks.done >= tasks.total) ? 'crew' : sabs >= crew ? 'saboteurs' : null;
  if (winner) Object.assign(game, { winner, phase: 'end', phaseEndsAt: now + END_MS, sabotage: null });
  return winner;
}

// The host stops the current game for everyone: roles are shown, then everyone goes back to the Break Room.
export function hostEndGame(game, playerId, now) {
  if (playerId !== game.hostId || game.phase === 'lobby' || game.phase === 'end') return false;
  Object.assign(game, { winner: 'host', phase: 'end', phaseEndsAt: now + END_MS, sabotage: null });
  return true;
}

export function endRound(game) {
  for (const p of all(game)) if (!p.connected) game.players.delete(p.id);
  all(game).forEach((p, i) => {
    const spawn = MAP.lobby.spawns[i % MAP.lobby.spawns.length]; // back to the Break Room
    Object.assign(p, { inRound: true, role: null, alive: true, x: spawn.x, y: spawn.y, dir: { x: 0, y: 0 }, tasks: [], inTunnel: null, watching: false, device: null, ejected: false });
  });
  Object.assign(game, { phase: 'lobby', phaseEndsAt: null, frozenBlocks: [], meeting: null, ejected: null, winner: null, sabotage: null, hatchFlaps: [], doorLocks: [] });
  reassignHost(game);
}
