// Things a player stands at and uses: tunnel hatches (saboteurs), the CCTV desk and the info screens.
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
  if (game.phase !== 'play' || !p.inRound || p.inTunnel || !near(p, MAP.cctvDesk)) return false; // lurkers may watch too
  p.watching = true;
  return true;
}

// Open (name = admin | vitals | doorlog) or close (name = null) an info screen.
export function setDevice(game, playerId, name) {
  const p = game.players.get(playerId);
  if (!p) return false;
  if (name === null) return !(p.device = null);
  const at = Object.hasOwn(MAP.devices, name) ? MAP.devices[name] : null;
  if (!at || game.phase !== 'play' || !p.inRound || p.inTunnel || !near(p, at)) return false; // lurkers may use them too
  p.device = name;
  return true;
}

const inZone = (p, z) => p.x >= z.x && p.x <= z.x + z.w && p.y >= z.y && p.y <= z.y + z.h;
const LOG_KEEP = 12;

export function devicesTick(game, now) {
  game.hatchFlaps = game.hatchFlaps.filter((f) => f.until > now);
  for (const p of game.players.values()) {
    if (p.watching && (game.phase !== 'play' || !p.connected || !near(p, MAP.cctvDesk))) p.watching = false;
    if (p.device && (game.phase !== 'play' || !p.connected || !near(p, MAP.devices[p.device]))) p.device = null;
    // Door sensors log living players (by colour) as they step into a doorway; tunnels and ghosts pass unseen.
    const z = p.inRound && p.alive && !p.inTunnel ? MAP.sensors.find((s) => inZone(p, s)) : null;
    if (z && p.sensorId !== z.id) game.doorLog = [...(game.doorLog ?? []).slice(1 - LOG_KEEP), { sensor: z.label, color: p.color, at: now }];
    p.sensorId = z?.id ?? null;
  }
}
