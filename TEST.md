# Test record — 2026-12-02

Environment: Node v24.22.1 locally (the sandbox runs Node 22; the
program uses only erasable TS syntax + Node builtins, no packages).

## 1. Official practice set, official local grader

Command (from the kit directory):

```sh
NODE_USE_ENV_PROXY=1 node cli/makefun.mjs grade-local --kit . \
  --bot <repo> --driver process
```

Result (run twice, identical):

- **Total score: 710,690** — house two-phase baseline on the same
  set: **564,967** (margin +25.8%).
- `passed = 1`, 10/10 instances answered.
- Execution: 7.6 s / 7.3 s of the 60 s wall budget (two executions).
- The grader's L1 regrade reproduced the outputs byte for byte.

Per instance (par = scramble length − 2):

| instance | par | our moves | points (×1000) |
|---|---|---|---|
| i001 | 14 | 16 | 812.500 |
| i002 | 15 | 20 | 650.000 |
| i003 | 14 | 18 | 683.951 |
| i004 | 14 | 20 | 592.000 |
| i005 | 16 | 17 | 908.651 |
| i006 | 14 | 19 | 634.349 |
| i007 | 14 | 20 | 592.000 |
| i008 | 15 | 19 | 698.615 |
| i009 | 16 | 20 | 712.000 |
| i010 | 15 | 17 | 822.837 |

Average solution length **18.6 moves**.

## 2. Determinism

The bot was run twice on the practice input into two output
directories; `diff -r` reported no differences (byte-identical
solution files). The search is bounded by fixed node budgets only —
no wall-clock reads and no randomness anywhere in the solve path.

## 3. Built-in self-test (`node main.ts --selftest`)

- Table build: ~1.1–2.5 s.
- Facelet ↔ cubie roundtrip on a scrambled cube: OK.
- Move + inverse = identity for all 18 moves: OK.
- 10 trials, deterministic scrambles of depth 16/17/18 (no adjacent
  cancellations), each solved and verified by applying the solution
  to the scrambled cube:
  - 10/10 SOLVED.
  - Solution lengths: 19, 19, 18, 18, 16, 19, 20, 20, 20, 14 —
    average **18.30 moves**, average 570 ms per cube.

## 4. Internal consistency checks (development diagnostics)

- Coordinate representatives round-trip exactly for all values:
  twist 2187, flip 2048, slice 495, cornerPerm 40320, edgePerm
  40320, slicePerm 24 — 0 inconsistencies.
- All four pruning tables fully visited by BFS (0 unvisited states);
  max distances 9 / 9 / 14 / 12, matching known two-phase values.
- `inverseCubie`: compose(c, inverseCubie(c)) = identity on 200
  random cubes; facelet roundtrip through the inverse: OK.
- Whole-cube rotations (used for the extra U/D axes): rotated +
  centre-relabelled strings parse, are reachable, and round-trip;
  each rotation axis solves instances standalone (avg 19.8–20.7),
  and the six-job minimum gives the 18.6 average above.
- Move tables cross-checked against the kit's own `cube.mjs` model
  (identical facelet tables, basic-move cubies, and multiply
  convention), and all practice solutions were replayed by the
  official checker in §1.

## 5. Repository size

5 files (main.ts, README.md, TEST.md, CONTRACT.md, LICENSE),
~42 KB total — well under the 1 MiB limit.
