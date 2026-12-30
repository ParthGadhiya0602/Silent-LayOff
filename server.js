// Stand-up Suspects LAN server: serves the game files and runs the authoritative game loop over socket.io.
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Server } from 'socket.io';
import { PORT, TICK_HZ } from './shared/constants.js';
import { createGame, addPlayer, removeSocket, setColor, setLook, setSettings } from './game/state.js';
import { startRound, setInput, setPosition, tick, tryFreeze, hostEndGame } from './game/round.js';
import { tryReport, tryCallMeeting, castVote, readyToVote, sendChat } from './game/meeting.js';
import { viewFor } from './game/view.js';
import { BUILD } from './shared/build.js';
import { completeTask } from './game/tasks.js';
import { trySabotage, tryLockDoors } from './game/sabotage.js';
import { useHatch, nextHatch, setWatching, setDevice } from './game/devices.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const MOUNTS = [
  ['/vendor/three/addons/', path.join(ROOT, 'node_modules/three/examples/jsm')],
  ['/vendor/three/', path.join(ROOT, 'node_modules/three/build')],
  ['/shared/', path.join(ROOT, 'shared')],
  // The Docker image runs `npm run build` and sets NODE_ENV=production: serve the bundled, minified dist/.
  ['/', path.join(ROOT, process.env.NODE_ENV === 'production' ? 'dist' : 'public')],
];
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

// Maps a URL path to a file inside an allowed folder, or null. Blocks ../ and encoded traversal.
export function resolveStatic(urlPath) {
  let p;
  try {
    p = decodeURIComponent(urlPath.split('?')[0]);
  } catch {
    return null;
  }
  if (p === '/') p = '/index.html';
  if (p.includes('\0')) return null;
  const mount = MOUNTS.find(([pre]) => p.startsWith(pre));
  if (!mount) return null; // e.g. `OPTIONS *` or absolute-form request targets
  const [prefix, base] = mount;
  const file = path.resolve(base, '.' + p.slice(prefix.length - 1));
  return file.startsWith(base + path.sep) ? file : null;
}

// The link players share. Railway sets RAILWAY_PUBLIC_DOMAIN once the service has a public domain; PUBLIC_URL overrides it.
const env = process.env;
const PUBLIC_URL = env.PUBLIC_URL || (env.RAILWAY_PUBLIC_DOMAIN ? `https://${env.RAILWAY_PUBLIC_DOMAIN}` : null);
const ROOM_CODE = (env.ROOM_CODE ?? '').trim().toLowerCase();
// With HOST_CODE set, only a player who joins with it can be host (start, settings, end game).
const HOST_CODE = (env.HOST_CODE ?? '').trim().toLowerCase();

// Each file read, fingerprinted and gzipped once, and again only when it changes on disk.
const files = new Map();
async function load(file) {
  const { mtimeMs } = await stat(file);
  const hit = files.get(file);
  if (hit?.mtimeMs === mtimeMs) return hit;
  const raw = await readFile(file);
  const f = { mtimeMs, raw, gz: gzipSync(raw), etag: `"${createHash('sha1').update(raw).digest('base64url').slice(0, 16)}"` };
  files.set(file, f);
  return f;
}

export function startServer(port = PORT) {
  const lan = Object.values(networkInterfaces()).flat().find((a) => a.family === 'IPv4' && !a.internal);
  const server = http.createServer(async (req, res) => {
    try {
      const file = resolveStatic(req.url ?? '');
      const type = file && TYPES[path.extname(file)];
      if (!type) return res.writeHead(404).end('Not found');
      const f = await load(file);
      // no-cache: the browser asks every time, but an unchanged file costs a 304 with no body.
      const headers = { 'Content-Type': type, 'Cache-Control': 'no-cache', ETag: f.etag, Vary: 'Accept-Encoding' };
      if (req.headers['if-none-match'] === f.etag) return res.writeHead(304, headers).end();
      if (/\bgzip\b/.test(req.headers['accept-encoding'] ?? '')) return res.writeHead(200, { ...headers, 'Content-Encoding': 'gzip' }).end(f.gz);
      res.writeHead(200, headers).end(f.raw);
    } catch {
      res.writeHead(404).end('Not found');
    }
  });
  // Compress socket messages: each player gets a ~2.4 KB update 20 times a second, and consecutive
  // updates are nearly identical, so deflate (which remembers the last ones) shrinks them several times.
  // Uncompressed, a weak phone connection fell behind and queued seconds of updates.
  const io = new Server(server, { perMessageDeflate: { threshold: 256 } });
  // Three floors: separate games on the same map. A socket belongs to at most one floor (socket.data.room).
  const rooms = [1, 2, 3].map((n) => ({ id: `floor-${n}`, name: `Floor ${n}`, game: createGame() }));
  const playerOf = (socket, game) => [...game.players.values()].find((p) => p.socketId === socket.id && p.connected)?.id;
  // What the join screen shows: players on each floor, whether a game is on, and whether it has a host.
  const roomList = () => rooms.map(({ id, name, game }) => {
    const here = [...game.players.values()].filter((p) => p.connected);
    return { id, name, players: here.length, started: game.phase !== 'lobby', hasHost: here.some((p) => p.id === game.hostId) };
  });

  io.on('connection', (socket) => {
    socket.emit('build', BUILD);
    socket.emit('needsCode', { room: !!ROOM_CODE, host: !!HOST_CODE });
    socket.emit('rooms', roomList());
    socket.on('join', (msg, ack) => {
      const room = rooms.find((r) => r.id === msg?.room);
      const game = room?.game;
      // On a public link, ROOM_CODE keeps strangers out: players must type it to join.
      const code = String(msg?.code ?? '').trim().toLowerCase();
      const isHostCode = !!HOST_CODE && code === HOST_CODE;
      const codeOk = !ROOM_CODE || code === ROOM_CODE || isHostCode; // the host code also opens the room
      const hostHere = game && game.players.get(game.hostId)?.connected;
      const r = socket.data.room ? { ok: false, error: 'already-joined' }
        : !room ? { ok: false, error: 'room-invalid' }
        : !codeOk ? { ok: false, error: 'code-wrong' }
        : isHostCode && hostHere ? { ok: false, error: 'host-taken' } // one host per floor
        : addPlayer(game, msg?.name, socket.id, Date.now(), !HOST_CODE || isHostCode, typeof msg?.key === 'string' ? msg.key.slice(0, 64) : null);
      if (r.ok) socket.data.room = room;
      if (r.replaced) io.sockets.sockets.get(r.replaced)?.disconnect(true); // the same tab's dead connection
      if (typeof ack === 'function') ack(r);
    });
    // Back to the floor picker (lobby only, so a game in progress is never left a player short).
    socket.on('rtt', (ack) => typeof ack === 'function' && ack()); // round-trip timer for the in-game ping readout
    socket.on('leave', () => {
      const game = socket.data.room?.game;
      if (!game || game.phase !== 'lobby') return;
      removeSocket(game, socket.id);
      socket.data.room = null;
    });
    const act = (event, fn) => socket.on(event, (msg) => {
      const game = socket.data.room?.game;
      const id = game && playerOf(socket, game);
      if (!id) return;
      try {
        fn(game, id, msg, Date.now());
      } catch (e) {
        console.error(`Ignored bad '${event}' message:`, e.message); // one bad client must not stop the game
      }
    });
    act('color', (game, id, msg) => setColor(game, id, msg?.color));
    act('look', (game, id, msg) => setLook(game, id, msg));
    act('start', (game, id, _msg, now) => startRound(game, id, now));
    act('endGame', (game, id, _msg, now) => hostEndGame(game, id, now));
    act('input', (game, id, msg) => setInput(game, id, msg));
    act('pos', (game, id, msg, now) => setPosition(game, id, msg, now));
    act('freeze', (game, id, _msg, now) => tryFreeze(game, id, now));
    act('report', (game, id, _msg, now) => tryReport(game, id, now));
    act('meeting', (game, id, _msg, now) => tryCallMeeting(game, id, now));
    act('vote', (game, id, msg, now) => castVote(game, id, msg?.target, now));
    act('ready', (game, id, _msg, now) => readyToVote(game, id, now));
    act('chat', (game, id, msg, now) => sendChat(game, id, msg?.text, now));
    act('settings', (game, id, msg) => setSettings(game, id, msg));
    act('task', (game, id, msg, now) => completeTask(game, id, msg?.station, now));
    act('sabotage', (game, id, msg, now) => trySabotage(game, id, msg?.kind, now));
    act('lockDoors', (game, id, msg, now) => tryLockDoors(game, id, msg?.room, now));
    act('hatch', (game, id, _msg, now) => useHatch(game, id, now));
    act('hatchNext', (game, id) => nextHatch(game, id));
    act('cctv', (game, id, msg) => setWatching(game, id, msg?.on === true));
    act('device', (game, id, msg) => setDevice(game, id, typeof msg?.name === 'string' ? msg.name : null));
    socket.on('disconnect', () => socket.data.room && removeSocket(socket.data.room.game, socket.id));
  });

  let last = Date.now();
  let ticks = 0;
  const loop = setInterval(() => {
    const now = Date.now();
    for (const { game, name } of rooms) {
      tick(game, now, now - last);
      for (const p of game.players.values()) {
        if (p.connected) io.to(p.socketId).emit('state', { ...viewFor(game, p.id, now), joinUrl, room: name, t: now });
      }
    }
    last = now;
    if (++ticks % TICK_HZ === 0) io.emit('rooms', roomList()); // once a second, for the join screen
  }, 1000 / TICK_HZ);

  let joinUrl = null;
  server.on('listening', () => { joinUrl = PUBLIC_URL ?? (lan ? `http://${lan.address}:${server.address().port}` : null); });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, () => {
      resolve({
        port: server.address().port,
        close: () => new Promise((done) => { clearInterval(loop); io.close(); server.close(() => done()); }),
      });
    });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const wanted = Number(process.env.PORT) || PORT;
  const { port } = await startServer(wanted).catch((e) => {
    if (e.code !== 'EADDRINUSE') throw e;
    console.error(`Port ${wanted} is already in use. Run with another port, e.g.  PORT=3100 npm run dev`);
    process.exit(1);
  });
  const ips = Object.values(networkInterfaces()).flat().filter((a) => a.family === 'IPv4' && !a.internal);
  if (PUBLIC_URL) console.log(`Stand-up Suspects is running. Players open: ${PUBLIC_URL}`);
  console.log('Stand-up Suspects is running. Teammates on the same wifi can open:');
  for (const a of ips) console.log(`  http://${a.address}:${port}`);
  console.log(`  (this laptop: http://localhost:${port})`);
}
