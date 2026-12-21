// The per-player snapshot sent every tick. Crew never receive other players' roles.
import { MAP } from '../shared/map.js';
import { FIX_HOLD_MS } from '../shared/constants.js';
import { taskTotals } from './tasks.js';

const STATIONS = new Map(MAP.stations.map((s) => [s.id, s]));
const name = (game, id) => game.players.get(id)?.name ?? null;
const pick = (p) => (p ? { name: p.name, color: p.color } : null);
const r2 = (v) => Math.round(v * 100) / 100; // centimetre precision is plenty and keeps each update small

// The named room a point is in (later rooms sit on top of earlier ones; unnamed floor patches don't count).
const NAMED = MAP.rooms.filter((r) => r.name).reverse();
const roomAt = (x, y) => NAMED.find((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h)?.id;

// What the open info screen shows; only sent while it is open.
function deviceData(game, device, now) {
  const inRound = [...game.players.values()].filter((p) => p.inRound && p.role);
  if (device === 'admin') { // people and ice blocks per room, no colours; tunnels hide you
    const counts = {};
    for (const q of [...inRound.filter((p) => p.alive && !p.inTunnel), ...game.frozenBlocks]) {
      const id = roomAt(q.x, q.y);
      if (id) counts[id] = (counts[id] ?? 0) + 1;
    }
    return counts;
  }
  if (device === 'vitals') {
    return inRound.map((p) => ({ name: p.name, color: p.color, status: !p.connected ? 'disconnected' : p.alive ? 'alive' : p.ejected ? 'ejected' : 'frozen' }));
  }
  if (device === 'doorlog') return (game.doorLog ?? []).map((e) => ({ sensor: e.sensor, color: e.color, ago: now - e.at })).reverse();
  return null;
}

export function viewFor(game, playerId, now) {
  const me = game.players.get(playerId);
  const all = [...game.players.values()];
  const isSab = me?.role === 'saboteur';
  const m = game.meeting;
  const votesVisible = m && (game.phase === 'eject' || game.phase === 'end');
  const spectator = game.phase !== 'lobby' && !me?.inRound;
  // Living crew never learn where a tunnel user is (or that anyone is in a tunnel).
  const seesTunnels = isSab || spectator || me?.alive === false;
  const s = game.sabotage;
  return {
    phase: game.phase,
    endsIn: game.phaseEndsAt === null ? null : Math.max(0, game.phaseEndsAt - now),
    hostId: game.hostId,
    you: me ? {
      id: me.id,
      role: me.role,
      alive: me.alive,
      spectator,
      freezeIn: isSab ? Math.max(0, me.freezeReadyAt - now) : 0,
      sabotageIn: isSab ? Math.max(0, game.sabotageReadyAt - now) : 0,
      doorIn: isSab ? Math.max(0, (game.doorReadyAt ?? 0) - now) : 0,
      meetingCallsLeft: me.meetingCallsLeft,
      meetingIn: Math.max(0, (game.meetingReadyAt ?? 0) - now),
      // Each task shows its current station; a finished long task stays on its last one.
      tasks: me.tasks.map((t) => {
        const st = STATIONS.get(t.steps[Math.min(t.step, t.steps.length - 1)]);
        return { ...st, label: t.label ?? st.label, kind: t.kind, step: t.step, steps: t.steps.length, done: t.done };
      }),
      inTunnel: me.inTunnel,
      stunnedIn: Math.max(0, (me.stunnedUntil ?? 0) - now),
      frozenBy: (me.stunnedUntil ?? 0) > now ? pick(game.players.get(me.frozenBy)) : null,
      watching: me.watching,
      ejected: !!me.ejected,
      device: me.device ?? null,
      screen: me.device ? deviceData(game, me.device, now) : null,
    } : null,
    partners: isSab ? all.filter((p) => p !== me && p.role === 'saboteur').map((p) => p.name) : [],
    players: all.filter((p) => !p.inTunnel || p === me || seesTunnels).map((p) => ({
      id: p.id, name: p.name, color: p.color, look: p.look, x: r2(p.x), y: r2(p.y), alive: p.alive, connected: p.connected, inRound: p.inRound,
      inTunnel: p.inTunnel ? true : undefined,
    })),
    taskBar: taskTotals(game),
    sabotage: s ? { kind: s.kind, endsIn: Math.max(0, s.endsAt - now), fix: Math.min(1, s.holdMs / FIX_HOLD_MS) } : null,
    hatchFlaps: game.hatchFlaps.map((f) => f.hatchId),
    doorLocks: (game.doorLocks ?? []).map((l) => ({ room: l.room, doors: l.doors, endsIn: Math.max(0, l.until - now) })),
    taskFx: (game.taskFx ?? []).filter((f) => f.until > now).map((f) => f.stationId),
    // Lurkers (and spectators) chat with each other during play too.
    ghostChat: game.phase === 'play' && (spectator || me?.alive === false) ? (game.ghostChat ?? []).map(({ name, color, text }) => ({ name, color, text, ghost: true })) : null,
    cctvWatched: all.some((p) => p.watching && p.alive), // a lurker watching doesn't light the cameras
    settings: game.settings,
    frozenBlocks: game.frozenBlocks.map((b) => ({ ...b })),
    meeting: m ? {
      callerName: name(game, m.callerId),
      foundName: m.foundId ? name(game, m.foundId) : null,
      votedIds: [...m.votes.keys()],
      readyIds: [...m.ready],
      chat: m.chat.filter((c) => !c.ghost || !me?.inRound || !me.alive).map(({ id, name, color, text, ghost }) => ({ id, name, color, text, ghost })),
      // Anonymous votes: the counts show, never who cast them.
      votes: votesVisible ? [...m.votes.entries()].map(([v, t]) => [game.settings.anonymousVotes ? null : v, t]) : null,
    } : null,
    ejected: game.ejected ? { name: game.ejected.playerId ? name(game, game.ejected.playerId) : null, wasSaboteur: game.ejected.wasSaboteur } : null,
    winner: game.winner,
    saboteurNames: game.phase === 'end' ? all.filter((p) => p.role === 'saboteur').map((p) => p.name) : null,
    roster: game.phase === 'end' ? all.filter((p) => p.inRound && p.role).map((p) => ({ name: p.name, color: p.color, role: p.role, alive: p.alive })) : null,
  };
}
