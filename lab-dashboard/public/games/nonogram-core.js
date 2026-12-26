/* nonogram-core.js — Pixel Logic (Nonogram) engine
 * Line solver, uniqueness check (pure line logic, no guessing), random puzzle
 * generator and hint finder. Works in the browser (window.NonogramCore) and Node.
 * Cell states: -1 unknown, 1 filled, 0 empty.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.NonogramCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function clueOf(line) {
    const out = [];
    let run = 0;
    for (let i = 0; i < line.length; i++) {
      if (line[i] === 1) run++;
      else if (run) { out.push(run); run = 0; }
    }
    if (run) out.push(run);
    return out;
  }

  function cluesFromSolution(sol) {
    const h = sol.length;
    const w = sol[0].length;
    const rows = sol.map((r) => clueOf(r));
    const cols = [];
    for (let c = 0; c < w; c++) {
      const col = [];
      for (let r = 0; r < h; r++) col.push(sol[r][c]);
      cols.push(clueOf(col));
    }
    return { rows, cols };
  }

  /* Solve one line: returns new array of states, or null on contradiction.
   * f[i][j]: first j blocks fit in cells [0,i) with uncovered cells empty.
   * g[i][j]: blocks j..k-1 fit in cells [i,n) with uncovered cells empty. */
  function solveLine(cells, clue) {
    const n = cells.length;
    const k = clue.length;
    const f = [];
    const g = [];
    for (let i = 0; i <= n; i++) {
      f.push(new Uint8Array(k + 1));
      g.push(new Uint8Array(k + 1));
    }
    f[0][0] = 1;
    for (let i = 1; i <= n; i++) {
      for (let j = 0; j <= k; j++) {
        let ok = f[i - 1][j] && cells[i - 1] !== 1;
        if (!ok && j > 0) {
          const len = clue[j - 1];
          const s = i - len;
          if (s >= 0) {
            let fits = true;
            for (let t = s; t < i; t++) if (cells[t] === 0) { fits = false; break; }
            if (fits) {
              if (s === 0) ok = j - 1 === 0;
              else ok = cells[s - 1] !== 1 && f[s - 1][j - 1] === 1;
            }
          }
        }
        f[i][j] = ok ? 1 : 0;
      }
    }
    g[n][k] = 1;
    for (let i = n - 1; i >= 0; i--) {
      for (let j = k; j >= 0; j--) {
        let ok = g[i + 1][j] && cells[i] !== 1;
        if (!ok && j < k) {
          const e = i + clue[j];
          if (e <= n) {
            let fits = true;
            for (let t = i; t < e; t++) if (cells[t] === 0) { fits = false; break; }
            if (fits) {
              if (e === n) ok = j + 1 === k;
              else ok = cells[e] !== 1 && g[e + 1][j + 1] === 1;
            }
          }
        }
        g[i][j] = ok ? 1 : 0;
      }
    }
    if (!g[0][0]) return null;

    const canEmpty = new Uint8Array(n);
    const fillDiff = new Int16Array(n + 1);
    for (let i = 0; i < n; i++) {
      if (cells[i] === 1) continue;
      for (let j = 0; j <= k; j++) {
        if (f[i][j] && g[i + 1][j]) { canEmpty[i] = 1; break; }
      }
    }
    for (let j = 0; j < k; j++) {
      const len = clue[j];
      for (let s = 0; s + len <= n; s++) {
        const e = s + len;
        let fits = true;
        for (let t = s; t < e; t++) if (cells[t] === 0) { fits = false; break; }
        if (!fits) continue;
        const pre = s === 0 ? j === 0 : (cells[s - 1] !== 1 && f[s - 1][j] === 1);
        if (!pre) continue;
        const suf = e === n ? j + 1 === k : (cells[e] !== 1 && g[e + 1][j + 1] === 1);
        if (!suf) continue;
        fillDiff[s] += 1;
        fillDiff[e] -= 1;
      }
    }
    const out = cells.slice();
    let acc = 0;
    for (let i = 0; i < n; i++) {
      acc += fillDiff[i];
      const canFill = acc > 0;
      if (!canFill && !canEmpty[i]) return null;
      if (canFill && !canEmpty[i]) out[i] = 1;
      else if (!canFill && canEmpty[i]) out[i] = 0;
    }
    return out;
  }

  function getRow(grid, r) { return grid[r].slice(); }
  function getCol(grid, c) { return grid.map((row) => row[c]); }

  /* Full line-logic solve. Returns { solved, grid, passes, contradiction }. */
  function lineSolve(clues, startGrid) {
    const h = clues.rows.length;
    const w = clues.cols.length;
    const grid = startGrid
      ? startGrid.map((r) => r.slice())
      : Array.from({ length: h }, () => new Array(w).fill(-1));
    const dirtyRows = new Uint8Array(h).fill(1);
    const dirtyCols = new Uint8Array(w).fill(1);
    let passes = 0;
    let changed = true;
    while (changed) {
      changed = false;
      passes++;
      for (let r = 0; r < h; r++) {
        if (!dirtyRows[r]) continue;
        dirtyRows[r] = 0;
        const res = solveLine(grid[r], clues.rows[r]);
        if (!res) return { solved: false, grid, passes, contradiction: true };
        for (let c = 0; c < w; c++) {
          if (res[c] !== grid[r][c]) {
            grid[r][c] = res[c];
            dirtyCols[c] = 1;
            changed = true;
          }
        }
      }
      for (let c = 0; c < w; c++) {
        if (!dirtyCols[c]) continue;
        dirtyCols[c] = 0;
        const res = solveLine(getCol(grid, c), clues.cols[c]);
        if (!res) return { solved: false, grid, passes, contradiction: true };
        for (let r = 0; r < h; r++) {
          if (res[r] !== grid[r][c]) {
            grid[r][c] = res[r];
            dirtyRows[r] = 1;
            changed = true;
          }
        }
      }
    }
    let solved = true;
    for (let r = 0; r < h && solved; r++) {
      for (let c = 0; c < w; c++) if (grid[r][c] === -1) { solved = false; break; }
    }
    return { solved, grid, passes, contradiction: false };
  }

  function isLineSolvable(sol) {
    const clues = cluesFromSolution(sol);
    const res = lineSolve(clues);
    return res.solved ? res.passes : 0;
  }

  /* Seeded PRNG so a puzzle can be re-created from its seed */
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* Random "blobby" picture: noise + majority smoothing, then must be uniquely
   * solvable by pure line logic. Picks the hardest (most passes) of a few. */
  function generate(size, seed, opts) {
    const rand = mulberry32(seed || (Date.now() & 0xffffffff));
    const o = opts || {};
    const density = o.density || (size <= 5 ? 0.6 : size <= 10 ? 0.57 : 0.55);
    const want = o.candidates || (size >= 15 ? 3 : 4);
    const maxTries = o.maxTries || 400;
    let best = null;
    let found = 0;
    for (let t = 0; t < maxTries && found < want; t++) {
      let g = Array.from({ length: size }, () =>
        Array.from({ length: size }, () => (rand() < density ? 1 : 0)));
      if (size > 5) {
        const s = g.map((row, r) => row.map((v, c) => {
          let sum = 0;
          let cnt = 0;
          for (let dr = -1; dr <= 1; dr++) {
            for (let dc = -1; dc <= 1; dc++) {
              const rr = r + dr;
              const cc = c + dc;
              if (rr < 0 || cc < 0 || rr >= size || cc >= size) continue;
              sum += g[rr][cc];
              cnt++;
            }
          }
          const ratio = sum / cnt;
          if (ratio > 0.62) return 1;
          if (ratio < 0.38) return 0;
          return rand() < 0.5 ? v : 1 - v;
        }));
        g = s;
      }
      let filled = 0;
      for (const row of g) for (const v of row) filled += v;
      const ratio = filled / (size * size);
      if (ratio < 0.35 || ratio > 0.78) continue;
      const passes = isLineSolvable(g);
      if (!passes) continue;
      found++;
      if (!best || passes > best.passes) best = { solution: g, passes };
    }
    return best;
  }

  /* Hint: first report a wrong mark, else find a cell that pure line logic
   * proves from the correct marks the player already has. */
  function findHint(clues, solution, playerGrid) {
    const h = solution.length;
    const w = solution[0].length;
    for (let r = 0; r < h; r++) {
      for (let c = 0; c < w; c++) {
        const p = playerGrid[r][c];
        if (p === 1 && solution[r][c] !== 1) return { type: 'wrong', r, c };
        if (p === 2 && solution[r][c] === 1) return { type: 'wrong', r, c };
      }
    }
    const known = playerGrid.map((row) => row.map((v) => (v === 1 ? 1 : v === 2 ? 0 : -1)));
    let bestHint = null;
    let bestScore = -1;
    const consider = (r, c, val, lineProgress) => {
      if (known[r][c] !== -1) return;
      if (lineProgress > bestScore) {
        bestScore = lineProgress;
        bestHint = { type: 'reveal', r, c, value: val };
      }
    };
    for (let r = 0; r < h; r++) {
      const res = solveLine(known[r], clues.rows[r]);
      if (!res) continue;
      let prog = 0;
      for (let c = 0; c < w; c++) if (known[r][c] !== -1) prog++;
      for (let c = 0; c < w; c++) if (res[c] !== -1 && known[r][c] === -1) consider(r, c, res[c], prog + (res[c] === 1 ? 0.5 : 0));
    }
    for (let c = 0; c < w; c++) {
      const col = getCol(known, c);
      const res = solveLine(col, clues.cols[c]);
      if (!res) continue;
      let prog = 0;
      for (let r = 0; r < h; r++) if (col[r] !== -1) prog++;
      for (let r = 0; r < h; r++) if (res[r] !== -1 && col[r] === -1) consider(r, c, res[r], prog + (res[r] === 1 ? 0.5 : 0));
    }
    if (bestHint) return bestHint;
    for (let r = 0; r < h; r++) {
      for (let c = 0; c < w; c++) {
        if (known[r][c] === -1) return { type: 'reveal', r, c, value: solution[r][c] };
      }
    }
    return null;
  }

  function parsePicture(rows) {
    return rows.map((line) => Array.from(line).map((ch) => (ch === '.' ? 0 : 1)));
  }

  return {
    clueOf,
    cluesFromSolution,
    solveLine,
    lineSolve,
    isLineSolvable,
    generate,
    findHint,
    parsePicture,
    mulberry32,
  };
});
