import { createGame, addPlayer } from '../game/state.js';
import { startRound } from '../game/round.js';

// Lobby with players p1..pn on sockets s1..sn; p1 joined first.
export function lobbyWith(n, now = 0) {
  const g = createGame();
  for (let i = 1; i <= n; i++) addPlayer(g, `p${i}`, `s${i}`, now + i);
  return g;
}

export const saboteurs = (g) => [...g.players.values()].filter((p) => p.role === 'saboteur');
export const crew = (g) => [...g.players.values()].filter((p) => p.role === 'crew');

// Started round with phase forced to 'play' (skips the reveal screen and the meeting-button cooldown).
export function startedGame(n, now = 0) {
  const g = lobbyWith(n, now);
  startRound(g, 'p1', now);
  g.phase = 'play';
  g.phaseEndsAt = null;
  g.meetingReadyAt = now;
  return g;
}
