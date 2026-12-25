STATUS: DONE

# TS9AS07: Integrate the reporting copy into the local stack and run every part together

## What changed

- `tools/dev/stack.mjs`: after the `env` object is built (from `...dbEnv(target)` and `...envFile(target)`), targets `dev` and `e2e` set `env.REPORTING_TENANT_DATABASE_URL`. The value is `env.CLIENT_TENANT_DATABASE_URL` with `application_name=erp_reporting` added at run time through `URL.searchParams`. No new URL literal was added.
  - `dbEnv` in `tools/dev/lib.mjs` is unchanged, so `tools/db/local-env.test.ts` still holds.
  - The browser suite's `e2e/extras/csv.spec.ts` now exports through the stand-in.
- `docs/DECISIONS.md`: two lines added at its end (items 2 and 3).
- `docs/KPI_LOG.md`: one KR2 row, written by `pnpm perf:csv` itself.
- No repairs were needed (item 4).
  - `tenant-db.ts`, `reporting.ts`, `env.ts` and `csv.ts` are unchanged.
  - No test was added, changed or loosened.
  - Nothing under `e2e/`, `playwright.config.ts`, `tools/accept/suites.json` or `vitest.config.ts` was touched.

## Done when

### 1. `pnpm verify` exits 0 within 1000 s

- First, I ran `pnpm verify` with the change: rc=0 in 861 s (`real 14m21.8s`), with 947 files and 33,844 tests passing.
- Then I ran `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, which closed 1,360 stale test tenants.
- The final `pnpm verify`, after both DECISIONS lines were added: `Test Files 947 passed | 17 skipped (964)`, `Tests 33844 passed | 30 skipped`, `real 14m2.3s` (842 s), rc=0.

### 2. `pnpm test:e2e` exits 0, and nothing is left listening afterwards

- I ran the full suite in the background, with the change in place.
  - Result: `184 passed (33.2m)`, `real 33m20.1s` (2,000 s), rc=0.
  - That is inside the suite timeout of 2,400 s in `tools/accept/suites.json`, and 184 is the `minPassed` of 184.
  - The log has 0 `reporting.fallback` lines.
- Afterwards I checked with a `/dev/tcp` connect to ports 3000, 3001, 3100, 3101, 3120, 12111 and 5434. None is open.
- `pgrep` finds no stack, playwright or standby process. `pnpm db:replica status` prints `replica: not running`.

### 3. The two DECISIONS lines are there, with the six timings

Each run was `pnpm test:e2e e2e/extras/csv.spec.ts`, timed end to end, including the reset and the stack start. The servers stopped between runs, and every run passed 3 of 3.

| | Run 1 | Run 2 | Run 3 | Median |
| --- | --- | --- | --- | --- |
| Without the change | 84.30 s | 84.49 s | 82.24 s | **84.3 s** |
| With the change | 85.27 s | 85.21 s | 84.79 s | **85.2 s** |

- The difference is +0.9 s. The limit is max(5 % = 4.2 s, 2 s) = 4.2 s, so the change is kept.
- The export really went through the copy:
  - During the "with" runs, `pg_stat_activity` was sampled every second. It showed connections with `application_name='erp_reporting'` on `erp_e2e` in 63 of 254 samples.
  - No `reporting.fallback` line appeared in any run.
- DECISIONS line for item 2: `- TS9AS07: the local stack exports CSV through the reporting stand-in (csv.spec.ts median 84.3 s without, 85.2 s with)`
- DECISIONS line for item 3: `- TS9AS07: peak connections during pnpm test:split: 103 of max_connections 100 (count(*) of pg_stat_activity sampled every second, which includes the background processes, as the TS9AS05 line; max_connections not raised)`

### 4. The other commands of item 3 pass, and `tenant-db.ts` still has one `.begin(`

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm test packages/db/test/reporting packages/server/test/csv` | 0 | 9 files, 70 tests passed |
| `pnpm test:contract packages/server/test/isolation/reporting-copy.test.ts` | 0 | 7 tests passed |
| `pnpm test:replica` | 0 | Base backup, `started in 11.1 s`, `running on port 5434 (in recovery)`, 3 of 3 passed, `replica: stopped` |
| `pnpm perf:csv` | 0 | `KR2_RESULT {"rows":50000,"main":{"p50":7911.1,...},"reporting":{"p50":7920,...},"percent":0}` |
| `pnpm db:reporting status` | 0 | `no reporting copy is configured` (the `.env` of the shell has none; the stack sets it only for its own processes) |
| `pnpm check:selftest` | 0 | `selftest ok: 161 fixtures of 29 checks` |
| `pnpm db:replica status` | 0 | `replica: not running` |

- `pnpm test:split` ran once while `pg_stat_activity` was sampled. The sampler was stopped afterwards.
  - Peak: 103. `max_connections` is 100 and was not raised.
  - Result: rc=1, with 6 failures out of 33,962 tests. None of them is in a file of this track:
    - `packages/server/test/health/ready-route.test.ts`, 3 tests. These fail every time under split, and also at the merge base with `origin/main` (83b8b561). I checked that in a temporary worktree, which I then removed. This is main's track TOBX, not TS9A (see "For the chain session").
    - `packages/server/test/connectors/call.test.ts` (deadlock `40P01`), `packages/db/test/restore/functions.test.ts` (5 s timeout) and `packages/server-admin/test/templates/templates.test.ts` (5 s timeout). These failed only under the full split load. All three passed when I ran them again alone under `ERP_TEST_ENV=split`.
- `grep -c "\.begin(" packages/db/src/tenant-db.ts` prints `1`.

### 5. The report has the review of item 5 and `Plan changes needed:`

Both follow below.

## Review of the combined diff (item 5)

I checked `git diff origin/main...HEAD` plus the working tree against the data rules in CLAUDE.md.

- **Record data on the copy goes through the record store, under the caller's schema, policy and actor.**
  - The only product caller of `{ copy: 'reporting' }` is `records.exportCsv` in `packages/server/src/procedures/csv.ts`.
  - It builds `createRecordStore({ ...storeDeps, db })`. `storeDeps` is the same object `accessFor` used for the request store: schema, policy, actor and `actorOrgUnitId`. No policy is computed a second time.
  - Its other read on the copy, `fileNames`, looks up names only for record ids the store returned.
  - `trackingAsOf` exposes only `tenantId` and `read`. A wrapped or reporting handle cannot write: `runWriteTransaction` refuses it before any statement.
- **No read path returns copy data that skipped the store.** I found no other use of the option in `apps/` or `packages/`, outside `packages/db` and the tests.
  - `tools/perf/csv.ts` goes through the procedure.
  - `tools/db/reporting.mjs` reads only state: lag, `asOf`, usable. It reads no record data.
- **No `*_DATABASE_URL` name outside `packages/db` in apps or packages.** The `db-access` check passed inside `pnpm verify`. The new names sit only in `packages/db`, in `tools/` (allowed, like the existing `tools/dev/lib.mjs`) and in `.env.example`.
- **No committed DSN.**
  - The only `postgres://` literals the track adds are test fixtures with dummy credentials (`tools/db/reporting.test.ts`, `tools/db/replica.test.ts`) and the commented `.env.example` lines.
  - The stack's stand-in URL is derived at run time.
- **No duplicates (one prologue, one pool map, one probe, one harness).**
  - There is one `.begin(` in `tenant-db.ts`.
  - The reporting pool is `poolOfUrl`'s single `pools` map, through `reportingPoolOfUrl`.
  - The identity check reuses `unsafeReason` from `role-safety.ts`, not a copy.
  - The perf tool reuses the harness of `tools/perf/writes.ts`.
  - The standby reuses `asPostgres` and `hasCommand` of `tools/db/lib.mjs`.
  - The stack change reuses the URL already in `env`, through the same `application_name` approach as `reportingStandInEnv`.
  - I found no MUST finding.
- **Isolation remit:**
  - The pool choice applies only to role `client`. `admin` and `migrator` never reach `reportingRoute`.
  - The copy's URL is proven against `current_user`, `current_database()` and `system_identifier` before it is used.
  - Both reruns (recovery conflict, lost connection) run at most once, on the database itself, with the same prologue.
  - The read-only refusal comes before any statement.
  - The export runs under the caller's policy (K1 case 6 passed in `pnpm test:contract`).
  - Connection budget: the reporting pools are ended after each test. The split peak of 103 matches TS9AS05's 102 to 100. The stack adds at most one reporting pool per API process, and the e2e run sampled at most 1 open `erp_reporting` connection.

## Deviations

- The variable is set in a short block right after the `env` object rather than as a member inside it, because it needs `env.CLIENT_TENANT_DATABASE_URL`, which only exists after `...dbEnv(target)` and `...envFile(target)` are merged. The effect is exactly what the brief describes. The `dev`/`e2e` condition is kept as the brief asks, even though `dbEnv` already refuses any other target.
- `pnpm test:split` did not exit 0, for the reasons in item 4 above: failures that also occur on main, plus load flakes. Nothing of this track is involved, and I made no repair outside the track (CHAIN rule 7).

## Skipped

None. The real standby ran: `pnpm test:replica` passed.

## Use existing code (rule 14)

No search was needed. This step is glue in the local stack and reuses the URL the stack already holds. No package was added and nothing was copied.

## UI_DEFERRED

None. No screen is involved.

## For the chain session

`packages/server/test/health/ready-route.test.ts` (track TOBX) fails 3 tests every time under `pnpm test:split`, and it does so on `origin/main` 83b8b561 too:

- "a queue whose reads never answer is closed at its deadline": expected 1 call, got 2.
- "lag is the oldest wait ...": expected 2, got 4.
- "a rejected queue read ...": expected 1 call, got 2.

Its queue-read stubs are counted once per tenant database, and split has two.

## Plan changes needed:

- **TS9AS08:** none to its commands. Two notes:
  - The browser suite now exports CSV through the stand-in, so the `Browser suite:` reading also covers Q32.6 end to end.
  - `pnpm test:split` is not among its suites. If it is ever added, the ready-route failure above is pre-existing.
- **TS9AS09:** add to item 1 (ARCHITECTURE "Reporting copy") and item 2 (RUNBOOK "Reporting copy") one sentence each: `pnpm dev:stack` (targets `dev` and `e2e`, so the browser suite too) sets `REPORTING_TENANT_DATABASE_URL` to the client role's own tenant URL with `application_name=erp_reporting`, so local CSV exports read through the stand-in. `pnpm db:reporting status` in a plain shell still prints `no reporting copy is configured`, because the variable lives only in the stack's processes. Also add to item 5 (BUILD_REPORT) under Q32.6 the proof "browser suite `e2e/extras/csv.spec.ts` through the stand-in (TS9AS07, median 84.3 s without, 85.2 s with)".
