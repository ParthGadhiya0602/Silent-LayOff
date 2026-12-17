// three.js pixel renderer: a low-res 3D office scaled up with sharp pixels.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MAP, SOLIDS } from '/shared/map.js';
import { moveWithWalls } from '/shared/collision.js';
import { VISION_RADIUS, PLAYER_SPEED, GHOST_SPEED, PLAYER_RADIUS } from '/shared/constants.js';

const INTERNAL_H = 180; // render height in pixels; the canvas is stretched with image-rendering: pixelated
const VIEW_H = 22; // world units visible top to bottom
const CAM_OFFSET = new THREE.Vector3(0, 20, 14);
const TILT = Math.cos(Math.atan2(CAM_OFFSET.z, CAM_OFFSET.y)); // ground depth shrinks by this on screen
const WALL_H = 1.6;
const INTERP_MS = 100;

const FLOORS = {
  entrance: '#3b3b4f', reception: '#4a4560', hr: '#4c5848', waiting: '#4a4560', snacks: '#5b4a3a', chill: '#3f5560',
  walking: '#353a52', workstations: '#2f3d55', server: '#272a33', suites: '#4a3f5a', khusro: '#463e5e', war: '#523a3a',
  arena: '#3a5240', meeting14: '#4a3f5a', kitchen: '#56504a',
};
// kind: [height, colour, base height]
const FURNITURE = {
  'reception-desk': [1.0, '#c9c4b8'], chair: [0.5, '#2b2f45'], table: [0.75, '#8a6a4a'], desk: [0.75, '#d8d2c4'],
  cupboard: [2.0, '#7a5c3e'], sofa: [0.65, '#5a6fb0'], 'small-table': [0.45, '#8a6a4a'], counter: [0.95, '#e0ddd5'],
  'water-purifier': [1.3, '#cfe8ff'], 'server-rack': [2.2, '#1d2030'], 'ac-unit': [0.45, '#e8e8e8', 1.0],
  ups: [1.1, '#30333f'], fridge: [1.9, '#f2f2f2'], beanbag: [0.45, '#e0703a'], foosball: [0.9, '#2f8f4e'],
  oven: [0.95, '#3a3a3a'], shelf: [1.5, '#a07850'],
};
// kind: [height, colour, fixed base or null (= on top of whatever it sits on), emissive colour]
const DECOR = {
  'glass-door': [WALL_H, '#9fd8ff', 0], 'card-reader': [0.35, '#222222', 0.8, '#33ff66'], tv: [0.7, '#111111', 0.6, '#3355aa'],
  'coffee-machine': [0.45, '#333333', null], 'card-deck': [0.08, '#dd3333', null], 'puzzle-box': [0.15, '#33aa44', null],
  monitor: [0.35, '#111111', null, '#223366'], plant: [0.5, '#2e8b3e', null], 'first-aid': [0.4, '#cc2222', 0.8],
  sink: [0.05, '#99aabb', null], plates: [0.12, '#f4f4f4', null],
};

function textTexture(text, w = 256, h = 32, color = '#ffffff55') {
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
  const g = c.getContext('2d');
  g.fillStyle = color;
  g.font = `bold ${h * 0.7}px monospace`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text.toUpperCase(), w / 2, h / 2);
  const t = new THREE.CanvasTexture(c);
  t.magFilter = t.minFilter = THREE.NearestFilter;
  return t;
}

// Static boxes are merged per colour so the whole office is a few dozen draw calls (phones).
function buildOffice(scene) {
  const byColor = new Map();
  const box = (x, y, w, d, h, base, color, emissive) => {
    const geo = new THREE.BoxGeometry(w, h, d);
    geo.translate(x + w / 2, base + h / 2, y + d / 2);
    const key = `${color}|${emissive ?? ''}`;
    if (!byColor.has(key)) byColor.set(key, []);
    byColor.get(key).push(geo);
  };
  const topOf = (x, y) => {
    let top = 0;
    for (const f of MAP.furniture) {
      if (x >= f.x && x <= f.x + f.w && y >= f.y && y <= f.y + f.h) top = Math.max(top, (FURNITURE[f.kind] ?? [0.5])[0] + (FURNITURE[f.kind]?.[2] ?? 0));
    }
    return top;
  };

  // Base floor, street beyond the Arena's glass wall, and room floors.
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(MAP.width, MAP.height), new THREE.MeshLambertMaterial({ color: '#2a2e44' }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(MAP.width / 2, 0, MAP.height / 2);
  scene.add(floor);
  const street = new THREE.Mesh(new THREE.PlaneGeometry(16, 40), new THREE.MeshLambertMaterial({ color: '#1b1d24' }));
  street.rotation.x = -Math.PI / 2;
  street.position.set(MAP.width + 8, -0.01, 15);
  scene.add(street);
  for (const y of [4, 14, 24]) {
    box(MAP.width + 5, y, 0.4, 0.4, 3, 0, '#444444');
    box(MAP.width + 4.6, y - 0.2, 1.2, 0.8, 0.3, 3, '#ffd97a', '#ffcc55');
  }
  MAP.rooms.forEach((r, i) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(r.w, r.h), new THREE.MeshLambertMaterial({ color: FLOORS[r.id] }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(r.x + r.w / 2, 0.002 * (i + 1), r.y + r.h / 2);
    scene.add(m);
    if (r.id === 'entrance') return;
    const label = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(12, r.w - 1), 1.4), new THREE.MeshBasicMaterial({ map: textTexture(r.name), transparent: true }));
    label.rotation.x = -Math.PI / 2;
    label.position.set(r.x + r.w / 2, 0.05, r.y + Math.min(r.h - 1.5, r.h / 2 + 2));
    scene.add(label);
  });

  // Walls (glass separately, see-through).
  const glass = [];
  for (const w of MAP.walls) {
    if (w.glass) glass.push(w);
    else box(w.x, w.y, w.w, w.h, WALL_H, 0, '#4a5078');
  }
  const glassMat = new THREE.MeshLambertMaterial({ color: '#9fd8ff', transparent: true, opacity: 0.3 });
  for (const w of glass) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w.w, WALL_H, w.h), glassMat);
    m.position.set(w.x + w.w / 2, WALL_H / 2, w.y + w.h / 2);
    scene.add(m);
  }

  for (const f of MAP.furniture) {
    const [h, color, base = 0] = FURNITURE[f.kind] ?? [0.6, '#888888'];
    box(f.x, f.y, f.w, f.h, h, base, color);
    if (f.kind === 'sofa') box(f.x + 0.1, f.y + 0.1, f.w - 0.2, f.h - 0.2, 0.15, h, '#7a8fd0'); // cushion
    if (f.kind === 'foosball') box(f.x + 0.3, f.y + 0.3, f.w - 0.6, f.h - 0.6, 0.05, h, '#3fbf6a');
  }
  const screens = [];
  for (const dcr of MAP.decor) {
    if (dcr.kind === 'wall-screen') {
      screens.push(dcr);
      continue;
    }
    const [h, color, fixed, emissive] = DECOR[dcr.kind] ?? [0.3, '#888888', null];
    const base = fixed ?? topOf(dcr.x + dcr.w / 2, dcr.y + dcr.h / 2);
    if (dcr.kind === 'glass-door') {
      const m = new THREE.Mesh(new THREE.BoxGeometry(dcr.w, h, dcr.h), glassMat);
      m.position.set(dcr.x + dcr.w / 2, h / 2, dcr.y + dcr.h / 2);
      scene.add(m);
      continue;
    }
    box(dcr.x, dcr.y, dcr.w, dcr.h, h, base, color);
    if (emissive) box(dcr.x + 0.02, dcr.y + 0.02, dcr.w - 0.04, dcr.h - 0.04, h * 0.8, base + h * 0.1, emissive, emissive);
  }

  for (const [key, geos] of byColor) {
    const [color, emissive] = key.split('|');
    const mat = new THREE.MeshLambertMaterial({ color, emissive: emissive || '#000000', emissiveIntensity: emissive ? 1 : 0 });
    scene.add(new THREE.Mesh(mergeGeometries(geos), mat));
  }

  // Blinking server lights, animated each frame.
  const blinkMat = new THREE.MeshBasicMaterial({ color: '#33ff88' });
  const blinkers = [];
  for (const f of MAP.furniture.filter((q) => q.kind === 'server-rack')) {
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.05), blinkMat.clone());
      m.position.set(f.x + 0.8 + i * 1.8, 0.6 + (i % 3) * 0.6, f.y + f.h + 0.03);
      scene.add(m);
      blinkers.push(m);
    }
  }

  // Waiting-area slideshow: cycling pixel-art "photos".
  const slideCanvas = Object.assign(document.createElement('canvas'), { width: 64, height: 24 });
  const slideTex = new THREE.CanvasTexture(slideCanvas);
  slideTex.magFilter = slideTex.minFilter = THREE.NearestFilter;
  for (const s of screens) {
    // The screen hangs on a south wall facing away from the camera, so draw it as a panel tilted toward the camera.
    const m = new THREE.Mesh(new THREE.PlaneGeometry(s.w, 2.4), new THREE.MeshBasicMaterial({ map: slideTex }));
    m.rotation.x = -Math.atan2(CAM_OFFSET.z, CAM_OFFSET.y);
    m.position.set(s.x + s.w / 2, WALL_H + 0.2, s.y - 0.4);
    scene.add(m);
  }
  let slide = -1;
  const drawSlide = (n) => {
    const g = slideCanvas.getContext('2d');
    const skies = ['#7ec8ff', '#ffb070', '#9b7bff', '#6fe3b0', '#ff7aa8'];
    g.fillStyle = skies[n % skies.length];
    g.fillRect(0, 0, 64, 24);
    g.fillStyle = '#2b6b3a';
    g.fillRect(0, 18, 64, 6);
    for (let i = 0; i < 5; i++) {
      const x = 6 + i * 12 + ((n * 7 + i * 3) % 4);
      g.fillStyle = ['#e6194b', '#4363d8', '#3cb44b', '#f58231', '#911eb4'][(n + i) % 5];
      g.fillRect(x, 12, 6, 7);
      g.fillStyle = '#f1c27d';
      g.fillRect(x + 1, 8, 4, 4);
    }
    slideTex.needsUpdate = true;
  };

  return {
    animate(now) {
      const n = Math.floor(now / 5000);
      if (n !== slide) drawSlide((slide = n));
      blinkers.forEach((b, i) => b.material.color.set(Math.sin(now / 180 + i * 1.7) > 0.2 ? '#33ff88' : '#0b3320'));
    },
  };
}

function makeCharacter(color) {
  const group = new THREE.Group();
  const mats = [];
  const part = (w, h, d, y, c, z = 0) => {
    const mat = new THREE.MeshLambertMaterial({ color: c, transparent: true });
    mats.push(mat);
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(0, y, z);
    group.add(m);
  };
  part(0.7, 0.35, 0.5, 0.175, '#2a2a38'); // legs
  part(0.9, 0.65, 0.6, 0.675, color); // shirt
  part(0.6, 0.55, 0.55, 1.275, '#f1c27d'); // head
  part(0.62, 0.15, 0.57, 1.6, '#2b1d14'); // hair
  part(0.4, 0.1, 0.05, 1.3, '#111111', 0.29); // eyes, facing +z
  return { group, mats };
}

function makeIceBlock(color) {
  const { group } = makeCharacter(color);
  const ice = new THREE.Mesh(new THREE.BoxGeometry(1.3, 2, 1.1), new THREE.MeshLambertMaterial({ color: '#bfeaff', transparent: true, opacity: 0.55 }));
  ice.position.y = 1;
  group.add(ice);
  return group;
}

export function initRenderer(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
  renderer.setPixelRatio(1);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#05060f');
  scene.add(new THREE.HemisphereLight('#aab4ff', '#20223a', 1.6));
  const sun = new THREE.DirectionalLight('#ffffff', 1.4);
  sun.position.set(30, 50, 20);
  scene.add(sun);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  const office = buildOffice(scene);

  const tags = document.body.insertBefore(Object.assign(document.createElement('div'), { id: 'tags' }), document.getElementById('ui'));
  Object.assign(tags.style, { position: 'fixed', inset: '0', pointerEvents: 'none' });
  const dark = document.body.insertBefore(Object.assign(document.createElement('div'), { id: 'dark' }), document.getElementById('ui'));
  Object.assign(dark.style, { position: 'fixed', inset: '0', pointerEvents: 'none' });

  let pxPerUnit = 1;
  let unitsPerPixel = 1;
  function resize() {
    const aspect = innerWidth / innerHeight;
    const w = Math.round(INTERNAL_H * aspect);
    renderer.setSize(w, INTERNAL_H, false);
    camera.left = (-VIEW_H * aspect) / 2;
    camera.right = (VIEW_H * aspect) / 2;
    camera.top = VIEW_H / 2;
    camera.bottom = -VIEW_H / 2;
    camera.updateProjectionMatrix();
    pxPerUnit = innerHeight / VIEW_H;
    unitsPerPixel = VIEW_H / INTERNAL_H;
    const rx = VISION_RADIUS * pxPerUnit;
    dark.dataset.gradient = `radial-gradient(ellipse ${rx}px ${rx * TILT}px at 50% 50%, transparent 70%, rgba(2,3,10,0.93) 100%)`;
  }
  addEventListener('resize', resize);
  resize();

  const chars = new Map(); // id -> { group, mats, tag, color }
  const ices = new Map(); // playerId -> group
  const snaps = []; // [{ t, pos: Map(id -> {x, y}) }]
  let view = null;
  let local = null; // predicted own position
  let localDir = { x: 0, y: 0 };
  let spectateIdx = 0;
  let lastFrame = performance.now();

  function charFor(p) {
    let c = chars.get(p.id);
    if (!c || c.color !== p.color) {
      if (c) {
        scene.remove(c.group);
        c.tag.remove();
      }
      c = { ...makeCharacter(p.color), color: p.color, tag: tags.appendChild(document.createElement('div')) };
      Object.assign(c.tag.style, { position: 'absolute', transform: 'translate(-50%, -100%)', font: 'bold 13px monospace', color: '#fff', textShadow: '1px 1px 0 #000, -1px -1px 0 #000', whiteSpace: 'nowrap' });
      scene.add(c.group);
      chars.set(p.id, c);
    }
    c.tag.textContent = p.name;
    return c;
  }

  function interpolated(id, now) {
    const t = now - INTERP_MS;
    for (let i = snaps.length - 1; i > 0; i--) {
      const a = snaps[i - 1];
      const b = snaps[i];
      if (a.t <= t) {
        const pa = a.pos.get(id);
        const pb = b.pos.get(id);
        if (!pa || !pb) return pb ?? pa;
        const k = Math.min(1, (t - a.t) / Math.max(1, b.t - a.t));
        return { x: pa.x + (pb.x - pa.x) * k, y: pa.y + (pb.y - pa.y) * k };
      }
    }
    return snaps.at(-1)?.pos.get(id);
  }

  const roundPlayers = () => (view ? view.players.filter((p) => p.inRound) : []);

  return {
    setView(v) {
      const now = performance.now();
      const prevPhase = view?.phase;
      view = v;
      snaps.push({ t: now, pos: new Map(v.players.map((p) => [p.id, { x: p.x, y: p.y }])) });
      while (snaps.length > 12) snaps.shift();
      const me = v.you && v.players.find((p) => p.id === v.you.id);
      if (!me) return;
      // Own player: predicted locally; snap on big errors and whenever the server teleports us (meetings).
      const moving = v.phase === 'play' || v.phase === 'lobby';
      if (!local || !moving || prevPhase !== v.phase) local = { x: me.x, y: me.y };
      else {
        const err = Math.hypot(me.x - local.x, me.y - local.y);
        if (err > 2) local = { x: me.x, y: me.y };
        else if (err > 0.6) {
          local.x += (me.x - local.x) * 0.2;
          local.y += (me.y - local.y) * 0.2;
        }
      }
    },
    setLocalDir(dir) {
      localDir = dir;
    },
    cycleSpectateTarget() {
      spectateIdx += 1;
    },
    frame(now) {
      const dt = Math.min(0.1, (now - lastFrame) / 1000);
      lastFrame = now;
      office.animate(now);
      if (!view?.you) {
        renderer.render(scene, camera);
        return;
      }
      const you = view.you;
      const meView = view.players.find((p) => p.id === you.id);
      const inRound = meView?.inRound && !you.spectator;
      const moving = view.phase === 'play' || view.phase === 'lobby';
      if (inRound && local && moving && (localDir.x || localDir.y)) {
        if (meView.alive) {
          const n = moveWithWalls(local.x, local.y, localDir.x * PLAYER_SPEED * dt, localDir.y * PLAYER_SPEED * dt, PLAYER_RADIUS, SOLIDS);
          local = n;
        } else {
          local = { x: local.x + localDir.x * GHOST_SPEED * dt, y: local.y + localDir.y * GHOST_SPEED * dt };
        }
      }

      // Who the camera follows.
      let focus;
      if (inRound && local) focus = local;
      else {
        const list = roundPlayers();
        const target = list.length ? list[spectateIdx % list.length] : null;
        focus = target ? interpolated(target.id, now) ?? target : { x: MAP.width / 2, y: MAP.height / 2 };
      }
      // Snap the camera to the pixel grid so the scene doesn't shimmer.
      const fx = Math.round(focus.x / unitsPerPixel) * unitsPerPixel;
      const fz = Math.round(focus.y / unitsPerPixel) * unitsPerPixel;
      camera.position.set(fx + CAM_OFFSET.x, CAM_OFFSET.y, fz + CAM_OFFSET.z);
      camera.lookAt(fx, 0, fz);

      // Vision: living in-round players during play see only nearby living players.
      const limited = inRound && meView.alive && view.phase === 'play';
      dark.style.background = limited ? dark.dataset.gradient : 'none';
      const seen = (x, y) => !limited || Math.hypot(x - focus.x, y - focus.y) <= VISION_RADIUS;
      const hideGhosts = inRound && meView.alive; // the living never see ghosts, meetings included

      const live = new Set();
      for (const p of roundPlayers()) {
        const c = charFor(p);
        live.add(p.id);
        const pos = p.id === you.id && local && inRound ? local : interpolated(p.id, now) ?? p;
        const visible = seen(pos.x, pos.y) && (p.alive || !hideGhosts);
        c.group.visible = visible;
        c.tag.style.display = visible ? '' : 'none';
        if (!visible) continue;
        const prev = c.group.position;
        const dx = pos.x - prev.x;
        const dz = pos.y - prev.z;
        if (Math.hypot(dx, dz) > 0.01) c.group.rotation.y = Math.atan2(dx, dz);
        const bob = Math.hypot(dx, dz) > 0.01 ? Math.abs(Math.sin(now / 90)) * 0.08 : 0;
        c.group.position.set(pos.x, (p.alive ? 0 : 0.3 + Math.sin(now / 300) * 0.1) + bob, pos.y);
        for (const m of c.mats) m.opacity = p.alive ? (p.connected ? 1 : 0.6) : 0.35;
        const sp = new THREE.Vector3(pos.x, 2.1, pos.y).project(camera);
        c.tag.style.left = `${((sp.x + 1) / 2) * innerWidth}px`;
        c.tag.style.top = `${((1 - sp.y) / 2) * innerHeight}px`;
      }
      for (const [id, c] of chars) {
        if (live.has(id)) continue;
        scene.remove(c.group);
        c.tag.remove();
        chars.delete(id);
      }

      // Ice blocks where teammates were frozen.
      const blockIds = new Set(view.frozenBlocks.map((b) => b.playerId));
      for (const b of view.frozenBlocks) {
        if (!ices.has(b.playerId)) {
          const color = view.players.find((p) => p.id === b.playerId)?.color ?? '#888888';
          const g = makeIceBlock(color);
          g.position.set(b.x, 0, b.y);
          scene.add(g);
          ices.set(b.playerId, g);
        }
        ices.get(b.playerId).visible = seen(b.x, b.y);
      }
      for (const [id, g] of ices) {
        if (blockIds.has(id)) continue;
        scene.remove(g);
        ices.delete(id);
      }

      renderer.render(scene, camera);
    },
  };
}
