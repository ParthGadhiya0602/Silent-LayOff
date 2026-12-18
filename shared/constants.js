// Every tunable number lives here. Shared by server and browser: no Node or DOM APIs.
export const PORT = 3100;
export const TICK_HZ = 20;
export const PLAYER_SPEED = 10; // units per second; ~13 s to cross the office, ~2.7 s across the screen
export const GHOST_SPEED = 12; // 1.2× the living
export const PLAYER_RADIUS = 0.45; // collision circle; smaller than the body so you squeeze past furniture
export const FREEZE_RANGE = 2.5;
export const REPORT_RANGE = 3;
export const TABLE_RANGE = 2; // gap between player circle and the stand-up desk's edge
export const VISION_RADIUS = 8;
export const FREEZE_COOLDOWN_MS = 25000;
export const REVEAL_MS = 3000;
export const DISCUSSION_MS = 45000;
export const VOTING_MS = 30000;
export const EJECT_MS = 4000;
export const END_MS = 6000;
export const USE_RANGE = 1.8; // stations, hatches, panels and the CCTV desk
// Fewer tasks each in bigger games, so the task bar fills in about the same time.
export const tasksPerPlayer = (players) => (players <= 5 ? 4 : players <= 8 ? 3 : 2);
export const SABOTAGE_COOLDOWN_MS = 30000;
export const BLACKOUT_MS = 45000;
export const OVERHEAT_MS = 30000;
export const FIX_HOLD_MS = 2000;
export const BLACKOUT_VISION = 1 / 3; // crew vision radius multiplier during a blackout
export const HATCH_FLAP_MS = 1000;
export const FREEZE_STUN_MS = 2500; // the freeze screen; the new ghost can't move until it ends
export const SETTING_CHOICES = {
  saboteurs: ['auto', 1, 2, 3],
  freezeCooldownMs: [15000, 25000, 35000],
  discussionMs: [30000, 45000, 60000],
  crewVision: [0.5, 0.75, 1, 1.25, 1.5], // times VISION_RADIUS
  imposterVision: [1, 1.25, 1.5, 2],
  meetings: [0, 1, 2, 3], // emergency meetings each player may call per round
  meetingCooldownMs: [0, 15000, 30000], // after the round starts and after each meeting
  anonymousVotes: [false, true],
  commonTasks: [0, 1, 2],
  longTasks: [0, 1, 2, 3],
  shortTasks: ['auto', 1, 2, 3, 4, 5], // auto: fewer each in bigger games
  visualTasks: [true, false],
};
export const DEFAULT_SETTINGS = {
  saboteurs: 'auto', freezeCooldownMs: 25000, discussionMs: 45000, crewVision: 1, imposterVision: 1.5,
  meetings: 1, meetingCooldownMs: 15000, anonymousVotes: false,
  commonTasks: 1, longTasks: 1, shortTasks: 'auto', visualTasks: true,
};
export const TASK_FX_MS = 2500;
export const DOOR_LOCK_MS = 10000;
export const DOOR_COOLDOWN_MS = 25000;
export const MIN_PLAYERS = 4;
export const MAX_PLAYERS = 15;
export const NAME_MAX = 12;
export const CHAT_MAX = 120; // characters per meeting chat message
export const CHAT_GAP_MS = 700; // minimum time between one player's messages
// Character looks each player picks in the lobby. The first choice of each is the default.
export const LOOK_CHOICES = {
  skin: ['#f1c27d', '#f6d7b0', '#d9a066', '#b5774a', '#8d5524', '#5c3a21'],
  hair: ['short', 'long', 'bun', 'spiky', 'bald'],
  hairColor: ['#2b1d14', '#111111', '#6b4226', '#d6b25e', '#b5532a', '#9a9a9a', '#4a6ee0', '#e05ab0'],
  hat: ['none', 'cap', 'beanie', 'headphones', 'party'],
  extra: ['none', 'glasses', 'shades', 'tie'],
};
export const DEFAULT_LOOK = Object.fromEntries(Object.entries(LOOK_CHOICES).map(([k, v]) => [k, v[0]]));

export const COLORS = [
  "#e6194b",
  "#3cb44b",
  "#ffe119",
  "#4363d8",
  "#f58231",
  "#911eb4",
  "#42d4f4",
  "#f032e6",
  "#bfef45",
  "#fabed4",
  "#9a6324",
  "#aaffc3",
  "#808000",
  "#f5f5f5",
  "#7f7f9f",
];
