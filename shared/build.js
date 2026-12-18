// A fingerprint of what the server and the browsers must agree on: the map and the movement numbers.
// The server sends its own when a browser connects. A browser with a different one is talking to a
// server that still runs old code (it was not restarted after an update), so movement would fight it.
import { MAP, SOLIDS } from './map.js';
import { PLAYER_SPEED, GHOST_SPEED, PLAYER_RADIUS } from './constants.js';

const text = JSON.stringify([SOLIDS, MAP.width, MAP.height, PLAYER_SPEED, GHOST_SPEED, PLAYER_RADIUS]);
let h = 2166136261; // FNV-1a
for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
export const BUILD = (h >>> 0).toString(36);
