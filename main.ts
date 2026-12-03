// Nonogram solver: exact DP line solving + probing + line-branching DFS.
// Plain JavaScript in a .ts file (erasable syntax only), Node built-ins only.
// Deterministic: no clock, no randomness; every search is cut off by a work
// count (line solves), never by time, so two runs write identical bytes.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const U = 0, F = 1, E = 2;
const DEV = process.env.MAKEFUN_DEV === '1';
const log = (...a) => { if (DEV) console.error(...a); };

export function parsePuzzle(text) {
  const lines = text.trim().split('\n');
  const [w, h] = lines[0].split(' ').map(Number);
  const clue = (l) => (l.trim() === '0' ? [] : l.trim().split(' ').map(Number));
  return { w, h, rows: lines.slice(1, 1 + h).map(clue), cols: lines.slice(1 + h, 1 + h + w).map(clue) };
}

// Reusable scratch, sized for the largest lines this contest draws (<=70 cells,
// <=35 blocks). fwd/bwd are indexed [j*72 + i].
export function makeScratch() {
  return {
    work: 0, budget: 0, nodes: 0, probeWork: 0, lineBr: 0, cellBr: 0, probeCalls: 0,
    fwd: new Uint8Array(40 * 72), bwd: new Uint8Array(40 * 72),
    cnt: new Int32Array(40 * 72),
    emp: new Int32Array(72), fil: new Int32Array(72),
    mark: new Int32Array(73),
    canF: new Uint8Array(72), canE: new Uint8Array(72),
    lb: new Int8Array(72), lo: new Int8Array(72),
    dirR: new Uint8Array(70), dirC: new Uint8Array(70),
  };
}

// Exact line solve: line (cells U/F/E) against clue. Writes every cell all
// consistent placements agree on into out, leaves the rest U. Returns false
// when no placement fits the known cells (contradiction).
export function solveLine(line, clue, out, S) {
  const L = line.length, k = clue.length;
  const W = 72;
  S.emp[0] = 0; S.fil[0] = 0;
  for (let i = 1; i <= L; i++) { S.emp[i] = S.emp[i - 1] + (line[i - 1] === E ? 1 : 0); S.fil[i] = S.fil[i - 1] + (line[i - 1] === F ? 1 : 0); }
  const noE = (a, b) => S.emp[b] - S.emp[a] === 0;
  const noF = (a, b) => S.fil[b] - S.fil[a] === 0;
  const fwd = S.fwd, bwd = S.bwd;
  for (let j = 1; j <= k; j++) fwd[j * W] = 0; // stale scratch: no blocks fit in 0 cells
  for (let j = 0; j < k; j++) bwd[j * W + L] = 0; // stale scratch: blocks left fit nowhere past the end
  for (let i = 0; i <= L; i++) fwd[i] = noF(0, i) ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1];
    for (let i = 1; i <= L; i++) {
      let ok = fwd[j * W + i - 1] === 1 && line[i - 1] !== F ? 1 : 0;
      const s = i - len;
      if (!ok && s >= 0 && noE(s, i)) {
        if (j === 1) ok = fwd[s] === 1 ? 1 : 0;
        else ok = s >= 1 && line[s - 1] !== F && fwd[(j - 1) * W + s - 1] === 1 ? 1 : 0;
      }
      fwd[j * W + i] = ok;
    }
  }
  if (fwd[k * W + L] !== 1) return false;
  for (let i = 0; i <= L; i++) bwd[k * W + i] = noF(i, L) ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j];
    for (let i = L - 1; i >= 0; i--) {
      let ok = line[i] !== F && bwd[j * W + i + 1] === 1 ? 1 : 0;
      const e = i + len;
      if (!ok && e <= L && noE(i, e)) {
        if (j === k - 1) ok = bwd[k * W + e] === 1 ? 1 : 0;
        else ok = e < L && line[e] !== F && bwd[(j + 1) * W + e + 1] === 1 ? 1 : 0;
      }
      bwd[j * W + i] = ok;
    }
  }
  for (let i = 0; i < L; i++) {
    let ce = 0;
    if (line[i] !== F) for (let j = 0; j <= k; j++) if (fwd[j * W + i] === 1 && bwd[j * W + i + 1] === 1) { ce = 1; break; }
    S.canE[i] = ce;
  }
  for (let i = 0; i <= L; i++) S.mark[i] = 0;
  for (let j = 0; j < k; j++) {
    const len = clue[j];
    for (let s = 0; s + len <= L; s++) {
      if (!noE(s, s + len)) continue;
      const left = j === 0 ? fwd[s] === 1 : s >= 1 && line[s - 1] !== F && fwd[j * W + s - 1] === 1;
      if (!left) continue;
      const e = s + len;
      const right = j === k - 1 ? bwd[k * W + e] === 1 : e < L && line[e] !== F && bwd[(j + 1) * W + e + 1] === 1;
      if (!right) continue;
      S.mark[s]++; S.mark[e]--;
    }
  }
  let run = 0;
  for (let i = 0; i < L; i++) {
    run += S.mark[i];
    const cf = run > 0 ? 1 : 0;
    S.canF[i] = cf;
    if (line[i] === F) { if (!cf) return false; out[i] = F; }
    else if (line[i] === E) { if (!S.canE[i]) return false; out[i] = E; }
    else if (cf && !S.canE[i]) out[i] = F;
    else if (!cf && S.canE[i]) out[i] = E;
    else if (!cf && !S.canE[i]) return false;
    else out[i] = U;
  }
  return true;
}

// Number of placements of clue in line consistent with known cells, capped at cap.
export function countPlacements(line, clue, cap, S) {
  const L = line.length, k = clue.length;
  const W = 72, cnt = S.cnt;
  S.emp[0] = 0; S.fil[0] = 0;
  for (let i = 1; i <= L; i++) { S.emp[i] = S.emp[i - 1] + (line[i - 1] === E ? 1 : 0); S.fil[i] = S.fil[i - 1] + (line[i - 1] === F ? 1 : 0); }
  const noE = (a, b) => S.emp[b] - S.emp[a] === 0;
  for (let j = 1; j <= k; j++) cnt[j * W] = 0; // stale scratch: blocks fit in 0 cells in 0 ways
  for (let i = 0; i <= L; i++) cnt[i] = S.fil[i] === 0 ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1];
    for (let i = 1; i <= L; i++) {
      let v = line[i - 1] !== F ? cnt[j * W + i - 1] : 0;
      const s = i - len;
      if (s >= 0 && noE(s, i)) {
        if (j === 1) v += cnt[s];
        else if (s >= 1 && line[s - 1] !== F) v += cnt[(j - 1) * W + s - 1];
      }
      cnt[j * W + i] = v > cap ? cap : v;
    }
  }
  return cnt[k * W + L];
}

// All placements of clue in line consistent with known cells, at most cap of
// them, generated leftmost-first. Each is a Uint8Array of F/E over the line.
export function enumPlacements(line, clue, cap, out) {
  const L = line.length, k = clue.length;
  const cur = new Uint8Array(L).fill(E);
  const rec = (bi, pos) => {
    if (out.length >= cap) return;
    if (bi === k) {
      for (let i = pos; i < L; i++) if (line[i] === F) return;
      out.push(cur.slice()); return;
    }
    const len = clue[bi];
    let minRem = 0; for (let j = bi + 1; j < k; j++) minRem += clue[j] + 1;
    for (let s = pos; s + len + minRem <= L; s++) {
      let bad = false;
      for (let i = pos; i < s; i++) if (line[i] === F) { bad = true; break; }
      if (bad) break; // any later start leaves that filled cell before a block
      for (let i = s; i < s + len; i++) if (line[i] === E) { bad = true; break; }
      if (bad) continue;
      if (bi < k - 1 && s + len < L && line[s + len] === F) continue;
      if (bi === k - 1) { for (let i = s + len; i < L; i++) if (line[i] === F) { bad = true; break; } if (bad) continue; }
      for (let i = pos; i < s; i++) cur[i] = E;
      for (let i = s; i < s + len; i++) cur[i] = F;
      if (bi === k - 1) { for (let i = s + len; i < L; i++) cur[i] = E; out.push(cur.slice()); }
      else { cur[s + len] = E; rec(bi + 1, s + len + 1); }
      if (out.length >= cap) return;
    }
  };
  rec(0, 0);
  return out;
}

// Propagate line solving to a fixed point. initR/initC are arrays of line
// indices that changed since the grid was last at a fixed point, or null for
// all lines. Returns 'solved' | 'stuck' | 'contradiction' | 'budget'.
// Stops when S.work reaches limit; the grid stays sound (only forced cells).
export function propagate(grid, P, S, limit, initR, initC) {
  const { w: W, h: H } = P;
  const rowDirty = S.dirR, colDirty = S.dirC;
  for (let y = 0; y < H; y++) rowDirty[y] = initR ? 0 : 1;
  for (let x = 0; x < W; x++) colDirty[x] = initC ? 0 : 1;
  if (initR) for (const y of initR) rowDirty[y] = 1;
  if (initC) for (const x of initC) colDirty[x] = 1;
  for (;;) {
    let moved = false;
    for (let y = 0; y < H; y++) {
      if (!rowDirty[y]) continue;
      rowDirty[y] = 0;
      let unk = 0;
      for (let x = 0; x < W; x++) { S.lb[x] = grid[y * W + x]; if (S.lb[x] === U) unk++; }
      if (!unk) continue;
      if (++S.work > limit) return 'budget';
      if (!solveLine(S.lb.subarray(0, W), P.rows[y], S.lo.subarray(0, W), S)) return 'contradiction';
      for (let x = 0; x < W; x++) if (S.lo[x] !== S.lb[x]) { grid[y * W + x] = S.lo[x]; colDirty[x] = 1; moved = true; }
    }
    for (let x = 0; x < W; x++) {
      if (!colDirty[x]) continue;
      colDirty[x] = 0;
      let unk = 0;
      for (let y = 0; y < H; y++) { S.lb[y] = grid[y * W + x]; if (S.lb[y] === U) unk++; }
      if (!unk) continue;
      if (++S.work > limit) return 'budget';
      if (!solveLine(S.lb.subarray(0, H), P.cols[x], S.lo.subarray(0, H), S)) return 'contradiction';
      for (let y = 0; y < H; y++) if (S.lo[y] !== S.lb[y]) { grid[y * W + x] = S.lo[y]; rowDirty[y] = 1; moved = true; }
    }
    if (!moved) break;
  }
  for (let i = 0; i < grid.length; i++) if (grid[i] === U) return 'stuck';
  return 'solved';
}

function gridSolved(grid) { for (let i = 0; i < grid.length; i++) if (grid[i] === U) return false; return true; }

// Probing: try unknown cells both ways with line propagation only, starting
// from the changed cell's row/column. A value that contradicts is ruled out;
// cells both trials agree on are kept. Stops at workCap. Returns 'solved' |
// 'changed' | 'none' | 'contradiction'. Cells are tried most-constrained first.
export function probe(grid, P, S, maxTrials, trialLimit, workCap) {
  const { w: W, h: H } = P;
  const n = grid.length;
  let changed = false;
  // unknown counts per line, to order cells most-constrained first
  const rowUnk = new Int32Array(H), colUnk = new Int32Array(W);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (grid[y * W + x] === U) { rowUnk[y]++; colUnk[x]++; }
  const cells = [];
  for (let i = 0; i < n; i++) if (grid[i] === U) cells.push(i);
  cells.sort((a, b) => {
    const ka = Math.min(rowUnk[(a / W) | 0], colUnk[a % W]), kb = Math.min(rowUnk[(b / W) | 0], colUnk[b % W]);
    return ka - kb || a - b;
  });
  // Passes over all unknown cells until a full pass moves nothing. A trial
  // that contradicts hands over its whole trial grid (every deduction its
  // propagation made), and the scan keeps going instead of restarting.
  for (let round = 0; round < 20; round++) {
    let moved = false;
    for (const cell of cells) {
      if (grid[cell] !== U) continue;
      if (S.work > workCap || maxTrials <= 0) return changed ? 'changed' : 'none';
      maxTrials--;
      const y = (cell / W) | 0, x = cell % W;
      const gF = grid.slice(); gF[cell] = F;
      const rF = propagate(gF, P, S, Math.min(S.budget, S.work + trialLimit), [y], [x]);
      if (rF === 'solved') { grid.set(gF); return 'solved'; }
      const gE = grid.slice(); gE[cell] = E;
      const rE = propagate(gE, P, S, Math.min(S.budget, S.work + trialLimit), [y], [x]);
      if (rE === 'solved') { grid.set(gE); return 'solved'; }
      if (rF === 'contradiction' && rE === 'contradiction') return 'contradiction';
      if (rF === 'contradiction') { grid.set(gE); moved = true; continue; }
      if (rE === 'contradiction') { grid.set(gF); moved = true; continue; }
      let common = 0;
      for (let i = 0; i < n; i++) if (grid[i] === U && gF[i] !== U && gF[i] === gE[i]) { grid[i] = gF[i]; common++; }
      if (common > 0) {
        moved = true;
        const r = propagate(grid, P, S, S.budget, null, null);
        if (r === 'solved') return 'solved';
        if (r === 'contradiction') return 'contradiction';
        if (r === 'budget') return 'changed';
      }
    }
    if (moved) { changed = true; continue; }
    break;
  }
  return changed ? 'changed' : 'none';
}

// Pick the branch: the line (row/col) with the fewest consistent placements
// among the most-constrained lines; if none has <=32 placements, a single cell
// in the most-constrained line. Returns null when nothing is unknown.
function pickBranch(grid, P, S) {
  const { w: W, h: H } = P;
  const cands = [];
  for (let y = 0; y < H; y++) {
    let unk = 0, first = -1;
    for (let x = 0; x < W; x++) if (grid[y * W + x] === U) { unk++; if (first < 0) first = y * W + x; }
    if (unk) cands.push({ isRow: true, idx: y, unk, first });
  }
  for (let x = 0; x < W; x++) {
    let unk = 0, first = -1;
    for (let y = 0; y < H; y++) if (grid[y * W + x] === U) { unk++; if (first < 0) first = y * W + x; }
    if (unk) cands.push({ isRow: false, idx: x, unk, first });
  }
  if (!cands.length) return null;
  cands.sort((a, b) => a.unk - b.unk || (a.isRow === b.isRow ? a.idx - b.idx : a.isRow ? -1 : 1));
  let best = null;
  for (let t = 0; t < Math.min(8, cands.length); t++) {
    const c = cands[t];
    const L = c.isRow ? W : H;
    for (let i = 0; i < L; i++) S.lb[i] = c.isRow ? grid[c.idx * W + i] : grid[i * W + c.idx];
    const n = countPlacements(S.lb.subarray(0, L), c.isRow ? P.rows[c.idx] : P.cols[c.idx], 33, S);
    if (n >= 2 && (!best || n < best.n)) { best = { ...c, n }; if (n <= 2) break; }
  }
  if (best && best.n <= 32) {
    const L = best.isRow ? W : H;
    for (let i = 0; i < L; i++) S.lb[i] = best.isRow ? grid[best.idx * W + i] : grid[i * W + best.idx];
    const pls = enumPlacements(S.lb.subarray(0, L), best.isRow ? P.rows[best.idx] : P.cols[best.idx], 32, []);
    if (pls.length >= 2) return { type: 'line', isRow: best.isRow, idx: best.idx, pls };
  }
  return { type: 'cell', cell: cands[0].first };
}

function dfs(grid, P, S, depth, initR, initC) {
  S.nodes++;
  for (;;) {
    const r = propagate(grid, P, S, S.budget, initR, initC);
    initR = null; initC = null;
    if (r === 'solved') return grid;
    if (r !== 'stuck') return null;
    if (S.work > S.budget) return null;
    // On large puzzles probing finds almost nothing (root probe leaves
    // ~all cells unknown), so deep probing only burns the search budget.
    const maxProbeDepth = P.w * P.h > 2600 ? 1 : 99;
    if (depth <= maxProbeDepth && S.probeWork < S.budget * 0.85) {
      // probing at every node (like the classic solvers): it is what cracks
      // these puzzles, but it gets a cumulative slice of the work budget so
      // repeated probe calls cannot starve the search. The root probe gets
      // the biggest slice: it is the one that usually cracks the puzzle,
      // and it stops on its own when a full pass moves nothing.
      const w0 = S.work; S.probeCalls++;
      const trials = depth === 0 ? 20000 : depth === 1 ? 5000 : 1500;
      const slice = depth === 0 ? 0.7 : depth === 1 ? 0.1 : 0.03;
      const pr = probe(grid, P, S, trials, 4000, Math.min(S.budget, S.work + Math.floor(S.budget * slice)));
      S.probeWork += S.work - w0;
      if (pr === 'solved') return grid;
      if (pr === 'contradiction') return null;
      if (pr === 'changed') continue;
    }
    break;
  }
  const br = pickBranch(grid, P, S);
  if (!br) return gridSolved(grid) ? grid : null;
  const { w: W } = P;
  if (br.type === 'line') S.lineBr++; else S.cellBr++;
  if (br.type === 'line') {
    // Line probing: drop placements that contradict on their own. With few
    // placements this often leaves one survivor and no branching at all.
    let pls = br.pls;
    if (pls.length <= 16) {
      const keep = [];
      for (const p of pls) {
        const g = grid.slice();
        const changedCols = [];
        if (br.isRow) { for (let x = 0; x < W; x++) { if (g[br.idx * W + x] !== p[x]) { g[br.idx * W + x] = p[x]; changedCols.push(x); } } }
        else { for (let y = 0; y < p.length; y++) { if (g[y * W + br.idx] !== p[y]) { g[y * W + br.idx] = p[y]; changedCols.push(y); } } }
        const rr = propagate(g, P, S, S.budget, br.isRow ? [br.idx] : changedCols, br.isRow ? changedCols : [br.idx]);
        if (rr === 'solved') return g;
        if (rr === 'stuck') keep.push(p);
        if (S.work > S.budget) return null;
      }
      if (!keep.length) return null;
      if (keep.length === 1) {
        const p = keep[0];
        const changedCols = [];
        if (br.isRow) { for (let x = 0; x < W; x++) { if (grid[br.idx * W + x] !== p[x]) { grid[br.idx * W + x] = p[x]; changedCols.push(x); } } }
        else { for (let y = 0; y < p.length; y++) { if (grid[y * W + br.idx] !== p[y]) { grid[y * W + br.idx] = p[y]; changedCols.push(y); } } }
        return dfs(grid, P, S, depth, br.isRow ? [br.idx] : changedCols, br.isRow ? changedCols : [br.idx]);
      }
      pls = keep;
    }
    for (const p of pls) {
      const g = grid.slice();
      const changedCols = [];
      if (br.isRow) { for (let x = 0; x < W; x++) { if (g[br.idx * W + x] !== p[x]) { g[br.idx * W + x] = p[x]; changedCols.push(x); } } }
      else { for (let y = 0; y < p.length; y++) { if (g[y * W + br.idx] !== p[y]) { g[y * W + br.idx] = p[y]; changedCols.push(y); } } }
      const sol = dfs(g, P, S, depth + 1, br.isRow ? [br.idx] : changedCols, br.isRow ? changedCols : [br.idx]);
      if (sol) return sol;
      if (S.work > S.budget) return null;
    }
    return null;
  }
  const cell = br.cell, y = (cell / W) | 0, x = cell % W;
  for (const v of [F, E]) {
    const g = grid.slice(); g[cell] = v;
    const sol = dfs(g, P, S, depth + 1, [y], [x]);
    if (sol) return sol;
    if (S.work > S.budget) return null;
  }
  return null;
}

export function solvePuzzle(P) {
  const S = makeScratch();
  const area = P.w * P.h;
  S.budget = area <= 900 ? 40000 : area <= 2600 ? 120000 : 400000;
  const grid = new Int8Array(area);
  const t0 = DEV ? Date.now() : 0;
  const sol = dfs(grid, P, S, 0, null, null);
  log('solve', P.w + 'x' + P.h, sol ? 'SOLVED' : 'FAIL', 'work', S.work, 'nodes', S.nodes, 'probeWork', S.probeWork, 'probeCalls', S.probeCalls, 'lineBr', S.lineBr, 'cellBr', S.cellBr, 'ms', DEV ? Date.now() - t0 : 0);
  return sol || grid;
}

export function gridText(P, grid) {
  const rows = [];
  for (let y = 0; y < P.h; y++) {
    let s = '';
    for (let x = 0; x < P.w; x++) s += grid[y * P.w + x] === F ? '#' : '.';
    rows.push(s);
  }
  return rows.join('\n') + '\n';
}

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
for (const id of readdirSync(I).sort()) {
  try {
    const P = parsePuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
    const grid = solvePuzzle(P);
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), gridText(P, grid));
  } catch (e) {
    log('error', id, String(e && e.message || e));
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), '.\n');
  }
}
