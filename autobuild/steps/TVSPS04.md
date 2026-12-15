# TVSPS04 · Vitest work and shared test setup: per-file overhead, workers and order, global setup and scratch databases

## Outcome

The test phase is most of `pnpm verify`. This step makes the same tests, every one of them,
finish sooner on 4 CPUs by changing how the work is laid out and what is set up once instead of
many times (QVSP.2 of `autobuild/SPEC.md`). Read TVSPS01's report (`Phase test…` lines, the
vitest summary split, CPU and database load, `Causes:`) and TVSPS03's first; repair only what the
numbers show, largest first.

**Known at planning (15 December 2026, this machine: 4 CPUs, 15 GB):**
- `pnpm exec vitest run` alone: 1,082 s (900 files, 32,360 tests, 30 skipped). One
  `vitest.config.ts`, two projects: `node` (packages db, jobs, records, permissions, config,
  api-contract*, server*, egress and `tools/`; global setup `tools/db/global-setup.mjs`; one shared
  database `erp_test`) and `browser` (happy-dom; the other packages and the apps). The browser
  project was done after 97 s; the node project took the whole run.
- Vitest 5.1.2 runs `availableParallelism() - 1` = 3 workers, isolated forks. The files' own times
  add up to 2,024 s (node 1,895 s): on average only 2.0 of 3 workers were inside a test file; the
  rest went to per-file import, worker start and environment, and to a tail (the last ~150 s ran
  one file at a time). Load average about 4 throughout: CPU is the limit.
- The global setup, before any test: `ensure.mjs`, `pnpm db:migrate --target test`, the
  record-layout default, pruning of job pointers and scratch queues, closing test tenants, and
  deleting closed test tenants for up to 55 s (`SETUP_DELETE`, ~33 ms a tenant, ~1,100 left per run).
- At least eight node test files create and fully migrate a scratch database
  (`packages/server-admin/test/staff-roles/scratch.ts`, `packages/server-admin/test/restore/scratch.ts`,
  `packages/db/test/tenant/for-each-tenant.test.ts`, `packages/db/test/storage-default.test.ts`
  (partial), `tools/perf/test/resplit.test.ts`, `tools/rehearse/test/hosted-restore.test.ts`,
  `tools/backup/test/support.ts`, `tools/kpi/test/k3-ready.test.ts`): 1.9 s alone each, against
  0.17 s for `create database … template …`.

**Levers**, each kept only when measured to gain. Measure each on the node project
(`pnpm exec vitest run --project node`), its "before" being the previous lever's "after"; one of
the runs with a cold vitest cache (cache folder removed). Report `Lever <name>: <before> s ->
<after> s, kept|dropped`, and the peak `pg_stat_activity` connection count after the last lever.

1. **Per-file overhead.** Find what it is (summary split, a temporary one-test file per project,
   removed before you report) and cut it: `pool: 'threads'` where files allow it; vitest's module
   or transform caching; `isolate: false` for files that need no fresh module context. Files that
   mock modules (`vi.mock`, `vi.doMock`), stub environment or globals (`vi.stubEnv`,
   `vi.stubGlobal`, assignments to `process.env`), change the working directory or rely on module
   state stay isolated, and so do the isolation and permission suites
   (`packages/server/test/isolation`, `packages/server/test/permissions`, `packages/permissions/test`):
   a project of their own with the same environment and setup. The non-isolated set passes three
   whole runs with `--sequence.shuffle` and three different `--sequence.seed` values.
2. **Workers and order.** Try 4 workers (or per-project counts, the test phase then running
   `--project` processes side by side, each with its own report in `.tmp/verify/`), and slow files
   first (vitest's sequencer uses earlier durations; check a fresh machine). If the test phase
   becomes several processes, their labels start with `pnpm test` and
   `tools/checks/verify-selftest.mjs` must still find `verify: FAILED at "pnpm test"` (change its
   expectation only if the label changes, never its planted cases).
3. **The global setup off the critical path.** Same work, same guard (`assertLocalTestDatabases`)
   and cutoffs (closed > 60 minutes, created > 2 hours). Work moved beside the tests is started by
   the setup and **awaited or stopped in its teardown** (no detached or `unref`'d process outlives
   the run; the gate checks for leftovers); or make the delete faster (several tenants per
   transaction, still one `purge_tenant` each). Delete, prune and template building each hold a
   PostgreSQL advisory lock, so two vitest processes never run them at the same time on one
   database. `tools/db/global-setup.test.ts` keeps passing; `staleTenantsClosed` and
   `staleTenantsDeleted` keep their meaning.
4. **Scratch databases from a template**, built only by the global setup (under its lock), one per
   run, named by a hash of the migration files; helpers that need a fully migrated scratch
   database use `create database … template …`; partial ones (`storage-default.test.ts`) keep
   migrating; old templates are dropped like old scratch databases (local, names starting `erp_t`).
5. **One database per worker: not done** unless measurement shows lock waits or shared-table
   contention as a main cost (`pg_stat_activity` wait events). If done: copies named
   `erp_test_w<n>`, the guard of `tools/db/prune-test-tenants.mjs` extended only by the pattern
   `^erp_test_w\d+$`, with new refusal cases in `tools/db/prune-test-tenants.test.ts` (names that
   only resemble it, other hosts); say so under `Review focus` in the report.

Target: the test phase alone (`node tools/verify.mjs --only test`) at most 850 s here, twice, or
the report says which lever fell short and by how much (TVSPS05 takes the rest).

Invariants: every test file runs in exactly one project with its old environment and setup;
`tools/test/vitest-projects.test.ts` and `tools/test/verify-no-browser.test.ts` keep their meaning
(adapt to new project names, never drop a case); no timeout, retry, skip or exclusion is added;
`*.slow.test.ts` and pending contract tests stay out exactly as before; `pnpm test`,
`test:split`, `test:legacy`, `test:contract` and `test:collect` keep working.

## Read

- `autobuild/reports/TVSPS01.md`, `TVSPS03.md`; `vitest.config.ts`
- `tools/db/global-setup.mjs` and its test, `tools/db/prune-test-tenants.mjs`, `tools/db/lib.mjs`
- `tools/verify-run.mjs` (TVSPS03), `tools/test/vitest-projects.test.ts`,
  `tools/test/verify-no-browser.test.ts`; the scratch helpers above only for lever 4

## Owns

- `vitest.config.ts` (and new vitest config files), `tools/db/global-setup.mjs` and its test,
  `tools/db/prune-test-tenants.mjs` (speed; the guard only as lever 5 says) and its test,
  `tools/db/lib.mjs`; `tools/verify.mjs`, `tools/verify-run.mjs` (the test phase's layout only)
- `tools/test/vitest-projects.test.ts`, `tools/test/verify-no-browser.test.ts` (adapt, never
  narrow), `tools/checks/verify-selftest.mjs` (lever 2 only)
- the scratch-database helpers and tests named above, `packages/db/src/testing.ts` (test helpers)
- `package.json` scripts `test*` (same meaning); `docs/DECISIONS.md`: `- TVSPS04: …` lines at the end

## Do not change

The paths under `protect` for this step in `autobuild/plan.json`: product source (`packages/*/src`
except `packages/db/src/testing.ts`; `env.ts` and `tenant-db.ts` included), migrations, `apps/`,
`tools/checks/` except `verify-selftest.mjs`, the under-load harness, the count tool and its
baseline, `tools/accept/suites.json`, frozen contract files, `.github/`, `autobuild/checks/`.

## Interfaces

- Consumes: `tools/verify-run.mjs` and `--only` (TVSPS03), `count.mjs` (TVSPS01),
  `under-load.mjs` (TVSPS02).
- Provides: the test layout TVSPS05 works on; the template helper if lever 4 is kept.

## Done when

- Verify is not this step's gate: the gate runs guard and loosening checks, ensure, typecheck,
  lint, check, the unit tests below, `node tools/verify.mjs --only test` and the count compare on
  `.tmp/verify`, a check that no prune, delete or setup process is left, `pnpm test:legacy`
  within its 250 s limit, `pnpm test:split`, `pnpm kpi:k1 --gate && pnpm kpi:k2 --gate`, and last
  the two harness runs. Run those yourself, the long ones in the background (blocking waits of
  at most 4.5 minutes, or one read at the end).
- `pnpm exec vitest run tools/test/vitest-projects.test.ts tools/test/verify-no-browser.test.ts tools/test/verify-runner.test.ts tools/db` passes.
- The report has the `Lever …` lines, `Test phase run <n>: <s> s` lines (at least two), the peak
  connection count, and `docs/DECISIONS.md` ends with your `- TVSPS04:` lines.

Review focus (for the reviewer): every test file still runs in exactly one project with its old
environment and setup (compare a JSON report with the baseline); no non-isolated file mocks
modules, stubs env or globals or holds module state, and the isolation and permission suites are
isolated; nothing the setup starts outlives the run, and the advisory locks cover delete, prune
and template; the guard is unchanged unless lever 5 was kept.

## Out of scope

- Any single test's own cost (TVSPS02, TVSPS05); the licence check and the other phases
  (TVSPS03); the CI workflow; the acceptance limits.
