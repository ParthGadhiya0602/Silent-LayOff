// Connects to the server, keeps the latest view, and wires input, UI and renderer together.
import { initRenderer } from './render.js';
import { initInput } from './input.js';
import { renderUI, abilities, roomList } from './ui.js';
import { sfx, toggleMute } from './sound.js';
import { USE_RANGE } from '/shared/constants.js';
import { BUILD } from '/shared/build.js';

const socket = io({ transports: ['websocket'] });
const state = {
  joined: false,
  joinError: null,
  // Per-tab name first (several tabs on one laptop), then the last name used on this device.
  name: sessionStorage.getItem('ns-joined') ?? localStorage.getItem('ns-name') ?? '',
  code: localStorage.getItem('ns-code') ?? '', // room code for a public link
  room: sessionStorage.getItem('ns-room') ?? localStorage.getItem('ns-room') ?? 'floor-1', // which floor to join
  rooms: [],
  view: null,
  myVote: null,
  meetingKey: 0,
  task: null, // the open mini-game
  camZoom: null, // CCTV feed shown full screen
  map: false, // office map open
  tasksHidden: localStorage.getItem('ns-tasks-hidden') === '1', // task list folded to its header
};
const renderer = initRenderer(document.getElementById('game'));
let rejoinTimer = null;
// Per tab, kept over reloads: lets this tab take its player back before the server notices the old connection died.
const key = sessionStorage.getItem('ns-key') ?? crypto.getRandomValues(new Uint32Array(4)).join('-'); // randomUUID needs https, LAN play is http
sessionStorage.setItem('ns-key', key);

function join(name, auto = false) {
  socket.emit('join', { name, code: state.code, room: state.room, key }, (r) => {
    if (r.ok || r.error === 'already-joined') {
      Object.assign(state, { joined: true, joinError: null, name });
      localStorage.setItem('ns-name', name);
      if (state.code) localStorage.setItem('ns-code', state.code);
      // Bring back the character look this player picked last time.
      const look = JSON.parse(localStorage.getItem('ns-look') || '{}');
      for (const [key, value] of Object.entries(look)) socket.emit('look', { key, value });
      sessionStorage.setItem('ns-joined', name);
      sessionStorage.setItem('ns-room', state.room);
      localStorage.setItem('ns-room', state.room);
    } else if (auto && r.error === 'name-taken') {
      // The server hasn't noticed the old connection dropped yet; try again shortly.
      clearTimeout(rejoinTimer);
      rejoinTimer = setTimeout(() => join(name, true), 2000);
    } else {
      Object.assign(state, { joined: false, joinError: r.error });
      sessionStorage.removeItem('ns-joined');
    }
    renderUI(state);
  });
}

// A server that was not restarted after an update runs the old map: warn instead of letting movement fight it.
let serverBuild = null;
socket.on('build', (b) => {
  serverBuild = b;
});
socket.on('rooms', (rooms) => {
  state.rooms = rooms;
  // Refresh just the floor list, so the join form keeps what's being typed.
  const list = document.querySelector('.roomlist');
  if (list) list.innerHTML = roomList(state);
  else if (!state.joined) renderUI(state);
});
socket.on('needsCode', (needed) => {
  state.needsCode = needed;
  if (!state.joined) renderUI(state);
});
function checkBuild() {
  const stale = serverBuild !== BUILD;
  let el = document.getElementById('stale');
  if (!stale) return el?.remove();
  if (el) return;
  el = Object.assign(document.createElement('div'), { id: 'stale', className: 'stale' });
  el.textContent = 'The game server is running old code. Restart it: press Ctrl+C where it runs, then start it again, and reload this page.';
  document.body.append(el);
}

socket.on('connect', () => {
  // Rejoin with the same name after a wifi blip or a page reload.
  if ((state.joined || sessionStorage.getItem('ns-joined')) && state.name) join(state.name, true);
});
socket.on('disconnect', () => {
  state.view = null;
  renderUI(state);
});
const me = (view) => view?.you && view.players.find((p) => p.id === view.you.id);
const SPLASH_MS = 2200;

// Sound cues from what changed between two snapshots.
function playCues(prev, view) {
  if (!prev || !view.you) return;
  if (view.phase === 'discussion' && prev.phase === 'play') sfx.alarm();
  if (view.phase === 'eject' && prev.phase !== 'eject') sfx.eject();
  if (view.phase === 'end' && prev.phase !== 'end') {
    const mine = view.you.role === 'saboteur' ? 'saboteurs' : 'crew';
    (view.you.spectator || view.winner === mine ? sfx.win : sfx.lose)();
  }
  if (view.phase !== 'play') return;
  if (view.sabotage && !prev.sabotage) sfx.sabotage();
  if (view.frozenBlocks.length > prev.frozenBlocks.length && (view.you.role === 'saboteur' || !view.you.alive)) sfx.freeze();
  // The imposter who just froze someone gets a short frost flash.
  if (view.frozenBlocks.length > prev.frozenBlocks.length && view.you.role === 'saboteur' && view.you.freezeIn > (prev.you?.freezeIn ?? 0)) state.frostUntil = performance.now() + 600;
  const steps = (you) => (you?.tasks ?? []).reduce((n, t) => n + t.step, 0);
  if (steps(view.you) > steps(prev.you)) sfx.task();
  if (!!view.you.inTunnel !== !!prev.you?.inTunnel || (view.you.inTunnel && view.you.inTunnel !== prev.you.inTunnel)) sfx.hatch();
}

// Frame rate and round trip, bottom-left during a game, so players can tell slow drawing (low fps)
// from a slow network (high ping). Turns red when either is bad.
const stats = document.body.appendChild(Object.assign(document.createElement('div'), { className: 'stats', hidden: true }));
// Ping is the middle of the last five round trips: one lost packet shouldn't paint the readout red.
const perf = { frames: 0, ping: null, pings: [] };
setInterval(() => {
  const sentAt = performance.now();
  socket.emit('rtt', () => {
    perf.pings = [...perf.pings.slice(-4), performance.now() - sentAt];
    perf.ping = Math.round([...perf.pings].sort((a, b) => a - b)[perf.pings.length >> 1]);
  });
  stats.hidden = !state.joined;
  stats.textContent = `${perf.frames} fps · ${perf.ping ?? '?'} ms`;
  stats.classList.toggle('bad', perf.frames < 40 || perf.ping > 150);
  perf.frames = 0;
}, 1000);

socket.on('state', (view) => {
  if (!state.view) checkBuild();
  const prev = state.view;
  playCues(prev, view);
  // Moving away from the station (or the round moving on) closes the mini-game without credit.
  const p = me(view);
  if (!view.you?.watching) state.camZoom = null;
  if (view.phase !== 'play') state.map = false;
  if (view.phase !== 'lobby') state.settings = state.customise = false;
  if (state.task && (view.phase !== 'play' || !p || Math.hypot(p.x - state.task.x, p.y - state.task.y) > USE_RANGE + 0.5)) state.task = null;
  if (view.meeting && (!prev?.meeting || prev.phase === 'play')) {
    state.meetingKey += 1;
    state.myVote = null;
    state.splashUntil = performance.now() + SPLASH_MS; // "EMERGENCY MEETING" / "BODY FOUND" before the vote screen
  }
  state.view = view;
  renderer.setView(view);
  renderUI(state);
  renderChat(view);
});

// Meeting chat: shown during discussion and voting. Ghost messages carry a 👻 and only reach ghosts and spectators.
const chat = document.getElementById('chat');
const chatLog = document.getElementById('chat-log');
const chatInput = document.getElementById('chat-input');
let chatShown = 0;
function renderChat(view) {
  const playing = view.phase === 'play' && !!view.ghostChat; // lurker chat during the round
  const open = playing || ((view.phase === 'discussion' || view.phase === 'voting') && !!view.you && !!view.meeting);
  chat.hidden = !open;
  chat.classList.toggle('playchat', playing);
  if (!open) {
    chatShown = 0;
    chatLog.replaceChildren();
    return;
  }
  const dead = view.you.spectator || !view.you.alive;
  chatInput.placeholder = dead ? 'Lurker chat (only lurkers see this)…' : 'Type a message…';
  const msgs = playing ? view.ghostChat : view.meeting.chat;
  if (msgs.length === chatShown && chat.dataset.mode === String(playing)) return;
  chat.dataset.mode = String(playing);
  // shortcut: rebuilds the whole log when it changes; fine for one meeting's worth (server keeps 80).
  chatLog.replaceChildren(...msgs.map((m) => {
    const row = document.createElement('div');
    row.className = m.ghost ? 'msg ghost' : 'msg';
    const who = Object.assign(document.createElement('b'), { textContent: `${m.ghost ? '👻 ' : ''}${m.name}: ` });
    who.style.color = m.color;
    row.append(who, document.createTextNode(m.text)); // textContent only: messages are other players' raw text
    return row;
  }));
  chatShown = msgs.length;
  chatLog.scrollTop = chatLog.scrollHeight;
}
document.getElementById('chat-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = chatInput.value.trim();
  if (text) socket.emit('chat', { text });
  chatInput.value = '';
});

const send = (event, msg) => socket.emit(event, msg);
const shuffle = (list) => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const CABLES = ['#e6194b', '#ffe119', '#4363d8', '#3cb44b'];

function openTask(t) {
  state.task = { ...t, sel: null, links: [], left: shuffle(CABLES), right: shuffle(CABLES),
    code: String(Math.floor(1000 + Math.random() * 9000)), typed: '', holdStart: null };
  renderUI(state);
}
function finishTask() {
  send('task', { station: state.task.id });
  state.task = null;
  renderUI(state);
}

const actions = {
  color: (c) => send('color', { color: c }),
  look: (arg) => {
    const [key, value] = arg.split('|');
    send('look', { key, value });
    localStorage.setItem('ns-look', JSON.stringify({ ...JSON.parse(localStorage.getItem('ns-look') || '{}'), [key]: value }));
  },
  pickRoom: (id) => {
    state.room = id;
    document.querySelector('.roomlist').innerHTML = roomList(state);
  },
  leave: () => {
    send('leave');
    Object.assign(state, { joined: false, view: null, settings: false, customise: false });
    sessionStorage.removeItem('ns-joined');
    sessionStorage.removeItem('ns-room');
    renderUI(state);
  },
  endGame: () => {
    if (performance.now() < state.confirmEndUntil) {
      state.confirmEndUntil = 0;
      send('endGame');
    } else {
      state.confirmEndUntil = performance.now() + 3000;
      setTimeout(() => renderUI(state), 3050); // put the label back if they don't confirm
    }
    renderUI(state);
  },
  customise: () => {
    state.customise = !state.customise;
    renderUI(state);
  },
  start: () => send('start'),
  settings: () => {
    state.settings = !state.settings;
    renderUI(state);
  },
  freeze: () => send('freeze'),
  report: () => send('report'),
  meeting: () => send('meeting'),
  vote: (target) => {
    state.myVote = target;
    send('vote', { target });
    sfx.vote();
  },
  use: () => {
    const view = state.view;
    if (!view) return;
    if (view.you?.watching) return actions.cctvOff();
    if (view.you?.device) return actions.deviceOff();
    const can = abilities(view);
    const kind = can.use?.kind;
    if (kind === 'out' || kind === 'hatch') send('hatch');
    else if (kind === 'report') actions.report();
    else if (kind === 'task') openTask(can.task);
    else if (kind === 'cctv') send('cctv', { on: true });
    else if (kind === 'device') send('device', { name: can.device });
    else if (kind === 'meeting') actions.meeting();
  },
  hatchNext: () => send('hatchNext'),
  map: () => {
    if (state.view?.phase !== 'play') return;
    state.map = !state.map;
    renderUI(state);
  },
  ready: () => send('ready'),
  sabotage: (kind) => send('sabotage', { kind }),
  deviceOff: () => send('device', { name: null }),
  toggleTasks: () => {
    state.tasksHidden = !state.tasksHidden;
    localStorage.setItem('ns-tasks-hidden', state.tasksHidden ? '1' : '');
    renderUI(state);
  },
  doorPick: () => {
    state.doorPick = !state.doorPick;
    renderUI(state);
  },
  lockDoors: (room) => {
    send('lockDoors', { room });
    state.doorPick = false;
  },
  cctvOff: () => {
    send('cctv', { on: false });
    state.camZoom = null;
  },
  camZoom: (i) => {
    state.camZoom = state.camZoom === null ? Number(i) : null;
    renderer.toggleFeed(Number(i));
    renderUI(state);
  },
  setting: (arg) => {
    const [key, raw] = arg.split('|');
    send('settings', { key, value: raw === 'auto' ? raw : raw === 'true' || (raw === 'false' ? false : Number(raw)) });
  },
  mute: () => {
    toggleMute();
    renderUI(state);
  },
  closeTask: () => {
    state.task = null;
    renderUI(state);
  },
  cableL: (i) => {
    state.task.sel = Number(i);
    renderUI(state);
  },
  cableR: (j) => {
    const t = state.task;
    if (t.sel !== null && t.left[t.sel] === t.right[Number(j)]) t.links.push(t.left[t.sel]);
    t.sel = null;
    if (t.links.length === CABLES.length) return finishTask();
    renderUI(state);
  },
  key: (k) => {
    const t = state.task;
    t.typed = k === 'C' ? '' : t.typed + k;
    if (t.typed === t.code) return finishTask();
    if (t.typed.length >= 4) t.typed = ''; // wrong code: start again
    renderUI(state);
  },
  holdStart: () => {
    state.task.holdStart = performance.now();
  },
};
// Letting go of the hold button anywhere (or the browser cancelling the touch) resets the hold mini-game.
const releaseHold = () => {
  if (state.task?.holdStart) {
    state.task.holdStart = null;
    renderUI(state);
  }
};
addEventListener('pointerup', releaseHold);
addEventListener('pointercancel', releaseHold);

// Delegated so buttons keep working while the overlay is rebuilt each tick.
const ui = document.getElementById('ui');
ui.addEventListener('pointerdown', (e) => {
  const b = e.target.closest('[data-action]');
  if (!b || b.disabled) return;
  e.preventDefault();
  actions[b.dataset.action]?.(b.dataset.arg);
});
// Full screen needs a click (a touch pointerdown doesn't count as a user gesture).
// Landscape lock only works in full screen, and only on Android; others ignore it.
async function enterFullscreen() {
  await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
  await screen.orientation?.lock?.('landscape');
}
ui.addEventListener('click', (e) => {
  if (!e.target.closest('[data-fs]')) return;
  if (!document.fullscreenEnabled) { state.fsTip = !state.fsTip; renderUI(state); } // iPhone: show the home-screen tip
  else if (document.fullscreenElement) document.exitFullscreen();
  else enterFullscreen().catch(() => {});
});
document.addEventListener('fullscreenchange', () => renderUI(state));
ui.addEventListener('submit', (e) => {
  e.preventDefault();
  // Phones go full screen and sideways on Join.
  if (document.fullscreenEnabled && !document.fullscreenElement && matchMedia('(pointer: coarse)').matches) enterFullscreen().catch(() => {});
  const form = new FormData(e.target);
  const name = form.get('name')?.toString().trim() ?? '';
  state.name = name;
  state.code = form.get('code')?.toString().trim() ?? state.code;
  join(name);
});

initInput({
  onDir: (dir) => {
    walking = !!(dir.x || dir.y);
    renderer.setLocalDir(dir); // movement reaches the server as positions, sent from frame()
  },
  onAction: (name) => {
    const view = state.view;
    if (name === 'next') return view?.you?.inTunnel ? actions.hatchNext() : renderer.cycleSpectateTarget();
    if (!view || state.task) return;
    actions[name]?.();
  },
});

// Spectators switch the followed player with a click or tap on the map.
document.getElementById('game').addEventListener('pointerdown', (e) => {
  if (state.view?.you?.spectator && e.pointerType !== 'touch') renderer.cycleSpectateTarget();
});
addEventListener('touchend', (e) => {
  if (state.view?.you?.spectator && e.target.id === 'game') renderer.cycleSpectateTarget();
});

renderUI(state);
let lastStep = 0;
let walking = false;
let sent = { x: NaN, y: NaN, at: 0 };
function frame(now) {
  renderer.frame(now);
  perf.frames += 1;
  // Report our position at most 20 times a second, and only when it changed (the last one lands once we stop).
  const pos = renderer.ownPos();
  if (pos && (pos.x !== sent.x || pos.y !== sent.y) && now - sent.at >= 50) {
    sent = { x: pos.x, y: pos.y, at: now };
    send('pos', { x: Math.round(pos.x * 100) / 100, y: Math.round(pos.y * 100) / 100 });
  }
  if (state.task?.holdStart) {
    if (now - state.task.holdStart >= 3000) finishTask();
    else renderUI(state);
  }
  const v = state.view;
  if (walking && (v?.phase === 'play' || v?.phase === 'lobby') && me(v)?.alive && !v.you.inTunnel && now - lastStep > 320) {
    lastStep = now;
    sfx.step();
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
