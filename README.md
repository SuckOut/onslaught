# Onslaught

**Play live:** [https://suckout.github.io/onslaught/](https://suckout.github.io/onslaught/)


Modern high-resolution browser tank combat: protect the base, destroy enemy armor, collect power-ups. Local solo, same-keyboard 2-player, and online co-op for up to 4 players.

## Play

```bash
cd battle-tank
python3 -m http.server 8877
```

Open [http://localhost:8877](http://localhost:8877).

### Controls (defaults)

| Input | Action |
|--------|--------|
| `W` `A` `S` `D` | Move (P1) |
| `Space` | Fire (P1) |
| `P` | Pause |
| Arrows + Enter / R-Shift | Move / fire (P2 local) |

Bindings can be remapped on the home screen.

## Online multiplayer

> **Note:** GitHub Pages hosts the game client only. Solo and same-keyboard 2-player work fully online.
> Host/Join multiplayer needs the Python WebSocket server running somewhere reachable (not provided by Pages).

## Online multiplayer (self-hosted server)

```bash
pip3 install -r server/requirements.txt
python3 server/server.py
```

Then **Host Room** / **Join** with the room code. Default WebSocket: `ws://127.0.0.1:9876`

- Host-authoritative simulation
- **Team chat** during lobby and in-mission (COMMS panel)

## Project layout

```
battle-tank/
├── index.html
├── css/styles.css
├── js/
│   ├── main.js
│   ├── game/          # simulation, renderer, audio, input
│   └── net/client.js
├── server/
│   ├── server.py
│   └── requirements.txt
└── README.md
```
