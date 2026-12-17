// Every tunable number lives here. Shared by server and browser: no Node or DOM APIs.
export const PORT = 3000;
export const TICK_HZ = 20;
export const PLAYER_SPEED = 8; // units per second; ~23 s to cross the office
export const GHOST_SPEED = 9;
export const PLAYER_RADIUS = 0.6;
export const FREEZE_RANGE = 2.5;
export const REPORT_RANGE = 3;
export const TABLE_RANGE = 2; // gap between player circle and the meeting table's edge
export const VISION_RADIUS = 11;
export const FREEZE_COOLDOWN_MS = 25000;
export const REVEAL_MS = 3000;
export const DISCUSSION_MS = 45000;
export const VOTING_MS = 30000;
export const EJECT_MS = 4000;
export const END_MS = 6000;
export const MIN_PLAYERS = 4;
export const MAX_PLAYERS = 10;
export const NAME_MAX = 12;
export const COLORS = [
  '#e6194b', '#3cb44b', '#ffe119', '#4363d8', '#f58231',
  '#911eb4', '#42d4f4', '#f032e6', '#bfef45', '#fabed4',
];
