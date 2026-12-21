// The How to play page: fills in the default numbers and draws the office from the real map data.
import { MAP } from '/shared/map.js';
import { ICON } from './icons.js';
import { DEFAULT_SETTINGS as S, VOTING_MS, DOOR_LOCK_MS, OVERHEAT_MS, BLACKOUT_MS, FIX_HOLD_MS, MAX_PLAYERS } from '/shared/constants.js';

const values = {
  max: MAX_PLAYERS, mute: S.freezeCooldownMs / 1000, discuss: S.discussionMs / 1000, vote: VOTING_MS / 1000,
  standups: S.meetings, standupCd: S.meetingCooldownMs / 1000, door: DOOR_LOCK_MS / 1000,
  crunch: OVERHEAT_MS / 1000, wifi: BLACKOUT_MS / 1000, fix: FIX_HOLD_MS / 1000,
};
for (const el of document.querySelectorAll('[data-k]')) el.textContent = values[el.dataset.k];

const rect = (r, cls, fill = '') => `<rect class="${cls}" x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" ${fill}/>`;
const dot = (p, color, r = 0.7) => `<circle cx="${p.x}" cy="${p.y}" r="${r}" fill="${color}" stroke="#000" stroke-width="0.15"/>`;
const svg = document.getElementById('office');
svg.setAttribute('viewBox', `-1 -1 ${MAP.width + 2} ${MAP.height + 2}`);
svg.innerHTML = [
  ...MAP.rooms.map((r) => rect(r, 'room')),
  rect(MAP.table, '', 'fill="#c9c4b8"'),
  ...MAP.walls.map((w) => rect(w, 'wall')),
  // Names along each room's top edge; Production's top is shared with the small rooms, so its name sits mid-floor.
  ...MAP.rooms.filter((r) => r.name).map((r) => (r.id === 'production'
    ? `<text x="${r.x + 17}" y="${r.y + r.h / 2 - 3}">${r.name}</text>`
    : `<text x="${r.x + r.w / 2}" y="${r.y + 2}">${r.name}</text>`)),
  ...MAP.hatches.map((h) => `<rect x="${h.x - 0.6}" y="${h.y - 0.4}" width="1.2" height="0.8" fill="#6b7090" stroke="#000" stroke-width="0.12"/>`),
  ...MAP.stations.map((s) => dot(s, '#ffd34a')),
  ...[MAP.cctvDesk, ...Object.values(MAP.devices)].map((p) => dot(p, '#4aa3ff', 0.85)),
  ...Object.values(MAP.panels).map((p) => dot(p, '#ff3344', 0.85)),
].join('');

// The round-button icons, the same drawings the game uses.
for (const el of document.querySelectorAll('[data-icon]')) el.innerHTML = ICON[el.dataset.icon];
