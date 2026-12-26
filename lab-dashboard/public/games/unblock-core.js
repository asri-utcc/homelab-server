/* unblock-core.js — Unblock Jam (Rush Hour 6×6) engine
 * Board string: 36 chars, row-major. '.' or 'o' = empty, 'x' = wall,
 * 'A' = target car (horizontal, must exit on the right edge of its row),
 * any other letter = vehicle (length 2 or 3).
 * A move = sliding one vehicle any number of free cells (standard metric).
 * Works in the browser (window.UnblockCore) and Node.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.UnblockCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SIZE = 6;

  function parse(board) {
    const cells = Array.from(board.replace(/o/g, '.'));
    if (cells.length !== SIZE * SIZE) throw new Error('board must be 36 cells');
    const seen = new Map();
    const walls = [];
    cells.forEach((ch, i) => {
      if (ch === '.') return;
      if (ch === 'x') { walls.push(i); return; }
      if (!seen.has(ch)) seen.set(ch, []);
      seen.get(ch).push(i);
    });
    const vehicles = [];
    seen.forEach((idx, id) => {
      idx.sort((a, b) => a - b);
      const r0 = Math.floor(idx[0] / SIZE);
      const c0 = idx[0] % SIZE;
      const horiz = idx.length > 1 && Math.floor(idx[1] / SIZE) === r0;
      vehicles.push({ id, len: idx.length, horiz, fixed: horiz ? r0 : c0, pos: horiz ? c0 : r0 });
    });
    vehicles.sort((a, b) => (a.id === 'A' ? -1 : b.id === 'A' ? 1 : a.id < b.id ? -1 : 1));
    if (!vehicles.length || vehicles[0].id !== 'A' || !vehicles[0].horiz) throw new Error('needs horizontal A');
    return {
      vehicles: vehicles.map(({ id, len, horiz, fixed }) => ({ id, len, horiz, fixed })),
      start: vehicles.map((v) => v.pos),
      walls,
      exitRow: vehicles[0].fixed,
    };
  }

  function occupancy(puzzle, state) {
    const occ = new Int8Array(SIZE * SIZE).fill(-1);
    puzzle.walls.forEach((i) => { occ[i] = 99; });
    puzzle.vehicles.forEach((v, i) => {
      const p = state[i];
      for (let k = 0; k < v.len; k++) {
        const idx = v.horiz ? v.fixed * SIZE + p + k : (p + k) * SIZE + v.fixed;
        occ[idx] = i;
      }
    });
    return occ;
  }

  /* Free slide range for vehicle i: [min, max] position */
  function slideRange(puzzle, state, i, occ) {
    const o = occ || occupancy(puzzle, state);
    const v = puzzle.vehicles[i];
    const p = state[i];
    let lo = p;
    let hi = p;
    const at = (pos) => (v.horiz ? v.fixed * SIZE + pos : pos * SIZE + v.fixed);
    while (lo - 1 >= 0 && o[at(lo - 1)] === -1) lo--;
    while (hi + v.len < SIZE && o[at(hi + v.len)] === -1) hi++;
    return [lo, hi];
  }

  const key = (state) => String.fromCharCode.apply(null, state.map((p) => 48 + p));

  function isSolved(puzzle, state) {
    return state[0] === SIZE - puzzle.vehicles[0].len;
  }

  function neighbors(puzzle, state) {
    const occ = occupancy(puzzle, state);
    const out = [];
    for (let i = 0; i < puzzle.vehicles.length; i++) {
      const [lo, hi] = slideRange(puzzle, state, i, occ);
      for (let p = lo; p <= hi; p++) {
        if (p === state[i]) continue;
        const ns = state.slice();
        ns[i] = p;
        out.push({ state: ns, move: { v: i, from: state[i], to: p } });
      }
    }
    return out;
  }

  /* BFS shortest solution from state. Returns array of moves or null. */
  function solve(puzzle, startState, limit) {
    const start = startState.slice();
    if (isSolved(puzzle, start)) return [];
    const maxStates = limit || 400000;
    const prev = new Map();
    const startKey = key(start);
    prev.set(startKey, null);
    let frontier = [start];
    while (frontier.length) {
      const next = [];
      for (const s of frontier) {
        const sk = key(s);
        for (const nb of neighbors(puzzle, s)) {
          const nk = key(nb.state);
          if (prev.has(nk)) continue;
          prev.set(nk, { from: sk, move: nb.move });
          if (isSolved(puzzle, nb.state)) {
            const path = [];
            let k = nk;
            while (k !== startKey) {
              const e = prev.get(k);
              path.push(e.move);
              k = e.from;
            }
            return path.reverse();
          }
          if (prev.size > maxStates) return null;
          next.push(nb.state);
        }
      }
      frontier = next;
    }
    return null;
  }

  function serialize(puzzle, state) {
    const cells = new Array(SIZE * SIZE).fill('.');
    puzzle.walls.forEach((i) => { cells[i] = 'x'; });
    puzzle.vehicles.forEach((v, i) => {
      for (let k = 0; k < v.len; k++) {
        const idx = v.horiz ? v.fixed * SIZE + state[i] + k : (state[i] + k) * SIZE + v.fixed;
        cells[idx] = v.id;
      }
    });
    return cells.join('');
  }

  return { SIZE, parse, occupancy, slideRange, neighbors, solve, isSolved, key, serialize };
});
