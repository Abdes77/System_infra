# TVSPS03 · Vitest work and shared test setup: workers, project split or shards inside verify, global setup and scratch databases

## Outcome

The test phase is most of `pnpm verify`. This step makes the same tests, every one of them,
finish sooner on 4 CPUs by changing how the work is laid out and what is set up once instead of
many times (QVSP.2 of `autobuild/SPEC.md`). Read TVSPS01's report (`Phase test…` lines, the
vitest summary split, the CPU and database load, `Causes:`) and TVSPS02's first; repair only what
the numbers show, slowest first, measuring after each change.

**What is known at planning (15 December 2026, this machine: 4 CPUs, 15 GB):**
- `pnpm exec vitest run` alone took 1,082 s (900 files, 32,360 tests, 30 skipped). One
  `vitest.config.ts`, two projects: `node` (packages db, jobs, records, permissions, config,
  api-contract*, server*, egress and `tools/`; global setup `tools/db/global-setup.mjs`; every
  file shares the database `erp_test`) and `browser` (happy-dom; every other package and the
  apps). The browser project was done after 97 s; the node project took the whole 1,082 s.
- Vitest 5.1.2 runs `availableParallelism() - 1` = 3 workers, isolated forks. The files' own
  times (`endTime - startTime` in the JSON report) add up to 2,024 s (node 1,895 s), so on
  average only 2.0 of the 3 workers were inside a test file; the rest went to per-file module
  import, worker start and environment, and to a tail (about the last 150 s ran 1 file at a
  time). The load average was about 4 throughout: CPU, not idle waiting, is the limit. Unloaded,
  three server files report "tests 86 %, import 9 %, transform 5 %".
- The global setup runs before any test: `ensure.mjs`, `pnpm db:migrate --target test`, the
  record-layout default, pruning of job pointers and scratch queues, closing test tenants older
  than 5 minutes, and deleting closed test tenants for up to 55 s (`SETUP_DELETE`, about 33 ms a
  tenant; one run leaves about 1,100), on the critical path of every run on a machine that runs
  verify often.
- At least eight node test files create and fully migrate a scratch database of their own
  (`packages/server-admin/test/staff-roles/scratch.ts`, `packages/server-admin/test/restore/scratch.ts`,
  `packages/db/test/tenant/for-each-tenant.test.ts`, `packages/db/test/storage-default.test.ts`
  (partial migrations), `tools/perf/test/resplit.test.ts`, `tools/rehearse/test/hosted-restore.test.ts`,
  `tools/backup/test/support.ts`, `tools/kpi/test/k3-ready.test.ts`); a full migration of an
  empty database took 1.9 s alone, `create database … template …` 0.17 s.

**Levers, each kept only if your measurement shows a gain**, largest expected first (give before
and after seconds for each in the report, `Lever <name>: <before> s -> <after> s, kept|dropped`):

1. **Per-file overhead.** About a third of the worker time is spent outside test files. Measure
   what it is (vitest's summary split, `--reporter=verbose` timings, a file with one trivial test
   in each project, removed before you report) and cut it: `pool: 'threads'` instead of forks where the files allow it;
   module or transform caching vitest offers; `isolate: false` for a set of files that do not
   need a fresh module context. For any change to isolation or pool: files that mock modules
   (`vi.mock`, `vi.doMock`), stub environment or globals (`vi.stubEnv`, `vi.stubGlobal`,
   assignments to `process.env`), change the working directory or keep module-level state they
   rely on stay isolated (a project of their own with the same environment and setup); the
   non-isolated set must pass three whole runs with `--sequence.shuffle` and three different
   `--sequence.seed` values, and the counts must hold. Say per project what you kept.
2. **Workers and order.** Try 4 workers (or a per-project count, the test phase then running
   `--project` processes side by side, each with its own JSON report in `.tmp/verify/`), and
   slow files first so the tail is short (vitest's sequencer uses the durations of earlier runs;
   check what it does on a fresh machine). Watch the TVSPS04 tests and the slowest files for new
   timeouts. If the test phase becomes several processes, their labels start with `pnpm test`
   and `tools/checks/verify-selftest.mjs` must still find `verify: FAILED at "pnpm test"` when a
   test fails (change its expectation only if the label changes, never its planted cases).
3. **The global setup off the critical path.** Same work, but the deletion of stale closed
   tenants (only tenants closed more than 60 minutes and created more than 2 hours ago, which no
   running test uses) need not delay the first test: for example a detached child with the same
   guard (`assertLocalTestDatabases`) and limits that runs beside the tests, or a faster delete
   (several tenants per transaction, still one `purge_tenant` per tenant). When verify starts
   several vitest processes, the setup's database work runs once, never twice at the same time
   on one database. `tools/db/global-setup.test.ts` keeps passing; `staleTenantsClosed` and
   `staleTenantsDeleted` keep their meaning.
4. **Scratch databases from a template.** One migrated template database per run, named by a
   hash of the migration files, built by the global setup or the first helper that needs it; the
   helpers that need a fully migrated scratch database use `create database … template …`; those
   that need a partial migration (`storage-default.test.ts`) keep migrating. Old templates are
   dropped like old scratch databases (local, test-only, names starting `erp_t`).
5. **One database per worker** only if TVSPS01 or your own measurement shows lock waits or
   shared-table contention as a main cost (`pg_stat_activity` wait events during the run). Then
   each worker gets its own copy of `erp_test` from a template (`VITEST_POOL_ID`), and the guard
   of `tools/db/prune-test-tenants.mjs` still accepts only local test databases. Otherwise
   leave it and say why in the report.

Target for this step: the test phase alone (`pnpm test`) at most 850 s on this machine, measured
twice, or the report says which lever fell short and by how much (TVSPS05 then takes the rest).

Invariants: every test file of today runs, in exactly one project, with the same environment
(`node` or `happy-dom`) and the same setup; `tools/test/vitest-projects.test.ts` and
`tools/test/verify-no-browser.test.ts` keep their meaning (adapt their expectations to new
project names only, never drop a case); no `testTimeout`, `hookTimeout`, retry, skip or
exclusion is added; `*.slow.test.ts` and pending contract tests stay out exactly as before;
`pnpm test`, `pnpm test:split`, `pnpm test:legacy`, `pnpm test:contract` and `pnpm test:collect`
keep working (each runs the global setup it needs).

## Read

- `autobuild/reports/TVSPS01.md`, `TVSPS02.md`; `autobuild/SPEC.md`; `vitest.config.ts`
- `tools/db/global-setup.mjs` and its test, `tools/db/prune-test-tenants.mjs`
  (`deleteClosedTestTenants`, `assertLocalTestDatabases`), `tools/db/lib.mjs`
- `tools/verify.mjs` and its runner module (TVSPS02), `tools/test/vitest-projects.test.ts`,
  `tools/test/verify-no-browser.test.ts`; the scratch helpers above only for lever 4

## Owns

- `vitest.config.ts`, `tools/db/global-setup.mjs`, `tools/db/global-setup.test.ts`,
  `tools/db/prune-test-tenants.mjs` (speed of the delete only), `tools/db/lib.mjs`
- `tools/verify.mjs` and its runner module (only the test phase's layout)
- `tools/test/vitest-projects.test.ts`, `tools/test/verify-no-browser.test.ts` (adapt, never
  narrow), `tools/checks/verify-selftest.mjs` (only as lever 2 says)
- the scratch-database helpers and tests named above (lever 4), `packages/db/src/testing.ts`
  (test helpers only)
- `package.json` scripts `test*` (same meaning)
- `docs/DECISIONS.md`: lines `- TVSPS03: …` at the end (each lever kept, with its seconds)

## Do not change

The paths under `protect` for this step in `autobuild/plan.json`: product source (`packages/*/src`
except `packages/db/src/testing.ts`; `packages/db/src/env.ts` and `tenant-db.ts` included),
migrations, `apps/`, the checks TVSPS02 owns (`tools/checks/index.json`, `run.mjs`,
`selftest.mjs`, `licences.mjs`, `lib.mjs`, `fixtures/`; leave the rest of `tools/checks/` alone
too, except `verify-selftest.mjs` as lever 2 says), the count tool and its baseline,
`tools/accept/suites.json`, frozen contract files, `.github/`.

## Interfaces

- Consumes: TVSPS02's runner and `.tmp/verify/` (one JSON report per vitest process);
  `tools/test/count.mjs` (TVSPS01).
- Provides: the test layout TVSPS04 and TVSPS05 measure on; whatever template helper lever 4
  adds (TVSPS05 may use it for slow files).

## Done when

- `pnpm verify` is not the gate of this step (the whole command may still exceed 1,000 s): the
  gate runs ensure, typecheck, lint, check, the three vitest shards, the count compare,
  `pnpm test:split` and `pnpm test:legacy`. Run those two and the unit tests below yourself;
  for the rest your whole verify runs and the compare below stand in for the shards.
- You ran the whole `pnpm verify` at least twice in the background (blocking waits of up to
  9 minutes); the report has `Verify run <n>: <s> s` lines and the `Lever …` lines.
- `pnpm exec vitest run tools/test/vitest-projects.test.ts tools/test/verify-no-browser.test.ts tools/test/verify-runner.test.ts tools/db` passes.
- `node tools/test/count.mjs --compare tools/test/count-baseline.json .tmp/verify` passes after
  your last verify run, and the gate's shard compare passes.
- `docs/DECISIONS.md` ends with your `- TVSPS03: …` lines.

Review focus (for the reviewer): every test file still runs in exactly one project with its old environment and setup (compare `vitest list` or the JSON reports with the baseline); any file no longer isolated is free of module mocks, env or global stubs and module state; the setup's deletion keeps its guard and cutoffs; no timeout, retry or exclusion added.

## Out of scope

- Any single test's own cost (TVSPS04, TVSPS05); the licence check and the other phases
  (TVSPS02); the CI workflow (job `verify` keeps running `pnpm verify`); the acceptance limit.
