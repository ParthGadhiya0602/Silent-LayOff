// Saboteur sabotages: blackout (fixed at the kitchen breaker) and server overheat (two panels at once).
import { MAP } from '../shared/map.js';
import { USE_RANGE, SABOTAGE_COOLDOWN_MS, BLACKOUT_MS, OVERHEAT_MS, FIX_HOLD_MS, END_MS } from '../shared/constants.js';

const DURATION = { blackout: BLACKOUT_MS, overheat: OVERHEAT_MS };

export function trySabotage(game, playerId, kind, now) {
  const p = game.players.get(playerId);
  if (game.phase !== 'play' || !p || !p.inRound || p.role !== 'saboteur' || !Object.hasOwn(DURATION, kind)) return false;
  if (game.sabotage || now < game.sabotageReadyAt) return false;
  game.sabotage = { kind, endsAt: now + DURATION[kind], holdMs: 0 };
  return true;
}

export function endSabotage(game, now) {
  game.sabotage = null;
  game.sabotageReadyAt = now + SABOTAGE_COOLDOWN_MS;
}

// Fixing = living crew standing on the panel(s) for FIX_HOLD_MS without a break.
export function sabotageTick(game, now, dtMs) {
  const s = game.sabotage;
  if (!s || game.phase !== 'play') return;
  const fixers = [...game.players.values()].filter((p) => p.inRound && p.alive && p.connected && p.role === 'crew' && !p.inTunnel);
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
