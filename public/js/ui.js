// HTML overlays on top of the 3D view. Rebuilt from the latest view; skipped when nothing changed.
import { COLORS, LOOK_CHOICES, MIN_PLAYERS, MAX_PLAYERS, VOTING_MS, USE_RANGE, SETTING_CHOICES, FREEZE_RANGE, REPORT_RANGE, TABLE_RANGE, PLAYER_RADIUS } from '/shared/constants.js';
import { MAP } from '/shared/map.js';
import { circleRectOverlap } from '/shared/collision.js';
import { isMuted } from './sound.js';
import { feedRects } from './cctv.js';

const root = document.getElementById('ui');
let lastHtml = '';

// The guide opens in its own tab, so the game keeps running behind it.
const HELP_LINK = '<a class="helplink" href="/help.html" target="_blank" rel="noopener">How to play</a>';
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const secs = (ms) => (ms === null ? '' : `${Math.ceil(ms / 1000)}s`);
// Line icons (24×24, drawn with currentColor) for the round buttons.
const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICON = {
  help: svg('<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5v.01"/>'),
  map: svg('<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14"/>'),
  soundOn: svg('<path d="M4 9h4l5-4v14l-5-4H4zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/>'),
  soundOff: svg('<path d="M4 9h4l5-4v14l-5-4H4zM16 9l5 6M21 9l-5 6"/>'),
  full: svg('<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>'),
  exitFull: svg('<path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5"/>'),
  end: svg('<circle cx="12" cy="12" r="9"/><rect x="8.5" y="8.5" width="7" height="7"/>'),
  use: svg('<path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V12M11 11V4.5a1.5 1.5 0 0 1 3 0V12M14 11.5V6a1.5 1.5 0 0 1 3 0v7c0 4-2.5 7-6 7-2.5 0-4-1.2-5.5-3.5L4 13.8a1.5 1.5 0 0 1 2.5-1.6L8 14"/>'),
  report: svg('<path d="M3 10v4h3l9 5V5L6 10zM6 14l1.5 5h3L9 15.5M18 9a3 3 0 0 1 0 6"/>'),
  mute: svg('<path d="M12 2v20M3.3 7l17.4 10M20.7 7L3.3 17M9 4l3 2 3-2M9 20l3-2 3 2"/>'),
  wifi: svg('<path d="M2 8.5a15 15 0 0 1 20 0M5 12a10 10 0 0 1 14 0M8.5 15.5a5 5 0 0 1 7 0M12 19h.01M3 3l18 18"/>'),
  crunch: svg('<circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M9 2h6"/>'),
  badge: svg('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
};
// A round action button: icon, label, and the keyboard key (hidden on phones).
const act = (cls, action, icon, label, key, enabled = true, arg) =>
  `<button class="act ${cls}" data-action="${action}"${arg ? ` data-arg="${arg}"` : ''} ${enabled ? '' : 'disabled'}>${icon}<span>${label}</span>${key ? `<kbd>${key}</kbd>` : ''}</button>`;
const tool = (attrs, icon, label) => `<button class="tool" ${attrs} title="${label}" aria-label="${label}">${icon}</button>`;

const swatch = (color) => `<span class="swatch" style="background:${esc(color)}"></span>`;
const ERRORS = {
  'name-invalid': 'Use 1–12 characters.',
  'name-taken': 'Someone is already playing with that name.',
  'room-full': `The office is full (${MAX_PLAYERS} players).`,
  'code-wrong': 'Wrong room code. Ask the host for it.',
  'already-joined': 'Already joined.',
  'room-invalid': 'Pick a floor.',
  'host-taken': 'This floor already has a host. Pick another floor.',
  'name-reserved': 'That name is reserved. Pick another.',
};

const DEVICE_NAMES = { admin: 'Admin', vitals: 'Vitals', doorlog: 'Door log' };

// Which buttons the local player can use right now (the server checks again).
// `use` is what E / the Use button does: climb out, report, enter a hatch, open a task, cameras, meeting.
export function abilities(view) {
  const you = view?.you;
  const me = you && view.players.find((p) => p.id === you.id);
  const none = { report: false, meeting: false, freeze: false, hatch: false, task: null, cctv: false, device: null, use: null };
  if (!me || view.phase !== 'play' || you.spectator) return none;
  const near = (p, r) => Math.hypot(p.x - me.x, p.y - me.y) <= r;
  const sab = you.role === 'saboteur';
  const task = you.tasks.find((t) => !t.done && near(t, USE_RANGE)) ?? null;
  const cctv = near(MAP.cctvDesk, USE_RANGE);
  const device = Object.keys(MAP.devices).find((k) => near(MAP.devices[k], USE_RANGE)) ?? null;
  // Lurkers can still do tasks and use the cameras and info screens, nothing else.
  if (!you.alive) {
    return { ...none, task, cctv, device, use: task ? { kind: 'task', label: 'Task' } : cctv ? { kind: 'cctv', label: 'Cameras' } : device ? { kind: 'device', label: DEVICE_NAMES[device] } : null };
  }
  if (you.inTunnel) return { ...none, use: { kind: 'out', label: 'Climb out' } };
  const can = {
    report: view.frozenBlocks.some((b) => near(b, REPORT_RANGE)),
    meeting: you.meetingCallsLeft > 0 && you.meetingIn === 0 && view.sabotage?.kind !== 'overheat' && circleRectOverlap(me.x, me.y, PLAYER_RADIUS + TABLE_RANGE, MAP.table),
    freeze: sab && you.freezeIn === 0 &&
      view.players.some((p) => p.id !== me.id && p.inRound && p.alive && !p.inTunnel && !view.partners.includes(p.name) && near(p, FREEZE_RANGE)),
    hatch: sab && MAP.hatches.some((h) => near(h, USE_RANGE)),
    task,
    cctv,
    device,
  };
  can.use = can.report ? { kind: 'report', label: 'Report' }
    : can.hatch ? { kind: 'hatch', label: 'Hatch' }
    : can.task ? { kind: 'task', label: 'Task' }
    : can.cctv ? { kind: 'cctv', label: 'Cameras' }
    : can.device ? { kind: 'device', label: DEVICE_NAMES[can.device] }
    : can.meeting ? { kind: 'meeting', label: 'Call stand-up' }
    : null;
  return can;
}

// Floor picker: players on each floor and whether its game has started. Updated in place once a second.
export function roomList(state) {
  return (state.rooms ?? []).map((r) => `<button type="button" class="room ${r.id === state.room ? 'on' : ''}" data-action="pickRoom" data-arg="${r.id}">
      <b>${esc(r.name)}</b><span>${r.players} player${r.players === 1 ? '' : 's'}</span>
      <span class="${r.started ? 'busy' : 'open'}">${r.started ? 'Game on: join to watch' : r.hasHost ? 'Waiting to start' : 'No host yet: a host must join to start'}</span></button>`).join('');
}

const FS_OK = document.fullscreenEnabled && matchMedia('(pointer: coarse)').matches;

function joinScreen(state) {
  return `<div class="center"><form class="panel join" data-form="join">
    <div class="title"><h1>SILENT LAYOFFS</h1><h2>The Corporate Survival Game</h2></div>
    <input name="name" maxlength="12" placeholder="Your name" value="${esc(state.name)}" autocomplete="off" autofocus>
    ${state.needsCode?.room || state.needsCode?.host ? `<input name="code" maxlength="24" placeholder="${state.needsCode.room ? 'Code' : 'Code (optional)'}" value="${esc(state.code ?? '')}" autocomplete="off">` : ''}
    <div class="roomlist">${roomList(state)}</div>
    <button type="submit">Join</button>
    <div class="error">${esc(ERRORS[state.joinError] ?? state.joinError ?? '')}</div>
    ${HELP_LINK}
  </form></div>`;
}

const SETTING_LABELS = {
  saboteurs: ['Quiet quitters', (v) => (v === 'auto' ? 'Auto' : v)],
  freezeCooldownMs: ['Mute cooldown', (v) => `${v / 1000}s`],
  discussionMs: ['Discussion', (v) => `${v / 1000}s`],
  crewVision: ['Grinder vision', (v) => `${v}×`],
  imposterVision: ['Quitter vision', (v) => `${v}×`],
  meetings: ['Stand-ups each', (v) => v],
  meetingCooldownMs: ['Stand-up cooldown', (v) => `${v / 1000}s`],
  anonymousVotes: ['Anonymous votes', (v) => (v ? 'On' : 'Off')],
  commonTasks: ['Common tasks', (v) => v],
  longTasks: ['Long tasks', (v) => v],
  shortTasks: ['Short tasks', (v) => (v === 'auto' ? 'Auto' : v)],
  visualTasks: ['Visual tasks', (v) => (v ? 'On' : 'Off')],
};
function settingsBlock(view, isHost) {
  return Object.entries(SETTING_CHOICES).map(([key, choices]) => {
    const [label, fmt] = SETTING_LABELS[key];
    const now = view.settings[key];
    if (!isHost) return `<div class="muted">${label}: <b>${fmt(now)}</b></div>`;
    return `<div class="setting"><span class="muted">${label}</span>${choices.map((c) =>
      `<button class="${c === now ? 'chosen' : ''}" data-action="setting" data-arg="${key}|${c}">${fmt(c)}</button>`).join('')}</div>`;
  }).join('');
}

// Host settings in a pop-up over the Break Room; everyone else sees them read-only.
const settingsPopup = (view, isHost) => `<div class="modal" data-action="settings"><div class="panel settingspop" data-action="stay">
    <div class="maphead"><b>${isHost ? 'Game settings' : 'Game settings (the host picks these)'}</b><button data-action="settings">Done</button></div>
    <div class="settings">${settingsBlock(view, isHost)}</div>
  </div></div>`;

function lobby(view, state) {
  const connected = view.players.filter((p) => p.connected);
  const host = view.players.find((p) => p.id === view.hostId);
  const isHost = view.hostId === view.you.id;
  const mine = view.players.find((p) => p.id === view.you.id)?.color;
  const taken = new Set(view.players.map((p) => p.color));
  const colors = COLORS.map((c) => `<button style="background:${c}" class="${c === mine ? 'mine' : ''}" data-action="color" data-arg="${c}" ${taken.has(c) && c !== mine ? 'disabled' : ''} aria-label="colour ${c}"></button>`).join('');
  const start = isHost
    ? `<button data-action="start" ${connected.length < MIN_PLAYERS ? 'disabled' : ''}>Start</button>
       ${connected.length < MIN_PLAYERS ? `<div class="muted">Need ${MIN_PLAYERS}+ players</div>` : ''}`
    : host?.connected
      ? `<div class="muted">Waiting for ${esc(host.name)} to start…</div>`
      : '<div class="nohost">A host is needed to start the game. Waiting for the host to join…</div>';
  return `<div class="panel lobby">
    <h1>SILENT LAYOFFS</h1>
    <div class="floor">${esc(view.room ?? '')} <button class="small" data-action="leave">Change floor</button></div>
    ${HELP_LINK}
    <div class="muted">Invite link: <b>${esc(view.joinUrl ?? location.origin)}</b></div>
    <h2 style="margin-top:12px">Players ${connected.length}/${MAX_PLAYERS}</h2>
    <ul>${connected.map((p) => `<li>${swatch(p.color)} ${esc(p.name)}${p.id === view.hostId ? ' <span class="muted">(host)</span>' : ''}${p.id === view.you.id ? ' <span class="muted">(you)</span>' : ''}</li>`).join('')}</ul>
    <button class="settingsbtn" data-action="customise">Customise your character</button>
    <button class="settingsbtn" data-action="settings">${isHost ? 'Game settings' : 'View settings'}</button>
    ${start}
    <div class="muted" style="margin-top:10px">You're in the Break Room. Walk around: WASD / arrows, or drag on the left of the screen.</div>
  </div>${state.settings ? settingsPopup(view, isHost) : ''}${state.customise ? customisePopup(view, colors) : ''}`;
}

const LOOK_LABELS = {
  skin: 'Skin', hair: 'Hair', hairColor: 'Hair colour', hat: 'Hat', extra: 'Extra',
  short: 'Short', long: 'Long', bun: 'Bun', spiky: 'Spiky', bald: 'Bald',
  none: 'None', cap: 'Cap', beanie: 'Beanie', headphones: 'Headphones', party: 'Party hat',
  glasses: 'Glasses', shades: 'Shades', tie: 'Tie',
};
// Character pop-up: sits at the side, without dimming, so you can watch your character change.
function customisePopup(view, colors) {
  const look = view.players.find((p) => p.id === view.you.id)?.look ?? {};
  const rows = Object.entries(LOOK_CHOICES).map(([key, opts]) => {
    const swatches = key === 'skin' || key === 'hairColor';
    const btns = opts.map((v) => `<button class="${v === look[key] ? 'on' : ''}${swatches ? ' dot' : ''}" ${swatches ? `style="background:${v}" aria-label="${LOOK_LABELS[key]} ${v}"` : ''} data-action="look" data-arg="${key}|${v}">${swatches ? '' : LOOK_LABELS[v]}</button>`).join('');
    return `<div class="row"><span>${LOOK_LABELS[key]}</span><div class="opts">${btns}</div></div>`;
  }).join('');
  return `<div class="modal side" data-action="customise"><div class="panel settingspop lookpop" data-action="stay">
      <div class="maphead"><b>Your character</b><button data-action="customise">Done</button></div>
      <div class="muted">Shirt colour</div><div class="colors">${colors}</div>
      <div class="settings">${rows}</div>
    </div></div>`;
}

function reveal(view) {
  const sab = view.you.role === 'saboteur';
  return `<div class="center"><div class="reveal">
    <div class="muted">You are</div>
    <div class="role ${sab ? 'saboteur' : 'crew'}">${sab ? 'QUIET QUITTER' : 'GRINDER'}</div>
    <div class="muted">${sab
      ? (view.partners.length ? `Partner: ${esc(view.partners.join(', '))}` : 'Look busy, mute the grinders. Don\'t get caught.')
      : 'Hit your targets and find the quiet quitter before the whole office is muted.'}</div>
  </div></div>`;
}

const ROOM_NAMES = new Map(MAP.rooms.map((r) => [r.id, r.name]));

function taskBar(view) {
  const { done, total } = view.taskBar;
  const pct = total ? Math.round((done / total) * 100) : 0;
  return `<div class="panel taskbar"><span>QUARTERLY TARGETS</span><div class="bar"><div style="width:${pct}%"></div></div><span>${pct}%</span></div>`;
}

function sabotageAlert(view) {
  const s = view.sabotage;
  if (!s) return '';
  const text = s.kind === 'blackout'
    ? 'WI-FI DOWN: reset the router in the Pantry'
    : 'DEADLINE CRUNCH: two players stand on both Server Room panels';
  return `<div class="panel alert"><b>${text}</b><span class="timer">${secs(s.endsIn)}</span>
    ${s.fix > 0 ? `<div class="bar fix"><div style="width:${Math.round(s.fix * 100)}%"></div></div>` : ''}</div>`;
}

function taskList(you, hidden) {
  const sab = you.role === 'saboteur';
  const head = `<button class="taskhead" data-action="toggleTasks">${sab ? 'Fake tasks' : 'Tasks'} ${hidden ? '▸' : '▾'}</button>`;
  if (hidden) return `<div class="panel tasks">${head}</div>`;
  return `<div class="panel tasks">${head}${you.tasks.map((t) =>
    `<div class="${t.done ? 'done' : ''}">${t.done ? '✔' : '•'} ${esc(t.label)}${t.steps > 1 ? ` (${Math.min(t.step + 1, t.steps)}/${t.steps})` : ''}
      <span class="muted">${esc(ROOM_NAMES.get(t.room) ?? '')}${t.kind === 'common' ? ' · everyone' : ''}</span></div>`).join('')}</div>`;
}

function taskScreen(task) {
  let body;
  if (task.game === 'cables') {
    const col = (side, list) => list.map((c, i) => {
      const done = task.links.includes(c);
      const sel = side === 'L' && task.sel === i;
      return `<button class="cable ${sel ? 'chosen' : ''}" style="background:${c}" data-action="cable${side}" data-arg="${i}" ${done ? 'disabled' : ''}>${done ? '✔' : ''}</button>`;
    }).join('');
    body = `<div class="muted">Tap a cable on the left, then the same colour on the right.</div>
      <div class="cables"><div>${col('L', task.left)}</div><div>${col('R', task.right)}</div></div>`;
  } else if (task.game === 'code') {
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0'].map((k) =>
      `<button data-action="key" data-arg="${k}">${k}</button>`).join('');
    body = `<div class="muted">Type this code:</div><div class="code">${task.code}</div>
      <div class="code typed">${task.typed.padEnd(4, '_')}</div><div class="keypad">${keys}</div>`;
  } else {
    const pct = task.holdStart ? Math.min(100, Math.round(((performance.now() - task.holdStart) / 3000) * 100)) : 0;
    body = `<div class="muted">Hold the button until the bar is full. Let go early and it resets.</div>
      <div class="bar hold"><div style="width:${pct}%"></div></div>
      <button class="holdbtn" data-action="holdStart">Hold</button>`;
  }
  return `<div class="center"><div class="panel minigame">
    <h2>${esc(task.label)}</h2>${body}
    <button data-action="closeTask" style="margin-top:12px">Close</button>
  </div></div>`;
}

// Six feeds that tile the office exactly (tap one to enlarge it, tap again to go back); frames match renderer feeds().
function cctvScreen(state) {
  const frames = feedRects(innerWidth, innerHeight, state.camZoom).map((f) => `
    <div class="camframe clickable" data-action="camZoom" data-arg="${f.i}" style="left:${f.x}px;top:${f.y}px;width:${f.w}px;height:${f.h}px">
      <span class="camlabel">● ${esc(MAP.cameras[f.i].label)}</span>
      ${state.camZoom === null ? '' : '<span class="camhint">Tap to see all cameras</span>'}
    </div>`).join('');
  return frames + '<div class="actions"><button data-action="cctvOff">Close cameras <small>E</small></button></div>';
}

// The office map: rooms, the stand-up desk, you, your unfinished tasks, and sabotage fix points.
function mapScreen(view) {
  const you = view.you;
  const me = view.players.find((p) => p.id === you.id);
  const rect = (r, cls) => `<rect class="${cls}" x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}"/>`;
  const rooms = MAP.rooms.map((r) => rect(r, 'room')).join('');
  const names = MAP.rooms.filter((r) => r.name)
    .map((r) => `<text x="${r.x + r.w / 2}" y="${r.y + r.h / 2}">${esc(r.name)}</text>`).join('');
  const walls = MAP.walls.map((w) => rect(w, 'wall')).join('');
  const tasks = you.tasks.filter((t) => !t.done).map((t) => `<g class="task"><circle cx="${t.x}" cy="${t.y}" r="1.1"/><text x="${t.x}" y="${t.y + 0.5}">!</text></g>`).join('');
  const fixes = !view.sabotage ? ''
    : (view.sabotage.kind === 'blackout' ? [MAP.panels.breaker] : [MAP.panels.heatA, MAP.panels.heatB])
      .map((p) => `<circle class="fix" cx="${p.x}" cy="${p.y}" r="1.4"/>`).join('');
  const hatches = you.role === 'saboteur' ? MAP.hatches.map((h) => `<rect class="hatch" x="${h.x - 0.55}" y="${h.y - 0.55}" width="1.1" height="1.1"/>`).join('') : '';
  // Always white with a YOU label: your own colour could be red, which the map uses for sabotage.
  const dot = me ? `<g class="youpin"><circle class="youring" cx="${me.x}" cy="${me.y}" r="2.2"/><circle class="you" cx="${me.x}" cy="${me.y}" r="1.05"/><text x="${me.x}" y="${me.y - 2.8}">YOU</text></g>` : '';
  return `<div class="panel mapview">
    <div class="maphead"><b>Office map</b>
      <span class="muted"><span class="key youkey">●</span> you · <span class="key task">!</span> your tasks${view.sabotage ? ' · <span class="key fix">●</span> fix here' : ''} · <span class="key table">■</span> stand-up table</span>
      <button data-action="map">Close <small>M</small></button></div>
    <svg viewBox="-1 -1 ${MAP.width + 2} ${MAP.height + 2}">${rooms}${rect(MAP.table, 'table')}${walls}${names}${hatches}${tasks}${fixes}${dot}</svg>
  </div>`;
}

const VITAL_LABELS = { alive: 'OK', frozen: 'MUTED', ejected: 'LET GO', disconnected: 'DISCONNECTED' };
const ago = (ms) => (ms < 60000 ? `${Math.floor(ms / 1000)}s ago` : `${Math.floor(ms / 60000)}m ago`);

// Admin, Vitals and Door log: the data comes from the server only while the screen is open.
function deviceScreen(view) {
  const { device, screen } = view.you;
  let body = '';
  if (device === 'admin') {
    const rect = (r, cls) => `<rect class="${cls}" x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}"/>`;
    const named = MAP.rooms.filter((r) => r.name);
    // Grey blips, one per person in the room, in rows under the room name.
    const blips = named.map((r) => Array.from({ length: screen?.[r.id] ?? 0 }, (_, i) =>
      `<circle class="blip" cx="${r.x + r.w / 2 + ((i % 5) - 2) * 2.2}" cy="${r.y + r.h / 2 + 2.4 + Math.floor(i / 5) * 2.2}" r="0.9"/>`).join('')).join('');
    body = `<svg viewBox="-1 -1 ${MAP.width + 2} ${MAP.height + 2}">${MAP.rooms.map((r) => rect(r, 'room')).join('')}${MAP.walls.map((w) => rect(w, 'wall')).join('')}
      ${named.map((r) => `<text x="${r.x + r.w / 2}" y="${r.y + r.h / 2}">${esc(r.name)}</text>`).join('')}${blips}</svg>`;
  } else if (device === 'vitals') {
    body = `<div class="vitals">${(screen ?? []).map((p) => `<div class="vital ${p.status}">${swatch(p.color)} ${esc(p.name)}
      <span class="line"></span><b>${VITAL_LABELS[p.status]}</b></div>`).join('')}</div>`;
  } else {
    body = `<div class="doorlog">${(screen ?? []).length ? screen.map((e) => `<div>${swatch(e.color)} ${esc(e.sensor)} <span class="muted">${ago(e.ago)}</span></div>`).join('')
      : '<div class="muted">No one has passed a sensor yet.</div>'}</div>`;
  }
  return `<div class="center"><div class="panel device dev-${device}">
    <div class="maphead"><b>${DEVICE_NAMES[device]}</b><span class="muted">${device === 'admin' ? 'People in each room, live' : device === 'vitals' ? 'Every player\'s status' : 'Who walked through a door, by colour'}</span>
      <button data-action="deviceOff">Close <small>E</small></button></div>${body}
  </div></div>`;
}

// Everyone in the round sees when the cameras are on, like the blinking camera lights.
// A red recording frame around the whole screen plus a big banner, so nobody misses it.
const camWarning = (view) => (view.cctvWatched && !view.you.watching
  ? '<div class="recframe"></div><div class="panel camwarn"><span class="rec">● REC</span> CAMERAS ON <small>Someone is watching the cameras</small></div>'
  : '');

// A blocky character for the cutscenes, in a player's colour.
const figure = (p, cls = '') => (p ? `<div class="figure ${cls}"><div class="head"></div><div class="body" style="background:${esc(p.color)}"></div></div>` : '');

// The victim's freeze cutscene (plays once while they are stunned): the imposter fires a freeze beam
// and the victim locks into ice. Every step is a CSS animation with its own delay.
function frozenScreen(view) {
  const you = view.you;
  const mine = view.players.find((p) => p.id === you.id);
  const flakes = Array.from({ length: 14 }, (_, i) => `<span class="flake" style="--a:${i * 26}deg;--d:${60 + (i % 4) * 25}px">✱</span>`).join('');
  return `<div class="freeze-scene">
    <div class="fz-streaks"></div>
    <div class="fz-stage">
      ${figure(you.frozenBy, 'fz-imp')}
      <div class="fz-beam" style="--c:${esc(you.frozenBy?.color ?? '#8fe9ff')}"></div>
      <div class="fz-victim">${figure(mine)}<div class="fz-ice"></div>
        <svg class="fz-cracks" viewBox="0 0 100 100"><path d="M50 0 L44 30 L58 46 L40 70 L52 100 M44 30 L20 38 M58 46 L84 40 M40 70 L18 86"/></svg>${flakes}</div>
    </div>
    <div class="fz-title">MUTED</div>
    <div class="fz-sub">${you.frozenBy ? `${esc(you.frozenBy.name)} muted you. ` : ''}You're a lurker now: float through walls${you.role === 'saboteur' ? '' : ' and finish your tasks'}, and stay quiet in the room!</div>
  </div>`;
}

function hud(view, state, tools) {
  const you = view.you;
  if (you.spectator) return spectatorBanner() + taskBar(view) + sabotageAlert(view);
  if (you.watching) return cctvScreen(state) + sabotageAlert(view);
  if (you.device) return deviceScreen(view) + sabotageAlert(view) + camWarning(view);
  if (state.task) return taskScreen(state.task) + sabotageAlert(view) + camWarning(view);
  if (you.stunnedIn > 0) return frozenScreen(view);
  const sab = you.role === 'saboteur';
  const can = abilities(view);
  const badge = !you.alive
    ? `<div class="panel badge">LURKER<small>${you.ejected ? 'You were let go' : "You're muted"}. Float through walls${sab ? '' : ' and finish your tasks'}.</small></div>`
    : `<div class="panel badge ${sab ? 'saboteur' : 'crew'}">${sab ? 'QUIET QUITTER' : 'GRINDER'}${sab && view.partners.length ? `<small>Partner: ${esc(view.partners.join(', '))}</small>` : ''}</div>`;
  const use = can.use;
  const sabOk = !(you.sabotageIn > 0 || view.sabotage);
  const sabButtons = sab ? `
      <div class="row">
        ${act('small freeze', 'sabotage', ICON.wifi, 'Wi-Fi down', '', sabOk, 'blackout')}
        ${act('small freeze', 'sabotage', ICON.crunch, 'Deadline crunch', '', sabOk, 'overheat')}
        ${act(`small freeze ${state.doorPick ? 'chosen' : ''}`, 'doorPick', ICON.badge, `Revoke badges${you.doorIn > 0 ? ` ${secs(you.doorIn)}` : ''}`, '', !(you.doorIn > 0))}
      </div>
      ${state.doorPick && !you.doorIn ? `<div class="row doorpick">${MAP.lockable.map((r) =>
        `<button data-action="lockDoors" data-arg="${r.id}" ${view.doorLocks.some((l) => l.room === r.id) ? 'disabled' : ''}>${esc(r.name)}</button>`).join('')}</div>` : ''}
      ${you.sabotageIn > 0 ? `<div class="muted">Sabotage in ${secs(you.sabotageIn)}</div>` : ''}` : '';
  const tunnel = you.inTunnel ? `<div class="panel banner tunnelbar">In the tunnel<br>
      <button data-action="hatchNext">Next hatch <small>Tab</small></button> <button data-action="use">Climb out <small>E</small></button></div>` : '';
  const useBtn = act('', 'use', ICON.use, use ? use.label : 'Use', 'E', !!use);
  const buttons = you.alive ? `<div class="actions">
      ${sabButtons}
      <div class="row">
        ${sab ? act('freeze', 'freeze', ICON.mute, `Mute${you.freezeIn > 0 ? ` ${secs(you.freezeIn)}` : ''}`, 'Q', can.freeze) : ''}
        ${act('report', 'report', ICON.report, 'Report', 'R', can.report)}
        ${useBtn}
      </div>
    </div>` : `<div class="actions">${sabButtons}<div class="row">${useBtn}</div></div>`;
  const map = state.map ? mapScreen(view) : '';
  const frost = performance.now() < state.frostUntil ? '<div class="frostflash"></div>' : '';
  tools.push(`<a class="tool" href="/help.html" target="_blank" rel="noopener" title="How to play" aria-label="How to play">${ICON.help}</a>`,
    tool('data-action="map"', ICON.map, 'Map (M)'));
  return frost + `<div class="leftcol">${taskBar(view)}${badge}${taskList(you, state.tasksHidden)}</div>` + sabotageAlert(view) + camWarning(view) + tunnel + buttons + map;
}

const spectatorBanner = () => `<div class="panel banner">Spectating — you'll play next round<br><span class="muted">Tap / click / Tab to switch player</span></div>`;

// The first seconds of a meeting: who called it, or who found whom.
function meetingSplash(view) {
  const m = view.meeting;
  const caller = view.players.find((p) => p.name === m.callerName);
  const found = m.foundName ? view.players.find((p) => p.name === m.foundName) : null;
  return `<div class="splash ${found ? 'found' : 'called'}">
    <div class="splash-bands"></div>
    <div class="splash-inner">
      <div class="splash-title">${found ? 'SLACKER SPOTTED' : 'EMERGENCY STAND-UP'}</div>
      <div class="splash-figures">${figure(caller)}${found ? figure(found, 'iced') : ''}</div>
      <div class="splash-sub">${found ? `${esc(m.callerName)} found ${esc(m.foundName)} muted` : `${esc(m.callerName)} called a stand-up`}</div>
    </div>
  </div>`;
}

function meetingScreen(view, state) {
  const m = view.meeting;
  const voting = view.phase === 'voting';
  const you = view.you;
  const canVote = voting && !you.spectator && you.alive && !m.votedIds.includes(you.id);
  const head = m.foundName ? `${esc(m.callerName)} reported ${esc(m.foundName)}` : `${esc(m.callerName)} called a stand-up`;
  const targets = view.players.filter((p) => p.inRound && p.alive);
  const grid = [...targets, { id: 'skip', name: 'Skip', color: '#555' }].map((p) => `
    <button data-action="vote" data-arg="${esc(p.id)}" class="${state.myVote === p.id ? 'chosen' : ''}" ${canVote ? '' : 'disabled'}>
      ${p.id === 'skip' ? '' : swatch(p.color)} ${esc(p.name)}
      ${m.votedIds.includes(p.id) ? '<span class="tick">✔ voted</span>' : ''}
    </button>`).join('');
  const voters = view.players.filter((p) => p.inRound && p.alive && p.connected);
  const isReady = m.readyIds.includes(you.id);
  const skip = !voting && !you.spectator && you.alive
    ? `<button class="skiptalk" data-action="ready" ${isReady ? 'disabled' : ''}>${isReady ? 'Waiting for the others' : 'Skip to voting'} (${voters.filter((p) => m.readyIds.includes(p.id)).length}/${voters.length})</button>`
    : '';
  const note = !voting ? 'Talk it out! Voting opens when the timer ends or everyone presses Skip to voting.'
    : you.spectator ? 'Spectators watch the vote.'
    : !you.alive ? "Lurkers can't vote."
    : m.votedIds.includes(you.id) ? 'Vote cast. Waiting for the others…'
    : 'Tap who you think the quiet quitter is, or Skip.';
  // A lurker's voting screen is cracked: they watch but can't vote.
  return `<div class="center"><div class="panel meeting ${!you.spectator && !you.alive ? 'cracked' : ''}">
    <div class="alarm">STAND-UP</div>
    <h2 style="text-align:center">${head}</h2>
    <div><b>${voting ? 'Voting' : 'Discussion'}</b><span class="timer">${secs(view.endsIn)}</span></div>
    <div class="muted">${note}</div>
    ${skip}
    <div class="votes">${grid}</div>
  </div></div>`;
}

function stars() {
  let s = '';
  for (let i = 0; i < 40; i++) s += `<span class="star" style="left:${(i * 37) % 100}%;top:${(i * 53) % 100}%"></span>`;
  return s;
}

function ejectScreen(view, state) {
  const e = view.ejected;
  const who = e?.name ? view.players.find((p) => p.name === e.name) : null;
  const text = !e?.name ? 'No one was let go.' : `${esc(e.name)} was let go. They were ${e.wasSaboteur ? 'a Quiet Quitter' : 'a Grinder'}.`;
  // Each target with its vote count; unless votes are anonymous, the voters' colours too.
  const byTarget = new Map();
  for (const [v, t] of view.meeting?.votes ?? []) byTarget.set(t, [...(byTarget.get(t) ?? []), v]);
  const tally = [...byTarget].map(([t, voters]) => {
    const chips = voters.filter(Boolean).map((v) => swatch(view.players.find((p) => p.id === v)?.color ?? '#555')).join('');
    return `${t === 'skip' ? 'Skip' : esc(view.players.find((p) => p.id === t)?.name ?? t)}: ${voters.length}${chips ? ` ${chips}` : ''}`;
  }).join(' · ');
  // Key the drifter on the meeting so the animation plays once per ejection.
  return `<div class="night">${stars()}
    ${who ? `<div class="drifter" data-k="${esc(state.meetingKey)}"><div class="head"></div><div class="body" style="background:${esc(who.color)}"></div></div>` : ''}
    <div class="eject-text"><div>${text}<div class="muted" style="font-size:16px;margin-top:12px">${tally || 'No votes'}</div></div></div>
  </div>`;
}

function endScreen(view) {
  const crewWin = view.winner === 'crew';
  const title = view.winner === 'host' ? 'GAME ENDED' : crewWin ? 'TARGETS HIT' : 'COMPANY FOLDED';
  return `<div class="center"><div class="panel reveal">
    <div class="role ${crewWin ? 'crew' : 'saboteur'}">${title}</div>
    ${view.winner === 'host' ? '<div class="muted">The host ended the game.</div>' : ''}
    <h2>Quiet Quitter${view.saboteurNames.length > 1 ? 's' : ''}: ${esc(view.saboteurNames.join(', '))}</h2>
    <div class="roster">${(view.roster ?? []).map((p) => `<div class="${p.alive ? '' : 'out'}">${swatch(p.color)} ${esc(p.name)}
      <span class="${p.role === 'saboteur' ? 'sab' : 'crew'}">${p.role === 'saboteur' ? 'Quiet Quitter' : 'Grinder'}</span>${p.alive ? '' : ' <span class="muted">out</span>'}</div>`).join('')}</div>
    <div class="muted">Back to the lobby in ${secs(view.endsIn)}</div>
  </div></div>`;
}

export function renderUI(state) {
  const view = state.view;
  let html;
  if (!state.joined) html = joinScreen(state);
  else if (!view?.you) html = '<div class="center"><div class="panel">Connecting…</div></div>';
  else {
    const tools = []; // round buttons top-right, in this order
    switch (view.phase) {
      case 'lobby': html = lobby(view, state); break;
      case 'reveal': html = view.you.spectator ? spectatorBanner() : reveal(view); break;
      case 'play': html = hud(view, state, tools); break;
      case 'discussion':
      case 'voting': html = performance.now() < state.splashUntil ? meetingSplash(view) : meetingScreen(view, state); break;
      case 'eject': html = ejectScreen(view, state); break;
      case 'end': html = endScreen(view); break;
      default: html = '';
    }
    // Host only, during a game. Two taps, so a stray tap can't end it for everyone.
    if (view.hostId === view.you.id && view.phase !== 'lobby' && view.phase !== 'end') {
      tools.push(performance.now() < state.confirmEndUntil
        ? '<button class="tool wide confirm" data-action="endGame">Tap again to end</button>'
        : tool('data-action="endGame"', ICON.end, 'End game'));
    }
    // Phones only: browsers without the Fullscreen API (iPhone) get "Add to Home Screen" instead.
    if (FS_OK) tools.push(document.fullscreenElement ? tool('data-fs', ICON.exitFull, 'Exit full screen') : tool('data-fs', ICON.full, 'Full screen'));
    tools.push(isMuted() ? tool('data-action="mute"', ICON.soundOff, 'Sound off') : tool('data-action="mute"', ICON.soundOn, 'Sound on'));
    html += `<div class="toolbar">${tools.join('')}</div>`;
    html += `<div class="panel portrait">Rotate your phone sideways${FS_OK ? ', or tap Full screen' : ''}</div>`;
  }
  if (html === lastHtml) return;
  lastHtml = html;
  root.innerHTML = html;
}
