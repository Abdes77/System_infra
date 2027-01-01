# TAS1R1: independent review of b91ba28d48

One problem found and repaired. Changed: `tools/kpi/assistant/kas7.mjs`, `tools/kpi/test/kas7-run.test.ts`. No frozen
contract file is touched by the step or by this review.

## Found and repaired

1. **Medium: a proof was lost in `kas7-run.test.ts`.** The run "as it stands" played two lanes, now one, while the KPI
   plays four. That lanes share one plan, that each has a copy of its own and that all of them are judged was proven by
   nothing any more. Proof: with `play` judging only its first lane, the committed test stayed green (6 of 6). The report
   and the line in `docs/DECISIONS.md` say that no size of a check was changed; this one was.
   Repair: the run has two lanes again. With `oneByOne` the lanes take turns (one works or starts a process at a time),
   so it still keeps one processor busy. The same break of `play` now fails the test. Without `oneByOne` nothing changes.
   Cost: `kas7-run` alone 60.7 and 69.2 s in two runs, for 56.7 s before the repair and 59.4 s (report) before the step.
   Processors after vitest's start: mean 1.16, highest second 1.48, never over 1.5.

## Checked, no change

- **The one bundle.** Each fault, asleep, gives the original condition or statement; awake, the text the old test had.
  With a switch that does nothing, all six tests of a fault fail (2 in `kas-speed`, 4 in `kas7-run`). With the faults always
  on, both files fail in their runs "as it stands". So neither a dead switch nor a fault that is on by mistake passes.
  Each fault is on in the run where the old test had it. The four parts of `NOT_STOPPED` are judged together, as before.
- **A fault that is not in the source** is still refused, by the same line of `bundleChild`; `store.ts` as the entry
  reaches it. All faults of both tests go through that check.
- **`pnpm kpi:assistant`.** `inTurn` calls its work at once by default, so all processes start together as before; `sends`
  then `rest` is the old `warm`, with one more line each way between them. The key is taken by the same condition. The
  second process of a lane still starts in the constructor. Counts of lanes, turns, deals, cards and limits are the same.
  `--only KAS7 --turns 40` ran to its end after the repair (no reading, by design). KAS10 was not run again: read only.
- **Waits and leftovers.** With a child that dies at `use`, `sends`, `rest` and `play` (KAS10, two runs in turn) and at `use`,
  `later` and `send` (KAS7, two lanes, with and without `oneByOne`): every run ended with the child's error, no process
  left; for KAS7 also no database of a lane left. KAS10's databases are dropped by `afterAll`, as before.
- **Limits and expectations.** No `expect`, time limit, size or neighbour is loosened, apart from the lanes above.
- **The numbers.** Measured again with a script of my own: `kas-speed` mean 0.93, highest second 1.86, over 1.5 for 1.3 s
  in all; `kas7-run` as committed 1.17, 1.51 and 0.1 s. That agrees with the report. The measurements beside
  `public-api.test.ts` were not repeated. That GitHub's 5.15 s are gone is not proven here; the report says so itself.

## Left as it is

The way the KPI starts its processes (all at once, a new one while the other goes on) is now run by no test, only by the
KPI itself. A test of it would hold two processors, which this step is to end.

## Run at the end

`pnpm test tools/kpi/test/kas-speed.test.ts tools/kpi/test/kas7-run.test.ts`: 13 of 13, 65.5 s. `node tools/verify.mjs --only
typecheck`, `--only lint`, `--only check`: exit 0 each. No full `pnpm verify`, as ordered.

Verdict: sound
