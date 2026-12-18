// Silent Layoffs LAN server: serves the game files and runs the authoritative game loop over socket.io.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Server } from 'socket.io';
import { PORT, TICK_HZ } from './shared/constants.js';
import { createGame, addPlayer, removeSocket, setColor, setLook, setSettings } from './game/state.js';
import { startRound, setInput, tick, tryFreeze, hostEndGame } from './game/round.js';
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
  ['/', path.join(ROOT, 'public')],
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

// The link players share. Render and Fly.io set these for us; PUBLIC_URL overrides both.
const env = process.env;
const PUBLIC_URL = env.PUBLIC_URL || env.RENDER_EXTERNAL_URL || (env.FLY_APP_NAME ? `https://${env.FLY_APP_NAME}.fly.dev` : null);
const ROOM_CODE = (env.ROOM_CODE ?? '').trim().toLowerCase();
// With HOST_CODE set, only a player who joins with it can be host (start, settings, end game).
const HOST_CODE = (env.HOST_CODE ?? '').trim().toLowerCase();

export function startServer(port = PORT) {
  const game = createGame();
  const lan = Object.values(networkInterfaces()).flat().find((a) => a.family === 'IPv4' && !a.internal);
  const server = http.createServer(async (req, res) => {
    try {
      const file = resolveStatic(req.url ?? '');
      const type = file && TYPES[path.extname(file)];
      if (!type) return res.writeHead(404).end('Not found');
      const body = await readFile(file);
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' }).end(body);
    } catch {
      res.writeHead(404).end('Not found');
    }
  });
  const io = new Server(server);
  const playerOf = (socket) => [...game.players.values()].find((p) => p.socketId === socket.id && p.connected)?.id;

  io.on('connection', (socket) => {
    socket.emit('build', BUILD);
    socket.emit('needsCode', { room: !!ROOM_CODE, host: !!HOST_CODE });
    socket.on('join', (msg, ack) => {
      // On a public link, ROOM_CODE keeps strangers out: players must type it to join.
      const code = String(msg?.code ?? '').trim().toLowerCase();
      const isHostCode = !!HOST_CODE && code === HOST_CODE;
      const codeOk = !ROOM_CODE || code === ROOM_CODE || isHostCode; // the host code also opens the room
      const r = playerOf(socket) ? { ok: false, error: 'already-joined' }
        : !codeOk ? { ok: false, error: 'code-wrong' }
        : addPlayer(game, msg?.name, socket.id, Date.now(), !HOST_CODE || isHostCode);
      if (typeof ack === 'function') ack(r);
    });
    const act = (event, fn) => socket.on(event, (msg) => {
      const id = playerOf(socket);
      if (!id) return;
      try {
        fn(id, msg, Date.now());
      } catch (e) {
        console.error(`Ignored bad '${event}' message:`, e.message); // one bad client must not stop the game
      }
    });
    act('color', (id, msg) => setColor(game, id, msg?.color));
    act('look', (id, msg) => setLook(game, id, msg));
    act('start', (id, _msg, now) => startRound(game, id, now));
    act('endGame', (id, _msg, now) => hostEndGame(game, id, now));
    act('input', (id, msg) => setInput(game, id, msg));
    act('freeze', (id, _msg, now) => tryFreeze(game, id, now));
    act('report', (id, _msg, now) => tryReport(game, id, now));
    act('meeting', (id, _msg, now) => tryCallMeeting(game, id, now));
    act('vote', (id, msg, now) => castVote(game, id, msg?.target, now));
    act('ready', (id, _msg, now) => readyToVote(game, id, now));
    act('chat', (id, msg, now) => sendChat(game, id, msg?.text, now));
    act('settings', (id, msg) => setSettings(game, id, msg));
    act('task', (id, msg, now) => completeTask(game, id, msg?.station, now));
    act('sabotage', (id, msg, now) => trySabotage(game, id, msg?.kind, now));
    act('lockDoors', (id, msg, now) => tryLockDoors(game, id, msg?.room, now));
    act('hatch', (id, _msg, now) => useHatch(game, id, now));
    act('hatchNext', (id) => nextHatch(game, id));
    act('cctv', (id, msg) => setWatching(game, id, msg?.on === true));
    act('device', (id, msg) => setDevice(game, id, typeof msg?.name === 'string' ? msg.name : null));
    socket.on('disconnect', () => removeSocket(game, socket.id));
  });

  let last = Date.now();
  const loop = setInterval(() => {
    const now = Date.now();
    tick(game, now, now - last);
    last = now;
    for (const p of game.players.values()) {
      if (p.connected) io.to(p.socketId).emit('state', { ...viewFor(game, p.id, now), joinUrl });
    }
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
    console.error(`Port ${wanted} is already in use. Run with another port, e.g.  PORT=3100 npm start`);
    process.exit(1);
  });
  const ips = Object.values(networkInterfaces()).flat().filter((a) => a.family === 'IPv4' && !a.internal);
  if (PUBLIC_URL) console.log(`Silent Layoffs is running. Players open: ${PUBLIC_URL}`);
  console.log('Silent Layoffs is running. Teammates on the same wifi can open:');
  for (const a of ips) console.log(`  http://${a.address}:${port}`);
  console.log(`  (this laptop: http://localhost:${port})`);
}
