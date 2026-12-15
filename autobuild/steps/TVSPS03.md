# TVSPS03 · Vitest work and shared test setup: workers, project split or shards inside verify, global setup and scratch databases

## Outcome

The test phase is most of `pnpm verify` (TVSPS01's report, `Phase test:` against the rest). This
step makes the same tests, every one of them, finish sooner on 4 CPUs by changing how the work is
laid out and what is set up once instead of many times (QVSP.2 of `autobuild/SPEC.md`). Read
TVSPS01's report (`Phase test:setup:`, `Phase test node:`, `Phase test browser:`, the vitest
summary split into tests, import, environment and setup, the CPU and database load, `Causes:`)
and TVSPS02's (how verify now runs its phases) before you change anything; repair only what the
numbers show, slowest first, measuring after each change.

**What is known at planning (15 December 2026, this machine: 4 CPUs, 15 GB):**
- One `vitest.config.ts`, two projects: `node` (packages db, jobs, records, permissions, config,
  api-contract*, server*, egress and `tools/`; one global setup, `tools/db/global-setup.mjs`)
  and `browser` (happy-dom; every other package and the apps; alone about 95 s for 224 files and
  13,236 tests, "tests 53 %, import 26 %, environment 18 %"). Vitest 5.1.2 runs
  `availableParallelism() - 1` = 3 workers by default; every node test shares one database,
  `erp_test`.
- The global setup runs before any test: `ensure.mjs`, `pnpm db:migrate --target test`, the
  record-layout default, pruning of job pointers and scratch queues, closing test tenants older
  than 5 minutes, and deleting closed test tenants for up to 55 s (`SETUP_DELETE`; about 33 ms per
  tenant; one run leaves about 1,100 tenants, so on a machine that runs verify often this is
  close to 40 to 55 s of every verify, on the critical path).
- At least eight node test files create and fully migrate a scratch database of their own
  (`packages/server-admin/test/staff-roles/scratch.ts`, `packages/server-admin/test/restore/scratch.ts`,
  `packages/db/test/tenant/for-each-tenant.test.ts`, `packages/db/test/storage-default.test.ts`
  (partial migrations), `tools/perf/test/resplit.test.ts`, `tools/rehearse/test/hosted-restore.test.ts`,
  `tools/backup/test/support.ts`, `tools/kpi/test/k3-ready.test.ts`); a full migration of an
  empty database took 1.9 s alone, `create database … template …` 0.17 s.

**Levers, each to be kept only if your measurement shows a gain** (give before and after seconds
for each in the report, `Lever <name>: <before> s -> <after> s, kept|dropped`):

1. **Workers.** The node project waits on PostgreSQL as much as on CPU; try more workers for it
   (vitest `maxWorkers`), measured on whole test-phase runs, watching the two TVSPS04 tests and
   the slowest files for new timeouts. If the two projects want different worker counts, the
   test phase may run them as two vitest processes (by `--project`) at the same time, each with
   its own JSON report in `.tmp/verify/` (TVSPS02's runner; label stays `pnpm test`, or one
   label per process that starts with `pnpm test`, and `tools/checks/verify-selftest.mjs` must
   still find `verify: FAILED at "pnpm test"` when a test fails: change its expectation only if
   the label changes, never its planted cases).
2. **The global setup off the critical path.** It must do the same work, but the deletion of
   stale closed tenants (only tenants closed more than 60 minutes and created more than 2 hours
   ago, which no running test uses) need not delay the first test: for example a detached child
   with the same guard (`assertLocalTestDatabases`) and limits that runs beside the tests, or a
   faster delete (several tenants per transaction, still one `purge_tenant` per tenant). When
   verify starts several vitest processes, the setup's database work must run once, not once
   per process, and never twice at the same time on one database. Tests that call the setup
   directly (`tools/db/global-setup.test.ts`) keep passing; `staleTenantsClosed` and
   `staleTenantsDeleted` keep their meaning.
3. **Scratch databases from a template.** The global setup (or the first helper that needs it)
   builds one migrated template database per run, named by a hash of the migration files, and
   the helpers that need a fully migrated scratch database create it with
   `create database … template …` instead of migrating; helpers that need a partial migration
   (`storage-default.test.ts`) keep migrating. Old templates are dropped like old scratch
   databases. The template is local and test-only (names start `erp_t`, created as the local
   superuser as the helpers do now).
4. **One database per worker** only if TVSPS01 or your own measurement shows lock waits or
   shared-table contention as a main cost (for example `pg_stat_activity` wait events during the
   run). Then each worker gets its own copy of `erp_test` from a template (`VITEST_POOL_ID`), the
   URLs of the run point at it, and the guard of `tools/db/prune-test-tenants.mjs` still accepts
   only local test databases. Otherwise leave it and say why in the report.
5. **Import cost.** Only with proof that no test depends on running in a fresh module context:
   for the `browser` project, vitest's dependency optimizer or `isolate: false`; the proof is the
   project passing three times with `--sequence.shuffle` and three different `--sequence.seed`
   values. Never for the `node` project (shared database state between files).

Invariants: every test file of today runs, in exactly one project, with the same environment
(`node` or `happy-dom`) and the same setup; `tools/test/vitest-projects.test.ts` and
`tools/test/verify-no-browser.test.ts` keep their meaning (adapt their expectations to new
project names only, never drop a case); no `testTimeout`, `hookTimeout`, retry, skip or
exclusion is added; `*.slow.test.ts` and pending contract tests stay out exactly as before;
`pnpm test`, `pnpm test:split`, `pnpm test:legacy`, `pnpm test:contract` and `pnpm test:collect`
keep working (each runs the global setup it needs).

## Read

- `autobuild/reports/TVSPS01.md`, `autobuild/reports/TVSPS02.md`; `autobuild/SPEC.md`
- `vitest.config.ts`, `tools/db/global-setup.mjs`, `tools/db/global-setup.test.ts`,
  `tools/db/prune-test-tenants.mjs` (`deleteClosedTestTenants`, `assertLocalTestDatabases`),
  `tools/db/lib.mjs`
- `tools/verify.mjs` and its runner module (TVSPS02), `tools/test/vitest-projects.test.ts`,
  `tools/test/verify-no-browser.test.ts`
- the scratch helpers listed above, only for lever 3

## Owns

- `vitest.config.ts`, `tools/db/global-setup.mjs`, `tools/db/global-setup.test.ts`,
  `tools/db/prune-test-tenants.mjs` (speed of the delete only), `tools/db/lib.mjs`
- `tools/verify.mjs` and its runner module (only the test phase's layout)
- `tools/test/vitest-projects.test.ts`, `tools/test/verify-no-browser.test.ts` (adapt, never
  narrow), `tools/checks/verify-selftest.mjs` (only as lever 1 says)
- the scratch-database helpers and tests named above (lever 3), `packages/db/src/testing.ts`
  (test helpers only)
- `package.json` scripts `test*` (same meaning)
- `docs/DECISIONS.md`: lines `- TVSPS03: …` at the end (each lever kept, with its seconds)

## Do not change

The paths under `protect` for this step in `autobuild/plan.json`: product source (`packages/*/src`
except `packages/db/src/testing.ts`; `packages/db/src/env.ts` and `tenant-db.ts` included),
migrations, `apps/`, the checks TVSPS02 owns (`tools/checks/index.json`, `run.mjs`,
`selftest.mjs`, `licences.mjs`, `lib.mjs`, `fixtures/`; leave the rest of `tools/checks/` alone
too, except `verify-selftest.mjs` as lever 1 says), the count tool and its baseline,
`tools/accept/suites.json`, frozen contract files, `.github/`.

## Interfaces

- Consumes: TVSPS02's runner and `.tmp/verify/` (one JSON report per vitest process);
  `tools/test/count.mjs` (TVSPS01).
- Provides: the test layout TVSPS04 and TVSPS05 measure on; whatever template helper lever 3
  adds (TVSPS05 may use it for slow files).

## Done when

- `pnpm verify` is not the gate of this step (the whole command may still exceed 1,000 s): the
  gate runs ensure, typecheck, lint, check, the three vitest shards, the count compare,
  `pnpm test:split` and `pnpm test:legacy`. Run the same before you report.
- You ran the whole `pnpm verify` at least twice in the background (blocking waits of up to
  9 minutes); the report has `Verify run <n>: <s> s` lines and the `Lever …` lines.
- `pnpm exec vitest run tools/test/vitest-projects.test.ts tools/test/verify-no-browser.test.ts tools/test/verify-runner.test.ts tools/db` passes.
- `node tools/test/count.mjs --compare tools/test/count-baseline.json .tmp/verify` passes after
  your last verify run, and the gate's shard compare passes.
- `docs/DECISIONS.md` ends with your `- TVSPS03: …` lines.

## Out of scope

- Any single test's own cost (TVSPS04, TVSPS05); the licence check and the other phases
  (TVSPS02); the CI workflow (job `verify` keeps running `pnpm verify`); the acceptance limit.
