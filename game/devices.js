// Things a player stands at and uses: tunnel hatches (saboteurs) and the CCTV desk.
import { MAP } from '../shared/map.js';
import { USE_RANGE, HATCH_FLAP_MS } from '../shared/constants.js';

const near = (p, pt) => Math.hypot(p.x - pt.x, p.y - pt.y) <= USE_RANGE;
// One entry per hatch, so spamming enter/exit can't grow every player's snapshot.
const flap = (game, hatchId, now) => {
  game.hatchFlaps = game.hatchFlaps.filter((f) => f.hatchId !== hatchId);
  game.hatchFlaps.push({ hatchId, until: now + HATCH_FLAP_MS });
};

// Enter the hatch you stand on, or climb out of the one you're under.
export function useHatch(game, playerId, now) {
  const p = game.players.get(playerId);
  if (game.phase !== 'play' || !p || !p.inRound || !p.alive || p.role !== 'saboteur') return false;
  if (p.inTunnel) {
    flap(game, p.inTunnel, now);
    p.inTunnel = null;
    return true;
  }
  const h = MAP.hatches.find((q) => near(p, q));
  if (!h) return false;
  Object.assign(p, { inTunnel: h.id, x: h.x, y: h.y, dir: { x: 0, y: 0 }, watching: false });
  flap(game, h.id, now);
  return true;
}

export function nextHatch(game, playerId) {
  const p = game.players.get(playerId);
  if (game.phase !== 'play' || !p?.inTunnel) return false;
  const here = MAP.hatches.find((h) => h.id === p.inTunnel);
  const net = MAP.hatches.filter((h) => h.network === here.network);
  const next = net[(net.indexOf(here) + 1) % net.length];
  Object.assign(p, { inTunnel: next.id, x: next.x, y: next.y });
  return true;
}

export function setWatching(game, playerId, on) {
  const p = game.players.get(playerId);
  if (!p) return false;
  if (!on) return !(p.watching = false);
  if (game.phase !== 'play' || !p.inRound || !p.alive || p.inTunnel || !near(p, MAP.cctvDesk)) return false;
  p.watching = true;
  return true;
}

export function devicesTick(game, now) {
  game.hatchFlaps = game.hatchFlaps.filter((f) => f.until > now);
  for (const p of game.players.values()) {
    if (p.watching && (game.phase !== 'play' || !p.alive || !p.connected || !near(p, MAP.cctvDesk))) p.watching = false;
  }
}
