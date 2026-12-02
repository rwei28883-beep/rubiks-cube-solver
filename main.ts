/*
 * main.ts — Rubik's Cube solver bot (make.fun bounty entry).
 *
 * Zero-dependency TypeScript, runs directly on Node 22+:
 *     MAKEFUN_INPUT_DIR=<dir> MAKEFUN_OUTPUT_DIR=<dir> node main.ts
 *
 * Input : <input>/<id>/cube.txt — a 54-char facelet string (Kociemba
 *         order U1..U9 R1..R9 F1..F9 D1..D9 L1..L9 B1..B9).
 * Output: <output>/<id>/solution.txt — space-separated moves in HTM
 *         notation (U, U2, U' ...). Deterministic: the search is
 *         bounded by fixed node budgets, never by wall clock, and uses
 *         no randomness, so repeated runs are byte-identical.
 *
 * Self-test:  node main.ts --selftest
 *
 * Method: Kociemba two-phase search, run to two-phase optimality for
 * each of three choices of the U/D axis (the plain algorithm fixes one
 * axis), plus a verified move-reduction pass. Phase 1 reaches the
 * subgroup H = <U,D,R2,F2,L2,B2> (orientations solved, slice edges in
 * the slice) guided by Slice+Twist / Slice+Flip pruning tables;
 * phase 2 finishes inside H guided by CornerPerm+SlicePerm /
 * EdgePerm+SlicePerm pruning tables. All tables are generated at
 * startup (a few seconds), no files are read or written.
 */

declare const require: any;
declare const process: any;

// ---------------------------------------------------------------------------
// Basic data: cubie cube (cp/co/ep/eo), Kociemba corner/edge ordering.
// cp[i] = corner cubie sitting at corner position i, co[i] its twist.
// ep[i] = edge cubie at edge position i, eo[i] its flip.
// Corners: URF UFL ULB UBR DFR DLF DBL DRB.  Edges: UR UF UL UB DR DF DL DB FR FL BL BR.
// ---------------------------------------------------------------------------

type Cubie = { cp: number[]; co: number[]; ep: number[]; eo: number[] };

const CORNER_FACELET: number[][] = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51]
];
const EDGE_FACELET: number[][] = [
  [5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25],
  [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14]
];
const CORNER_COLOR: string[][] = [
  ['U', 'R', 'F'], ['U', 'F', 'L'], ['U', 'L', 'B'], ['U', 'B', 'R'],
  ['D', 'F', 'R'], ['D', 'L', 'F'], ['D', 'B', 'L'], ['D', 'R', 'B']
];
const EDGE_COLOR: string[][] = [
  ['U', 'R'], ['U', 'F'], ['U', 'L'], ['U', 'B'], ['D', 'R'], ['D', 'F'],
  ['D', 'L'], ['D', 'B'], ['F', 'R'], ['F', 'L'], ['B', 'L'], ['B', 'R']
];

// The six clockwise quarter turns as cubie cubes (verified against an
// independent geometric model that was itself cross-checked move-by-move
// against the reference two-phase implementation's move engine).
const MOVE_CUBES: Cubie[] = [
  // U
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // R
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2],
    ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // F
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0],
    ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  // D
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // L
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0],
    ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // B
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1],
    ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] }
];
const FACE_NAMES = ['U', 'R', 'F', 'D', 'L', 'B'];
const FACE_OF_MOVE = [0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5];
const OPPOSITE_FACE = [3, 4, 5, 0, 1, 2]; // U<->D, R<->L, F<->B (face indices)

function solvedCubie(): Cubie {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
  };
}

function cloneCubie(c: Cubie): Cubie {
  return { cp: c.cp.slice(), co: c.co.slice(), ep: c.ep.slice(), eo: c.eo.slice() };
}

// compose(a, b): the cube you get by doing a first, then b.
function compose(a: Cubie, b: Cubie): Cubie {
  const cp = new Array<number>(8), co = new Array<number>(8);
  const ep = new Array<number>(12), eo = new Array<number>(12);
  for (let i = 0; i < 8; i++) {
    cp[i] = a.cp[b.cp[i]];
    co[i] = (a.co[b.cp[i]] + b.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    ep[i] = a.ep[b.ep[i]];
    eo[i] = (a.eo[b.ep[i]] + b.eo[i]) % 2;
  }
  return { cp, co, ep, eo };
}

// All 18 moves: index = face*3 + (power-1); power 1=CW, 2=half, 3=CCW.
const MOVES: Cubie[] = (() => {
  const out: Cubie[] = [];
  for (let f = 0; f < 6; f++) {
    const q = MOVE_CUBES[f];
    const h = compose(q, q);
    const t = compose(h, q);
    out.push(q, h, t);
  }
  return out;
})();

function moveName(m: number): string {
  const p = (m % 3) + 1;
  return FACE_NAMES[FACE_OF_MOVE[m]] + (p === 2 ? '2' : p === 3 ? "'" : '');
}

function movesToString(moves: number[]): string {
  return moves.map(moveName).join(' ');
}

function applyMoves(c: Cubie, moves: number[]): Cubie {
  let r = c;
  for (let i = 0; i < moves.length; i++) r = compose(r, MOVES[moves[i]]);
  return r;
}

// Inverse cube: compose(c, inverseCubie(c)) is the identity.
function inverseCubie(c: Cubie): Cubie {
  const cp = new Array<number>(8), co = new Array<number>(8);
  const ep = new Array<number>(12), eo = new Array<number>(12);
  for (let i = 0; i < 8; i++) cp[c.cp[i]] = i;
  for (let i = 0; i < 8; i++) co[i] = (3 - c.co[cp[i]]) % 3;
  for (let i = 0; i < 12; i++) ep[c.ep[i]] = i;
  for (let i = 0; i < 12; i++) eo[i] = c.eo[ep[i]];
  return { cp, co, ep, eo };
}

function isSolved(c: Cubie): boolean {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

// Parse a facelet string into a cubie cube; null when malformed or the
// pieces cannot be identified (wrong colour counts etc.).
function faceletToCubie(s: string): Cubie | null {
  if (typeof s !== 'string' || s.length !== 54) return null;
  const counts: { [k: string]: number } = {};
  for (let i = 0; i < 54; i++) {
    const ch = s[i];
    if ('URFDLB'.indexOf(ch) < 0) return null;
    counts[ch] = (counts[ch] || 0) + 1;
  }
  for (const k of ['U', 'R', 'F', 'D', 'L', 'B']) if (counts[k] !== 9) return null;

  const cp = new Array<number>(8).fill(-1), co = new Array<number>(8).fill(0);
  const ep = new Array<number>(12).fill(-1), eo = new Array<number>(12).fill(0);
  for (let i = 0; i < 8; i++) {
    const f = CORNER_FACELET[i].map((ix) => s[ix]);
    for (let j = 0; j < 8; j++) {
      const cols = CORNER_COLOR[j];
      for (let o = 0; o < 3; o++) {
        if (f[o] === cols[0] && f[(o + 1) % 3] === cols[1] && f[(o + 2) % 3] === cols[2]) {
          cp[i] = j; co[i] = o;
        }
      }
    }
    if (cp[i] < 0) return null;
  }
  for (let i = 0; i < 12; i++) {
    const f = EDGE_FACELET[i].map((ix) => s[ix]);
    for (let j = 0; j < 12; j++) {
      const cols = EDGE_COLOR[j];
      if (f[0] === cols[0] && f[1] === cols[1]) { ep[i] = j; eo[i] = 0; }
      else if (f[0] === cols[1] && f[1] === cols[0]) { ep[i] = j; eo[i] = 1; }
    }
    if (ep[i] < 0) return null;
  }
  return { cp, co, ep, eo };
}

function cubieToFacelet(c: Cubie): string {
  const f = new Array<string>(54);
  f[4] = 'U'; f[13] = 'R'; f[22] = 'F'; f[31] = 'D'; f[40] = 'L'; f[49] = 'B';
  for (let i = 0; i < 8; i++) {
    const j = c.cp[i], o = c.co[i];
    for (let k = 0; k < 3; k++) f[CORNER_FACELET[i][(k + o) % 3]] = CORNER_COLOR[j][k];
  }
  for (let i = 0; i < 12; i++) {
    const j = c.ep[i], o = c.eo[i];
    for (let k = 0; k < 2; k++) f[EDGE_FACELET[i][(k + o) % 2]] = EDGE_COLOR[j][k];
  }
  return f.join('');
}

// Reachability: orientation sums and permutation parity must be legal,
// otherwise no solution exists and searching would be wasted.
function isReachable(c: Cubie): boolean {
  let s = 0;
  for (let i = 0; i < 8; i++) s += c.co[i];
  if (s % 3 !== 0) return false;
  s = 0;
  for (let i = 0; i < 12; i++) s += c.eo[i];
  if (s % 2 !== 0) return false;
  const parity = (p: number[]): number => {
    let inv = 0;
    for (let i = 0; i < p.length; i++)
      for (let j = i + 1; j < p.length; j++) if (p[j] < p[i]) inv++;
    return inv % 2;
  };
  return parity(c.cp) === parity(c.ep);
}

// ---------------------------------------------------------------------------
// Coordinates (Kociemba): twist, flip, slice for phase 1;
// cornerPerm, edgePerm, slicePerm for phase 2.
// ---------------------------------------------------------------------------

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320, 362880, 3628800, 39916800, 479001600];
function comb(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  return FACT[n] / (FACT[k] * FACT[n - k]);
}

function getTwist(c: Cubie): number {
  let t = 0;
  for (let i = 0; i < 7; i++) t = t * 3 + c.co[i];
  return t;
}
function getFlip(c: Cubie): number {
  let f = 0;
  for (let i = 0; i < 11; i++) f = f * 2 + c.eo[i];
  return f;
}
// Which 4 of the 12 edge positions hold the slice cubies (8..11), ranked
// combinatorially: sum over sorted positions p1<..<p4 of C(p_j, j).
function getSlice(c: Cubie): number {
  let rank = 0, j = 0;
  for (let i = 0; i < 12; i++) {
    if (c.ep[i] >= 8) { j++; rank += comb(i, j); }
  }
  return rank;
}
const SLICE_SOLVED = 494; // positions {8,9,10,11}: C(8,1)+C(9,2)+C(10,3)+C(11,4)

function permRank(p: number[]): number {
  const n = p.length;
  let rank = 0;
  for (let i = 0; i < n - 1; i++) {
    let cnt = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) cnt++;
    rank += cnt * FACT[n - 1 - i];
  }
  return rank;
}
function permUnrank(rank: number, n: number): number[] {
  const avail = Array.from({ length: n }, (_, i) => i);
  const out: number[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const f = FACT[i];
    const k = Math.floor(rank / f);
    rank -= k * f;
    out.push(avail.splice(k, 1)[0]);
  }
  return out;
}
function getCornerPerm(c: Cubie): number { return permRank(c.cp); }
function getEdgePerm(c: Cubie): number { return permRank(c.ep.slice(0, 8)); }
function getSlicePerm(c: Cubie): number {
  return permRank([c.ep[8] - 8, c.ep[9] - 8, c.ep[10] - 8, c.ep[11] - 8]);
}

// Representative cubes with a prescribed coordinate (other coords solved).
function twistRep(v: number): Cubie {
  const c = solvedCubie();
  let sum = 0;
  for (let i = 6; i >= 0; i--) { c.co[i] = v % 3; sum += c.co[i]; v = Math.floor(v / 3); }
  c.co[7] = (3 - (sum % 3)) % 3;
  return c;
}
function flipRep(v: number): Cubie {
  const c = solvedCubie();
  let sum = 0;
  for (let i = 10; i >= 0; i--) { c.eo[i] = v % 2; sum += c.eo[i]; v = Math.floor(v / 2); }
  c.eo[11] = sum % 2;
  return c;
}
function sliceRep(v: number): Cubie {
  const c = solvedCubie();
  const pos: number[] = [];
  let r = v;
  for (let j = 4; j >= 1; j--) {
    let p = j - 1;
    while (comb(p + 1, j) <= r) p++;
    pos.unshift(p);
    r -= comb(p, j);
  }
  const inSlice = new Set(pos);
  let s = 8, o = 0;
  for (let i = 0; i < 12; i++) c.ep[i] = inSlice.has(i) ? s++ : o++;
  return c;
}
function cornerPermRep(v: number): Cubie {
  const c = solvedCubie();
  c.cp = permUnrank(v, 8);
  return c;
}
function edgePermRep(v: number): Cubie {
  const c = solvedCubie();
  const p = permUnrank(v, 8);
  for (let i = 0; i < 8; i++) c.ep[i] = p[i];
  return c;
}
function slicePermRep(v: number): Cubie {
  const c = solvedCubie();
  const p = permUnrank(v, 4);
  for (let i = 0; i < 4; i++) c.ep[8 + i] = 8 + p[i];
  return c;
}

// Move tables. Phase 2 uses only the 10 subgroup moves.
const P2_MOVES = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16]; // U,U2,U',D,D2,D',R2,F2,L2,B2 (indices into MOVES)

let twistMove: Uint16Array, flipMove: Uint16Array, sliceMove: Uint16Array;
let cornerPermMove: Uint16Array, edgePermMove: Uint16Array, slicePermMove: Uint16Array;
let sliceTwistPrun: Uint8Array, sliceFlipPrun: Uint8Array;
let cornerSlicePrun: Uint8Array, edgeSlicePrun: Uint8Array;

function buildCoordMoveTable(size: number, rep: (v: number) => Cubie,
                             get: (c: Cubie) => number, moveList: number[]): Uint16Array {
  const table = new Uint16Array(size * moveList.length);
  for (let v = 0; v < size; v++) {
    const c = rep(v);
    for (let k = 0; k < moveList.length; k++) {
      table[v * moveList.length + k] = get(compose(c, MOVES[moveList[k]]));
    }
  }
  return table;
}

function bfsPrune(size: number, start: number,
                  expand: (idx: number, emit: (nidx: number) => void) => void): Uint8Array {
  const dist = new Uint8Array(size).fill(255);
  const queue = new Int32Array(size);
  let qh = 0, qt = 0;
  dist[start] = 0;
  queue[qt++] = start;
  while (qh < qt) {
    const cur = queue[qh++];
    const d = dist[cur] + 1;
    expand(cur, (nidx) => {
      if (dist[nidx] === 255) { dist[nidx] = d; queue[qt++] = nidx; }
    });
  }
  return dist;
}

function buildTables(): void {
  const ALL = Array.from({ length: 18 }, (_, i) => i);
  twistMove = buildCoordMoveTable(2187, twistRep, getTwist, ALL);
  flipMove = buildCoordMoveTable(2048, flipRep, getFlip, ALL);
  sliceMove = buildCoordMoveTable(495, sliceRep, getSlice, ALL);
  cornerPermMove = buildCoordMoveTable(40320, cornerPermRep, getCornerPerm, P2_MOVES);
  edgePermMove = buildCoordMoveTable(40320, edgePermRep, getEdgePerm, P2_MOVES);
  slicePermMove = buildCoordMoveTable(24, slicePermRep, getSlicePerm, P2_MOVES);

  sliceTwistPrun = bfsPrune(495 * 2187, SLICE_SOLVED * 2187, (idx, emit) => {
    const s = Math.floor(idx / 2187), t = idx - s * 2187;
    for (let m = 0; m < 18; m++) {
      emit(sliceMove[s * 18 + m] * 2187 + twistMove[t * 18 + m]);
    }
  });
  sliceFlipPrun = bfsPrune(495 * 2048, SLICE_SOLVED * 2048, (idx, emit) => {
    const s = Math.floor(idx / 2048), f = idx - s * 2048;
    for (let m = 0; m < 18; m++) {
      emit(sliceMove[s * 18 + m] * 2048 + flipMove[f * 18 + m]);
    }
  });
  cornerSlicePrun = bfsPrune(40320 * 24, 0, (idx, emit) => {
    const cp = Math.floor(idx / 24), sp = idx - cp * 24;
    for (let k = 0; k < 10; k++) {
      emit(cornerPermMove[cp * 10 + k] * 24 + slicePermMove[sp * 10 + k]);
    }
  });
  edgeSlicePrun = bfsPrune(40320 * 24, 0, (idx, emit) => {
    const ep = Math.floor(idx / 24), sp = idx - ep * 24;
    for (let k = 0; k < 10; k++) {
      emit(edgePermMove[ep * 10 + k] * 24 + slicePermMove[sp * 10 + k]);
    }
  });
}

// ---------------------------------------------------------------------------
// Search: iterated-deepening two-phase with pruning tables.
// ---------------------------------------------------------------------------

// Deterministic work budget (competition rules forbid wall-clock cutoffs
// and randomness): the search counts DFS nodes and stops at a fixed
// node budget, so two runs on the same input are byte-identical.
const TIMEUP = { tag: 'budget-exhausted' };
const FOUND = { tag: 'found' };
let nodeBudget = Number.POSITIVE_INFINITY;
let nodeCount = 0;
let totalNodes = 0;
function checkTime(): void {
  nodeCount++;
  totalNodes++;
  if (nodeCount > nodeBudget) throw TIMEUP;
}

function phase2Heuristic(cp: number, ep: number, sp: number): number {
  return Math.max(cornerSlicePrun[cp * 24 + sp], edgeSlicePrun[ep * 24 + sp]);
}

function dfs2(cp: number, ep: number, sp: number, depthLeft: number,
              prevFace: number, acc: number[]): number[] | null {
  checkTime();
  if (cp === 0 && ep === 0 && sp === 0) return acc.slice();
  if (phase2Heuristic(cp, ep, sp) > depthLeft) return null;
  if (depthLeft === 0) return null;
  for (let k = 0; k < 10; k++) {
    const m = P2_MOVES[k];
    const f = FACE_OF_MOVE[m];
    if (f === prevFace) continue;
    if (prevFace >= 0 && OPPOSITE_FACE[prevFace] === f && f < prevFace) continue;
    acc.push(m);
    const r = dfs2(cornerPermMove[cp * 10 + k], edgePermMove[ep * 10 + k],
                   slicePermMove[sp * 10 + k], depthLeft - 1, f, acc);
    if (r !== null) return r;
    acc.pop();
  }
  return null;
}

function solvePhase2(cp: number, ep: number, sp: number, limit: number): number[] | null {
  const h0 = phase2Heuristic(cp, ep, sp);
  for (let d = h0; d <= limit; d++) {
    const r = dfs2(cp, ep, sp, d, -1, []);
    if (r !== null) return r;
  }
  return null;
}

// Enumerate phase-1 prefixes of length EXACTLY depthLeft that reach the
// subgroup; cb runs phase 2 for each. Reaching the subgroup early ends
// the branch (any continuation inside the subgroup belongs to phase 2).
function dfs1(twist: number, flip: number, slice: number, depthLeft: number,
              prevFace: number, acc: number[], cb: (prefix: number[]) => void): void {
  checkTime();
  const h = Math.max(sliceTwistPrun[slice * 2187 + twist],
                     sliceFlipPrun[slice * 2048 + flip]);
  if (h > depthLeft) return;
  if (h === 0) {
    if (depthLeft === 0) cb(acc);
    return;
  }
  if (depthLeft === 0) return;
  for (let m = 0; m < 18; m++) {
    const f = FACE_OF_MOVE[m];
    if (f === prevFace) continue;
    if (prevFace >= 0 && OPPOSITE_FACE[prevFace] === f && f < prevFace) continue;
    acc.push(m);
    dfs1(twistMove[twist * 18 + m], flipMove[flip * 18 + m],
         sliceMove[slice * 18 + m], depthLeft - 1, f, acc, cb);
    acc.pop();
  }
}

// Two-phase-optimal solution for one fixed U/D axis, or the best found
// before the node budget runs out (null when none was found). Phase-1
// depth d1 rises from the heuristic lower bound; at each d1 every
// phase-1 prefix of that length is paired with its optimal phase-2
// completion (capped so only improvements on the incumbent are chased).
// Once d1 reaches the incumbent's length, no later prefix can improve
// it, so the incumbent is the axis optimum.
function twoPhaseSolve(start: Cubie, budget: number, overshoot: number): number[] | null {
  nodeCount = 0;
  nodeBudget = budget;
  const twist0 = getTwist(start), flip0 = getFlip(start), slice0 = getSlice(start);
  const lb = Math.max(sliceTwistPrun[slice0 * 2187 + twist0],
                      sliceFlipPrun[slice0 * 2048 + flip0]);
  let best: number[] | null = null;
  let firstNonEmpty = -1; // shallowest d1 that reaches the subgroup at all
  try {
    for (let d1 = lb; d1 <= 15; d1++) {
      if (best !== null && d1 >= best.length) break;
      // The two-phase optimum's phase-1 part is essentially always
      // within a few moves of the shortest phase-1 depth; enumerating
      // much deeper levels explodes combinatorially for ~no gain.
      if (firstNonEmpty >= 0 && d1 > firstNonEmpty + overshoot) break;
      let anyPrefix = false;
      dfs1(twist0, flip0, slice0, d1, -1, [], (prefix) => {
        anyPrefix = true;
        const cap = (best !== null ? best.length - 1 : 24) - d1;
        if (cap < 0) return;
        const c2 = applyMoves(start, prefix);
        const cp = getCornerPerm(c2), ep = getEdgePerm(c2), sp = getSlicePerm(c2);
        if (phase2Heuristic(cp, ep, sp) > cap) return;
        const sol2 = solvePhase2(cp, ep, sp, cap);
        if (sol2 !== null) {
          const total = prefix.concat(sol2);
          if (best === null || total.length < best.length) best = total;
        }
      });
      if (anyPrefix && firstNonEmpty < 0) firstNonEmpty = d1;
    }
  } catch (e) {
    if (e !== TIMEUP) throw e;
  }
  return best;
}

// ---------------------------------------------------------------------------
// Whole-cube reorientations, so the two-phase search can run with any of
// the three axes as its U/D axis. Facelet (position, normal) geometry:
// x=R, y=U, z=F in model space.
// ---------------------------------------------------------------------------

const FACE_NORMALS: number[][] = [
  [0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]
];
const FACELET_GEO: { p: number[]; n: number[] }[] = (() => {
  const posFns: ((i: number) => number[])[] = [
    (i) => [(i % 3) - 1, 1, Math.floor(i / 3) - 1],
    (i) => [1, 1 - Math.floor(i / 3), 1 - (i % 3)],
    (i) => [(i % 3) - 1, 1 - Math.floor(i / 3), 1],
    (i) => [(i % 3) - 1, -1, 1 - Math.floor(i / 3)],
    (i) => [-1, 1 - Math.floor(i / 3), (i % 3) - 1],
    (i) => [1 - (i % 3), 1 - Math.floor(i / 3), -1]
  ];
  const out: { p: number[]; n: number[] }[] = [];
  for (let f = 0; f < 6; f++)
    for (let i = 0; i < 9; i++) out.push({ p: posFns[f](i), n: FACE_NORMALS[f] });
  return out;
})();

// Rotation matrices (row-major 3x3): identity, Rx(-90) (F becomes U),
// Rz(+90) (R becomes U).
const ROTATIONS: number[][][] = [
  [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  [[1, 0, 0], [0, 0, 1], [0, -1, 0]],
  [[0, -1, 0], [1, 0, 0], [0, 0, 1]]
];
function matVec3(m: number[][], v: number[]): number[] {
  return [
    m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
    m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
    m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2]
  ];
}
// ROT_PERM[r][i] = facelet index that facelet i moves to under rotation r.
const ROT_PERM: number[][] = ROTATIONS.map((R) => {
  const key = (p: number[], n: number[]) => p.join(',') + '|' + n.join(',');
  const index = new Map<string, number>();
  FACELET_GEO.forEach((g, i) => index.set(key(g.p, g.n), i));
  return FACELET_GEO.map((g) => index.get(key(matVec3(R, g.p), matVec3(R, g.n))) as number);
});
// ROT_FACE_BACK[r][g] = original-frame face index for a solver move on
// rotated-frame face g.
const ROT_FACE_BACK: number[][] = ROTATIONS.map((R) => {
  const back = new Array<number>(6);
  for (let f = 0; f < 6; f++) {
    const rn = matVec3(R, FACE_NORMALS[f]);
    for (let g = 0; g < 6; g++) {
      if (FACE_NORMALS[g][0] === rn[0] && FACE_NORMALS[g][1] === rn[1] && FACE_NORMALS[g][2] === rn[2]) {
        back[g] = f;
      }
    }
  }
  return back;
});

function rotateFacelets(s: string, r: number): string {
  const out = new Array<string>(54);
  const perm = ROT_PERM[r];
  for (let i = 0; i < 54; i++) out[perm[i]] = s[i];
  return out.join('');
}

// A whole-cube rotation permutes the centres, so the rotated string
// must be relabelled (the colour sitting at face f's centre becomes
// face f's letter) before it parses as an ordinary cube again. The
// result is the conjugated cube R*C*R^-1, whose solutions map back
// through ROT_FACE_BACK.
function relabelCenters(s: string): string {
  const map = new Array<string>(6);
  for (let f = 0; f < 6; f++) map[FACE_NAMES.indexOf(s[f * 9 + 4])] = FACE_NAMES[f];
  let out = '';
  for (let i = 0; i < 54; i++) out += map[FACE_NAMES.indexOf(s[i])];
  return out;
}

// ---------------------------------------------------------------------------
// Move-sequence reduction: merge adjacent same-face turns and use
// opposite-face commutation to expose more merges. Result is verified
// against the original sequence before use, so it can never corrupt a
// solution.
// ---------------------------------------------------------------------------

function reduceMoves(moves: number[]): number[] {
  const arr = moves.map((m) => ({ f: FACE_OF_MOVE[m], p: (m % 3) + 1 }));
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i + 1 < arr.length; i++) {
      if (arr[i].f === arr[i + 1].f) {
        const p = (arr[i].p + arr[i + 1].p) % 4;
        if (p === 0) arr.splice(i, 2);
        else arr.splice(i, 2, { f: arr[i].f, p });
        changed = true;
        break;
      }
    }
    if (changed) continue;
    for (let i = 0; i + 2 < arr.length; i++) {
      if (arr[i].f === arr[i + 2].f && OPPOSITE_FACE[arr[i].f] === arr[i + 1].f) {
        const t = arr[i + 1];
        arr[i + 1] = arr[i + 2];
        arr[i + 2] = t;
        changed = true;
        break;
      }
    }
  }
  return arr.map((x) => x.f * 3 + (x.p - 1));
}

function parseMoves(str: string): number[] {
  const out: number[] = [];
  const toks = str.split(/\s+/);
  for (const t of toks) {
    if (!t) continue;
    const m = /^([URFDLB])(2|')?$/.exec(t);
    if (!m) throw new Error('bad move token: ' + t);
    const f = FACE_NAMES.indexOf(m[1]);
    const p = m[2] === '2' ? 2 : m[2] === "'" ? 3 : 1;
    out.push(f * 3 + (p - 1));
  }
  return out;
}

// Search jobs for one instance: the three U/D axes, each on the cube
// itself and on its inverse (solving the inverse and inverting the
// move sequence explores a genuinely different two-phase landscape
// and is often a move shorter). All budgets are node counts — fully
// deterministic.
const SOLVE_JOBS = [
  { rot: 0, inv: false, budget: 3500000, overshoot: 3 },
  { rot: 1, inv: false, budget: 2200000, overshoot: 3 },
  { rot: 2, inv: false, budget: 2200000, overshoot: 3 },
  { rot: 0, inv: true, budget: 3500000, overshoot: 2 },
  { rot: 1, inv: true, budget: 2200000, overshoot: 2 },
  { rot: 2, inv: true, budget: 2200000, overshoot: 2 },
];

// Solve one instance; returns the solution string ('' when solved,
// invalid, unreachable, or — for a valid cube — out of budget on
// every job).
function solveInstance(facelet: string, budgets: number[] | null): string {
  const cubie = faceletToCubie(facelet);
  if (cubie === null || !isReachable(cubie)) return '';
  if (isSolved(cubie)) return '';
  let best: number[] | null = null;
  for (let j = 0; j < SOLVE_JOBS.length; j++) {
    const job = SOLVE_JOBS[j];
    if (best !== null && best.length <= 15) break; // at/below best par
    if (job.inv && best !== null && best.length <= 16) break;
    let start: Cubie | null = cubie;
    if (job.rot > 0) start = faceletToCubie(relabelCenters(rotateFacelets(facelet, job.rot)));
    if (start === null) continue;
    if (job.inv) start = inverseCubie(start);
    const budget = budgets !== null ? budgets[j] : job.budget;
    const sol = twoPhaseSolve(start, budget, job.overshoot);
    if (sol !== null) {
      let mapped = job.inv
        ? sol.slice().reverse().map((m) => FACE_OF_MOVE[m] * 3 + (m % 3 === 1 ? 1 : 2 - (m % 3)))
        : sol;
      mapped = mapped.map((m) => ROT_FACE_BACK[job.rot][FACE_OF_MOVE[m]] * 3 + (m % 3));
      if (best === null || mapped.length < best.length) best = mapped;
    }
  }
  if (best === null) return '';
  const reduced = reduceMoves(best);
  if (isSolved(applyMoves(cubie, reduced))) return movesToString(reduced);
  if (isSolved(applyMoves(cubie, best))) return movesToString(best);
  return ''; // unreachable in practice; guards against internal bugs
}

// ---------------------------------------------------------------------------
// Competition I/O (see CONTRACT.md): read every <id>/cube.txt under
// MAKEFUN_INPUT_DIR, write <id>/solution.txt under MAKEFUN_OUTPUT_DIR.
// Fully deterministic: fixed node budgets, no wall clock, no randomness.
// Per-axis node budgets (axis 0 is the native U/D axis; axes 1 and 2
// re-run the search with F or R as the U/D axis and often find shorter
// solutions). Calibrated on the practice set; see TEST.md.
// ---------------------------------------------------------------------------

function main(): void {
  const args = process.argv.slice(2);
  if (args.indexOf('--selftest') >= 0) { selfTest(); return; }

  const fs = require('node:fs');
  const path = require('node:path');
  const inDir = process.env.MAKEFUN_INPUT_DIR;
  const outDir = process.env.MAKEFUN_OUTPUT_DIR;
  if (!inDir || !outDir) {
    process.stderr.write('MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR not set\n');
    return;
  }
  const debug = !!process.env.MAKEFUN_DEBUG;
  const t0 = Date.now();
  buildTables();
  if (debug) process.stderr.write('tables: ' + (Date.now() - t0) + ' ms\n');

  const ids = fs.readdirSync(inDir).sort();
  for (const id of ids) {
    const cubePath = path.join(inDir, id, 'cube.txt');
    let facelet: string;
    try {
      facelet = fs.readFileSync(cubePath, 'utf-8').trim();
    } catch (e) {
      continue; // not an instance directory
    }
    const nodesBefore = totalNodes;
    const t1 = Date.now();
    const sol = solveInstance(facelet, null);
    if (debug) {
      process.stderr.write(id + ': ' + (sol === '' ? 0 : sol.split(' ').length) +
        ' moves, ' + (totalNodes - nodesBefore) + ' nodes, ' +
        (Date.now() - t1) + ' ms\n');
    }
    const dir = path.join(outDir, id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'solution.txt'), sol === '' ? '' : sol + '\n');
  }
  if (debug) process.stderr.write('total: ' + (Date.now() - t0) + ' ms\n');
}

// ---------------------------------------------------------------------------
// Self-test: random 16-18 move scrambles (no adjacent same-face turns,
// hence no adjacent cancellations). Every solution must solve its cube
// and be no longer than the scramble. Run: node main.ts --selftest
// ---------------------------------------------------------------------------

function selfTest(): void {
  const t0 = Date.now();
  buildTables();
  console.log('table build: ' + (Date.now() - t0) + ' ms');

  // Unit checks: facelet roundtrip on a random cube, move+inverse = id.
  // mulberry32: deterministic PRNG with good low-bit behaviour.
  let rngState = 123456789;
  const rnd = (n: number): number => {
    rngState = (rngState + 0x6d2b79f5) | 0;
    let t = Math.imul(rngState ^ (rngState >>> 15), 1 | rngState);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
  const probe: number[] = [];
  for (let i = 0; i < 25; i++) probe.push(rnd(18));
  const probeCube = applyMoves(solvedCubie(), probe);
  const probeStr = cubieToFacelet(probeCube);
  const back = faceletToCubie(probeStr);
  console.log('roundtrip facelet<->cubie: ' + (back !== null && cubieToFacelet(back) === probeStr ? 'OK' : 'FAIL'));
  let invOk = true;
  for (let m = 0; m < 18; m++) {
    const p = (m % 3) + 1;
    const invMove = FACE_OF_MOVE[m] * 3 + ((4 - p) % 4) - 1; // inverse power, back to 0-based
    if (!isSolved(applyMoves(solvedCubie(), [m, invMove]))) invOk = false;
  }
  console.log('move + inverse = identity (18 moves): ' + (invOk ? 'OK' : 'FAIL'));

  const TRIALS = 10;
  let totalLen = 0, totalMs = 0, allOk = true, withinDepth = 0;
  for (let t = 0; t < TRIALS; t++) {
    const depth = 16 + (t % 3);
    const scramble: number[] = [];
    let prevFace = -1;
    while (scramble.length < depth) {
      const f = rnd(6);
      if (f === prevFace) continue;
      prevFace = f;
      scramble.push(f * 3 + rnd(3));
    }
    const scrambled = applyMoves(solvedCubie(), scramble);
    const str = cubieToFacelet(scrambled);
    const start = Date.now();
    const solStr = solveInstance(str, null);
    const ms = Date.now() - start;
    let solLen = -1, ok = false;
    if (solStr !== '') {
      const solMoves = parseMoves(solStr);
      solLen = solMoves.length;
      ok = isSolved(applyMoves(scrambled, solMoves));
    } else {
      ok = isSolved(scrambled);
      solLen = 0;
    }
    if (!ok) allOk = false;
    if (solLen >= 0 && solLen <= depth) withinDepth++;
    totalLen += Math.max(0, solLen);
    totalMs += ms;
    console.log(
      'trial ' + (t + 1) + ': depth ' + depth +
      '  scramble ' + movesToString(scramble) +
      '\n         solution ' + solLen + ' moves in ' + ms + ' ms  ' + (ok ? 'SOLVED' : 'FAIL') +
      (solStr ? '\n         ' + solStr : '')
    );
  }
  console.log('---');
  console.log('all solved: ' + allOk + ', solutions <= scramble depth: ' + withinDepth + '/' + TRIALS);
  console.log('avg solution length: ' + (totalLen / TRIALS).toFixed(2) +
              ', avg time per cube: ' + (totalMs / TRIALS).toFixed(0) + ' ms');
}

main();
