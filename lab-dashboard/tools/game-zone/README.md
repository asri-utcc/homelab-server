# Game Zone level/puzzle generators

Offline tools that produce the static data files used by the two brain games.
Run them with Node; anything longer than a few seconds goes to an Agent Hub worker
(`agent-ctl run --requires node`), never on homelab.

## Pixel Logic (Nonogram) — `public/games/nonogram-pictures.js`
- `pictures-src.js` — hand-drawn album (`.` empty, other chars = colour keys).
- `fix-pictures.js` — checks every picture with `nonogram-core.js` (pure line logic,
  unique solution). If a picture needs guessing it flips the single cell that keeps the
  drawing closest, then writes `nonogram-pictures.js`.
  `node fix-pictures.js` (paths inside the script point at `public/games/`).

## Unblock Jam (Rush Hour 6×6) — `public/games/unblock-levels.js`
1. `gen-unblock.js <seed> <seconds>` — random layouts, BFS the whole state component,
   keep the state farthest from any solved state (easy/medium bands). Writes
   `/tmp/gz-tools/unblock-levels.json`.
2. `gen-hard.js` — multi-thread hill-climb (mutate layouts, keep farthest states) for the
   hard/expert/legend bands. Run on a worker:
   `agent-ctl run --name unblock-hard-levels --requires node --node servergigi --input gen-hard.js --env GEN_SECONDS=240 --cmd-win 'node "%LAB_IN_DIR%\gen-hard.js"' --cmd-posix 'node "$LAB_IN_DIR/gen-hard.js"' --out-dir /home/dev/.gemini/outputs/offload/unblock-hard-levels`
3. `select-levels.js` — merges both pools, picks diverse boards per tier (Hamming
   distance), re-verifies every optimal move count with forward BFS, writes
   `unblock-levels.js`.

Level keys in players' localStorage are `<tierId>-<index>`, so changing the order of an
existing tier resets players' stars for that tier.
