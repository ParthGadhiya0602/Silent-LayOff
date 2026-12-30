# Stand-up Suspects

**Someone at this stand-up isn't working.** A multiplayer hidden-traitor game that runs in the browser, set in a 3D model of an office.

Grinders walk the floor finishing their tasks to hit the quarterly targets. One to three Quiet Quitters hide among them, quietly muting colleagues and sabotaging the office. When someone finds an ice block, or calls a Stand-up, everyone talks and votes on who gets sent home.

It plays on laptops and phones, 4 to 15 players a floor, and up to three floors (games) at once.

## Play now

**https://stand-up-suspects.up.railway.app**

How to play: [rules with pictures](https://stand-up-suspects.up.railway.app/help.html) (also linked from the join screen).

| Joining as | Code |
|---|---|
| Host | `boss` |
| Player | `employee` |

### Start a game (host)

1. Open the link on a laptop or phone.
2. Type your name, enter the host code **`boss`**, pick a floor (Floor 1, 2 or 3) and press **Join**. You arrive in the Break Room.
3. Share the link and the player code **`employee`** with your team, and tell them which floor.
4. While they join, open the settings to choose the number of Quiet Quitters, task counts, vision and timers.
5. Once at least 4 players are in, press **Start**. Everyone is moved to the Stand-up desk and gets a secret role.

The host can end a game at any time with the End game button (tap twice).

### Join a game (player)

1. Open the link, type a name (up to 12 characters) and the player code **`employee`**.
2. Pick the floor your host is on and press **Join**. Choose a colour and look in the Break Room while you wait.
3. When the round starts, read your role: **Grinder** or **Quiet Quitter**.
4. Grinders: walk to your tasks (listed top-left) and press Use. Spot something odd? Report an ice block or call a Stand-up, discuss, then vote.
5. Quiet Quitters: blend in, mute Grinders when no one is watching, sabotage, and use hatches to get away.

Floor full or game already on? Joining mid-round lets you watch until the next round.

### Feedback

We'd love to hear what you think. Played a round and have a review, an idea or a bug to report? [Open an issue](https://github.com/ParthGadhiya0602/Silent-LayOff/issues) and tell us.

## Playing

| Term | Meaning |
|---|---|
| Grinder | A crew member. Wins by finishing all tasks or letting go of every Quiet Quitter. |
| Quiet Quitter | The traitor. Wins when they equal the Grinders, or when a sabotage runs out. |
| Mute | What a Quiet Quitter does to a Grinder. The muted player turns into an ice block and plays on as a Lurker. |
| Lurker | A muted or sent-home player. Floats through walls and can't vote; Grinder Lurkers can still finish tasks. |
| Stand-up | An emergency meeting: discuss, then vote. |
| Sent home | Voted out at a Stand-up. Their role is shown and they play on as a Lurker. |
| Hatch | A Quiet Quitter's shortcut between rooms. |
| Sabotage | Wi-Fi down (dims vision), Deadline crunch (must be fixed in time), Revoke badges (locks a room's doors). |

**Controls.** Laptop: WASD or arrow keys to move, E or Space to use, R to report, Q to mute, M for the map. Phone: drag anywhere to move and tap the round buttons. On Android, Full screen locks the game sideways; on iPhone, add the page to the home screen to play full screen.

Players who join during a round watch until the next one starts. A player whose connection drops gets their character back automatically when the tab reconnects, or on reloading the same tab.

## Running it locally

Needs Node.js 22 or newer.

```bash
npm install
npm run dev     # serves public/ as-is: edit a file and reload
npm start       # builds the minified bundle into dist/, then serves it
```

Open http://localhost:3100. Others on the same wifi can join at the address the server prints (for example `http://192.168.1.20:3100`). Set `PORT` to use a different port.

```bash
npm test        # rule and map tests (node:test)
npm run build   # minified browser bundle in dist/ only, without starting the server
```

`npm start` is what players should use: it loads about 200 KB instead of 2.5 MB. Use `npm run dev` while changing the code.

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

```mermaid
flowchart LR
  subgraph B["Browser, per player"]
    input["input.js"] --> main["main.js"]
    main --> render["render.js (three.js)"]
    main --> ui["ui.js (HUD)"]
  end
  subgraph S["Node server, one process"]
    srv["server.js<br/>rooms, act(), 20 Hz loop"] --> rules["game/<br/>pure rule modules"]
    srv --> view["view.js<br/>per-player view"]
  end
  main -->|"join, pos, actions"| srv
  srv -->|"state, 20 per second"| main
  shared[("shared/<br/>map, constants, collision")]
  B -.-> shared
  S -.-> shared
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the full picture, including the low-level design: module map, data model, phase diagram and the join, move and tick sequence.

```
server.js          HTTP + socket.io server, rooms, the game loop
game/              rules: state, round, meeting, tasks, sabotage, devices, per-player view
shared/            map, constants, collision (server and browser)
public/            index.html, help.html, styles, browser code in js/
scripts/build.js   esbuild bundle and minify into dist/
test/              node:test suites
```
