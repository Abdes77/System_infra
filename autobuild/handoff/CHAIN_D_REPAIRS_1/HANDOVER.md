# Chain D repairs 1

Branch `claude/chain-d-repairs-1`, from main 1a4435b2. Reports to the chain session session_01Mqro95Ett8VU4D2ZEMwCTN. No pull request from here. The task: three tests of `packages/server/test/intake`, repaired by cause; no limit raised, no assertion loosened.

## Causes and changes

- a) `ai-map-limits.test.ts`, 12 columns of 100,000 amounts (limit 2 s of wall time): `packages/server/src/intake/ai-map-answer.ts`, `provenSigns` and the new `signedCells`: one index per column instead of two, pairs only for the cells that are read.
- b) `decide/speed.test.ts` (Q40.614, limit 2 s of CPU time, best of three): `decide/fields.ts` writes each value once and only where needed; `decide/candidates.ts` does not look a record up twice for one row.
- c) `ai-map.test.ts` "settles: the turn has less time by the reserve": the clock was already still; its start had a fraction, and rounding lost a millisecond (12.6 % of random starts). It stands on 1000 now.

## Figures (this container: 4 CPUs, Xeon 2.30 GHz, node 22.24; 3e8-step loop 303 to 313 ms; load below 2)

| | old | new |
|---|---|---|
| a, quiet | 1,055, 1,163 ms | 435, 574, 581 ms |
| a, one CPU (`taskset -c 0`) | not measured | 497, 517, 714, 876 ms |
| a, half a CPU (the same beside a busy loop on CPU 0) | 3,012, 3,340 ms | 949, 962, 1,001, 1,048, 1,121, 1,293, 1,331, 1,611, 2,064 ms |
| b, quiet | 930 to 1,071 ms (5 runs), 961 ms | 685, 702, 703 ms |
| b, one CPU | not measured | 690, 752 ms |
| b, half a CPU | 982, 1,075 ms | 717, 734, 763, 828, 884, 1,071 ms |

The figures of a above are wall time inside the test's own clock. By the chain session's ruling a is measured in CPU time now, best of three, as b is:

| CPU time, best of three | quiet | one CPU, 10 runs | half a CPU, 10 runs | old code back |
|---|---|---|---|---|
| a | 337 to 533 ms (5 runs) | 316 to 541 ms | 371 to 590 ms | 831 to 846 ms (3 runs) |
| b | 685 to 746 ms (3 runs) | 680 to 1,010 ms | 766 to 981 ms | 930 to 1,071 ms (5 runs) |

## Done

- Causes, code, old against new on generated data, decisions.
- First independent review: accepted, no difference in results; the test gaps it named are closed, but for two that are left: `<` for `<=` at exactly 10,000 cells in `provenSigns`, and `NaN`, which no stored value is.
- Test a in CPU time. The reviewer's second look: accepted, the change of the test signed, the 14 faults that nothing caught are red now.

- Test database pruned (316 tenants before, 40 after) and vacuumed; then at 9fed47c2 the full `pnpm verify`: exit 0 in 2,483 s, 2,263 files and 91,246 tests passed, 34 files and 63 tests skipped (a 516 ms, b 811 ms of CPU in it); `pnpm kpi:k1 --gate`: exit 0 in 285 s, 0 leaks in 3,614 cases. After that commit only this file changed.

- After "ready" (pull request 210): the signs at exactly 10,000 cells have a test, `decide/pure.test.ts` no longer allows `sameValue`; a third look by the reviewer accepted both.
- Main 60cd040ec merged (d6942f504; one conflict, `docs/DECISIONS.md`, main's text whole). On the merged tree: typecheck, lint, `pnpm check`, `frozen.mjs --reviewed` and `e2e-gate.mjs --reviewed` exit 0; `packages/server/test/intake` 45 files, 2,019 tests green (a 302 ms, b 697 ms of CPU); the reviewer's two comparisons and our own of old and new code: no difference. No full `pnpm verify` on the merged tree here: GitHub's `verify` job is that run.

## Next

The chain session watches GitHub's jobs, runs K1 on the head and merges. `frozen.mjs --reviewed` needs the whole history: in a shallow clone run `git fetch --unshallow origin main` first.
