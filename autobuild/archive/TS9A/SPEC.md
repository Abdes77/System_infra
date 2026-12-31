# Spec of track TS9A: the reporting copy for heavy reads

Part 32 of `docs/plan/BUILD_ORDER.md` (work group S9, "a read-only reporting copy"; one of the
groups that wait for a trigger). The design is `docs/design/part-32.md`: sections 2.13 to 2.15,
3.2, 4.1, 5.1, 6 (row TS9A), 8 and 9 (TS9A). Where this spec names something without its full
shape, the shape is there. Requirement ids `Q32.1` to `Q32.9`; step ids `TS9AS01` and so on. No
migration and no online step (the part's block `3200` to `3299` is used by TS9B).

## Where the track starts

- Only the MVP and track T00 are needed; the track starts at once. Other tracks change the same
  file `packages/db/src/tenant-db.ts` (T02A: a transaction deadline; T02B: a storage-state
  prologue and a lock; TS6A: a registry of databases and `hosting.enter`). Whatever of them is
  merged when a step starts is kept: the reporting read must run exactly the same prologue as any
  read, so the change is a choice of pool inside `inTenantTransaction`, never a second copy of
  it. If T02A is merged, a request's transaction deadline (5 s) and the worker's (30 s) apply to
  reporting reads as to any read.
- `getTenantDb(tenantId, role?)` (`packages/db/src/tenant-db.ts`) is the only way to tenant data
  (`docs/contracts/tenancy.md` §4.1, frozen). One pool per URL (`poolOfUrl`), ten connections; a
  read is a `READ ONLY` transaction that first sets `app.tenant_id` and `statement_timeout`
  (`TENANT_STATEMENT_TIMEOUT_MS`, default 10 s). `runWriteTransaction` is reached only through
  `commitChange` and finds the handle's context in a `WeakMap`.
- URLs come from `loadDbEnv(role, env)` (`packages/db/src/env.ts`): `TENANT_DATABASE_URL`,
  `TENANT_DATABASE_URL_<ID>` and the role-prefixed forms; database ids are lower case.
- `records.exportCsv` (`packages/server/src/procedures/csv.ts`, feature `records.csv`) reads up
  to 50,000 rows page by page with the request's `store.list` and returns them in the response.
- Checks that see this track: `env-example` (every variable read is in `.env.example`),
  `db-access`, `frozen` (tenancy.md), `pnpm verify`.

## Requirements

- **Q32.1 The option.** `getTenantDb(tenantId, role?, opts?: { copy?: 'reporting' })` and
  `tenantDbFor(tenantId, role, env?, opts?)`. `TenantDbOptions` and the optional
  `TenantReadTx.source` (`'reporting' | 'main'`) and `TenantReadTx.asOf` (`Date`) are in
  `packages/db/src/contract.ts`. Without the option nothing changes for any caller (all existing
  tests pass unchanged). A handle made with the option has `source` and `asOf` set in every read.
- **Q32.2 Where a reporting read runs.** With the option and role `client`: on the reporting copy
  when `REPORTING_TENANT_DATABASE_URL` (database `main`) or `REPORTING_TENANT_DATABASE_URL_<ID>`
  (database `<id>`, lower-cased) names one for the tenant's database and `reportingState` says it
  is usable; else on the database itself. Any other role (`admin`, `migrator`, and any later role)
  reads the database itself. The read runs the same prologue as every tenant read (tenant set,
  time limit, and whatever later tracks add), with `statement_timeout` =
  `REPORTING_STATEMENT_TIMEOUT_MS` (default 30,000) on the copy. A test proves the routing with a
  stand-in URL whose `application_name` is `erp_reporting`.
- **Q32.3 Lag and fallback.** `reportingState(databaseId, env?)` (cache 10 s per process) as
  design 2.13: caught up → lag 0 and `asOf` the time of the check; behind → lag from the replay
  timestamp; not in recovery → lag 0; lag above `REPORTING_MAX_LAG_SECONDS` (default 300), an
  error or a refused connection → not usable, the read runs on the database itself, and one log
  line `reporting.fallback` `{ databaseId, reason }` is written (at most once per 10 s per
  database). A read cancelled by a recovery conflict on the copy runs once more on the database
  itself. `setReportingProbeForTests` lets tests force each case.
- **Q32.4 Read only by construction.** `commitChange` with a reporting handle rejects with
  `TypeError('the reporting copy is read-only')` before any statement: no audit row, no outbox
  row, nothing written anywhere.
- **Q32.5 Isolation.** The K1 cases of design 5.1 exist and pass: a reporting read of tenant A
  sees only A's rows; no tenant is left on a pooled reporting connection; admin and migrator never
  use the copy; a variable for an unused database id is never opened for another tenant; the
  fallback gives the same rows; the CSV export through the copy equals the export on the database
  itself under the caller's own policy (a hidden field stays absent, the read condition applies).
- **Q32.6 The CSV export reads the copy.** `records.exportCsv` builds its store on
  `getTenantDb(tenantId, undefined, { copy: 'reporting' })` with the request's schema, policy and
  actor; its output gains `asOf` (ISO instant, from `tx.asOf` of its first page). The file and
  every other member are unchanged. `records.importCsv` is unchanged.
- **Q32.7 Operator commands.** `pnpm db:reporting status` (`tools/db/reporting.mjs`) prints, per
  database id with a reporting variable, `configured`, `usable`, `lag` and `asOf`; it exits 0
  also when none is configured (it says so). `.env.example` lists the four variables, commented.
- **Q32.8 A real standby for one suite.** `pnpm db:replica start|stop|status`
  (`tools/db/replica.mjs`) makes and runs a hot standby of the local cluster (`pg_basebackup -R -X
  stream`, port 5434, folder `tmp/replica`, as the `postgres` system user); `stop` stops it and
  leaves nothing running. `pnpm test:replica` starts it, runs
  `packages/db/test/reporting.replica.test.ts` with the standby's URL, and stops it, also when the
  test fails. That file is excluded from the default `vitest` run in `vitest.config.ts`, so `pnpm
  test` skips nothing. In it: a reporting read runs where `pg_is_in_recovery()` is true; a write
  sent to the standby's URL is refused by PostgreSQL; a row written on the primary is read on the
  standby once `reportingState` says caught up. Suite `test:replica` in `tools/accept/suites.json`.
  If the sandbox refuses the base backup or the start, the step says so in its report, adds the
  line of design section 8 to `docs/HUMAN_TODO.md`, and the suite is recorded as not run in the
  acceptance report (never as passed).
- **Q32.9 Measured and written down.** `pnpm perf:csv` (`tools/perf/csv.ts`) records the time of a
  50,000-row CSV export with and without the reporting option on the stand-in (KR2) in
  `docs/KPI_LOG.md`. `docs/HUMAN_TODO.md` gains the TS9A lines of design section 8;
  `docs/ARCHITECTURE.md` and `docs/RUNBOOK.md` gain a section "Reporting copy" (what reads it,
  the variables, the fallback, `pnpm db:reporting status`).

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation leaks | 0; the new cases included | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| KR1 reads on a real standby | the suite passes | `pnpm test:replica` |
| KR2 CSV export of 50,000 rows through the reporting handle | recorded; at most 20 % slower than without, on the stand-in | `pnpm perf:csv` |
| K3 to K7 | not worse than `autobuild/kpi.json` at the start | `pnpm kpi:k3` to `pnpm kpi:k7` |
| Browser suite | 100 % pass, none skipped | `pnpm test:e2e` |

## What changes for people using the app

Nothing while no reporting copy is configured. With one, a large CSV export no longer slows down
colleagues; the export's answer says up to when its data reaches. No sign-out, no reload.

## Frozen clauses changed

- `docs/contracts/tenancy.md` §4.1: the added sentence of design section 6 (row TS9A). Record line
  in `docs/DECISIONS.md` (`pnpm contract:record`) and an independent review. No frozen test is
  expected to change; if `tenant-context.test.ts` fails because of the new parameter, it is
  changed under the same record line.

## Out of scope

- Report exports of T10B on the copy (track TS9C), stored totals (TS9M, TS9B, TS9C).
- Interactive reads (lists, totals, search, print of a record) on the copy.
- Replica URLs in the database registry of TS6A; replicas in other regions.
- Creating the hosted read replica (owner, `docs/HUMAN_TODO.md`).

## Decisions taken by default

- An option of `getTenantDb`, not a new export (design 2.13).
- Only the `client` role uses the copy; the copy's URL carries `erp_client`'s credentials on the
  replica (a Neon read replica serves the primary's roles).
- Lag above 300 seconds, or any error, means: read the database itself; the export never fails
  because the copy is missing.
- The real-standby suite runs outside `pnpm test`, through `pnpm test:replica`.

## Step outline

Tier and effort are suggestions. Fable reviews the one step that changes the way into tenant data.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TS9AS01 | The reporting option in `@erp/db` | build | `TenantDbOptions`, `source`, `asOf` in `contract.ts`; `loadReportingUrls` in `env.ts`; `packages/db/src/reporting.ts` (`reportingState`, cache, probe seam); the pool choice and the read-only refusal in `tenant-db.ts`; exports in `index.ts`; `packages/db/test/reporting.test.ts` (routing by `application_name`, roles, `source`, `asOf`, refusal, no tenant left on the connection); `tenancy.md` §4.1 with its record line. Proven by `pnpm test packages/db`, `pnpm test:contract`, `pnpm check` | opus, high | fable, high (isolation: a second pool into tenant data, and the tenant context) | Q32.1, Q32.2, Q32.4 |
| TS9AS02 | Fallback, retry, status command | build | The fallback cases and the log line, the recovery-conflict retry (injected error), `tools/db/reporting.mjs` and script `db:reporting`, `.env.example` lines, tests. Proven by `pnpm test packages/db/test/reporting.test.ts`, `pnpm db:reporting status`, `pnpm check` | opus, medium | opus, high | Q32.3, Q32.7 |
| TS9AS03 | The CSV export reads the copy | build | `csv.ts` builds its store on the reporting handle; `asOf` in the output schema of `packages/api-contract/src/contract/records.ts`; `packages/server/test/csv-reporting.test.ts` (same file as on the database itself, `asOf`, fallback). Proven by `pnpm test packages/server/test/csv`, `pnpm test packages/server/test/csv-reporting.test.ts` | opus, medium | opus, high | Q32.6 |
| TS9AS04 | A local hot standby | build | `tools/db/replica.mjs`, scripts `db:replica` and `test:replica`, the exclusion in `vitest.config.ts`, `packages/db/test/reporting.replica.test.ts`, suite `test:replica` in `tools/accept/suites.json`. Proven by `pnpm test:replica` (or the recorded refusal of Q32.8) and `pnpm db:replica status` showing nothing running afterwards | opus, high | opus, medium | Q32.8 |
| TS9AS05 | Isolation cases | harden | The K1 cases of design 5.1 in `packages/db/test/security/` and `packages/server/test/isolation/`. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, high | Q32.5 |
| TS9AS06 | The cost of an export on the copy | build | `tools/perf/csv.ts`, script `perf:csv`, the row in `docs/KPI_LOG.md`. Proven by `pnpm perf:csv` | sonnet, medium | none | Q32.9 |
| TS9AS07 | Integration | build | The dev stack and the e2e environment set `REPORTING_TENANT_DATABASE_URL` to the stand-in (`tools/dev/lib.mjs` or the playwright environment), so the browser suite exports CSV through the copy; any repair the full run shows. Proven by `pnpm verify`, `pnpm test:e2e` (servers stopped afterwards) | sonnet, high | opus, medium | Q32.6 |
| TS9AS08 | Acceptance: run and record | accept | `pnpm accept:run --only verify,test:e2e,test:replica,check:selftest,frozen:reviewed,kpi:k1,kpi:k2 --strict`, then `pnpm kpi:k3` to `pnpm kpi:k7` compared with the start; `node tools/checks/findings.mjs --closed TS9AS08` | sonnet, medium | none | all |
| TS9AS09 | Documents | docs | Added lines only: `docs/ARCHITECTURE.md` and `docs/RUNBOOK.md` ("Reporting copy"), `docs/HUMAN_TODO.md` (design section 8, TS9A lines), `docs/HOWTO.md` (how a heavy read uses the copy), `docs/BUILD_REPORT.md` | sonnet, high | none | Q32.9 |

Order and dependencies: TS9AS02 and TS9AS03 need TS9AS01; TS9AS04 needs TS9AS01; TS9AS05 needs
TS9AS02 and TS9AS03; TS9AS06 needs TS9AS03; TS9AS07 needs TS9AS03 and TS9AS04; then TS9AS08 and
TS9AS09.
