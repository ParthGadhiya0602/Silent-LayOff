# Silent Layoffs: Architecture

A high-level map of how the game is built. For gameplay rules, see `public/help.html`.

## Overview

Silent Layoffs is a multiplayer social-deduction game that runs in the browser. One Node.js process does three jobs:

- It serves the web page.
- It holds the true game state.
- It streams that state to every player over WebSockets.

The browser draws the office in 3D with three.js and sends player input back to the server.

```
 Browser (per player)                         Node server (one process)
 ┌───────────────────────────┐   socket.io   ┌──────────────────────────────┐
 │ main.js   state + socket  │ ── actions ─▶ │ server.js  rooms, join, act()│
 │ input.js  keys / touch    │               │   │                          │
 │ render.js three.js scene  │ ◀─ view ───── │   ▼  20 Hz loop per room     │
 │ ui.js     HUD / screens   │   (20 Hz)     │ game/*.js  pure rule modules │
 └───────────────────────────┘               │ view.js    per-player view   │
              ▲                              └──────────────────────────────┘
              └──────── shared/ (map, constants, collision) ────────┘
```

## Core patterns

### 1. Server-authoritative state

The server owns the only real copy of each game. Clients send *intents*: move in a direction, mute, vote, start a task. Clients never send results. The server checks every intent against the rules and ignores the ones that are invalid. Cheating is hard because a client cannot claim it did something.

### 2. Fixed-tick simulation loop

`server.js` runs `setInterval` at `TICK_HZ` (20 Hz). On each tick, for every room, it does the following:

1. It advances the simulation with `tick(game, now, dt)`. This covers movement, timers, sabotage and devices.
2. It checks the phase timers and the win conditions.
3. It builds and sends each connected player their own view.

### 3. Pure rule modules (functional core, imperative shell)

`game/` holds plain functions shaped as `(game, playerId, ...args, now)`. Each one mutates the `game` object passed to it.

- They do no I/O and use no sockets or globals.
- They never throw on bad input. They return `false` or `{ ok: false, error }` instead.
- `now` and `rng` are passed in, so tests can control time and chance.

| Module | Responsibility |
|---|---|
| `state.js` | Create a game; add or remove players; colour, look and settings; host assignment |
| `round.js` | Start a round, roles, movement input, the tick, mute (freeze), win check, host end game |
| `meeting.js` | Report, stand-up, chat, voting, tally, let go (eject) |
| `tasks.js` | Task assignment, completion, quarterly-target totals |
| `sabotage.js` | Wi-Fi down, deadline crunch, revoke badges (door locks), fixes |
| `devices.js` | Hatches (vents), cameras, Admin, Vitals, door log |
| `view.js` | `viewFor(game, playerId, now)`: the snapshot one player is allowed to see |

`server.js` is the thin shell around these modules. It handles sockets, join checks, rooms and the loop, and it routes every socket event through one helper:

```js
act('vote', (game, id, msg, now) => castVote(game, id, msg?.target, now));
```

`act` finds the caller's room and player id, then calls the rule function. A new action costs one line here plus one rule function.

### 4. Per-player views (information hiding)

The server does not broadcast the whole state. `viewFor` builds a tailored snapshot for each player:

- Crew never receive other players' roles.
- Living crew never learn that someone is in a hatch tunnel.
- Device data (Admin counts, Vitals, door log) is sent only while that screen is open.
- Votes stay hidden until the eject screen.

Lurkers (ghosts), spectators and the Quiet Quitter see more, each by explicit rule.

### 5. Phase state machine

Each game moves through fixed phases. `phaseEndsAt` drives the timed phases.

```
lobby ─start─▶ reveal ─▶ play ─report/stand-up─▶ discussion ─▶ voting ─▶ eject ─▶ play …
                          │                                                 │
                          └──────── win check / host ends game ─────────────┴─▶ end ─▶ lobby
```

The client renders whichever screen matches `view.phase`.

### 6. Client prediction with reconciliation

The client moves its own player at once, using the same `moveWithWalls` collision code as the server. That code lives in `shared/collision.js`. The client reports where it walked to (`pos`, up to 20 times a second). The server's `setPosition` accepts the move only if it is walkable: walls and locked doors stop it, and it can be no faster than walking speed. This way a jittery phone connection can't drag the player back. When the server's position arrives, `render.js` compares it with a short trail of recently predicted positions:

- A small difference is ignored. It is only latency.
- A medium difference glides back to the server position.
- A large difference snaps to it.

Other players are drawn 200 ms in the past, interpolated between snapshots. Snapshots are placed by the server time they carry (`t`), not by when they arrived, so a stall followed by a burst plays back evenly instead of jumping.

### 7. Shared code, one source of truth

`shared/` is imported by both the server and the browser. The server serves it at `/shared/`.

- `map.js`: rooms, walls, furniture, stations, hatches, cameras.
- `constants.js`: speeds, ranges, timers, limits, setting and look choices.
- `collision.js`: circle-against-rectangle wall sliding.
- `build.js`: a hash of the map and movement constants. The server sends it on connect. If a browser's hash differs, it shows a "server is running old code" warning, so a mismatch between client and server movement rules is caught instead of causing jitter.

### 8. Multiple rooms (floors)

`rooms` is a fixed list of three `{ id, name, game }` entries: Floor 1, Floor 2 and Floor 3. Each one is an independent `createGame()`. The pure modules already take `game` as an argument, so multi-room support needed no change to the rules.

- The socket remembers its room in `socket.data.room`.
- The loop ticks every room.
- `io.emit('rooms', roomList())` runs once a second and feeds the floor picker: player counts, started or waiting, and whether the floor has a host.

## Client structure

Locally (`npm start`) there is no build step. Plain ES modules are loaded with an import map, and three.js comes from `node_modules` at `/vendor/three/`, so editing a file and reloading is enough.

In production, the Docker image runs `npm run build` (`scripts/build.js`, esbuild). It bundles and minifies the browser code into `dist/` and keeps only the parts of three.js the game uses. With `NODE_ENV=production` the server serves `dist/` instead of `public/`. In both modes the server gzips each file once and sends an ETag, so a reload of an unchanged file is a 304 with no body. A first load is about 200 KB instead of 2.5 MB.

| File | Role |
|---|---|
| `main.js` | Socket connection, the single `state` object, action dispatch, auto-rejoin |
| `render.js` | three.js scene, office geometry, characters, camera, prediction and smoothing |
| `ui.js` | HTML overlay: join and floor picker, Break Room, HUD, meetings, tasks, end screen |
| `input.js` | Keyboard and touch joystick into a movement direction |
| `vision.js` | Line-of-sight and vision radius |
| `cctv.js` | Camera feed views |
| `sound.js` | Sound effects and mute |
| `help.js` | The how-to-play page |

UI events use one delegated `pointerdown` listener. Elements carry `data-action` and `data-arg` attributes, and these map to functions in `main.js`.

## Access control

Two environment variables control access:

- `ROOM_CODE` is required to join any floor.
- `HOST_CODE` lets a player host. Only players who join with it can host. A floor that already has a connected host refuses a second host-code join.

When the host leaves, `reassignHost` passes hosting only to a player who joined with the host code.

## Persistence

All state is held in memory. There is no database. A server restart ends every game, and players rejoin. Clients keep only small preferences in `localStorage` and `sessionStorage`: name, code, floor and character look. The session copy lets a reload rejoin the same floor and game.

## Deployment

| Item | Value |
|---|---|
| Runtime | Node 22, one process, port from `PORT` |
| Host | Railway, Singapore region, one replica |
| Deploy | `railway up --service silent-layoffs` |
| Invite link | `PUBLIC_URL`, else `RAILWAY_PUBLIC_DOMAIN` |

All state is in memory, so the game must run as **one replica**. Two replicas would split the players into separate worlds.

## Testing

`npm test` runs `node:test` against the pure rule modules and the map and collision code. These have no sockets, no DOM and no timers, which is the main payoff of pattern 3.

## Extending

| Change | Where |
|---|---|
| New player action | A rule function in `game/`, one `act(...)` line in `server.js`, a button in `ui.js` |
| New info shown to players | `view.js` (decide who may see it), then `ui.js` and `render.js` |
| Map change | `shared/map.js`. `BUILD` changes, so a mismatched client and server show a warning |
| Balance or timing | `shared/constants.js` |
| More floors | The `rooms` list in `server.js` |
