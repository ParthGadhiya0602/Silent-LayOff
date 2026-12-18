// Crew tasks: random stations per player, completion checks, and the shared task bar.
import { MAP } from '../shared/map.js';
import { USE_RANGE, TASK_FX_MS, tasksPerPlayer } from '../shared/constants.js';
import { checkWin } from './round.js';

function shuffled(list, rng) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// The round's common tasks: picked once, given to every player.
export const pickCommon = (settings, rng = Math.random) => shuffled(MAP.taskKinds.common, rng).slice(0, settings.commonTasks);

// A task is a list of stations done in order; short and common tasks have one.
export function pickTasks(players, settings, common, rng = Math.random) {
  const long = shuffled(MAP.taskKinds.long, rng).slice(0, settings.longTasks);
  const shorts = settings.shortTasks === 'auto' ? Math.max(1, tasksPerPlayer(players) - common.length - long.length) : settings.shortTasks;
  const one = (kind) => (id) => ({ id, kind, steps: [id], step: 0, done: false });
  return [
    ...common.map(one('common')),
    ...long.map((l) => ({ id: l.id, kind: 'long', label: l.label, steps: l.steps, step: 0, done: false })),
    ...shuffled(MAP.taskKinds.short, rng).slice(0, shorts).map(one('short')),
  ];
}

// A disconnected crew member's unfinished tasks drop out of the total, so they never block a task win.
export function taskTotals(game) {
  let done = 0;
  let total = 0;
  for (const p of game.players.values()) {
    if (!p.inRound || p.role !== 'crew') continue;
    for (const t of p.tasks) { // every step of a long task counts
      done += t.step;
      total += p.connected ? t.steps.length : t.step;
    }
  }
  return { done, total };
}

export function completeTask(game, playerId, stationId, now) {
  const p = game.players.get(playerId);
  if (game.phase !== 'play' || !p || !p.inRound || p.role !== 'crew' || p.inTunnel) return false;
  const task = p.tasks.find((t) => !t.done && t.steps[t.step] === stationId);
  const station = MAP.stations.find((s) => s.id === stationId);
  if (!task || !station || Math.hypot(station.x - p.x, station.y - p.y) > USE_RANGE) return false;
  task.step += 1;
  task.done = task.step === task.steps.length;
  // A living crew member finishing a visual task lights a beam everyone nearby sees; imposters can't fake it.
  if (p.alive && game.settings.visualTasks && MAP.taskKinds.visual.includes(stationId)) {
    game.taskFx = [...(game.taskFx ?? []).filter((f) => f.until > now && f.stationId !== stationId), { stationId, until: now + TASK_FX_MS }];
  }
  checkWin(game, now);
  return true;
}
