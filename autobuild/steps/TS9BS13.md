# TS9BS13 · Measured at 2,000,000 records, and tuned

## Outcome

One command measures what the track promises on the volume data: how fast stored totals answer, how far they lag, how long building takes. Where a
target is missed, up to two rounds of tuning are tried. The list path is shown not to have become slower.

## Read

- autobuild/steps/TS9B-common.md (all of it)
- autobuild/SPEC.md "KPIs of this track"; `sed -n '/^\*\*TS9B\.\*\*/,/^\*\*TS9C\.\*\*/p' docs/design/part-32.md`
- tools/kpi/k3.mjs (stages, `logRow`, `K3_NOT_MEASURED`), tools/perf/k3-run.ts, tools/perf/model.ts, tools/kpi/lib.mjs (`record`), tools/kpi/k3-ready.mjs
- tools/kpi/feed.mjs lines 1 to 40 (clean-up in `finally` and on signals), tools/kpi/jobs-worker.ts (a worker as a child process), tools/perf/rollout-run.ts lines 270 to 300 (a feature override in `erp_perf`), `StartWorkerOptions` in packages/jobs/src/worker.ts
- tools/kpi/test/k3.test.ts (what is tested of a tool); tools/accept/suites.json; `sed -n '/^## Room in the acceptance time budget/,/^## /p' autobuild/CHAIN.md`

## Owns

- tools/kpi/totals.mjs, tools/kpi/totals-run.ts, tools/kpi/test/totals.test.ts, script `kpi:totals` in package.json
- tools/accept/suites.json (one new suite, lowered timeouts), readings: autobuild/kpi.json, docs/KPI_LOG.md, docs/acceptance/suites.json
- for tuning only: the statement and batch sizes of packages/records/src/store/rollup, constants.ts, the pauses of totals-sync.ts

## Do not change

- the K3 data set, its harness and targets, tools/accept/run.mjs and its caps, any test

## What the machine needs

4 cores, 15 GB of memory, about 59 GB free disk (22 December 2026). `pnpm kpi:k3` seeds `erp_perf` when it is missing: 2,000,000 records in one tenant and 200,000 in 1,000 others, 3 to 4 minutes, then the online split of about 4 minutes; about 10 minutes in all the first time. The
record table is 1.4 GB, held twice, with 6,000,000 index entries twice; allow 15 GB, and 3 GB for the members of three rollups. Check `df -h /` first; under 20 GB free: measure nothing, record "not measured: <n> GB free".
**Never hold one shell call longer than ten minutes:** start in the background with a log and a last line `TS9B-EXIT <code>`, poll as the common file shows. The tool keeps its stage in `.tmp/ts9b-totals.json`, so a stopped run resumes with the stages left (a stage taken over from another data set or commit is
refused). Nothing else runs meanwhile.

## The measurement: `pnpm kpi:totals [--gate]` on `erp_perf`

1. Refuse with `not measured: <reason>` when the data set is not complete, not split, or the index is not ready (`k3-ready.mjs`). Feature `totals.rollups` on for the big tenant by an override.
2. Three rollups through `insertRollup`: A `moment` by hour, no dimension; B no date, dimensions `assignee`, `status`, measured `price`; C `day`, dimension `assignee`, measured `price`. Building goes through the real job in a real worker process with the schema of the data set (`schemaOf` option).
3. **TS9B-KT4** building: seconds from the insert to `live` per rollup, target at most 1,200 s for each; rows per member recorded.
4. **TS9B-KT1** answer time through the record store with the person's compiled policy, as K3 measures: 200 calls each after 5 to warm up, p95 at most 150 ms for each of: count by month of `moment` over 12 whole months; sum of `price` by `status`; own-records sum of `price` by month of `day`. Every call must carry `computedAt`; the
   first of each shape is compared with the live answer and must be equal, else no reading.
5. **TS9B-KT3** lag: the worker runs with its schedule; 300 saves at 5 a second change only the title of records of the big tenant; for each the time from its commit to the first answer whose `computedAt` is at or after it. p95 at most 30 s.
6. Always, also on a stop: the worker ends, override and rollups with members and rows are removed (as the migrator, then `vacuum`), so K3 measures the same data as before.

`TS9B_STEP` gives the step for the rows `| <date> | <step> | TS9B-KT1 | ...`. `--gate` exits 1 on a miss. **Partly measured:** each KPI is written on its own; one that could not be measured to its full size is `value: null`, `pass: false`, `detail: "not measured: <reason and how far it got>"`, never a number from a smaller data set.

**Tuning**, only on a miss: find the largest loss first (EXPLAIN ANALYZE, the audit times), change, measure again, at most two rounds, a log row for each. A target still missed is reported as missed; the step is then done all the same.

Then `K3_STEP=TS9BS13 pnpm kpi:k3 --gate` with the key off.

## Suites

`test:rollups` joins `tools/accept/suites.json` (timeout at least 1.5 times its measured time). The core and extras sums stand at 12,155 of 12,600 s and 16,200 of 16,200 s: make room as CHAIN.md says, by measuring `kpi:fleet` (130 s allowed, 18.5 s on record) and `kpi:rollout` (180 s allowed, 36.6 s) anew and
lowering their limits to at least 1.5 times the fresh time. `kpi:totals` is no suite: like `kpi:feed` it does not fit, it is run directly. One DECISIONS line with the measured times.

## Done when

- `pnpm kpi:totals --gate` ran to its end (exit 0, or the misses are recorded after the rounds), and `node autobuild/steps/ts9b-checks.mjs readings TS9BS13 TS9B-KT1 TS9B-KT3 TS9B-KT4 K3` passes
- `pnpm test tools/kpi/test tools/accept` passes; the new tests cover the p95, the gate, "not measured", a resumed run and the clean-up on a signal
- `pnpm accept:run --only test:rollups,kpi:fleet,kpi:rollout --strict` exits 0
- after the run `erp_perf` holds no rollup and `node tools/kpi/k3-ready.mjs` exits 0
- after tuning only: `cases s02` to `cases s07` of ts9b-checks.mjs pass
- the report has `Verify: exit 0` and the lines `TS9B-KT1:`, `TS9B-KT3:`, `TS9B-KT4:`, `K3:`, `Room:`, `Disk:`, `Reused:`, `Deviations:`

## Out of scope

- The hosted database (docs/HUMAN_TODO.md, TS9BS16). A two-key shape (TS9C).
