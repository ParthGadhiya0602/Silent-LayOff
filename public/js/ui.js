// HTML overlays on top of the 3D view. Rebuilt from the latest view; skipped when nothing changed.
import { COLORS, MIN_PLAYERS, MAX_PLAYERS, FREEZE_COOLDOWN_MS, DISCUSSION_MS, VOTING_MS, FREEZE_RANGE, REPORT_RANGE, TABLE_RANGE, PLAYER_RADIUS } from '/shared/constants.js';
import { MAP } from '/shared/map.js';
import { circleRectOverlap } from '/shared/collision.js';

const root = document.getElementById('ui');
let lastHtml = '';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const secs = (ms) => (ms === null ? '' : `${Math.ceil(ms / 1000)}s`);
const swatch = (color) => `<span class="swatch" style="background:${esc(color)}"></span>`;
const ERRORS = {
  'name-invalid': 'Use 1–12 characters.',
  'name-taken': 'Someone is already playing with that name.',
  'room-full': 'The office is full (10 players).',
  'already-joined': 'Already joined.',
  'name-reserved': 'That name is reserved. Pick another.',
};

// Which buttons the local player can use right now (the server checks again).
export function abilities(view) {
  const you = view?.you;
  const me = you && view.players.find((p) => p.id === you.id);
  const none = { report: false, meeting: false, freeze: false };
  if (!me || view.phase !== 'play' || you.spectator || !you.alive) return none;
  const near = (p, r) => Math.hypot(p.x - me.x, p.y - me.y) <= r;
  return {
    report: view.frozenBlocks.some((b) => near(b, REPORT_RANGE)),
    meeting: you.meetingCallsLeft > 0 && circleRectOverlap(me.x, me.y, PLAYER_RADIUS + TABLE_RANGE, MAP.table),
    freeze: you.role === 'saboteur' && you.freezeIn === 0 &&
      view.players.some((p) => p.id !== me.id && p.inRound && p.alive && !view.partners.includes(p.name) && near(p, FREEZE_RANGE)),
  };
}

function joinScreen(state) {
  return `<div class="center"><form class="panel join" data-form="join">
    <div class="title"><h1>NIGHT SHIFT</h1><h2>Who's the saboteur?</h2></div>
    <input name="name" maxlength="12" placeholder="Your name" value="${esc(state.name)}" autocomplete="off" autofocus>
    <button type="submit">Join</button>
    <div class="error">${esc(ERRORS[state.joinError] ?? state.joinError ?? '')}</div>
  </form></div>`;
}

const helpGuide = () => `<div class="panel help">
  <h2>How to play</h2>
  <p><b>Roles.</b> Everyone gets a secret role when the round starts. Most of you are <b class="crew">Crew</b>. One player is the <b class="sab">Saboteur</b> (two with 7+ players), and saboteurs know each other.</p>
  <p><b class="crew">Crew:</b> stick together and notice who goes where. Find frozen teammates, report them, and vote the saboteur out.</p>
  <p><b class="sab">Saboteur:</b> act normal. Walk up to someone and press <b>Freeze</b> (Q). It recharges every ${FREEZE_COOLDOWN_MS / 1000} s. Don't get caught.</p>
  <p><b>Meetings.</b> Found an ice block? Press <b>Report</b> (R). Suspicious? Go to the Arena table and press <b>Call meeting</b> (E), once per round. Talk for ${DISCUSSION_MS / 1000} s, then vote within ${VOTING_MS / 1000} s. Most votes is ejected. A tie or Skip ejects no one.</p>
  <p><b>Ghosts.</b> Frozen players float through walls and watch, but can't vote. Ghosts stay quiet in real life too!</p>
  <p><b>Winning.</b> Crew wins when every saboteur is ejected. Saboteurs win when they equal the crew left.</p>
  <p><b>Controls.</b> Move with WASD / arrows, or drag on the left of the screen. Use the buttons bottom-right. You only see people close to you.</p>
  <button data-action="help">Got it</button>
</div>`;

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
    : `<div class="muted">Waiting for ${esc(host?.name ?? 'the host')} to start…</div>`;
  return `<div class="panel lobby">
    <h1>NIGHT SHIFT</h1>
    <div class="muted">Join on the same wifi: <b>http://${esc(view.joinUrl ?? location.host)}</b></div>
    <h2 style="margin-top:12px">Players ${connected.length}/${MAX_PLAYERS}</h2>
    <ul>${connected.map((p) => `<li>${swatch(p.color)} ${esc(p.name)}${p.id === view.hostId ? ' <span class="muted">(host)</span>' : ''}${p.id === view.you.id ? ' <span class="muted">(you)</span>' : ''}</li>`).join('')}</ul>
    <div class="muted">Your colour</div>
    <div class="colors">${colors}</div>
    ${start}
    <div class="muted" style="margin-top:10px">Walk around: WASD / arrows, or drag on the left of the screen.</div>
    <button data-action="help" style="margin-top:10px">${state.help ? 'Hide' : 'How to play'}</button>
  </div>${state.help ? helpGuide() : ''}`;
}

function reveal(view) {
  const sab = view.you.role === 'saboteur';
  return `<div class="center"><div class="reveal">
    <div class="muted">You are</div>
    <div class="role ${sab ? 'saboteur' : 'crew'}">${sab ? 'SABOTEUR' : 'CREW'}</div>
    <div class="muted">${sab
      ? (view.partners.length ? `Partner: ${esc(view.partners.join(', '))}` : 'Freeze the crew. Don\'t get caught.')
      : 'Find the saboteur before the whole shift is frozen.'}</div>
  </div></div>`;
}

function hud(view) {
  const you = view.you;
  if (you.spectator) return spectatorBanner();
  const sab = you.role === 'saboteur';
  const can = abilities(view);
  const badge = !you.alive
    ? `<div class="panel badge">GHOST<small>You're frozen. Float through walls and watch.</small></div>`
    : `<div class="panel badge ${sab ? 'saboteur' : 'crew'}">${sab ? 'SABOTEUR' : 'CREW'}${sab && view.partners.length ? `<small>Partner: ${esc(view.partners.join(', '))}</small>` : ''}</div>`;
  const buttons = you.alive ? `<div class="actions">
      ${sab ? `<button class="freeze" data-action="freeze" ${can.freeze ? '' : 'disabled'}>Freeze ${you.freezeIn > 0 ? secs(you.freezeIn) : ''} <small>Q</small></button>` : ''}
      <button class="report" data-action="report" ${can.report ? '' : 'disabled'}>Report <small>R</small></button>
      <button data-action="meeting" ${can.meeting ? '' : 'disabled'}>Call meeting <small>E</small></button>
    </div>` : '';
  return badge + buttons;
}

const spectatorBanner = () => `<div class="panel banner">Spectating — you'll play next round<br><span class="muted">Tap / click / Tab to switch player</span></div>`;

function meetingScreen(view, state) {
  const m = view.meeting;
  const voting = view.phase === 'voting';
  const you = view.you;
  const canVote = voting && !you.spectator && you.alive && !m.votedIds.includes(you.id);
  const head = m.foundName ? `${esc(m.callerName)} reported ${esc(m.foundName)}` : `${esc(m.callerName)} called a meeting`;
  const targets = view.players.filter((p) => p.inRound && p.alive);
  const grid = [...targets, { id: 'skip', name: 'Skip', color: '#555' }].map((p) => `
    <button data-action="vote" data-arg="${esc(p.id)}" class="${state.myVote === p.id ? 'chosen' : ''}" ${canVote ? '' : 'disabled'}>
      ${p.id === 'skip' ? '' : swatch(p.color)} ${esc(p.name)}
      ${m.votedIds.includes(p.id) ? '<span class="tick">✔ voted</span>' : ''}
    </button>`).join('');
  const note = !voting ? 'Talk it out! Voting opens soon.'
    : you.spectator ? 'Spectators watch the vote.'
    : !you.alive ? "Ghosts can't vote."
    : m.votedIds.includes(you.id) ? 'Vote cast. Waiting for the others…'
    : 'Tap who you think the saboteur is, or Skip.';
  return `<div class="center"><div class="panel meeting">
    <div class="alarm">NIGHT SHIFT MEETING</div>
    <h2 style="text-align:center">${head}</h2>
    <div><b>${voting ? 'Voting' : 'Discussion'}</b><span class="timer">${secs(view.endsIn)}</span></div>
    <div class="muted">${note}</div>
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
  const text = !e?.name ? 'No one was ejected.' : `${esc(e.name)} was ${e.wasSaboteur ? 'the saboteur' : 'crew'}.`;
  const counts = new Map();
  for (const [, t] of view.meeting?.votes ?? []) counts.set(t, (counts.get(t) ?? 0) + 1);
  const tally = [...counts].map(([t, n]) => `${t === 'skip' ? 'Skip' : esc(view.players.find((p) => p.id === t)?.name ?? t)}: ${n}`).join(' · ');
  // Key the drifter on the meeting so the animation plays once per ejection.
  return `<div class="night">${stars()}
    ${who ? `<div class="drifter" data-k="${esc(state.meetingKey)}"><div class="head"></div><div class="body" style="background:${esc(who.color)}"></div></div>` : ''}
    <div class="eject-text"><div>${text}<div class="muted" style="font-size:16px;margin-top:12px">${tally || 'No votes'}</div></div></div>
  </div>`;
}

function endScreen(view) {
  const crewWin = view.winner === 'crew';
  return `<div class="center"><div class="panel reveal">
    <div class="role ${crewWin ? 'crew' : 'saboteur'}">${crewWin ? 'CREW WIN' : 'SABOTEURS WIN'}</div>
    <h2>Saboteur${view.saboteurNames.length > 1 ? 's' : ''}: ${esc(view.saboteurNames.join(', '))}</h2>
    <div class="muted">Back to the lobby in ${secs(view.endsIn)}</div>
  </div></div>`;
}

export function renderUI(state) {
  const view = state.view;
  let html;
  if (!state.joined) html = joinScreen(state);
  else if (!view?.you) html = '<div class="center"><div class="panel">Connecting…</div></div>';
  else {
    switch (view.phase) {
      case 'lobby': html = lobby(view, state); break;
      case 'reveal': html = view.you.spectator ? spectatorBanner() : reveal(view); break;
      case 'play': html = hud(view); break;
      case 'discussion':
      case 'voting': html = meetingScreen(view, state); break;
      case 'eject': html = ejectScreen(view, state); break;
      case 'end': html = endScreen(view); break;
      default: html = '';
    }
    html += '<div class="panel portrait">Rotate your phone for the best view</div>';
  }
  if (html === lastHtml) return;
  lastHtml = html;
  root.innerHTML = html;
}
