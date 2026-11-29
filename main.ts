// Rubik's Cube solver for the make.fun bounty rubiks-cube-solver-01-run-20261129.
// Herbert Kociemba's two-phase algorithm, implemented from scratch in this file:
//   phase 1 reaches the subgroup G1 (oriented corners/edges, UD-slice edges in
//   the slice) using twist/flip/slice coordinates with combined pruning tables;
//   phase 2 solves inside G1 using corner/edge permutation coordinates.
// Search is iterative-deepening A* bounded by a deterministic NODE budget only
// (no wall clock, no randomness), so two runs produce byte-identical output.
// Node 22, stdlib only. Reads /input/<id>/cube.txt, writes /output/<id>/solution.txt.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------- cubie model
// Corners URF UFL ULB UBR DFR DLF DBL DRB (0..7); edges UR UF UL UB DR DF DL DB
// FR FL BL BR (0..11). A move is face*3+power: power 0 quarter, 1 half, 2 counter.
const FACES = 'URFDLB';
const CF = [ // corner facelets (Kociemba order U,R,F,D,L,B, 9 facelets each)
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EF = [ // edge facelets
  [5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25],
  [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14],
];
const CCOLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const ECOLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];
// The six face turns as cubie permutations (Kociemba's tables): newX[to] = oldX[m.x[to]].
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2],
    ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0],
    ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0],
    ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1],
    ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];
// 18 moves: face f, power p applies BASIC[f] p+1 times. Precomposed cubie maps.
const MOVE18 = [];
for (let f = 0; f < 6; f++) {
  for (let p = 0; p < 3; p++) {
    let cp = [0, 1, 2, 3, 4, 5, 6, 7], co = [0, 0, 0, 0, 0, 0, 0, 0];
    let ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (let k = 0; k <= p; k++) {
      const m = BASIC[f];
      const ncp = new Array(8), nco = new Array(8), nep = new Array(12), neo = new Array(12);
      for (let i = 0; i < 8; i++) { ncp[i] = cp[m.cp[i]]; nco[i] = (co[m.cp[i]] + m.co[i]) % 3; }
      for (let i = 0; i < 12; i++) { nep[i] = ep[m.ep[i]]; neo[i] = (eo[m.ep[i]] + m.eo[i]) % 2; }
      cp = ncp; co = nco; ep = nep; eo = neo;
    }
    MOVE18.push({ cp, co, ep, eo });
  }
}
const MNAME = ['U', 'U2', "U'", 'R', 'R2', "R'", 'F', 'F2', "F'", 'D', 'D2', "D'", 'L', 'L2', "L'", 'B', 'B2', "B'"];
// Phase-2 moves (10): U U2 U' D D2 D' R2 L2 F2 B2, as 18-move indices.
const P2 = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];
const P2FACE = [0, 0, 0, 3, 3, 3, 1, 4, 2, 5];

function applyMove(state, mv) {
  const ncp = new Array(8), nco = new Array(8), nep = new Array(12), neo = new Array(12);
  for (let i = 0; i < 8; i++) { ncp[i] = state.cp[mv.cp[i]]; nco[i] = (state.co[mv.cp[i]] + mv.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { nep[i] = state.ep[mv.ep[i]]; neo[i] = (state.eo[mv.ep[i]] + mv.eo[i]) % 2; }
  return { cp: ncp, co: nco, ep: nep, eo: neo };
}
function solvedState() {
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
}

// Facelet string -> cubie state. Corner orientation = index of the U/D sticker
// in the corner's facelet triple; edge orientation = 0 iff the cubie's primary
// (U/D, or F/B for slice edges) sticker sits on the triple's first facelet.
function fromFacelets(s) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  const cmap = new Map(), emap = new Map();
  for (let j = 0; j < 8; j++) cmap.set([...CCOLOR[j]].sort().join(''), j);
  for (let j = 0; j < 12; j++) emap.set([...ECOLOR[j]].sort().join(''), j);
  for (let i = 0; i < 8; i++) {
    const c = [s[CF[i][0]], s[CF[i][1]], s[CF[i][2]]];
    const j = cmap.get([...c].sort().join(''));
    if (j === undefined) throw new Error('bad corner facelets');
    cp[i] = j;
    co[i] = c[0] === 'U' || c[0] === 'D' ? 0 : (c[1] === 'U' || c[1] === 'D' ? 1 : 2);
  }
  for (let i = 0; i < 12; i++) {
    const c = [s[EF[i][0]], s[EF[i][1]]];
    const j = emap.get([...c].sort().join(''));
    if (j === undefined) throw new Error('bad edge facelets');
    ep[i] = j;
    eo[i] = c[0] === ECOLOR[j][0] ? 0 : 1;
  }
  return { cp, co, ep, eo };
}

// ---------------------------------------------------------------- coordinates
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040];
const C = []; // binomials C[n][k], n<=12, k<=4
for (let n = 0; n <= 12; n++) {
  C.push([1]);
  for (let k = 1; k <= 4; k++) C[n][k] = (n < k) ? 0 : (n === k ? 1 : C[n - 1][k - 1] + C[n - 1][k]);
}
function twistCoord(st) { let x = 0; for (let i = 0; i < 7; i++) x += st.co[i] * (3 ** i); return x; }
function flipCoord(st) { let x = 0; for (let i = 0; i < 11; i++) x += st.eo[i] * (2 ** i); return x; }
// Slice coordinate: colex rank of the 4 slice-edge positions (0..494; solved = 494).
function sliceCoord(st) {
  const p = [];
  for (let i = 0; i < 12; i++) if (st.ep[i] >= 8) p.push(i);
  return C[p[0]][1] + C[p[1]][2] + C[p[2]][3] + C[p[3]][4];
}
const SLICE_SOLVED = 494;
function permCoord(a, n) { // factorial (Lehmer) index of permutation a[0..n)
  let x = 0;
  for (let i = 0; i < n - 1; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (a[j] < a[i]) c++;
    x += c * FACT[n - 1 - i];
  }
  return x;
}
function permFromCoord(x, n) {
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  const a = new Array(n);
  for (let i = 0; i < n; i++) { const f = FACT[n - 1 - i]; const c = (x / f) | 0; x %= f; a[i] = avail.splice(c, 1)[0]; }
  return a;
}
function setTwist(st, x) {
  let s = 0;
  for (let i = 0; i < 7; i++) { st.co[i] = x % 3; s += st.co[i]; x = (x / 3) | 0; }
  st.co[7] = (3 - (s % 3)) % 3;
}
function setFlip(st, x) {
  let s = 0;
  for (let i = 0; i < 11; i++) { st.eo[i] = x % 2; s += st.eo[i]; x = (x / 2) | 0; }
  st.eo[11] = s % 2;
}
function setSlice(st, x) {
  const p = [];
  for (let k = 4; k >= 1; k--) {
    let v = 0;
    while (C[v + 1][k] <= x) v++;
    p.push(v); x -= C[v][k];
  }
  p.reverse();
  const rest = [];
  for (let i = 0; i < 12; i++) if (!p.includes(i)) rest.push(i);
  for (let i = 0; i < 4; i++) st.ep[p[i]] = 8 + i;
  for (let i = 0; i < 8; i++) st.ep[rest[i]] = i;
}

// ------------------------------------------------------- move + pruning tables
function buildMoveTable(size, setter, getter, moves) {
  const t = new Uint16Array(size * moves.length);
  for (let x = 0; x < size; x++) {
    const st = solvedState();
    setter(st, x);
    for (let m = 0; m < moves.length; m++) t[x * moves.length + m] = getter(applyMove(st, MOVE18[moves[m]]));
  }
  return t;
}
const ALL18 = [...Array(18).keys()];
const twistMove = buildMoveTable(2187, setTwist, twistCoord, ALL18);
const flipMove = buildMoveTable(2048, setFlip, flipCoord, ALL18);
const sliceMove = buildMoveTable(495, setSlice, sliceCoord, ALL18);
const cpMove = buildMoveTable(40320, (st, x) => { st.cp = permFromCoord(x, 8); }, (st) => permCoord(st.cp, 8), P2);
const epMove = buildMoveTable(40320, (st, x) => { const p = permFromCoord(x, 8); for (let i = 0; i < 8; i++) st.ep[i] = p[i]; }, (st) => permCoord(st.ep.slice(0, 8), 8), P2);
const spMove = buildMoveTable(24, (st, x) => { const p = permFromCoord(x, 4); for (let i = 0; i < 4; i++) st.ep[8 + i] = 8 + p[i]; }, (st) => permCoord(st.ep.slice(8, 12).map((v) => v - 8), 4), P2);

// BFS pruning table over a product of two coordinates. `start` is the solved index.
function bfsPrune(sizeA, sizeB, moveA, moveB, nMoves, start) {
  const N = sizeA * sizeB;
  const prun = new Uint8Array(N).fill(255);
  const q = new Int32Array(N);
  let qh = 0, qt = 0;
  prun[start] = 0; q[qt++] = start;
  while (qh < qt) {
    const x = q[qh++];
    const d = prun[x];
    const a = (x / sizeB) | 0, b = x % sizeB;
    for (let m = 0; m < nMoves; m++) {
      const y = moveA[a * nMoves + m] * sizeB + moveB[b * nMoves + m];
      if (prun[y] === 255) { prun[y] = d + 1; q[qt++] = y; }
    }
  }
  return prun;
}
const twSl = bfsPrune(2187, 495, twistMove, sliceMove, 18, SLICE_SOLVED);
const flSl = bfsPrune(2048, 495, flipMove, sliceMove, 18, SLICE_SOLVED);
const twFl = bfsPrune(2187, 2048, twistMove, flipMove, 18, 0);
const cpSl = bfsPrune(40320, 24, cpMove, spMove, 10, 0);
const epSl = bfsPrune(40320, 24, epMove, spMove, 10, 0);

// ---------------------------------------------------------------------- search
// Deterministic node budget shared by the whole run (never the wall clock).
let nodesUsed = 0;
let nodeLimit = 0;
let aborted = false;
let enumDeadline = 0; // if >0, enum1 stops past this node count (not a global abort)
let enumStopped = false;
let foundCount = 0;

function dfs2(cp, ep, sp, depth, limit, lastFace, path) {
  if (aborted) return null;
  if (++nodesUsed > nodeLimit) { aborted = true; return null; }
  if (cp === 0 && ep === 0 && sp === 0) return [];
  if (depth === limit) return null;
  const h = cpSl[cp * 24 + sp] > epSl[ep * 24 + sp] ? cpSl[cp * 24 + sp] : epSl[ep * 24 + sp];
  if (depth + h > limit) return null;
  for (let k = 0; k < 10; k++) {
    const face = P2FACE[k];
    if (face === lastFace) continue;
    if (lastFace === 3 && face === 0) continue;
    if (lastFace === 4 && face === 1) continue;
    if (lastFace === 5 && face === 2) continue;
    const r = dfs2(cpMove[cp * 10 + k], epMove[ep * 10 + k], spMove[sp * 10 + k],
      depth + 1, limit, face, path);
    if (r !== null) return [P2[k], ...r];
    if (aborted) return null;
  }
  return null;
}

// Phase-1 DFS to maxDepth; at every G1 state, tries phase 2 with the remaining
// depth of `total`. `origin` is the scrambled cube (to replay the path into a
// G1 state for phase 2). Returns the full move list or null.
function dfs1(tw, fl, sl, depth, maxDepth, lastFace, path, total, origin) {
  if (aborted) return null;
  if (++nodesUsed > nodeLimit) { aborted = true; return null; }
  if (tw === 0 && fl === 0 && sl === SLICE_SOLVED) {
    let st = origin;
    for (const m of path) st = applyMove(st, MOVE18[m]);
    const cp = permCoord(st.cp, 8);
    const ep = permCoord(st.ep.slice(0, 8), 8);
    const sp = permCoord(st.ep.slice(8, 12).map((v) => v - 8), 4);
    const r2 = dfs2(cp, ep, sp, 0, total - depth, -1, path);
    if (r2 !== null) return [...path, ...r2];
    return null; // deeper phase 1 only shrinks the phase-2 allowance
  }
  if (depth === maxDepth) return null;
  const h1 = twSl[tw * 495 + sl];
  const h2 = flSl[fl * 495 + sl];
  const h3 = twFl[tw * 2048 + fl];
  const h = h1 > h2 ? (h1 > h3 ? h1 : h3) : (h2 > h3 ? h2 : h3);
  if (depth + h > maxDepth) return null;
  for (let m = 0; m < 18; m++) {
    const face = (m / 3) | 0;
    if (face === lastFace) continue;
    if (lastFace === 3 && face === 0) continue;
    if (lastFace === 4 && face === 1) continue;
    if (lastFace === 5 && face === 2) continue;
    path.push(m);
    const r = dfs1(twistMove[tw * 18 + m], flipMove[fl * 18 + m], sliceMove[sl * 18 + m],
      depth + 1, maxDepth, face, path, total, origin);
    path.pop();
    if (r !== null) return r;
    if (aborted) return null;
  }
  return null;
}

// Phase-1 enumeration: calls onG1(path) for each G1 state reached at exactly
// depth d1, up to `cap` states or the level's node deadline.
function enum1(tw, fl, sl, depth, d1, lastFace, path, cap, onG1) {
  if (aborted || enumStopped || foundCount >= cap) return;
  if (++nodesUsed > nodeLimit) { aborted = true; return; }
  if (enumDeadline > 0 && nodesUsed > enumDeadline) { enumStopped = true; return; }
  if (depth === d1) {
    if (tw === 0 && fl === 0 && sl === SLICE_SOLVED) { foundCount++; onG1(path); }
    return;
  }
  const h1 = twSl[tw * 495 + sl];
  const h2 = flSl[fl * 495 + sl];
  const h3 = twFl[tw * 2048 + fl];
  const h = h1 > h2 ? (h1 > h3 ? h1 : h3) : (h2 > h3 ? h2 : h3);
  if (depth + h > d1) return;
  for (let m = 0; m < 18; m++) {
    const face = (m / 3) | 0;
    if (face === lastFace) continue;
    if (lastFace === 3 && face === 0) continue;
    if (lastFace === 4 && face === 1) continue;
    if (lastFace === 5 && face === 2) continue;
    path.push(m);
    enum1(twistMove[tw * 18 + m], flipMove[fl * 18 + m], sliceMove[sl * 18 + m],
      depth + 1, d1, face, path, cap, onG1);
    path.pop();
    if (aborted || enumStopped || foundCount >= cap) return;
  }
}

function g1Coords(origin, path) {
  let st = origin;
  for (const m of path) st = applyMove(st, MOVE18[m]);
  const cp = permCoord(st.cp, 8);
  const ep = permCoord(st.ep.slice(0, 8), 8);
  const sp = permCoord(st.ep.slice(8, 12).map((v) => v - 8), 4);
  return { cp, ep, sp, h2: Math.max(cpSl[cp * 24 + sp], epSl[ep * 24 + sp]) };
}

// Solve one cube in three phases sharing the cube's node pool:
//   1. quick pass: any solution of at most 22 moves (guaranteed valid answer);
//   2. enumeration: per phase-1 depth, sample G1 states and try phase 2 on the
//      lowest-heuristic ones — this finds the big jumps (a rare short phase 2);
//   3. tightening: search for any solution of at most best-1 moves, one move
//      at a time, until a round finds nothing.
const ENUM_CAP = 10000;       // phase-1 solutions sampled per depth
const ENUM_NODE_CAP = 500000; // enumeration nodes per depth
const MAX_CANDS = 80;         // phase-2 attempts per depth (lowest h2 first)
function solveCube(origin, budget) {
  const tw0 = twistCoord(origin), fl0 = flipCoord(origin), sl0 = sliceCoord(origin);
  const h1 = Math.max(twSl[tw0 * 495 + sl0], flSl[fl0 * 495 + sl0], twFl[tw0 * 2048 + fl0]);
  const poolEnd = nodesUsed + budget;
  nodeLimit = poolEnd;
  aborted = false;
  let best = dfs1(tw0, fl0, sl0, 0, 12, -1, [], 22, origin);
  if (best === null) {
    for (let total = 23; total <= 30 && best === null && !aborted; total++) {
      best = dfs1(tw0, fl0, sl0, 0, 12, -1, [], total, origin);
    }
    return best;
  }
  // Phase 2: enumeration, capped at 35% of the cube's pool.
  nodeLimit = Math.min(poolEnd, nodesUsed + Math.floor(budget * 0.35));
  aborted = false;
  for (let d1 = h1; d1 <= 12 && !aborted; d1++) {
    if (d1 >= best.length) break;
    const cands = [];
    foundCount = 0;
    enumStopped = false;
    enumDeadline = nodesUsed + ENUM_NODE_CAP;
    enum1(tw0, fl0, sl0, 0, d1, -1, [], ENUM_CAP, (path) => {
      const g = g1Coords(origin, path);
      cands.push({ path: [...path], ...g });
    });
    enumDeadline = 0;
    if (aborted) break;
    cands.sort((a, b) => a.h2 - b.h2);
    let tried = 0;
    for (const c of cands) {
      if (aborted || tried >= MAX_CANDS) break;
      if (d1 + c.h2 >= best.length) break;
      const r = dfs2(c.cp, c.ep, c.sp, 0, best.length - 1 - d1, -1, []);
      tried++;
      if (r !== null) best = [...c.path, ...r];
    }
  }
  // Phase 3: tightening with the rest of the pool.
  nodeLimit = poolEnd;
  aborted = false;
  while (!aborted) {
    const T = best.length - 1;
    const r = dfs1(tw0, fl0, sl0, 0, Math.min(12, T), -1, [], T, origin);
    if (r === null) break;
    best = r;
  }
  return best;
}

// ------------------------------------------------------------------------- main
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const TOTAL_NODE_BUDGET = 120000000;
const ids = readdirSync(I).sort();
let remaining = TOTAL_NODE_BUDGET;
for (const id of ids) {
  const cube = fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
  const share = Math.floor(remaining / (ids.length - ids.indexOf(id)));
  const before = nodesUsed;
  const sol = solveCube(cube, share);
  remaining -= (nodesUsed - before);
  if (remaining < 0) remaining = 0;
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), (sol ?? []).map((m) => MNAME[m]).join(' ') + '\n');
}
