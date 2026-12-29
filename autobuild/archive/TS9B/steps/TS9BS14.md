# TS9BS14 · The measuring tool, and room for the new suite

## Outcome

`pnpm kpi:totals` measures what the track promises on the volume data, writes every reading itself, survives a stop, and never passes an old or partial number off as a reading.
The exactness suite has its place in the acceptance list. This step builds and tests the tool with small data; TS9BS15 takes the readings.

## Read

- autobuild/steps/TS9B-common.md (all of it); autobuild/SPEC.md "KPIs of this track"
- tools/kpi/k3.mjs (`logRow`, how a refusal is recorded), tools/perf/k3-run.ts, tools/perf/model.ts, tools/kpi/lib.mjs (`record`), tools/kpi/k3-ready.mjs
- tools/kpi/feed.mjs lines 1 to 40, tools/kpi/jobs-worker.ts (a worker as a child process), tools/perf/rollout-run.ts lines 270 to 300 (a feature override in `erp_perf`), `StartWorkerOptions` in packages/jobs/src/worker.ts
- packages/server/src/jobs/totals-sync.ts, totals-check.ts, packages/records/test/rollup/oracle.slow.test.ts (its line `TS9B-KT2:`)
- tools/kpi/test/k3.test.ts; tools/accept/suites.json, `atGate` and `isBuilt` in tools/accept/run.mjs; `sed -n '/^## Room in the acceptance time budget/,/^## /p' autobuild/CHAIN.md`

## Owns

- tools/kpi/totals.mjs, tools/kpi/totals-run.ts, tools/kpi/test/totals.test.ts, script `kpi:totals` in package.json
- tools/accept/suites.json (one new suite, lowered limits), docs/acceptance/suites.json (by accept:run)

## Do not change

- the K3 data set, k3.mjs, its harness and targets; tools/accept/run.mjs and its totals; any test; product code

## The command (database `erp_perf`; each part can run alone; `--gate` exits 1 on a miss)

- **Start.** Before it measures a KPI the tool sets that entry of `autobuild/kpi.json` to `value: null`, `pass: false`, `detail: "not measured: started <step> <time>"`, so a crash can never leave an older number. It refuses (`not measured: <reason>`) when the data set is missing, not complete, not split, or `k3-ready.mjs` is not 0. With `erp_perf` missing and under 20 GB free it records TS9B-KT1, KT3, KT4 **and K3** as not measured (`recordNotMeasured` of tools/kpi/k3.mjs), each with its row, so that nobody types a reading.
- **Records.** Every entry's `detail` begins `<TS9B_STEP> <ISO time>: ` and names the sample (`200 calls`, `300 saves`, `2,000,000 records`, `<n> comparisons`); every KPI gets a row `| <date> | <TS9B_STEP> | <id> | <reading> | <verdict> |`. A KPI not measured to its full size is `null` with how far it got, never a number from less data.
- **Rollups**, through `insertRollup`: A `moment` by hour, no dimension; B no date, dimensions `assignee`, `status`, measured `price`; C `day`, dimension `assignee`, measured `price`; for `--check` also D, no date and no dimension, measured `price` (one key with every record).
- **The worker** is a child process that defines only `totals.sync` and `totals.check` with the schema of the data set (`schemaOf`) and runs `startWorker` with `tenantIds: [bigTenantId]` **and** `scheduleNames: ['totals.sync']`. Without the first, each schedule queues for 1,001 tenants and `bulk` has two places; with the first alone, no schedule runs at all.
- `--build` **TS9B-KT4**: A, B and C one after the other, each inserted when the one before is `live`; seconds from the insert to `live`, target at most 1,200 s for each; rows per member, median time of a batch and the share of the time the job worked. `--together` also times all three at once, recorded without a target.
- `--answers` **TS9B-KT1**: through the record store with a person's compiled policy, as K3 measures: 200 calls after 5 to warm up, p95 at most 150 ms for each of: count by month of `moment` over 12 whole months; sum of `price` by `status`; own-records sum of `price` by month of `day`. Every call must carry `computedAt`; one answer per shape equals the live one, else no reading.
- `--lag` **TS9B-KT3**: three parts, the reading is the worst p95, target 30 s. (1) 300 saves, one a second. (2) 100 saves, one a second, while rollup A is built anew. (3) a burst of 10,000 saves as fast as the store takes them, then 100, one a second. Saves change only the title. For each: from its commit to the first answer with `computedAt` at or after it, polled once a second.
- `--check`: one full daily comparison of A to D: total time, longest slice; recorded in the log, no target of its own, but a slice over 4 s is a finding.
- `--exactness` **TS9B-KT2**: runs the slow oracle, reads its line, wants at least 5,000 comparisons answered from stored totals and 0 differences, and writes the reading. It needs no `erp_perf`. Nobody writes a KPI by hand.
- **A stop** (signal, crash, lost shell) ends the worker and **keeps** the rollups and the stage file `.tmp/ts9b-totals.json`; the next call goes on with the parts left. The stages carry the data set's marker and a hash of the code that was measured (`packages/records/src/store/rollup`, `store/totals.ts`, `store/totals-sql.ts`, `rollup/constants.ts`, `totals-sync.ts`, the tool itself); with
  another hash or marker they are thrown away and measured again: builders do not commit, so the commit says nothing.
- `--clean`, also run when a complete run ends: removes the override, all rollups with members and rows as the migrator, then `vacuum`.

## Room for `test:rollups`

It joins the core list with `"step": "TS9BS07"` (the step that built the script; a suite whose step is not done is "not built") and a limit of at least 1.5 times its measured time. The sums stand at 12,155 of 12,600 s (core) and 16,200 of 16,200 s (with extras): every second has to come from other suites, never from a raised total. Run and lower, as many as needed, each to at least 1.5 times its fresh time, `minPassed` untouched:
`S093:check` to `S098:check` and `S099:check` (200 s each, about 70 to 75 on record; the same command, but each its own fresh run), then `kpi:billing` (420, 199), `kpi:jobs` (600, 304), `rehearse:split` (600, 278). Not `S097:kpi:k1`, `S099:kpi:k1`, `kpi:k1:selftest` or any kpi:k1, k2, legacy or selftest: their records are old and they have grown.
`kpi:totals` is no suite, like `kpi:feed`. One DECISIONS line with the measured times.

## Tests: `tools/kpi/test/totals.test.ts`

p95; the gate; an entry reset before measuring; "not measured" with its reason; little disk space (four entries, four rows); a stage kept after a stop, thrown away for another hash; `--clean`; the parsing of the oracle's line (too few comparisons, one difference, no line); the options given to the worker; a small run against the test database.

## Done when

- `pnpm test tools/kpi/test tools/accept` passes
- `TS9B_STEP=TS9BS14 pnpm kpi:totals --exactness --gate` exits 0 and `node autobuild/steps/ts9b-checks.mjs readings TS9BS14 TS9B-KT2` passes
- `pnpm accept:run --only test:rollups,<the lowered suites> --strict` exits 0 and `node autobuild/steps/ts9b-checks.mjs room` passes
- the report has `Verify: exit 0`, `Room:`, `Reused:`, `Deviations:`

## Out of scope

- Readings on the volume data and tuning (TS9BS15). A two-key shape (TS9C).
