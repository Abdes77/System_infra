STATUS: DONE

# TS6CS14a: the job KPI measures its delay on an empty queue

`measureKj1` in `tools/kpi/jobs.mjs` now waits, once every run is recorded, until no pointer of KJ1's topic is in
`jobs.due` and no job in state `created`, `retry` or `active` is in `pgboss.job`. Only then does it stop the worker and
read the effects. After 120 s it throws: the KPI exits 1 and records no reading.

## Done when

1. **The test passes.** `pnpm exec vitest run tools/kpi/test/jobs.test.ts`: exit 0, `Tests  20 passed (20)`. New, under
   "the wait between KJ1 and KJ2":
   - left-over pointers or jobs hold the next step back until both are 0;
   - an empty queue is not waited for;
   - a queue that never empties fails, and the message says what is left;
   - the real SQL on `erp_test`, rolled back: `created`, `retry`, `active` and KJ1's pointers count; `completed`,
     `failed`, `cancelled` and pointers of another topic do not.
2. **`pnpm kpi:jobs --gate` three times in a row** (the command of `tools/accept/suites.json`, with `KJ_STEP=TS6CS14a` so
   the rows of `docs/KPI_LOG.md` name this step). Exactly three runs were made, nothing beside them; exit 0, 0, 0.

Readings:

| Run | KJ1 (target 0 lost, 0 twice) | Queue empty after | KJ2 p95 (<= 3 s) | KJ2 p50 / max | KJ3 p95 (<= 5 s) | KJ3 p50 / max | Whole run |
|---|---|---|---|---|---|---|---|
| 1 | 0 lost, 0 twice, 5 kills | 3.24 s, 1463 left over | 1.35 s | 0.83 / 1.51 s | 1.44 s | 0.67 / 3.39 s | 328.0 s |
| 2 | 0 lost, 0 twice, 5 kills | 4.18 s, 1866 left over | 1.32 s | 0.81 / 1.48 s | 1.28 s | 0.85 / 2.59 s | 333.2 s |
| 3 | 0 lost, 0 twice, 5 kills | 3.60 s, 1453 left over | 1.30 s | 0.80 / 1.49 s | 1.23 s | 0.81 / 2.49 s | 334.6 s |

3. **Checks.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0, 0, 0.

After the three runs one comment line in the header of `tools/kpi/jobs.mjs` was wrapped; no code changed. Lint, check
and the test were run again after it.

## For the reviewer

- The miss of the acceptance run (3.01 s) was not reproduced here: no run of the old tool was made in this step. The
  cause and the comparison with main are the brief's. What these runs show is that 1,453 to 1,866 jobs were still queued
  at the moment the old tool went on to KJ2.
- KJ2 is easier to pass than before in one way, which is the purpose: it no longer pays for KJ1's left-overs. How it
  measures is unchanged. A worker slow to clear the left-overs now shows only as "queue empty N s later" in KJ1's detail,
  and fails only past 120 s.
- The tests cover the wait and its SQL, not its place in `measureKj1`: that needs the real run, whose log and KJ1 detail
  show it.

Rule 14: nothing generic in this step; no search made.

Decided: (also in `docs/DECISIONS.md`)
- Every job in the queue counts, whatever its name: nothing but KJ1 has queued work by then.
- When KJ1 did not record every run within its own limit, it does not wait but reports the loss as before; that KPI
  misses anyway, and waiting would throw the reading away.
- The time and the number of left-over jobs stand in KJ1's detail and in the log, so the wait hides nothing.

Deviations: none.

UI: none; a measuring tool.

Skipped: none. The full `pnpm verify` was not run: the brief leaves it to TS6CS14b.
