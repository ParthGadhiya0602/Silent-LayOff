// Crew tasks: random stations per player, completion checks, and the shared task bar.
import { MAP } from '../shared/map.js';
import { USE_RANGE, tasksPerPlayer } from '../shared/constants.js';
import { checkWin } from './round.js';

export function pickTasks(players, rng = Math.random) {
  const ids = MAP.stations.map((s) => s.id);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids.slice(0, tasksPerPlayer(players)).map((id) => ({ id, done: false }));
}

// A disconnected crew member's unfinished tasks drop out of the total, so they never block a task win.
export function taskTotals(game) {
  let done = 0;
  let total = 0;
  for (const p of game.players.values()) {
    if (!p.inRound || p.role !== 'crew') continue;
    for (const t of p.tasks) {
      if (t.done) done += 1;
      if (t.done || p.connected) total += 1;
    }
  }
  return { done, total };
}

export function completeTask(game, playerId, stationId, now) {
  const p = game.players.get(playerId);
  if (game.phase !== 'play' || !p || !p.inRound || p.role !== 'crew' || p.inTunnel) return false;
  const task = p.tasks.find((t) => t.id === stationId && !t.done);
  const station = MAP.stations.find((s) => s.id === stationId);
  if (!task || !station || Math.hypot(station.x - p.x, station.y - p.y) > USE_RANGE) return false;
  task.done = true;
  checkWin(game, now);
  return true;
}
