# Silent Layoffs

**The Corporate Survival Game.** A multiplayer hidden-traitor game that runs in the browser, set in a 3D model of an office.

Grinders walk the floor finishing their tasks to hit the quarterly targets. One to three Quiet Quitters hide among them, quietly muting colleagues and sabotaging the office. When someone finds an ice block, or calls a Stand-up, everyone talks and votes on who gets let go.

It plays on laptops and phones, 4 to 15 players a floor, and up to three floors (games) at once.

## Playing

Open the game's link, type a name, pick a floor and press Join. The full rules, with pictures, are on the How to play page (`/help.html`, linked from the join screen).

| Term | Meaning |
|---|---|
| Grinder | A crew member. Wins by finishing all tasks or letting go of every Quiet Quitter. |
| Quiet Quitter | The traitor. Wins when they equal the Grinders, or when a sabotage runs out. |
| Mute | What a Quiet Quitter does to a Grinder. The muted player turns into an ice block and plays on as a Lurker. |
| Lurker | A muted or let-go player. Floats through walls and can't vote; Grinder Lurkers can still finish tasks. |
| Stand-up | An emergency meeting: discuss, then vote. |
| Hatch | A Quiet Quitter's shortcut between rooms. |
| Sabotage | Wi-Fi down (dims vision), Deadline crunch (must be fixed in time), Revoke badges (locks a room's doors). |

**Controls.** Laptop: WASD or arrow keys to move, E or Space to use, R to report, Q to mute, M for the map. Phone: drag anywhere to move and tap the round buttons. On Android, Full screen locks the game sideways; on iPhone, add the page to the home screen to play full screen.

Players who join during a round watch until the next one starts. A player whose connection drops gets their character back automatically when the tab reconnects, or on reloading the same tab.

## Running it locally

Needs Node.js 22 or newer.

```bash
npm install
npm start
```

Open http://localhost:3100. Others on the same wifi can join at the address the server prints (for example `http://192.168.1.20:3100`). Set `PORT` to use a different port.

```bash
npm test        # rule and map tests (node:test)
npm run build   # minified browser bundle in dist/
```

With `NODE_ENV=production` the server serves `dist/` instead of `public/`, so run `npm run build` first.

## Configuration

All optional, set as environment variables:

| Variable | What it does |
|---|---|
| `PORT` | Port to listen on (default 3100). |
| `ROOM_CODE` | Players must type this code to join. Use it on a public link. |
| `HOST_CODE` | Only a player who joins with this code can host: start the round, change settings, end the game. It also opens the room. |
| `PUBLIC_URL` | The invite link shown in the lobby. Defaults to Railway's domain, then the wifi address. |
| `NODE_ENV` | `production` serves the minified build. |

## Hosting

The game is hosted on Railway, built from the `Dockerfile` (a build stage bundles the browser code, then a slim runtime stage runs the server).

```bash
railway up --service silent-layoffs --ci
```

Run exactly **one** replica. Every game lives in that server's memory, so a second copy would split the players, and a restart ends any game in progress.

## How it's built

- **Server** (`server.js`, `game/`): one Node.js process serves the page and runs each floor's game 20 times a second over socket.io (WebSocket, compressed). The game rules are pure functions in `game/`, so they can be tested without a network.
- **Client** (`public/js/`): three.js draws the office. Each player predicts their own movement, and sees the others smoothly interpolated with an adaptive delay that grows on a poor connection.
- **Shared** (`shared/`): the map, constants and wall collision, used by both sides.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the full picture, and `docs/superpowers/` for the design spec, plan and backlog.

```
server.js          HTTP + socket.io server, rooms, the game loop
game/              rules: state, round, meeting, tasks, sabotage, devices, per-player view
shared/            map, constants, collision (server and browser)
public/            index.html, help.html, styles, browser code in js/
scripts/build.js   esbuild bundle and minify into dist/
test/              node:test suites
```
