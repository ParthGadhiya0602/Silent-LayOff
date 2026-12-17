// Connects to the server, keeps the latest view, and wires input, UI and renderer together.
import { initRenderer } from './render.js';
import { initInput } from './input.js';
import { renderUI, abilities } from './ui.js';

const socket = io({ transports: ['websocket'] });
const state = {
  joined: false,
  joinError: null,
  // Per-tab name first (several tabs on one laptop), then the last name used on this device.
  name: sessionStorage.getItem('ns-joined') ?? localStorage.getItem('ns-name') ?? '',
  view: null,
  myVote: null,
  meetingKey: 0,
  help: !localStorage.getItem('ns-help-seen'), // open the guide for first-time players
};
const renderer = initRenderer(document.getElementById('game'));
let rejoinTimer = null;

function join(name, auto = false) {
  socket.emit('join', { name }, (r) => {
    if (r.ok || r.error === 'already-joined') {
      Object.assign(state, { joined: true, joinError: null, name });
      localStorage.setItem('ns-name', name);
      sessionStorage.setItem('ns-joined', name);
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

socket.on('connect', () => {
  // Rejoin with the same name after a wifi blip or a page reload.
  if ((state.joined || sessionStorage.getItem('ns-joined')) && state.name) join(state.name, true);
});
socket.on('disconnect', () => {
  state.view = null;
  renderUI(state);
});
socket.on('state', (view) => {
  const prev = state.view;
  if (view.meeting && (!prev?.meeting || prev.phase === 'play')) {
    state.meetingKey += 1;
    state.myVote = null;
  }
  state.view = view;
  renderer.setView(view);
  renderUI(state);
});

const send = (event, msg) => socket.emit(event, msg);
const actions = {
  color: (c) => send('color', { color: c }),
  start: () => send('start'),
  help: () => {
    state.help = !state.help;
    localStorage.setItem('ns-help-seen', '1');
    renderUI(state);
  },
  freeze: () => send('freeze'),
  report: () => send('report'),
  meeting: () => send('meeting'),
  vote: (target) => {
    state.myVote = target;
    send('vote', { target });
  },
};

// Delegated so buttons keep working while the overlay is rebuilt each tick.
const ui = document.getElementById('ui');
ui.addEventListener('pointerdown', (e) => {
  const b = e.target.closest('[data-action]');
  if (!b || b.disabled) return;
  e.preventDefault();
  actions[b.dataset.action]?.(b.dataset.arg);
});
ui.addEventListener('submit', (e) => {
  e.preventDefault();
  const name = new FormData(e.target).get('name')?.toString().trim() ?? '';
  state.name = name;
  join(name);
});

initInput({
  onDir: (dir) => {
    renderer.setLocalDir(dir);
    send('input', dir);
  },
  onAction: (name) => {
    const view = state.view;
    if (name === 'next') return renderer.cycleSpectateTarget();
    if (!view) return;
    if (name === 'use') {
      const can = abilities(view);
      if (can.report) actions.report();
      else if (can.meeting) actions.meeting();
    } else actions[name]?.();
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
function frame(now) {
  renderer.frame(now);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
