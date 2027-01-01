STATUS: DONE

`kas-speed.test.ts` and `kas7-run.test.ts` now keep about one processor busy, helper threads of Node included.
Verify: open, GitHub's run (order 1031).

## 1. Processors, before and after

Measured every 0.1 s from `/proc`: vitest and everything it starts, and all PostgreSQL processes, on 4
processors. "Highest" is the highest window of 1 s. A process that lives less than 0.1 s can be missed.
One run each; the after column is the final code.

`tools/kpi/test/kas-speed.test.ts`

| phase | before: s | mean | highest | after: s | mean | highest |
|---|---|---|---|---|---|---|
| start of vitest, global setup (not ours) | 4.9 | 1.30 | 2.11 | 4.8 | 1.36 | 2.13 |
| database | 0.2 | 0.54 | 0.54 | 0.2 | 0.40 | 0.40 |
| bundle, seed, cards | 6.7 | 1.78 | 3.10 | 10.3 | 1.08 | 1.39 |
| fill (before: beside the second bundle) | 2.5 | 2.39 | 2.90 | 1.0 | 0.74 | 0.74 |
| KAS8 copies | 0.2 | 0.20 | 0.20 | 0.3 | 0.53 | 0.53 |
| KAS8 first process, 4 sends | 3.9 | 1.18 | 1.45 | 3.4 | 1.37 | 1.65 |
| KAS8 many turns, four reads | 1.2 | 0.95 | 1.03 | 1.2 | 1.01 | 1.09 |
| KAS8 plans, clean-up | 4.3 | 1.19 | 1.51 | 4.3 | 1.26 | 1.64 |
| KAS8 slowed sends | 4.2 | 0.90 | 1.41 | 4.2 | 0.95 | 1.52 |
| KAS10 two runs | 21.6 | 1.09 | 3.32 | 32.0 | 0.86 | 1.98 |
| end | 9.7 | 0.03 | 0.15 | 1.0 | 0.13 | 0.13 |

Time over 1.5 processors, without vitest's start: 11.0 s before, 3.0 s after. The longest stretch over 1.3: 4.5 s
before, 1.1 s after. What is left over one is a single Node process that starts (its compiler and memory
threads) and, for about a second, the beginning of a KAS10 run.

Two runs of KAS10 stay beside each other: once started they use 0.3 to 0.95 together. What does not sleep (each
start of a process, the play until the switch) is done in turn.

`tools/kpi/test/kas7-run.test.ts` held far more than one, so it is changed too (without vitest's start):
mean 1.57 -> 1.17, highest 3.54 -> 1.58, over 1.5 for 34 s -> 0.3 s, vitest's duration 59.4 -> 51.9 s.

`packages/server/test/assistant/injection.test.ts` and `injection-2.test.ts`, each alone: mean 1.17 and 1.07, highest
2.18 and 2.07, over 1.5 for 2.5 and 2.6 s in all. One vitest worker and its database each: not changed.

## 2. `pnpm test tools/kpi/test/kas-speed.test.ts` three times

Exit 0 three times, 7 of 7 tests, vitest's duration 54.9, 55.2 and 53.9 s (before, one run with marks in it: 56.4 s;
with the same marks after: 59.7 s).

## 3. Beside `tools/checks/test/public-api.test.ts`

All runs exit 0. Seconds of the longest test of `public-api.test.ts` (its limit is 5 s), and of the file:

| | before | after |
|---|---|---|
| 4 processors, 3 workers | 1.68, 1.84, 1.82 (file 4.0, 3.8, 3.9) | 1.29, 1.38, 1.38 (file 3.2, 3.2, 3.2) |
| 2 processors (`taskset -c 0,1`), `--maxWorkers=2` | 2.23, 2.82, 2.31 (file 4.9, 5.6, 5.2) | 1.88, 1.83, 1.88 (file 4.2, 4.1, 4.2) |

With nothing beside it the longest test takes 1.32 to 1.37 s on 4 processors. PostgreSQL was not held to the two
processors. This machine never showed the 5.15 s of GitHub: that it is gone there, only GitHub's run can prove.

Runs that are not counted: with `taskset` and no `--maxWorkers` vitest takes one worker, so the files ran one after
the other; six runs in which `kas-speed.test.ts` did not load, through a name I had just changed (put right; they
gave the time of the neighbour alone); and six whose times my script did not print.

## 4. Tests and gates

- `pnpm test tools/kpi/test`: exit 0, 61 files, 1612 tests, 145 s.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `pnpm kpi:assistant --only KAS10`: target met, 6 runs in 187 s (one tenant 29.84 s, all 4.86 s). It recorded itself in
  `autobuild/kpi.json` and `docs/KPI_LOG.md`; I put both back, the step asks for no reading.
- `pnpm kpi:assistant --only KAS7 --turns 40` ran to its end. So short it gives no reading and exits 1, by design.
  The full KAS7, and KAS6 and KAS8 through the KPI, were not run.

## What was changed

- `tools/kpi/test/one-bundle.ts` (new): esbuild in one thread (`GOMAXPROCS=1`, set only while the test bundles), and one
  bundle for the product and all its faults. A fault is asleep until the process is told its name by a file of two
  lines. Before, `kas-speed` made 2 bundles and `kas7-run` 5, and one that is refused.
- esbuild's process is ended after the bundle. The idle 9 s at the end of the file are gone with it.
- `kas-speed.test.ts`: the fill comes after the bundle; KAS10 gets `inTurn`.
- `kas7-run.test.ts`: one lane, not two; a process starts only while the others wait. The bundle that has to be refused
  is that of `store.ts` itself, not of the whole child: the same error is asked for.
- `kas10.mjs`: option `inTurn`, by default all at once as before. The order `warm` of `turns-child.ts` is now two, `sends`
  and `rest`, with the same work in the same order.
- `kas7.mjs`: options `oneByOne` (default off) and `faults`; `make` is now a named option.

No `expect`, size of a check, time limit, `ALONE_FILES` or neighbour was changed.

Deviations: the runs "as it stands" use the bundle that holds the sleeping faults, so the changed lines have a
condition in them that is false there. Before, only the shorter cache times were changed in it. In `kas7-run` the base
was the plain source.

Skipped: none.

Search (rule 14): not needed, small glue; `esbuild` is installed.
