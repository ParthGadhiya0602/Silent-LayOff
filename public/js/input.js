// Keyboard (WASD / arrows) and a touch joystick that appears where the left thumb lands.
const KEYS = { KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };
const ACTION_KEYS = { KeyE: 'use', Space: 'use', KeyQ: 'freeze', KeyR: 'report', Tab: 'next', KeyM: 'map' };
const JOY_RADIUS = 50;
const DEAD_ZONE = 0.15;

export function initInput({ onDir, onAction }) {
  const held = new Set();
  let joyDir = { x: 0, y: 0 };
  let last = { x: 0, y: 0 };

  const emit = () => {
    let x = 0;
    let y = 0;
    for (const k of held) {
      x += KEYS[k][0];
      y += KEYS[k][1];
    }
    const len = Math.hypot(x, y);
    let dir = len ? { x: x / len, y: y / len } : joyDir;
    if (dir.x === last.x && dir.y === last.y) return;
    last = dir;
    onDir(dir);
  };

  const typing = (e) => e.target instanceof HTMLInputElement;
  addEventListener('keydown', (e) => {
    if (typing(e)) return;
    if (KEYS[e.code]) {
      held.add(e.code);
      emit();
      e.preventDefault();
    } else if (ACTION_KEYS[e.code] && !e.repeat) {
      onAction(ACTION_KEYS[e.code]);
      e.preventDefault();
    }
  });
  addEventListener('keyup', (e) => {
    if (held.delete(e.code)) emit();
  });
  addEventListener('blur', () => {
    held.clear();
    emit();
  });

  // Touch joystick: a touch that starts on the canvas in the left 60% of the screen.
  const joy = document.getElementById('joy');
  const knob = document.getElementById('joy-knob');
  let touchId = null;
  let origin = null;
  addEventListener('touchstart', (e) => {
    for (const t of e.changedTouches) {
      if (touchId !== null || t.target.id !== 'game' || t.clientX > innerWidth * 0.6) continue;
      touchId = t.identifier;
      origin = { x: t.clientX, y: t.clientY };
      Object.assign(joy.style, { left: `${origin.x}px`, top: `${origin.y}px` });
      knob.style.transform = '';
      joy.hidden = false;
    }
  }, { passive: true });
  addEventListener('touchmove', (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier !== touchId) continue;
      let dx = (t.clientX - origin.x) / JOY_RADIUS;
      let dy = (t.clientY - origin.y) / JOY_RADIUS;
      const len = Math.hypot(dx, dy);
      if (len > 1) {
        dx /= len;
        dy /= len;
      }
      knob.style.transform = `translate(${dx * JOY_RADIUS}px, ${dy * JOY_RADIUS}px)`;
      joyDir = Math.hypot(dx, dy) < DEAD_ZONE ? { x: 0, y: 0 } : { x: dx, y: dy };
      emit();
    }
  }, { passive: true });
  const end = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier !== touchId) continue;
      touchId = null;
      joy.hidden = true;
      joyDir = { x: 0, y: 0 };
      emit();
    }
  };
  addEventListener('touchend', end);
  addEventListener('touchcancel', end);

  return { current: () => last };
}
