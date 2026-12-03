# Nonogram solver — make.fun "Build the best nonogram solver, 2 December 2026"

Single-file solver (`main.ts`, plain JavaScript, Node built-ins only).
Run: `node main.ts` with `MAKEFUN_INPUT_DIR` / `MAKEFUN_OUTPUT_DIR` set
(defaults `/input` and `/output`); writes `/output/<id>/solution.txt` per puzzle.

## Algorithm

1. **Exact line solving** — forward/backward DP over each row/column: a cell is
   set only when every placement consistent with the clue agrees on it.
   Propagation runs to a fixed point over dirty lines only.
2. **Probing** — each unknown cell is tried both ways (dirty-start
   propagation); a value that contradicts is ruled out, cells both trials
   agree on are kept, and a trial's whole grid is taken over on contradiction.
3. **Search** — depth-first over the line with the fewest consistent
   placements (counted by a capped DP, enumerated when ≤ 32), with
   line-placement probing to drop contradicting placements first; falls back
   to single-cell branching (filled first, planted density is ~0.5).
4. **Determinism** — no clock, no randomness; every cutoff is a work count
   (line solves), so two runs write identical bytes.

Practice set: 6/10 solved (600,000/1,000,000), all puzzles ≤ 50 a side
solved; the four 60–70 puzzles exceed the work budget unsolved. Two fresh
sets drawn with the kit generator: 6/10 and 7/10 (one 62×67 large puzzle
solved in 220k work). Total run ~39 s of the 60 s wall budget; two runs on
the practice set write byte-identical outputs.
