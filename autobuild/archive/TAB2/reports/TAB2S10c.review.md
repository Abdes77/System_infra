# TAB2S10c · review

One problem found and fixed, in the measurement. No fault found in the engine. No file under `packages/` and no frozen contract file was changed, by the step or by this review.

## Found and fixed

1. **Should fix: the measurement could crash at random and record nothing** (`tools/kpi/experiments-child.ts`, `tools/kpi/experiments.mjs`).
   - Seen: one of my first runs with a planted fault ended with an uncaught exception in the harness's line reader.
   - Cause: `tsx` makes the output of a child non-blocking, and `say` wrote each line with one unchecked `writeSync`. When the harness is slow to read, such a write takes only a part of the line or throws `EAGAIN`. Up to TAB1 the longest plan was about 17 KB. The plans of this step have up to 100 KB (median 48 KB) and four are made at once, so the buffer can fill. The half line then threw in `JSON.parse` inside the listener, which ends the harness before it records a broken reading or drops its database.
   - Certainty: I kept only the end of that first trace, and the crash did not come back in nine more runs on the old code. The cause is therefore inferred from the trace. The defect itself is reproduced: with a reader that stalls for 1.5 s and six answers of 100 KB, the old child delivered one whole line and one half line and died with `EAGAIN` (2 of 2 runs); the new one delivered all six (2 of 2).
   - Changed: `writeLine` writes until the whole line is out and waits on `EAGAIN`. `answerOf` answers null for half a line: from a killed child it counts as an end nobody heard, from any other child it fails the run the normal way (reading recorded as broken, database dropped).
   - Tests: three cases under "a line of a child" in `tools/kpi/test/experiments.test.ts`. They cover the two functions, not the harness's reaction to half a line of a living child.

## Asked by the brief

- **A third fault (a goal read twice)**, planted temporarily: the last unit of one write per process does not move on. Found, before and after the repair.
- **A fault only a kill can show.** The builder's report left this open, since both faults of the brief break as soon as two slices overlap. I planted one temporarily: totals and units in two transactions, under a lock that keeps every other slice out between them. All 13 runs that ended found it (9 before the repair, 4 after it), after 15 to 152 histories where I noted the number. The same lock without the split read 0 in 200 histories with 60 kills. So the kills do prove something.
- **Kills between two slices** do not count: a kill counts only between `CALL` and `DONE`. One limit: a kill "while it read" may hit a slice that had nothing due, which the harness cannot tell. The 100 kills inside a write, which the step added, make up for it.
- **Results nobody planted late:** late results are counted from slices of different rounds that asked for the same unit, and a reading needs 1,000 of them.
- **A comparison with the engine's own code:** no. `judgeResults` counts from the planted results with its own sums and cuts, and reads the tables itself.
- **Repairs:** the step made none, so there was none to judge.

Both temporary faults are gone; the two files are byte for byte those of before (checksums compared).

## Checked, no change needed

- Overlap count, the end of a round, second kills after a miss, refusals, the order of the second source's messages, and the arguments and their refusals.
- KTB10: its own database, deadline and signal handling next to those of this command.
- Licences and `THIRD_PARTY.md`: nothing was copied.

## Commands, on the final code

- `node tools/kpi/experiments.mjs --only KTB2 --part results --gate`: exit 0 in 509 s, value 0, seed 999020756, 300 histories with a kill inside a slice (186 while it wrote), 59,588 overlapped slices. It added a row to `docs/KPI_LOG.md` and renewed the entry in `autobuild/kpi.json`.
- `--fault two-transactions`, `--fault no-comparison`, and TAB1's `--fault overwrite` and `--fault early-ack`: each found, exit 0.
- `--only KTB10 --histories 40`: exit 0, 0 of 40 differ.
- `pnpm test tools/kpi/test/experiments.test.ts tools/kpi/test/revenue.test.ts`: 113 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. The typecheck came from its cache and does not cover `tools/`.
- No `erp_experiments_kpi` or `erp_revenue_kpi` is left, and no child process.
- Not run: the full `pnpm verify` (TAB2-common.md: the next step's run covers it), and TAB1's full KTB1 and KTB2 readings, though they use the changed `say`; their two faults above ran through it.
