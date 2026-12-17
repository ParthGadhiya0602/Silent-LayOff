// The per-player snapshot sent every tick. Crew never receive other players' roles.
const name = (game, id) => game.players.get(id)?.name ?? null;

export function viewFor(game, playerId, now) {
  const me = game.players.get(playerId);
  const all = [...game.players.values()];
  const isSab = me?.role === 'saboteur';
  const m = game.meeting;
  const votesVisible = m && (game.phase === 'eject' || game.phase === 'end');
  return {
    phase: game.phase,
    endsIn: game.phaseEndsAt === null ? null : Math.max(0, game.phaseEndsAt - now),
    hostId: game.hostId,
    you: me ? {
      id: me.id,
      role: me.role,
      alive: me.alive,
      spectator: game.phase !== 'lobby' && !me.inRound,
      freezeIn: isSab ? Math.max(0, me.freezeReadyAt - now) : 0,
      meetingCallsLeft: me.meetingCallsLeft,
    } : null,
    partners: isSab ? all.filter((p) => p !== me && p.role === 'saboteur').map((p) => p.name) : [],
    players: all.map((p) => ({
      id: p.id, name: p.name, color: p.color, x: p.x, y: p.y, alive: p.alive, connected: p.connected, inRound: p.inRound,
    })),
    frozenBlocks: game.frozenBlocks.map((b) => ({ ...b })),
    meeting: m ? {
      callerName: name(game, m.callerId),
      foundName: m.foundId ? name(game, m.foundId) : null,
      votedIds: [...m.votes.keys()],
      votes: votesVisible ? [...m.votes.entries()] : null,
    } : null,
    ejected: game.ejected ? { name: game.ejected.playerId ? name(game, game.ejected.playerId) : null, wasSaboteur: game.ejected.wasSaboteur } : null,
    winner: game.winner,
    saboteurNames: game.phase === 'end' ? all.filter((p) => p.role === 'saboteur').map((p) => p.name) : null,
  };
}
