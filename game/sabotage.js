// Saboteur sabotages: blackout (fixed at the kitchen breaker) and server overheat (two panels at once).
import { MAP } from '../shared/map.js';
import { USE_RANGE, SABOTAGE_COOLDOWN_MS, BLACKOUT_MS, OVERHEAT_MS, FIX_HOLD_MS, END_MS, DOOR_LOCK_MS, DOOR_COOLDOWN_MS, PLAYER_RADIUS } from '../shared/constants.js';
import { circleRectOverlap } from '../shared/collision.js';

const DURATION = { blackout: BLACKOUT_MS, overheat: OVERHEAT_MS };

export function trySabotage(game, playerId, kind, now) {
  const p = game.players.get(playerId);
  if (game.phase !== 'play' || !p || !p.inRound || p.role !== 'saboteur' || !Object.hasOwn(DURATION, kind)) return false;
  if (game.sabotage || now < game.sabotageReadyAt) return false;
  game.sabotage = { kind, endsAt: now + DURATION[kind], holdMs: 0 };
  return true;
}

// Door lock: shuts one room's doorways for DOOR_LOCK_MS. Its own cooldown, and it works alongside the other sabotages.
// A doorway with someone standing in it stays open, so nobody ends up inside a closed door.
export function tryLockDoors(game, playerId, roomId, now) {
  const p = game.players.get(playerId);
  if (game.phase !== 'play' || !p || !p.inRound || p.role !== 'saboteur' || now < (game.doorReadyAt ?? 0)) return false;
  const room = MAP.lockable.find((r) => r.id === roomId);
  if (!room || game.doorLocks.some((l) => l.room === roomId)) return false;
  const people = [...game.players.values()].filter((q) => q.inRound && q.alive && !q.inTunnel);
  const doors = room.doors.filter((d) => !people.some((q) => circleRectOverlap(q.x, q.y, PLAYER_RADIUS, d)));
  if (!doors.length) return false;
  game.doorLocks.push({ room: roomId, doors, until: now + DOOR_LOCK_MS });
  game.doorReadyAt = now + DOOR_COOLDOWN_MS;
  return true;
}

export function endSabotage(game, now) {
  game.sabotage = null;
  game.sabotageReadyAt = now + SABOTAGE_COOLDOWN_MS;
}

// Fixing = living players standing on the panel(s) for FIX_HOLD_MS without a break.
// Imposters can fix too, to look like crew (or to stop a Blackout that hurts their partner's cover).
export function sabotageTick(game, now, dtMs) {
  const s = game.sabotage;
  if (!s || game.phase !== 'play') return;
  const fixers = [...game.players.values()].filter((p) => p.inRound && p.alive && p.connected && !p.inTunnel);
  const at = (pt) => fixers.filter((p) => Math.hypot(p.x - pt.x, p.y - pt.y) <= USE_RANGE);
  let fixing;
  if (s.kind === 'blackout') fixing = at(MAP.panels.breaker).length > 0;
  else {
    const a = at(MAP.panels.heatA);
    const b = at(MAP.panels.heatB);
    fixing = a.some((x) => b.some((y) => y !== x));
  }
  s.holdMs = fixing ? s.holdMs + dtMs : 0;
  if (s.holdMs >= FIX_HOLD_MS) return endSabotage(game, now);
  if (now < s.endsAt) return;
  if (s.kind === 'overheat') Object.assign(game, { winner: 'saboteurs', phase: 'end', phaseEndsAt: now + END_MS, sabotage: null });
  else endSabotage(game, now);
}
