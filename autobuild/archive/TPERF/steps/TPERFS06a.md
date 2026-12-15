# TPERFS06a · `pnpm test:split` passes again: CF-9 probes `purge_tenant` where it exists, and the suite's time limit fits today's suite

## Outcome

The acceptance suite `test:split` (`pnpm test:split` = `ERP_TEST_ENV=split vitest run`, the whole
test suite with platform data, tenant data and tenant "b" in three databases) passes inside its
time limit in `tools/accept/suites.json`, with every test of it passing, so that TPERFS06b can
run the track's acceptance unchanged. TPERFS06 stopped BLOCKED on this suite alone
(`autobuild/reports/TPERFS06.md`; every other suite passed). The rescue measured two causes, neither made by
this track:

1. **CF-9 is wrong under the split layout** (since T01AS23, 8 December). In
   `packages/server/test/isolation/client-functions.test.ts`, the test "CF-9 closed: no table of
   auth, platform or staff, …" runs `select tenant_fn.purge_tenant(<B's tenant id>)` as
   `erp_client` on the **platform** connection (`rolledBack` = `withConn('client', 'platform')`)
   and expects SQLSTATE `42501`. Schema `tenant_fn` is created by the tenant migrations only
   (`packages/db/src/migrate.ts`), so it exists in `erp_test` (the default layout: one database)
   and in `erp_test_tenant` and `erp_test_tenant_b`, but not in `erp_test_platform`. Under split
   the statement answers `3F000` (schema does not exist). Measured: the test fails the same way
   at the plan commit `bb4554b6` (a worktree of it, `ERP_TEST_ENV=split`: 1 failed, 18 passed);
   `erp_client` gets `42501` ("permission denied for schema tenant_fn") on `erp_test`,
   `erp_test_tenant` and `erp_test_tenant_b`. So the privilege is closed; the test probes the
   wrong database.
2. **The suite's time limit came from a stale reading.** `test:split` is 200 s since T02B
   (commit `b42d9aff`, 10 December: "about twice the measured 94 s") and the T12C merge. That
   93.9 s (200 files, 3,892 tests) was taken at P00S08 on 7 December and carried, without an
   `at`, in `docs/acceptance/suites.json` through every merge since; no acceptance run ran the
   suite again until TPERFS06. The repository grew meanwhile from 206 to 797 test files
   (583 of them in the `node` project) at the plan commit, 808 now; the suite ran about 31,100
   tests in 575 s at TPERFS06 (1 failed: CF-9). `vitest.config.ts` (unchanged since T02BS13,
   9 December), the `test:split` script (unchanged since S010) and `.env.test.split` did not
   change the scope: the suite legitimately runs every test, as S010 decided. The database tests alone
   (`ERP_TEST_ENV=split vitest run --project node`: 593 files, 17,935 tests) took 516 s, so no
   narrowing would fit 200 s either.

**Repair 1, the test (never weakened).** CF-9 keeps every statement and every `42501` it has. The
`purge_tenant` probe runs as `erp_client`, in a transaction that is rolled back, **on every
database that holds schema `tenant_fn`** of the run: the platform connection when it holds the
schema (the default layout), and each tenant database of the run (`withConn('client', 'tenant')`
and `withConn('client', 'tenant:b')` when `TENANT_DATABASE_URL_B` is set; see
`packages/db/src/testing.ts`, `urlOf`), each answering `42501`. Under split the probe on the
platform connection is kept as well, and there asserts that `tenant_fn` is not reachable at all
(`3F000`, and `pg_catalog.pg_namespace` has no `tenant_fn` in that database); in the default
layout it stays `42501` exactly as now. The test reads which case applies from the database
(`select 1 from pg_catalog.pg_namespace where nspname = 'tenant_fn'`), not from
`ERP_TEST_ENV`, and asserts that at least one probe answered `42501` in every layout, so the
test can never pass with only `3F000`. Do not change any other expectation of the file, the
other CF tests, `rolledBack`, or the product: no migration, no grant, no function. The file's
header comment says in one sentence that the probe runs where the schema lives.

**Repair 2, the time limit.** Measure first: run `pnpm accept:run --only test:split --strict`
once with a temporary limit of 1200 s in `tools/accept/suites.json` (the whole suite, in the
background, waited for with blocking waits of up to 9 minutes; nothing else running). Then set
`test:split` to at least 1.5 times that wall time, rounded up to 10 s (expected about 900 s).
The sums stay within the owner's caps (`MAX_TOTAL_SECONDS` 12,600 and
`MAX_EXTRAS_TOTAL_SECONDS` 16,200 in `tools/accept/run.mjs`, decision "2026-12-10 T02B acceptance
time limits" in `docs/DECISIONS.md`; today 11,500 and 16,120 s): free the difference by lowering
the limits of suites far above their measured time, measured again now, each with
`pnpm accept:run --only <id> --strict`. Take them in this order until it fits: `kpi:k5` (600 s,
last 18.7 s), `check:selftest` (300 s, last 10.2 s), `rehearse:restore` (300 s, last 7.7 s),
`test:pwa` (340 s, last 29.8 s). A lowered limit is at least 3 times its new measured time and
at least 60 s. Do not lower a suite TPERFS06b runs (`verify`, `test:e2e`, `frozen:reviewed`,
`e2e-gate:reviewed`, `kpi:k1`, `kpi:k2`, `kpi:k4`, `access-scopes`, `records:index-plan`,
`test:legacy`, `test:split`, `records:slow`, `test:org-closure`). Nothing else of
`tools/accept/suites.json` changes: no suite removed or added, no command, `step`, `kpi`,
`extras` or `minPassed` changed. Finally run `pnpm accept:run --only test:split --strict` again
with the final limit: it passes.

Do not narrow the suite (no `--project`, no exclude, no change to `vitest.config.ts`,
`package.json` or `.env.test.split`): builder rule 4 forbids making a test script do less.

**Record** in `docs/DECISIONS.md`, at its end, lines starting `- TPERFS06a:`: (a) CF-9's
`purge_tenant` probe and why (the schema lives in the tenant databases; `3F000` measured at
`bb4554b6` and HEAD; `42501` on every tenant database); (b) the `test:split` limit, the measured
time it comes from, the test-file and test counts, and that the earlier 93.9 s (T02B, T12CS14b,
the T12C merge) was a reading of 7 December carried without a time; (c) each lowered limit with
its measured time; the new core and extras sums.

## Read

- `packages/server/test/isolation/client-functions.test.ts` (header, `rolledBack` near line
  170, CF-9 near line 891); `packages/db/src/testing.ts` (lines 1 to 75)
- `tools/accept/suites.json`; `tools/accept/run.mjs` (lines 1 to 40);
  `tools/accept/test/accept.test.ts` (the `describe('check'` block)
- `docs/DECISIONS.md`: the lines `- 2026-12-10 T02B acceptance time limits` and
  `- T12C merge of main (acceptance time limits)`
- `autobuild/reports/TPERFS06.md` (its readings), `docs/HOWTO.md` "Commands" (the
  `accept:run` row)

## Owns

- `packages/server/test/isolation/client-functions.test.ts` (CF-9 and the header comment only)
- `tools/accept/suites.json` (the `timeout` of `test:split` and of the suites lowered as above)
- `docs/acceptance/suites.json` (written by `accept:run`), `docs/DECISIONS.md` (new lines at the
  end), the report

## Do not change

- The paths under `protect` in `autobuild/plan.json`: frozen contract tests and files,
  `tools/accept/run.mjs` and `tools/accept/test` (the caps are the owner's), `vitest.config.ts`,
  `package.json`, `.env.test`, `.env.test.split`, `packages/db/migrations`, `packages/db/src`,
  `packages/server/src`, the other files of `packages/server/test/isolation`, `e2e/`,
  `templates/`, the shared documents (TPERFS07).

## Done when

- `pnpm verify` exits 0.
- `pnpm test packages/server/test/isolation/client-functions.test.ts` and
  `pnpm test:split packages/server/test/isolation/client-functions.test.ts` both pass, 19 tests
  or more each, none skipped.
- CF-9 still holds every statement it had with `42501`, and its `purge_tenant` probe answers
  `42501` on every database of the run that holds `tenant_fn` (at least one in every layout).
- `pnpm accept:run --only test:split --strict` passes with the final limit, and its recorded wall
  time times 1.5 is at most that limit; every lowered suite is recorded `pass` after the newest
  code commit with a wall time at most a third of its new limit.
- `pnpm test tools/accept` passes (the sums fit the unchanged caps); `tools/accept/run.mjs` and
  `tools/accept/test` are unchanged by this step (also `vitest.config.ts`,
  `package.json`, `.env.test`, `.env.test.split`).
- `docs/DECISIONS.md` has the `- TPERFS06a:` lines (a) to (c).
- The report has, after the usual lines, `Cause CF-9:`, `Cause time limit:`, `Limits:` (every
  changed limit, old, new, measured) and `Changed sensitive files:` naming the isolation test.

## Out of scope

- The acceptance run itself (TPERFS06b), documents (TPERFS07), any change to what CF-9 or the
  product allows, to `MAX_TOTAL_SECONDS` or `MAX_EXTRAS_TOTAL_SECONDS`, or to the suite's scope.
- Why acceptance records may carry a reading without a time: report it as one line
  `For autobuild/FINDINGS.md:` in the report; do not change `tools/accept/run.mjs`.
