// Tiny synthesized sound effects (Web Audio, no files). Muted state is kept per device.
let ctx = null;
let muted = localStorage.getItem('ns-muted') === '1';

export const isMuted = () => muted;
export function toggleMute() {
  muted = !muted;
  localStorage.setItem('ns-muted', muted ? '1' : '0');
}

// Browsers only allow audio after a user gesture; the first tap or key creates the context.
for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => (ctx ??= new AudioContext()).resume(), { once: false, passive: true });

function tone(freq, start, dur, { type = 'square', vol = 0.08, to = freq } = {}) {
  if (muted || !ctx) return;
  const t = ctx.currentTime + start;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + dur);
}

const notes = (list, step, opts) => list.forEach((f, i) => tone(f, i * step, step * 1.6, opts));

export const sfx = {
  step: () => tone(140, 0, 0.05, { type: 'triangle', vol: 0.03, to: 90 }),
  task: () => notes([660, 990], 0.09),
  freeze: () => tone(900, 0, 0.6, { type: 'sawtooth', vol: 0.06, to: 120 }),
  alarm: () => [0, 0.35, 0.7].forEach((s) => tone(520, s, 0.3, { type: 'sawtooth', vol: 0.07, to: 880 })),
  sabotage: () => [0, 0.25, 0.5, 0.75].forEach((s, i) => tone(i % 2 ? 330 : 440, s, 0.2, { vol: 0.06 })),
  vote: () => tone(700, 0, 0.06, { vol: 0.05 }),
  eject: () => tone(1200, 0, 1.2, { type: 'sine', vol: 0.08, to: 60 }),
  hatch: () => tone(180, 0, 0.12, { type: 'square', vol: 0.06, to: 60 }),
  win: () => notes([523, 659, 784, 1047], 0.12),
  lose: () => notes([392, 330, 262, 196], 0.16, { type: 'triangle' }),
};
