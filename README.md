# Rubik's Cube Solver

[![make.fun · rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/Tokocrypto96/rubiks-cube-solver/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/Tokocrypto96/rubiks-cube-solver/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)

A Rubik's Cube solver built for the [make.fun bounty](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129): given 10 scrambled 3×3×3 cubes, it writes a short solving move string for each one.

## How it works

Herbert Kociemba's two-phase algorithm, implemented from scratch in `main.ts`
(Node 22, stdlib only, no dependencies):

- **Phase 1** reaches the subgroup G1 (oriented corners and edges, UD-slice
  edges in the slice) using twist / flip / slice coordinates with combined
  pruning tables (twist×slice, flip×slice, twist×flip), all generated at
  startup by BFS.
- **Phase 2** solves inside G1 using corner / edge permutation coordinates
  with their own pruning tables.
- **Search**: a quick pass first finds any solution of at most 22 moves; then
  phase-1 enumeration samples G1 states per depth and tries phase 2 on the
  lowest-heuristic ones (this finds the big jumps); then the total is
  tightened one move at a time. The search is bounded by a deterministic
  **node budget only** — no wall clock, no randomness — so two runs produce
  byte-identical output.

## Run it

```sh
node main.ts
# reads /input/<id>/cube.txt, writes /output/<id>/solution.txt
```

For local testing on the kit's practice set:

```sh
MAKEFUN_INPUT_DIR=path/to/practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Practice score (local, kit's own scorer)

10/10 solved, mean 662.2 points per cube — **score 662,198** in ~14 s.
House baseline (make.fun's two-phase 1.0.0) scores 564,967 on the same set.

| cube | par | moves | points |
| ---- | --- | ----- | ------ |
| i001 | 14 | 16 | 812.5 |
| i002 | 15 | 20 | 650.0 |
| i003 | 14 | 20 | 592.0 |
| i004 | 14 | 21 | 555.6 |
| i005 | 16 | 19 | 767.3 |
| i006 | 14 | 20 | 592.0 |
| i007 | 14 | 20 | 592.0 |
| i008 | 15 | 19 | 698.6 |
| i009 | 16 | 20 | 712.0 |
| i010 | 15 | 20 | 650.0 |

## License

MIT — see [LICENSE](LICENSE).
