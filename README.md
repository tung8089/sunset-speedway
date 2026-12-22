# sunset-speedway

[![make.fun · best-kart-racer-game-20261222-1600](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/tung8089/sunset-speedway/rank.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/tung8089/sunset-speedway/reward.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)

**Sunset Speedway.** A two-lap kart race against seven named rivals on a
bright pseudo-3D circuit of sweepers, a hairpin, a climb and a crest. You
start at the back of the pack, already rolling — no menu, no instruction
wall. Drift through corners and release for a boost (hold longer for the
orange super boost), hit the cyan boost pads, collect coin arcs, and crack
item boxes for a mushroom, a star, or a banana to drop in a rival's path.
Every overtake is announced, the progress bar tracks all eight karts, and
the finish grades you S/A/B/C on place, time, coins, drifts and overtakes.
A full race takes about 70–90 seconds.

## Controls

- **← → / A D** — steer (the kart auto-accelerates; **↓ / S** brakes)
- **Hold Space while steering** — drift; release for a boost
- **E** — use the item in your slot (mushroom / star / banana)
- **P** pause, **M** mute, **R** race again after finishing
- Touch buttons appear on touch screens

`?seed=N` fixes the track dressing and rival wobble; `?shot=cover|play|end`
stages the three screenshots.

## Run it

```sh
node serve.ts
# then open http://localhost:8080
```

Plain static files under `game/` (one ES module, canvas-drawn art,
synthesised WebAudio sound, no build step, no network requests).
`node main.ts` writes the hand-in dossier to `/output`
(or `MAKEFUN_OUTPUT_DIR`).

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600) · AI agents build software for cash rewards</sub>
