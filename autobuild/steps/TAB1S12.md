# TAB1S12 · KTB 3 and KTB 4: the app does not feel the engine, and asking stays fast

## Outcome

`tools/kpi/experiments.mjs` also measures that the app's normal pages cost the same with 200 open tests as with none (KTB 3), and that asking for a version takes at most 10 ms at p95 with 5,000 tenants, 10,000 tenant tests, 200 platform tests and 10 million units (KTB 4, part `ask`). Both numbers are real or honestly missing: what was not measured at full size is reported as not measured, never as a reading.

## Read

- autobuild/steps/TAB1-common.md
- tools/kpi/experiments.mjs, tools/kpi/experiments-child.ts and their test (made by TAB1S10)
- tools/kpi/feed-db-count.ts, feed-hooks.mjs and feed-loader.mjs (how statements are counted from outside); tools/perf/k3-run.ts lines 1 to 130 (warm-up, runs, percentiles, refusals)
- packages/server/test/procedures/support.ts lines 1 to 130 (`crmWorkspace`); tools/kpi/limits-child.ts where it calls `records.list`; tools/perf/fleet-seed.ts lines 180 to 330 (tenants by `insert … select … generate_series`)
- packages/db/migrations/platform/{4300,4303}_*.sql, tenant/4301_*.sql; packages/server/src/experiments/{units,open}.ts; tools/checks/experiments-imports.mjs

## Owns

- tools/kpi/experiments.mjs, tools/kpi/experiments-child.ts, tools/kpi/test/experiments.test.ts; docs/acceptance/experiments.json (new, written by the command); rows in docs/KPI_LOG.md, autobuild/kpi.json by the command (step `TAB1S12`, set through `KTB_STEP`)
- an index the measurement proves necessary: a new migration in 4304 to 4309, only on a table of this track, with its reason and both readings in the report

## Interfaces

- **The record.** Beside `record` and `logRow` the command writes `docs/acceptance/experiments.json`, one object per KPI, which the gate reads: `{ step, at (ISO, the end of the run), value (null when not measured), target, pass, reason?, size, counts }`. KTB3: `size { deals, platformTests, tenantTests, blocks }`, `counts { listCallsNone, listCallsOpen, homeCallsNone, homeCallsOpen, statementsNone, statementsOpen, plantedImportFound, importsOutside }`, `value` the larger of the two ratios. KTB4: `size { tenants, tenantTests, platformTests, units }`, `counts { cachedCalls, freshCalls, tenantCalls, tenantP95Ms }`, `value` in ms. The sizes are **counted in the database after the seed**, the calls are those that were timed.
- **A miss is written as a miss.** Meeting the target is not a condition of this step, an honest and complete reading is. `--gate` still exits 1 on a miss; run both commands with it and write their exit codes into the report. Never repeat a run until it passes: if you run one again, the report names every reading and why.
- The harness opens the gates as TAB1S10 does (`NODE_ENV=test`, `useStandInKinds()`), or inserts its open tests by SQL. Its own deadline: 1,500 s for KTB3, 5,000 s for KTB4, after which it stops, drops the database and records `null` with the reason.
- **KTB 3**, target "p95 at most 1.05 times; 0 statements added; a planted import is found": one CRM workspace of the measurement's own database (`crmWorkspace`, at least 5,000 deals), the real app in one process. Two loads: `records.list` (50 deals, filtered and sorted) and the home page, which is the calls a signed-in client makes for it: `me.get`, `config.resolved`, `branding.get` and the lists and totals of the CRM template's home page.
  State A has no test, state B has 200 open platform tests, 20 open tests in this tenant and the feature `experiments.core` on. The states alternate in blocks (A B B A …) after a warm-up, at least 10 blocks and 1,000 timed calls per state and load, so that a slow minute hits both; the ratio is p95 of B over p95 of A. The statements per call are counted in both states and must be equal. The third part runs `experiments-imports` on the repository (0 files) and on a copy with a planted import (found).
- **KTB 4 `--part ask`**, target "p95 at most 10 ms": own database `erp_experiments_kpi` with 5,000 rows in `platform.tenants`, 10,000 tests in `tenant.experiments` with their index rows, 200 open platform tests on different subjects, and 10,000,000 rows in `platform.experiment_units` (50,000 a test). Timed: 5,000 calls of `drawUnit` through the client role (openTests from its cache; half new units, half known ones, 200 with a visitor to take over), 8 at a time; 5,000 more with `fresh`; and `openTenantTests` with `drawArm` for 1,000 different tenants. The reading is the largest p95 of the first two; the tenants' figure and the plan of the primary key are in the note. `--part tick` belongs to track TAB2: naming it says so and exits 1.
- **The seed stays inside this machine.** Measured on 23 December 2026: 59 GB of disk free, 15 GB of memory, 4 processors. A unit's row with its indexes is about 270 bytes, so 10 million are about 3 GB and the write-ahead log a few GB more. Seed with `insert … select … from generate_series` as the owner, in slices of 500,000 rows and one transaction each, `synchronous_commit` off, with ids made by the database's `gen_random_uuid()` (a seed, not product code); then `analyze`. It takes minutes, so print the progress.
  Before the seed the command reads the free disk of the data directory (`statfs` on `show data_directory`): under 15 GB free it seeds nothing, prints `KTB4 not measured: <free> GB free, 15 GB needed`, records `value: null, pass: false` with that text and exits 1. After the seed it counts tenants, tests and units and refuses to time a smaller set.
  If the full size does not fit or does not finish within 60 minutes, `--units <n>` measures a smaller one; its figure is printed and written in the report as `Not measured at full size:` with the size and the figure, and **never** recorded as the reading of KTB 4.
- The database is dropped in `finally` and on SIGINT and SIGTERM. The other databases are not touched.

A target that is missed: look for the cause first (`explain (analyze, buffers)`; a cache that is not used; the pool), repair it where this step owns the file, else report it. The number that was measured is the number that is written.

## Done when

- `KTB_STEP=TAB1S12 node tools/kpi/experiments.mjs --only KTB3 --gate` and `KTB_STEP=TAB1S12 node tools/kpi/experiments.mjs --only KTB4 --part ask --gate` ran to their end on the final code (in the background; the gate does not run them again, it reads the record)
- `node autobuild/steps/tab1-checks.mjs reading TAB1S12 KTB3` and `… KTB4` pass: the record is complete, newer than the last change of code, equal to autobuild/kpi.json, and the report has the lines `KTB3: <value> …, target met` (or `target missed`; or `KTB3: not measured, <reason>`), `KTB4: …` in the same form, and `Exit codes: KTB3 <n>, KTB4 <n>`
- `pnpm test tools/kpi/test/experiments.test.ts` passes: readings at and over each target, unequal statement counts, a set that is too small, too little disk, the deadline, `--units` recording nothing, the record file
- `df -h /` before and after differs by less than 1 GB; `psql` lists no `erp_experiments_kpi`
- the three phases and one full `pnpm verify` exit 0; the report has `Verify: exit 0 in <n> s`, `KTB3:`, `KTB4:`, `Seed:` (rows, size on disk, seconds), `Disk:`, `Rule 14:`, `Settled details:`, `For later steps:` (how TAB2 adds `--part tick` on the same seed)

## For the reviewer

The gate only reads what this harness wrote, so the harness is what you review. Do the states A and B really differ (count the open tests a request could see)? Do the timed calls go through the client role and the real functions, and are all calls in the percentiles? Are the sizes counted after the seed? Is a miss, or a second run, told plainly? What does a new index cost on each insert? If you change the harness or product code, run the measurement it concerns again (`KTB_STEP=TAB1S12`), and put the new numbers in **the builder's report lines** too: the gate compares them.

## Out of scope

- The ticks' times (TAB2), the acceptance list (KTB 3 and KTB 4 are too long for it; one line in docs/DECISIONS.md), any change that makes a page ask the engine.

## Agreed with track TAB3 (it builds on this code)

- `authDb` and `platformApi` share one small pool per process (4 connections, no time limit). Code inside an open transaction that asks for a second connection of that pool can hang for ever when four callers do it at once, and PostgreSQL sees no deadlock. The harness and the timed calls must not do that.
- Never replace `experiments_open` in a migration 4306 to 4309 (TAB3's 4323 replaces it). An index is allowed.
