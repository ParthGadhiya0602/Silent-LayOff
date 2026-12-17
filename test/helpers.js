import { createGame, addPlayer } from '../game/state.js';

// Lobby with players p1..pn on sockets s1..sn; p1 joined first.
export function lobbyWith(n, now = 0) {
  const g = createGame();
  for (let i = 1; i <= n; i++) addPlayer(g, `p${i}`, `s${i}`, now + i);
  return g;
}

export const saboteurs = (g) => [...g.players.values()].filter((p) => p.role === 'saboteur');
export const crew = (g) => [...g.players.values()].filter((p) => p.role === 'crew');
