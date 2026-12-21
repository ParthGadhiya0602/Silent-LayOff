// Players, lobby and host. Rule functions mutate `game`; they never throw on bad client input.
import { MAP } from '../shared/map.js';
import { COLORS, NAME_MAX, MAX_PLAYERS, SETTING_CHOICES, DEFAULT_SETTINGS, LOOK_CHOICES, DEFAULT_LOOK } from '../shared/constants.js';

export function createGame() {
  return {
    phase: 'lobby',
    phaseEndsAt: null,
    hostId: null,
    players: new Map(),
    frozenBlocks: [],
    meeting: null,
    ejected: null,
    winner: null,
    settings: { ...DEFAULT_SETTINGS },
    meetingReadyAt: 0,
    sabotage: null,
    sabotageReadyAt: 0,
    hatchFlaps: [],
  };
}

function resetGame(game) {
  Object.assign(game, createGame());
}

// canHost: false when the server has a HOST_CODE and this player didn't type it.
// key: a random id the tab keeps, so a player whose old connection hasn't timed out yet can take their place back.
export function addPlayer(game, rawName, socketId, now, canHost = true, key = null) {
  const name = typeof rawName === 'string' ? rawName.trim() : '';
  if (name.length < 1 || name.length > NAME_MAX) return { ok: false, error: 'name-invalid' };
  const id = name.toLowerCase();
  if (id === 'skip') return { ok: false, error: 'name-reserved' }; // 'skip' is the vote-skip value
  const existing = game.players.get(id);
  if (existing) {
    const replaced = existing.connected ? existing.socketId : null;
    if (replaced && !(key && existing.key === key)) return { ok: false, error: 'name-taken' };
    existing.connected = true;
    existing.socketId = socketId;
    existing.key = key ?? existing.key;
    existing.canHost ||= canHost;
    reassignHost(game);
    return { ok: true, playerId: id, reconnected: true, replaced };
  }
  const counted = [...game.players.values()].filter((p) => p.connected || p.inRound).length;
  if (counted >= MAX_PLAYERS) return { ok: false, error: 'room-full' };
  const used = new Set([...game.players.values()].map((p) => p.color));
  const spawn = MAP.lobby.spawns[game.players.size % MAP.lobby.spawns.length]; // the Break Room
  game.players.set(id, {
    id, name, color: COLORS.find((c) => !used.has(c)) ?? COLORS[0], socketId, connected: true, joinedAt: now,
    x: spawn.x, y: spawn.y, dir: { x: 0, y: 0 },
    inRound: game.phase === 'lobby', role: null, alive: true, freezeReadyAt: 0, meetingCallsLeft: 0,
    tasks: [], inTunnel: null, watching: false, look: { ...DEFAULT_LOOK }, canHost, key,
  });
  reassignHost(game);
  return { ok: true, playerId: id, reconnected: false };
}

export function removeSocket(game, socketId) {
  const p = [...game.players.values()].find((q) => q.socketId === socketId);
  if (!p) return;
  if (game.phase === 'lobby') game.players.delete(p.id);
  else {
    p.connected = false;
    p.dir = { x: 0, y: 0 };
  }
  if (![...game.players.values()].some((q) => q.connected)) return resetGame(game);
  reassignHost(game);
}

export function setColor(game, playerId, color) {
  const p = game.players.get(playerId);
  if (!p || game.phase !== 'lobby' || !COLORS.includes(color)) return false;
  if ([...game.players.values()].some((q) => q !== p && q.color === color)) return false;
  p.color = color;
  return true;
}

// One part of a player's look, e.g. { key: 'hat', value: 'cap' }. Lobby only.
export function setLook(game, playerId, msg) {
  const p = game.players.get(playerId);
  const choices = Object.hasOwn(LOOK_CHOICES, msg?.key) ? LOOK_CHOICES[msg.key] : null;
  if (!p || game.phase !== 'lobby' || !choices?.includes(msg.value)) return false;
  p.look = { ...p.look, [msg.key]: msg.value };
  return true;
}

export function setSettings(game, playerId, msg) {
  const choices = Object.hasOwn(SETTING_CHOICES, msg?.key) ? SETTING_CHOICES[msg.key] : null;
  if (game.phase !== 'lobby' || game.hostId !== playerId || !choices?.includes(msg.value)) return false;
  game.settings[msg.key] = msg.value;
  return true;
}

// Keeps the current host while connected; otherwise the earliest-joined connected player.
export function reassignHost(game) {
  if (game.players.get(game.hostId)?.connected) return;
  // Only players allowed to host can become host; with none here, nobody can start or change settings.
  const connected = [...game.players.values()].filter((p) => p.connected && p.canHost).sort((a, b) => a.joinedAt - b.joinedAt);
  game.hostId = connected[0]?.id ?? null;
}
