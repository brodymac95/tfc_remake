# 2Fort CTF

First-person capture the flag on a symmetrical 2Fort map. Play solo against bots, or open a room and share the code.

## Run

```bash
npm install
npm run dev
```

Open the Vite URL (port 5173). The game server listens on port 4177 and the dev server proxies `/ws` to it.

Production:

```bash
npm run build
npm start
```

Then open `http://127.0.0.1:4177`.

```bash
npm test
npm run typecheck
```

## Play

Quick Play fills a 4v4 match with bots. Create Room gives a shareable code and link (`/?room=CODE`). Join Room uses that code. Choose RED, BLU, or Auto, then pick a class.

The room host can set bots from 0 to 4 when creating a room. During a match, the host can turn bots off or back on from the class screen or the pause menu. Turning bots off removes them immediately and drops any flag they are carrying. Only the host can change the bot count.

Steal the enemy intelligence from their basement, carry it to the glowing capture pad on your battlements, and score. Your own flag must be home to capture. Dropped flags return after 20 seconds, or immediately when a teammate touches them. First team to 3 captures wins the round.

## Controls

- WASD move, mouse look, Space jump
- Shift sprint, Ctrl or C crouch
- 1 / 2 / 3 or scroll wheel switch weapons (Engineer: 3 or F builds a sentry)
- Left click fire, right click scope or alt fire, R reload
- M class menu, Tab scoreboard, Esc pause, N mute
