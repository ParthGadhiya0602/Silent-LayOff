// three.js renderer: the 3D office at full screen resolution, antialiased.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MAP, SOLIDS } from '/shared/map.js';
import { moveWithWalls } from '/shared/collision.js';
import { VISION_RADIUS, PLAYER_SPEED, GHOST_SPEED, PLAYER_RADIUS, BLACKOUT_VISION, DEFAULT_LOOK } from '/shared/constants.js';
import { CAM_OFFSET as CAM, TILT, FEED_AREA, feedCenter, feedRects } from './cctv.js';
import { visibleOutline, canSee, setClosedDoors } from './vision.js';

const IDLE_LIGHT = '#2a2a30'; // lights are dark grey until they have something to warn about
const VIEW_H = 15; // world units visible top to bottom: close in, so players are big on screen
const CAM_OFFSET = new THREE.Vector3(CAM.x, CAM.y, CAM.z);
const WALL_H = 1.6;
// Others are drawn this far in the past, so a late or bunched update doesn't make them jump. The delay grows
// on a connection that keeps delivering late (a lost packet holds up everything behind it) and shrinks back slowly.
const INTERP_MIN_MS = 200;
const INTERP_MAX_MS = 800;
const EXTRAPOLATE_MS = 200; // past the newest update, keep others walking this long before they stop

const FLOORS = {
  operations: '#4c5848', reception: '#4a4560', debug: '#3f5560', server: '#272a33', production: '#2f3d55',
  suits: '#4a3f5a', khusro: '#463e5e', war: '#523a3a', corridor: '#353a52', 'corridor-s': '#353a52',
  arena: '#3a5240', gulzar: '#4a3f5a', pantry: '#56504a', 'pantry-nook': '#56504a',
};
// kind: [height, colour, base height]
const FURNITURE = {
  'reception-desk': [1.0, '#c9c4b8'], chair: [0.5, '#2b2f45'], table: [0.75, '#8a6a4a'], desk: [0.75, '#d8d2c4'],
  cupboard: [2.0, '#7a5c3e'], sofa: [0.65, '#5a6fb0'], 'small-table': [0.45, '#8a6a4a'], counter: [0.95, '#e0ddd5'],
  'water-purifier': [1.3, '#cfe8ff'], 'server-rack': [2.2, '#1d2030'], 'ac-unit': [0.45, '#e8e8e8', 1.0],
  ups: [1.1, '#30333f'], fridge: [1.9, '#f2f2f2'], beanbag: [0.45, '#e0703a'], foosball: [0.9, '#2f8f4e'],
  oven: [0.95, '#3a3a3a'], shelf: [1.5, '#a07850'], 'admin-table': [0.9, '#2a3550'], 'standup-desk': [1.0, '#3a3f5c'],
};
// kind: [height, colour, fixed base or null (= on top of whatever it sits on), emissive colour]
const DECOR = {
  'glass-door': [WALL_H, '#9fd8ff', 0], 'card-reader': [0.35, '#222222', 0.8, '#33ff66'], tv: [0.7, '#111111', 0.6, '#3355aa'],
  'coffee-machine': [0.45, '#333333', null], 'card-deck': [0.08, '#dd3333', null], 'puzzle-box': [0.15, '#33aa44', null],
  monitor: [0.35, '#111111', null, '#223366'], plant: [0.5, '#2e8b3e', null], 'first-aid': [0.4, '#cc2222', 0.8],
  sink: [0.05, '#99aabb', null], plates: [0.12, '#f4f4f4', null],
  'admin-screen': [0.04, '#3a8cff', null, '#3a8cff'], 'vitals-screen': [0.9, '#111111', 0.6, '#33ff88'], 'door-sensor': [0.3, '#222222', 1.5, '#ff3344'],
  'standup-button': [0.25, '#cc1122', null, '#ff2233'],
};

function glowTexture() {
  const c = Object.assign(document.createElement('canvas'), { width: 64, height: 64 });
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, '#ffffffff');
  grad.addColorStop(1, '#ffffff00');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

// Static boxes are merged per colour so the whole office is a few dozen draw calls (phones).
// Locked doors block movement (and sight) like walls; the list is rebuilt only when the locks change.
let lockKey = '';
let lockSolids = SOLIDS;
function solidsFor(view) {
  const doors = (view.doorLocks ?? []).flatMap((l) => l.doors);
  const key = doors.map((d) => `${d.x},${d.y}`).join('|');
  if (key !== lockKey) {
    lockKey = key;
    lockSolids = doors.length ? [...SOLIDS, ...doors] : SOLIDS;
    setClosedDoors(doors);
  }
  return lockSolids;
}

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
  floor.receiveShadow = true;
  scene.add(floor);
  // The Break Room floor (the common area south of the office), warm wood so it reads as a different place.
  const L = MAP.lobby;
  const lobbyFloor = new THREE.Mesh(new THREE.PlaneGeometry(L.w, L.h), new THREE.MeshLambertMaterial({ color: '#5a4636' }));
  lobbyFloor.rotation.x = -Math.PI / 2;
  lobbyFloor.position.set(L.x + L.w / 2, 0.01, L.y + L.h / 2);
  lobbyFloor.receiveShadow = true;
  scene.add(lobbyFloor);
  // The street outside the Arena's glass wall, with three lamps.
  const glassWall = MAP.walls.find((w) => w.glass);
  const street = new THREE.Mesh(new THREE.PlaneGeometry(16, glassWall.h + 10), new THREE.MeshLambertMaterial({ color: '#1b1d24' }));
  street.rotation.x = -Math.PI / 2;
  street.position.set(MAP.width + 8, -0.01, glassWall.y + glassWall.h / 2);
  scene.add(street);
  for (const y of [0.15, 0.5, 0.85].map((t) => glassWall.y + t * glassWall.h)) {
    box(MAP.width + 5, y, 0.4, 0.4, 3, 0, '#444444');
    box(MAP.width + 4.6, y - 0.2, 1.2, 0.8, 0.3, 3, '#ffd97a', '#ffcc55');
  }
  const glowTex = glowTexture();
  MAP.rooms.forEach((r, i) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(r.w, r.h), new THREE.MeshLambertMaterial({ color: FLOORS[r.id] }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(r.x + r.w / 2, 0.002 * (i + 1), r.y + r.h / 2);
    m.receiveShadow = true;
    scene.add(m);
    const glow = new THREE.Mesh(
      new THREE.PlaneGeometry(r.w * 0.9, r.h * 0.9),
      new THREE.MeshBasicMaterial({ map: glowTex, color: r.id === 'server' ? '#2fae8a' : '#ffcf8a', transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    glow.rotation.x = -Math.PI / 2;
    glow.position.set(r.x + r.w / 2, 0.04, r.y + r.h / 2);
    scene.add(glow);
  });

  // Walls (glass separately, see-through).
  const glass = [];
  for (const w of MAP.walls) {
    if (w.glass) glass.push(w);
    else {
      box(w.x, w.y, w.w, w.h, WALL_H, 0, '#4a5078');
      box(w.x, w.y, w.w, w.h, 0.06, WALL_H, '#8a92c4');
    }
  }
  // Door-lock shutters: one per doorway, shown while an imposter has that room locked.
  const shutterMat = new THREE.MeshLambertMaterial({ color: '#8a2f3a', emissive: '#3a0a10' });
  const shutters = new Map(MAP.doors.map((d) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(d.w, WALL_H, d.h), shutterMat);
    m.position.set(d.x + d.w / 2, WALL_H / 2, d.y + d.h / 2);
    m.visible = false;
    m.castShadow = true;
    scene.add(m);
    return [`${d.x},${d.y}`, m];
  }));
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

  // Tunnel hatches: a grate in the floor and a slatted lid that flips open on enter/exit.
  const lids = new Map();
  const lidMat = new THREE.MeshLambertMaterial({ color: '#6b7280' });
  const slatMat = new THREE.MeshLambertMaterial({ color: '#3a3f4a' });
  for (const h of MAP.hatches) {
    box(h.x - 0.75, h.y - 0.75, 1.5, 1.5, 0.03, 0, '#0d0f16');
    const pivot = new THREE.Group();
    pivot.position.set(h.x - 0.65, 0.05, h.y);
    const lid = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.06, 1.3), lidMat);
    lid.position.x = 0.65;
    lid.castShadow = true;
    pivot.add(lid);
    for (const dz of [-0.35, 0, 0.35]) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.04, 0.12), slatMat);
      slat.position.set(0.65, 0.04, dz);
      pivot.add(slat);
    }
    scene.add(pivot);
    lids.set(h.id, pivot);
  }

  // Floor rings: own task stations (yellow), sabotage fix points (red), the CCTV desk (blue).
  const ring = (x, y, color) => {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.75, 1.0, 20), new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, 0.06, y);
    m.visible = false;
    scene.add(m);
    return m;
  };
  const taskRings = new Map(MAP.stations.map((st) => [st.id, ring(st.x, st.y, '#ffd34a')]));
  // Visual tasks: a green beam over the station while the server says one was just finished.
  const beams = new Map(MAP.taskKinds.visual.map((id) => {
    const st = MAP.stations.find((s) => s.id === id);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.9, 6, 16, 1, true),
      new THREE.MeshBasicMaterial({ color: '#4dff9a', transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    m.position.set(st.x, 3, st.y);
    m.visible = false;
    scene.add(m);
    return [id, m];
  }));
  const fixRings = Object.fromEntries(Object.entries(MAP.panels).map(([k, pt]) => [k, ring(pt.x, pt.y, '#ff3344')]));
  const cctvRing = ring(MAP.cctvDesk.x, MAP.cctvDesk.y, '#4aa3ff');
  const deviceRings = Object.values(MAP.devices).map((p) => ring(p.x, p.y, '#4aa3ff'));

  // Wall panels for the sabotage fixes, each with a warning light.
  const light = (x, y, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.25, 0.25), new THREE.MeshBasicMaterial({ color: IDLE_LIGHT }));
    m.position.set(x, y, z);
    scene.add(m);
    return m;
  };
  // Pantry breaker (yellow) and the two server panels, each with its light on the side facing the room.
  const panelLights = Object.fromEntries(Object.entries(MAP.panels).map(([id, { mount: m }]) => {
    box(m.x, m.y, m.w, m.h, 0.9, 0.6, id === 'breaker' ? '#c9b458' : '#8a8f9c');
    const upright = m.w < m.h; // on a left/right wall
    return [id, light(m.x + (upright ? 0.25 : m.w / 2), 1.65, m.y + (upright ? m.h / 2 : 0.25))];
  }));

  // Wall cameras watched from the CCTV desk: a body with a lens, and a light that blinks red while watched.
  const camLights = MAP.cameras.map(({ mount: m }) => {
    box(m.x - 0.45, m.y - 0.3, 0.9, 0.6, 0.45, 1.75, '#d8dbe4');
    box(m.x - 0.18, m.y + 0.3, 0.36, 0.25, 0.3, 1.82, '#22252f'); // lens
    const l = light(m.x + 0.3, 2.3, m.y);
    l.scale.setScalar(1.8); // big enough to spot from across the room when it blinks
    return l;
  });

  for (const [key, geos] of byColor) {
    const [color, emissive] = key.split('|');
    const mat = new THREE.MeshLambertMaterial({ color, emissive: emissive || '#000000', emissiveIntensity: emissive ? 1 : 0 });
    const m = new THREE.Mesh(mergeGeometries(geos), mat);
    m.castShadow = m.receiveShadow = !emissive;
    scene.add(m);
  }

  // Blinking server lights, animated each frame.
  const blinkMat = new THREE.MeshBasicMaterial({ color: '#33ff88' });
  const blinkers = [];
  for (const f of MAP.furniture.filter((q) => q.kind === 'server-rack')) {
    for (let i = 0; 0.8 + i * 1.8 < f.w; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.05), blinkMat.clone());
      m.position.set(f.x + 0.8 + i * 1.8, 0.6 + (i % 3) * 0.6, f.y + f.h + 0.03);
      scene.add(m);
      blinkers.push(m);
    }
  }

  // Reception slideshow: cycling pixel-art "photos".
  const slideCanvas = Object.assign(document.createElement('canvas'), { width: 64, height: 24 });
  const slideTex = new THREE.CanvasTexture(slideCanvas);
  slideTex.magFilter = THREE.NearestFilter; // the photos are pixel art; keep their pixels crisp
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
    animate(now, view) {
      const shut = new Set((view?.phase === 'play' ? view.doorLocks ?? [] : []).flatMap((l) => l.doors.map((d) => `${d.x},${d.y}`)));
      for (const [key, m] of shutters) m.visible = shut.has(key);
      const n = Math.floor(now / 5000);
      if (n !== slide) drawSlide((slide = n));
      blinkers.forEach((b, i) => b.material.color.set(Math.sin(now / 180 + i * 1.7) > 0.2 ? '#33ff88' : '#0b3320'));
      const playing = view?.phase === 'play';
      const flaps = new Set(playing ? view.hatchFlaps : []);
      for (const [id, pivot] of lids) pivot.rotation.z = flaps.has(id) ? 1.1 : 0;
      const fx = new Set(playing ? view.taskFx ?? [] : []);
      for (const [id, m] of beams) {
        m.visible = fx.has(id);
        m.material.opacity = 0.3 + Math.sin(now / 90) * 0.15;
        m.rotation.y = now / 400;
      }
      const mine = new Set(playing ? (view.you?.tasks ?? []).filter((t) => !t.done).map((t) => t.id) : []);
      const pulse = 0.55 + Math.sin(now / 200) * 0.35;
      for (const [id, m] of taskRings) {
        m.visible = mine.has(id);
        m.material.opacity = pulse;
      }
      const sab = playing ? view.sabotage?.kind : null;
      const on = Math.sin(now / 150) > 0;
      for (const [k, m] of Object.entries(fixRings)) {
        m.visible = (k === 'breaker') === (sab === 'blackout') && !!sab;
        m.material.opacity = pulse;
        panelLights[k].material.color.set(m.visible && on ? '#ff2233' : IDLE_LIGHT);
      }
      cctvRing.visible = playing;
      cctvRing.material.opacity = 0.5;
      for (const m of deviceRings) {
        m.visible = playing;
        m.material.opacity = 0.5;
      }
      for (const l of camLights) l.material.color.set(playing && view.cctvWatched && on ? '#ff2222' : IDLE_LIGHT);
    },
  };
}

function makeCharacter(color, look = DEFAULT_LOOK) {
  const { skin, hair: style, hairColor: hc, hat, extra } = { ...DEFAULT_LOOK, ...look };
  const group = new THREE.Group();
  const mats = new Map();
  // Opaque until faded (ghost, disconnected, partner in a tunnel): transparent meshes are sorted and drawn back to front.
  const mat = (c) => mats.get(c) ?? mats.set(c, new THREE.MeshLambertMaterial({ color: c })).get(c);
  // No shadow casting: the blob under the feet is the character's shadow, and 20 parts per player in the shadow pass is what slowed phones down.
  const part = (parent, w, h, d, x, y, z, c) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(c));
    m.position.set(x, y, z);
    parent.add(m);
  };
  const pivot = (x, y) => {
    const g = new THREE.Group();
    g.position.set(x, y, 0);
    group.add(g);
    return g;
  };
  const limbs = [pivot(-0.17, 0.42), pivot(0.17, 0.42), pivot(-0.5, 1.0), pivot(0.5, 1.0)]; // legs then arms swing from the hip/shoulder
  for (const leg of limbs.slice(0, 2)) {
    part(leg, 0.28, 0.36, 0.34, 0, -0.18, 0, '#2a2a38');
    part(leg, 0.3, 0.08, 0.44, 0, -0.38, 0.05, '#15151c'); // shoe
  }
  for (const arm of limbs.slice(2)) {
    part(arm, 0.2, 0.5, 0.26, 0, -0.24, 0, color);
    part(arm, 0.18, 0.12, 0.22, 0, -0.54, 0, skin); // hand
  }
  part(group, 0.8, 0.62, 0.56, 0, 0.73, 0, color); // shirt
  part(group, 0.16, 0.2, 0.04, 0.16, 0.8, 0.29, '#f4f4f4'); // ID badge
  part(group, 0.62, 0.56, 0.56, 0, 1.32, 0, skin); // head
  if (style !== 'bald') {
    part(group, 0.66, 0.16, 0.6, 0, 1.66, -0.02, hc); // hair top
    part(group, 0.66, 0.34, 0.12, 0, 1.47, -0.26, hc); // back
  }
  if (style === 'long') {
    part(group, 0.68, 0.72, 0.14, 0, 1.24, -0.27, hc);
    for (const x of [-0.33, 0.33]) part(group, 0.08, 0.5, 0.46, x, 1.4, -0.04, hc);
  }
  if (style === 'bun') part(group, 0.26, 0.24, 0.26, 0, 1.84, -0.14, hc);
  if (style === 'spiky') [-0.2, 0, 0.2].forEach((x, i) => part(group, 0.16, 0.16 + (i % 2) * 0.08, 0.4, x, 1.8 + (i % 2) * 0.04, 0, hc));
  part(group, 0.1, 0.12, 0.04, -0.14, 1.34, 0.29, '#111111'); // eyes, facing +z
  part(group, 0.1, 0.12, 0.04, 0.14, 1.34, 0.29, '#111111');
  if (extra === 'glasses' || extra === 'shades') {
    for (const x of [-0.14, 0.14]) part(group, 0.22, 0.18, 0.02, x, 1.35, 0.315, extra === 'shades' ? '#111111' : '#bfe6ff');
    part(group, 0.56, 0.04, 0.02, 0, 1.42, 0.32, '#222222'); // frame
    if (extra === 'glasses') for (const x of [-0.14, 0.14]) part(group, 0.07, 0.08, 0.02, x, 1.34, 0.335, '#111111'); // eyes behind the lenses
  }
  if (extra === 'tie') {
    part(group, 0.14, 0.08, 0.04, 0, 1.0, 0.29, '#b22222'); // knot
    part(group, 0.12, 0.42, 0.04, 0, 0.74, 0.29, '#b22222');
  }
  if (hat === 'cap') {
    part(group, 0.7, 0.18, 0.64, 0, 1.72, -0.02, color);
    part(group, 0.6, 0.05, 0.3, 0, 1.66, 0.42, color); // brim
  }
  if (hat === 'beanie') {
    part(group, 0.7, 0.28, 0.64, 0, 1.74, -0.02, '#d9534f');
    part(group, 0.14, 0.12, 0.14, 0, 1.94, -0.02, '#f4f4f4'); // pom-pom
  }
  if (hat === 'headphones') {
    part(group, 0.74, 0.06, 0.12, 0, 1.78, 0, '#222222'); // band
    for (const x of [-0.36, 0.36]) part(group, 0.1, 0.26, 0.24, x, 1.38, 0, '#222222');
  }
  if (hat === 'party') {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.44, 10), mat('#ffd23f'));
    cone.position.set(0.08, 1.96, 0);
    cone.rotation.z = -0.2;
    group.add(cone);
  }
  const blob = new THREE.Mesh(new THREE.CircleGeometry(0.55, 12), new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.35, depthWrite: false }));
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.03;
  group.add(blob);
  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.06, 6, 16), new THREE.MeshBasicMaterial({ color: '#fff3a0' }));
  halo.rotation.x = Math.PI / 2;
  halo.position.y = 1.98;
  halo.visible = false;
  group.add(halo);
  return { group, mats: [...mats.values()], limbs, blob, halo };
}

function makeIceBlock(color, look) {
  const { group } = makeCharacter(color, look);
  const ice = new THREE.Mesh(
    new THREE.BoxGeometry(1.5, 2.2, 1.3),
    new THREE.MeshLambertMaterial({ color: '#8fe9ff', emissive: '#2bb6e6', emissiveIntensity: 0.7, transparent: true, opacity: 0.7 }),
  );
  ice.position.y = 1.1;
  group.add(ice);
  const cap = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.18, 1.4), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
  cap.position.y = 2.25;
  group.add(cap);
  group.traverse((m) => (m.castShadow = m !== ice));
  // A pulsing glow on the floor so a frozen teammate stands out even in the dark.
  const glow = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.8, 24), new THREE.MeshBasicMaterial({ color: '#5fd8ff', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  glow.rotation.x = -Math.PI / 2;
  glow.position.y = 0.05;
  glow.name = 'glow';
  group.add(glow);
  // A frost puff that bursts out once when the block forms (animated in frame()).
  const puff = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.9, 24), new THREE.MeshBasicMaterial({ color: '#e8fbff', transparent: true, depthWrite: false }));
  puff.rotation.x = -Math.PI / 2;
  puff.position.y = 0.1;
  puff.name = 'puff';
  group.add(puff);
  return group;
}

export function initRenderer(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, matchMedia('(pointer: coarse)').matches ? 1.5 : 2)); // phones: 1.5 keeps it sharp at about half the pixels of 2
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#05060f');
  scene.add(new THREE.HemisphereLight('#aab4ff', '#20223a', 1.3));
  const sun = new THREE.DirectionalLight('#fff4e0', 1.9);
  const SUN_OFFSET = new THREE.Vector3(12, 30, 8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -28, right: 28, top: 28, bottom: -28, near: 1, far: 80 }); // covers the visible area around the camera
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  const feedCams = MAP.cameras.map(() => new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200));
  let zoomFeed = null; // index of the feed shown full screen, or null for the 3×2 grid
  const aim = (cam, x, y) => {
    cam.position.set(x + CAM_OFFSET.x, CAM_OFFSET.y, y + CAM_OFFSET.z);
    cam.lookAt(x, 0, y);
  };
  const office = buildOffice(scene);

  const tags = document.body.insertBefore(Object.assign(document.createElement('div'), { id: 'tags' }), document.getElementById('ui'));
  Object.assign(tags.style, { position: 'fixed', inset: '0', pointerEvents: 'none' });
  // Darkness outside your vision, cut along the walls you can't see past.
  const dark = document.body.insertBefore(Object.assign(document.createElement('canvas'), { id: 'dark' }), document.getElementById('ui'));
  Object.assign(dark.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', pointerEvents: 'none' });
  const dctx = dark.getContext('2d');
  let darkOn = true;
  function drawDark(on, fx, fz, radius) {
    if (!on) {
      if (darkOn) {
        dctx.setTransform(1, 0, 0, 1, 0, 0); // the last draw left a floor-unit transform, which would clear only part
        dctx.clearRect(0, 0, dark.width, dark.height);
      }
      darkOn = false;
      return;
    }
    darkOn = true;
    dctx.setTransform(1, 0, 0, 1, 0, 0);
    dctx.globalCompositeOperation = 'source-over';
    dctx.clearRect(0, 0, dark.width, dark.height);
    dctx.fillStyle = 'rgba(8,10,22,0.8)'; // dim, not black: you still see the layout, never the people
    dctx.fillRect(0, 0, dark.width, dark.height);
    // Draw in floor units: the camera looks at (fx, fz), and floor depth shrinks by TILT on screen.
    const k = dark.width / innerWidth;
    dctx.setTransform(pxPerUnit * k, 0, 0, pxPerUnit * TILT * k, (innerWidth / 2 - fx * pxPerUnit) * k, (innerHeight / 2 - fz * pxPerUnit * TILT) * k);
    const pts = visibleOutline(fx, fz, radius, (WALL_H * CAM.z) / CAM.y); // floor hidden behind a wall's front face
    dctx.beginPath();
    dctx.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) dctx.lineTo(pts[i], pts[i + 1]);
    dctx.closePath();
    const g = dctx.createRadialGradient(fx, fz, 0, fx, fz, radius);
    g.addColorStop(0.7, '#000');
    g.addColorStop(1, '#0000');
    dctx.globalCompositeOperation = 'destination-out';
    dctx.fillStyle = g;
    dctx.fill();
  }

  // Room names as HTML labels, so furniture never hides them and they stay readable at any size.
  // Their layer sits above the darkness: room names are map info, not secrets, so they stay readable outside your vision.
  // Edge arrows pointing to sabotage fix points that are off screen.
  const arrowLayer = document.body.insertBefore(Object.assign(document.createElement('div'), { id: 'arrows' }), document.getElementById('ui'));
  Object.assign(arrowLayer.style, { position: 'fixed', inset: '0', pointerEvents: 'none' });
  const arrowEls = [];
  function drawArrows(targets) {
    // Arrows ride an oval around the middle of the screen, which keeps them out of the HUD in the corners.
    const cx = innerWidth / 2;
    const cy = innerHeight / 2;
    const rx = cx - 170;
    const ry = cy - 90;
    let n = 0;
    for (const t of targets) {
      const sp = new THREE.Vector3(t.x, 0, t.y).project(camera);
      const dx = ((sp.x + 1) / 2) * innerWidth - cx;
      const dy = ((1 - sp.y) / 2) * innerHeight - cy;
      const e = Math.hypot(dx / rx, dy / ry);
      if (e <= 1) continue; // inside the oval: its floor ring is on screen
      const k = 1 / e;
      const el = arrowEls[n] ?? arrowLayer.appendChild(Object.assign(document.createElement('div'), { className: 'edgearrow' }));
      arrowEls[n++] = el;
      el.className = `edgearrow ${t.kind}`;
      el.style.display = '';
      el.style.left = `${cx + dx * k}px`;
      el.style.top = `${cy + dy * k}px`;
      el.style.transform = `translate(-50%, -50%) rotate(${Math.atan2(dy, dx)}rad)`;
    }
    for (let i = n; i < arrowEls.length; i++) arrowEls[i].style.display = 'none';
  }
  const roomLayer = document.body.insertBefore(Object.assign(document.createElement('div'), { id: 'roomtags' }), document.getElementById('ui'));
  Object.assign(roomLayer.style, { position: 'fixed', inset: '0', pointerEvents: 'none' });
  // Room names, plus the Break Room and a tag on the stand-up desk so everyone finds the button.
  const tagged = [...MAP.rooms.filter((r) => r.name), MAP.lobby, { name: 'Stand-up', x: MAP.table.x - 0.8, y: MAP.table.y - 2 }];
  const roomTags = tagged.map((r) => {
    const el = roomLayer.appendChild(Object.assign(document.createElement('div'), { className: 'roomtag', textContent: r.name }));
    return { el, at: new THREE.Vector3(r.x + 0.8, 0, r.y + 0.8) }; // top-left corner: clear of tables and of players at the centre
  });

  let pxPerUnit = 1;
  function resize() {
    const aspect = innerWidth / innerHeight;
    renderer.setSize(innerWidth, innerHeight, false);
    camera.left = (-VIEW_H * aspect) / 2;
    camera.right = (VIEW_H * aspect) / 2;
    camera.top = VIEW_H / 2;
    camera.bottom = -VIEW_H / 2;
    camera.updateProjectionMatrix();
    pxPerUnit = innerHeight / VIEW_H;
    dark.width = innerWidth; // the darkness is soft-edged, so CSS-pixel resolution is plenty
    dark.height = innerHeight;
    darkOn = true;
  }
  // The CCTV feeds (CSS pixels, top-left origin; see cctv.js), each camera framed exactly on its sixth.
  function feeds() {
    const list = feedRects(innerWidth, innerHeight, zoomFeed);
    for (const f of list) {
      const cam = feedCams[f.i];
      Object.assign(cam, { left: -FEED_AREA.w / 2, right: FEED_AREA.w / 2, top: (FEED_AREA.h * TILT) / 2, bottom: (-FEED_AREA.h * TILT) / 2 });
      cam.updateProjectionMatrix();
      const c = feedCenter(f.i);
      aim(cam, c.x, c.y);
      cam.updateMatrixWorld();
      f.cam = cam;
    }
    return list;
  }
  addEventListener('resize', resize);
  resize();

  const chars = new Map(); // id -> { group, mats, tag, color }
  const ices = new Map(); // playerId -> group
  const snaps = []; // [{ t, pos: Map(id -> {x, y}) }]
  let view = null;
  let local = null; // predicted own position
  const trail = []; // recent predicted positions [{ t, x, y }], to compare with the server's (older) view of us
  let localDir = { x: 0, y: 0 };
  let spectateIdx = 0;
  let lastFrame = performance.now();
  let clockOffset = null; // local time minus server time on the fastest recent update
  let lateMs = 0; // how late updates have arrived lately: the worst one, fading out over a few seconds
  let interpMs = INTERP_MIN_MS; // the delay in use, easing toward what lateMs asks for

  function charFor(p) {
    let c = chars.get(p.id);
    const key = p.color + JSON.stringify(p.look ?? null);
    if (!c || c.key !== key) {
      if (c) {
        scene.remove(c.group);
        c.tag.remove();
      }
      c = { ...makeCharacter(p.color, p.look), key, color: p.color, tag: tags.appendChild(document.createElement('div')) };
      c.tag.className = 'nametag';
      scene.add(c.group);
      chars.set(p.id, c);
    }
    if (c.tag.textContent !== p.name) c.tag.textContent = p.name; // writing it every frame re-lays out the page
    return c;
  }

  function interpolated(id, now) {
    const t = now - interpMs;
    const last = snaps.at(-1);
    if (last && t > last.t && snaps.length > 1) {
      // Nothing newer yet: continue along the last step for a moment instead of freezing.
      const prev = snaps.at(-2);
      const pa = prev.pos.get(id);
      const pb = last.pos.get(id);
      if (!pa || !pb || Math.hypot(pb.x - pa.x, pb.y - pa.y) > 1) return pb; // a teleport (stand-up), not a step
      const k = Math.min(t - last.t, EXTRAPOLATE_MS) / Math.max(1, last.t - prev.t);
      return { x: pb.x + (pb.x - pa.x) * k, y: pb.y + (pb.y - pa.y) * k };
    }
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

  // Others chase their interpolated spot at no more than twice walking speed: a burst of late updates
  // then plays as a short quick walk instead of a jump. Far off (stand-up teleport, first sighting) snaps.
  function follow(c, to, speed, dt) {
    const s = (c.shown ??= { x: to.x, y: to.y });
    const d = Math.hypot(to.x - s.x, to.y - s.y);
    const max = speed * 2 * dt;
    const k = d > 4 || d <= max ? 1 : max / d;
    s.x += (to.x - s.x) * k;
    s.y += (to.y - s.y) * k;
    return s;
  }

  const show = (el, on) => {
    const d = on ? '' : 'none';
    if (el.style.display !== d) el.style.display = d;
  };
  const roundPlayers = () => (view ? view.players.filter((p) => p.inRound) : []);

  return {
    setView(v) {
      const now = performance.now();
      const prevPhase = view?.phase;
      view = v;
      // Stamp each update with the server time it was made, not when it arrived: a stall followed by a burst
      // then still plays back evenly instead of freezing and jumping.
      if (Number.isFinite(v.t)) {
        const d = now - v.t;
        clockOffset = clockOffset === null || d < clockOffset ? d : clockOffset + (d - clockOffset) * 0.02;
      }
      const t = Number.isFinite(v.t) ? v.t + clockOffset : now;
      lateMs = Math.max(now - t, lateMs * 0.99); // 20 updates a second: halves in about 3.5 s
      if (snaps.length && t <= snaps.at(-1).t) snaps.length = 0; // the server restarted: its clock went back
      snaps.push({ t, pos: new Map(v.players.map((p) => [p.id, { x: p.x, y: p.y }])) });
      while (snaps.length > 40) snaps.shift(); // 2 s, enough for the longest delay
      const me = v.you && v.players.find((p) => p.id === v.you.id);
      if (!me) return;
      // Own player: predicted locally; snap on big errors and whenever the server teleports us (meetings).
      const moving = v.phase === 'play' || v.phase === 'lobby';
      if (!local || !moving || prevPhase !== v.phase) local = { x: me.x, y: me.y };
      else {
        // The server's position is one round trip old. Compare it with where we were recently (our trail),
        // not only where we are now, or a slow connection would snap us back every tick and on every stop.
        const still = !localDir.x && !localDir.y;
        const err = Math.min(Math.hypot(me.x - local.x, me.y - local.y), ...trail.map((q) => Math.hypot(me.x - q.x, me.y - q.y)));
        // Standing still, glide onto the server's position: it keeps walking a tick after you let go,
        // and without this the small gaps would add up until a visible jump.
        if (err > 2) local = { x: me.x, y: me.y };
        // Just stopped, the server is still catching up along our trail: wait. Once the trail has aged out, settle exactly.
        else if (err > 1.5 || (still && (trail.length ? err > 0.25 : Math.hypot(me.x - local.x, me.y - local.y) > 0.01))) {
          local.x += (me.x - local.x) * 0.3;
          local.y += (me.y - local.y) * 0.3;
        }
      }
    },
    setLocalDir(dir) {
      localDir = dir;
    },
    // Where we have walked our own player to, for reporting to the server; null when we don't control it.
    ownPos() {
      const me = view?.you && view.players.find((p) => p.id === view.you.id);
      if (!local || !me?.inRound || view.you.spectator || view.you.inTunnel || (view.phase !== 'play' && view.phase !== 'lobby')) return null;
      return local;
    },
    toggleFeed(i) {
      zoomFeed = zoomFeed === null ? i : null;
    },
    cycleSpectateTarget() {
      spectateIdx += 1;
    },
    frame(now) {
      const dt = Math.min(0.1, (now - lastFrame) / 1000);
      lastFrame = now;
      // Grow the delay fast (others briefly slow down), shrink it slowly (they briefly speed up).
      const want = Math.min(INTERP_MAX_MS, Math.max(INTERP_MIN_MS, 100 + lateMs));
      interpMs += Math.max(-dt * 100, Math.min(dt * 500, want - interpMs));
      office.animate(now, view);
      if (!view?.you) {
        renderer.render(scene, camera);
        return;
      }
      const you = view.you;
      const meView = view.players.find((p) => p.id === you.id);
      const inRound = meView?.inRound && !you.spectator;
      const moving = view.phase === 'play' || view.phase === 'lobby';
      const solids = solidsFor(view);
      if (inRound && local && moving && !you.inTunnel && !you.stunnedIn && (localDir.x || localDir.y)) {
        if (meView.alive) {
          const n = moveWithWalls(local.x, local.y, localDir.x * PLAYER_SPEED * dt, localDir.y * PLAYER_SPEED * dt, PLAYER_RADIUS, solids);
          local = n;
          trail.push({ t: now, x: n.x, y: n.y });
        } else {
          local = { x: local.x + localDir.x * GHOST_SPEED * dt, y: local.y + localDir.y * GHOST_SPEED * dt };
          trail.push({ t: now, ...local });
        }
      }
      while (trail.length && now - trail[0].t > 1000) trail.shift(); // shortcut: handles round trips up to 1 s

      // Who the camera follows.
      let focus;
      if (inRound && local) focus = local;
      else {
        const list = roundPlayers();
        const target = list.length ? list[spectateIdx % list.length] : null;
        focus = target ? interpolated(target.id, now) ?? target : { x: MAP.width / 2, y: MAP.height / 2 };
      }
      const fx = focus.x;
      const fz = focus.y;
      camera.position.set(fx + CAM_OFFSET.x, CAM_OFFSET.y, fz + CAM_OFFSET.z);
      camera.lookAt(fx, 0, fz);
      camera.updateMatrixWorld();
      sun.position.set(fx + SUN_OFFSET.x, SUN_OFFSET.y, fz + SUN_OFFSET.z);
      sun.target.position.set(fx, 0, fz);

      // Vision: living in-round players during play see only nearby living players.
      const sab = you.role === 'saboteur';
      const radius = VISION_RADIUS * (sab ? view.settings.imposterVision : view.settings.crewVision)
        * (view.sabotage?.kind === 'blackout' && !sab ? BLACKOUT_VISION : 1);
      const limited = inRound && meView.alive && view.phase === 'play';
      drawDark(limited && !you.watching, fx, fz, radius);
      const seen = (x, y) => !limited || you.watching || canSee(focus.x, focus.y, x, y, radius);
      if (!you.watching) zoomFeed = null;
      const fixes = !view.sabotage ? [] : view.sabotage.kind === 'blackout' ? [MAP.panels.breaker] : [MAP.panels.heatA, MAP.panels.heatB];
      // Arrows only for emergencies (Blackout / Overheat fix points); normal tasks are found with the map.
      drawArrows(inRound && view.phase === 'play' && !you.watching ? fixes.map((p) => ({ x: p.x, y: p.y, kind: 'fix' })) : []);
      const cctv = you.watching ? feeds() : null;
      const hideGhosts = inRound && meView.alive; // the living never see ghosts, meetings included
      // Screen position (CSS px) of a world point: in the main view, or in whichever CCTV feed shows it.
      const screenAt = (v) => {
        if (!cctv) {
          const sp = v.clone().project(camera);
          return Math.abs(sp.x) <= 1.1 && Math.abs(sp.y) <= 1.1 ? { x: ((sp.x + 1) / 2) * innerWidth, y: ((1 - sp.y) / 2) * innerHeight } : null;
        }
        for (const f of cctv) {
          const sp = v.clone().project(f.cam);
          if (Math.abs(sp.x) > 1 || Math.abs(sp.y) > 1) continue;
          return { x: f.x + ((sp.x + 1) / 2) * f.w, y: f.y + ((1 - sp.y) / 2) * f.h };
        }
        return null;
      };
      // Moved with transform, not left/top, so the browser doesn't re-lay out the page for every tag every frame.
      const place = (el, v, shift = '') => {
        const at = screenAt(v);
        show(el, !!at);
        if (at) el.style.transform = `translate(${at.x}px, ${at.y}px)${shift}`;
      };
      roomLayer.classList.toggle('small', !!cctv && zoomFeed === null);
      tags.classList.toggle('small', !!cctv && zoomFeed === null);
      for (const t of roomTags) place(t.el, t.at);

      const live = new Set();
      for (const p of roundPlayers()) {
        const c = charFor(p);
        live.add(p.id);
        const pos = p.id === you.id && local && inRound ? local : follow(c, interpolated(p.id, now) ?? p, p.alive ? PLAYER_SPEED : GHOST_SPEED, dt);
        const partnerInTunnel = p.inTunnel && you.role === 'saboteur' && p.id !== you.id;
        const visible = (!p.inTunnel || partnerInTunnel) && seen(pos.x, pos.y) && (p.alive || !hideGhosts);
        c.group.visible = visible;
        show(c.tag, visible);
        if (!visible) continue;
        const prev = c.group.position;
        const dx = pos.x - prev.x;
        const dz = pos.y - prev.z;
        const walking = p.alive && Math.hypot(dx, dz) > 0.01;
        if (Math.hypot(dx, dz) > 0.01) c.group.rotation.y = Math.atan2(dx, dz);
        const swing = walking ? Math.sin(now / 90) * 0.7 : 0;
        c.limbs.forEach((l, i) => (l.rotation.x = swing * (i === 0 || i === 3 ? 1 : -1)));
        c.blob.visible = p.alive;
        c.halo.visible = !p.alive;
        const bob = walking ? Math.abs(Math.sin(now / 90)) * 0.05 : 0;
        c.group.position.set(pos.x, (p.alive ? 0 : 0.3 + Math.sin(now / 300) * 0.1) + bob, pos.y);
        const opacity = partnerInTunnel ? 0.3 : p.alive ? (p.connected ? 1 : 0.6) : 0.45;
        if (c.opacity !== opacity) {
          c.opacity = opacity;
          for (const m of c.mats) {
            m.opacity = opacity;
            if (m.transparent !== opacity < 1) {
              m.transparent = opacity < 1;
              m.needsUpdate = true;
            }
          }
        }
        place(c.tag, new THREE.Vector3(pos.x, 2.2, pos.y), ' translate(-50%, -100%)');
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
          const who = view.players.find((p) => p.id === b.playerId);
          const g = makeIceBlock(who?.color ?? '#888888', who?.look);
          g.position.set(b.x, 0, b.y);
          g.userData.born = now;
          scene.add(g);
          ices.set(b.playerId, g);
        }
        const g = ices.get(b.playerId);
        // The block pops up with a little overshoot while a frost ring bursts outward and fades.
        const t = Math.min(1, (now - g.userData.born) / 350);
        g.scale.setScalar(1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2);
        const puff = g.getObjectByName('puff');
        const pt = Math.min(1, (now - g.userData.born) / 700);
        puff.scale.setScalar(1 + pt * 4);
        puff.material.opacity = 1 - pt;
        puff.visible = pt < 1;
        g.visible = seen(b.x, b.y);
        g.getObjectByName('glow').material.opacity = 0.45 + Math.sin(now / 180) * 0.35;
      }
      for (const [id, g] of ices) {
        if (blockIds.has(id)) continue;
        scene.remove(g);
        ices.delete(id);
      }

      if (cctv) {
        renderer.setViewport(0, 0, innerWidth, innerHeight);
        renderer.clear(); // black bars around the feeds
        renderer.setScissorTest(true);
        for (const f of cctv) {
          const y = innerHeight - f.y - f.h; // GL viewports start bottom-left
          renderer.setViewport(f.x, y, f.w, f.h);
          renderer.setScissor(f.x, y, f.w, f.h);
          renderer.render(scene, f.cam);
        }
        renderer.setScissorTest(false);
        renderer.setViewport(0, 0, innerWidth, innerHeight);
      } else renderer.render(scene, camera);
    },
  };
}
