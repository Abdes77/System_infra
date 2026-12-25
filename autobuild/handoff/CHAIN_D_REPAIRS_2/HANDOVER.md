# Chain D repairs 2

Branch `claude/chain-d-repairs-2`, from main fccd63fb. Reports to the chain session session_01Mqro95Ett8VU4D2ZEMwCTN. No pull request from here. The task: `packages/intake/test/plan-size.test.ts`, "50 tables of 500 columns with names of 10,000 signs are cut in under 2 s", red by chance on GitHub (2,243 ms of 2,000). The limit and the input are unchanged.

## Cause and change

- Of about 650 ms here, about 520 went into normalizing headers (`normalizeName`, nearly all of it trimming 10,000 signs): twice per column, again in every table, 50,000 times for 500 different headers. About 85 ms went into writing each header as JSON again to count its bytes.
- `packages/intake/src/headers.ts`: `readName` reads a header once in a call of `proposePlan`; `Known` (was `TargetIndexes`) holds what the call has read. Limits: headers of at most 10,000 signs, 5,000,000 signs of normalized text in all; beyond them a header is read as before. A header over 200 signs when normalized gets no words and letters, which nothing used.
- `packages/intake/src/propose.ts`: `measure` counts the bytes of a name once.
- The test: CPU time, best of three rounds, every round printed and every round's plan checked. `process.cpuUsage` exists in the `browser` project (happy-dom runs in Node). `docs/DECISIONS.md`, "Chain D repairs 2".

## Figures (this container: 4 CPUs, node 22.24; the test file alone, five runs)

| | old code | new code |
|---|---|---|
| CPU, best of three | 627, 654, 673, 681, 664 ms | 79, 81, 82, 83, 86 ms |
| wall time of the first round | 639 to 688 ms | 87 to 105 ms |
| the same input, names still 10,000 signs when normalized (one round) | 16.3 s | 0.2 s |
| 12 tables, every such name different | 4.0 s | 3.1 s |

## Found on the way

- A first version kept headers of any length: two cases of `edge.test.ts` (500 headers of 100,000 signs) went from 0.4 and 0.2 s to 2.9 and 3.6 s, still green. Found by comparing times, repaired by the limit of 10,000 signs; both are back at 0.4 and 0.2 s.

## Proof

- Old code against new, on the pushed code: 0 differences in 22,000 generated files (long, equal, padded, damaged and hostile headers; references, currencies, new fields; about 2,250 plans over 480,000 bytes) and in every call the tests of `packages/intake` make (about 14,600). For the tests only the import check was red, because it saw the comparing wrapper.
- Planted: the old code back shows 627 to 681 ms in the test's own figure (green, as the limit is 2,000); a name's bytes not counted: 8 tests red; the first field cut instead of the last: 4 red; headers kept by length instead of text: red.
- Independent review (a fresh agent, own worktree, on 47b8eac9): accept with findings, no input found where old and new differ (10,140 plans of its own generator and about 8,900 other calls). It planted three faults: a missing check for placeholder names, 7 tests red; a name's bytes counted without JSON's escapes and headers kept by their first 200 signs, both green everywhere. Each of those two has a case in `plan-size.test.ts` now and is red when planted again; both cases are green on the old source. The review did not see these two cases.
- After the merge of main f4948a84c (3e19dded; one conflict, the end of `docs/DECISIONS.md`, both texts kept): typecheck, lint and `pnpm check` exit 0; all tests of `packages/intake` and `packages/server/test/intake` green (103 files, 5,495 tests). After the two new cases: typecheck of the package, lint, `pnpm check` and all of `packages/intake` again (3,478 tests).
- Not run: the full `pnpm verify`. The chain session took it out at 03:14 UTC for lack of time; GitHub's jobs on the pull request are that run.

## Owed

- Files with thousands of different headers of 10,000 letters each stay slow (about 0.5 ms per column): each must be read at least once, and beyond the 5,000,000 signs twice. As before this repair; no test or KPI names it.

- A file whose headers are all different and short is slower and larger than before: 200 tables of 500 columns, about 0.2 s and 80 MB more. Accepted (`docs/DECISIONS.md`).

Deploy: nothing.
