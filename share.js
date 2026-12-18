// Play with teammates outside the office: starts a free Cloudflare quick tunnel,
// then the game server with the tunnel's public link as the lobby's invite link.
// Usage:  ROOM_CODE=pizza npm run share      (needs cloudflared: brew install cloudflared)
import { spawn } from 'node:child_process';

const port = Number(process.env.PORT) || 3100;
const tunnel = spawn('cloudflared', ['tunnel', '--no-autoupdate', '--url', `http://localhost:${port}`], { stdio: ['ignore', 'pipe', 'pipe'] });
tunnel.on('error', () => {
  console.error('cloudflared is not installed. Install it with:  brew install cloudflared');
  process.exit(1);
});
tunnel.on('exit', (code) => {
  console.error(`The Cloudflare tunnel stopped (code ${code}). Remote players can no longer join.`);
  process.exit(1);
});
const stop = () => { tunnel.kill(); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

let started = false;
const onOutput = async (chunk) => {
  const url = String(chunk).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/)?.[0];
  if (!url || started) return;
  started = true;
  process.env.PUBLIC_URL = url; // read by server.js when it loads
  const { startServer } = await import('./server.js');
  await startServer(port).catch((e) => {
    console.error(e.code === 'EADDRINUSE' ? `Port ${port} is already in use. Stop the other game server or use PORT=3200 npm run share` : e.message);
    stop();
  });
  console.log(`\nSilent Layoffs is online. Share this link: ${url}`);
  console.log(process.env.ROOM_CODE ? `Room code: ${process.env.ROOM_CODE}` : 'No room code set: anyone with the link can join. Use  ROOM_CODE=pizza npm run share');
  console.log('Keep this window open and the laptop awake. Press Ctrl+C to stop.');
};
tunnel.stdout.on('data', onOutput);
tunnel.stderr.on('data', onOutput);
