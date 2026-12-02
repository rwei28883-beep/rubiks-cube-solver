# Rubik's Cube Solver — make.fun bounty entry

A zero-dependency TypeScript solver bot for the make.fun bounty
`rubiks-cube-solver-01-run-20261129`. It reads 3×3 cube instances and
writes short solutions in the half-turn metric (HTM).

## Run

```sh
MAKEFUN_INPUT_DIR=<dir> MAKEFUN_OUTPUT_DIR=<dir> node main.ts
```

- Input: `<input>/<id>/cube.txt` — one 54-character facelet string per
  instance (Kociemba order U, R, F, D, L, B).
- Output: `<output>/<id>/solution.txt` — whitespace-separated move
  tokens (`U`, `U2`, `U'`, …), one file per instance.
- Requires Node 22+ (native type stripping; only erasable TS syntax is
  used). No packages, no network, no build step: `main.ts` is the
  whole program.

Self-test (unit checks + 10 random 16–18-move scrambles, each solved
and verified by replaying the solution):

```sh
node main.ts --selftest
```

## How it works

- **Model.** Cubie representation (corner/edge permutation +
  orientation) with facelet ↔ cubie conversion in Kociemba's
  convention — the same convention the competition checker uses to
  replay answers. Reachability (orientation sums + permutation
  parity) is validated before searching.
- **Search.** Kociemba's two-phase algorithm, implemented from
  scratch:
  - Coordinates: twist (3⁷), flip (2¹¹), slice (C(12,4)) for phase 1;
    corner/edge/slice permutations for phase 2.
  - Move tables and BFS pruning tables are built at startup
    (~1–2.5 s, a few MB — nothing is shipped as data files).
  - For each axis the search is two-phase-optimal: phase-1 depth
    rises from the pruning-table lower bound, every phase-1 prefix
    is paired with its optimal phase-2 completion, and the phase-1
    depth is capped a few moves past the shortest phase-1 depth
    (deeper enumerations explode combinatorially for ~no gain).
- **Six deterministic jobs per instance.** The two-phase search runs
  on all three U/D axes (the cube reoriented so F or R becomes the
  U/D axis, via whole-cube rotation + centre relabelling), and on
  the inverse cube for each axis (solving the inverse and inverting
  the move sequence explores a different two-phase landscape and is
  often a move shorter). The best solution wins; a final verified
  reduction pass merges adjacent turns via opposite-face
  commutation.
- **Determinism.** The competition runs the entry twice and requires
  byte-identical output, so the search is bounded by fixed *node
  budgets* — never by wall clock — and uses no randomness. Two runs
  on the same input are byte-identical (verified).

## Results (official practice set, local grader)

- **710,690 points** (house two-phase baseline: 564,967), 10/10
  instances answered, `passed = 1`.
- Solution lengths 16–20 moves, average **18.6** (par is 14–16).
- Runtime ≈ 7–8 s of the 60 s wall budget for all 10 instances in
  the local grader; peak memory is a few tens of MB.

See `TEST.md` for the full test record.

## License

MIT (see `LICENSE`). The two-phase algorithm is Herbert Kociemba's
well-known method; this implementation was written from scratch for
this entry and shares no code with existing solver libraries.
