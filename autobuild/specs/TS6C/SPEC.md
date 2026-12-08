# Spec of track TS6C: the worker, the nightly copies and the capacity tick follow the registry; idle dedicated databases sleep

Part 30 of `docs/plan/BUILD_ORDER.md` (groups that wait for a trigger), work group S6 of
`docs/plan/ROADMAP.md`. The design is `docs/design/part-30.md` (sections 2.12, 2.14, 2.15, 3.4,
4.3, 5.3, 6.2); it holds the exact names. Step ids `TS6CS01` to `TS6CS08`. Migration: platform
`3020`; no online step. Branch `claude/final-build-ts6c`.

Words: the *registry* is `platform.databases` (track TS6A); a database *sleeps* when nothing
queries it and its host suspends its compute; a *touch* is the API's note that a dedicated
database was written to.

## Where the track starts

Tracks TS6A, T02A and T01C are merged.

- From TS6A (design 4.1): `tenantDatabaseIds({ kinds, states, role })`, `databaseUrl`,
  `openTenantPool`, `listDatabases`, `platform_api.databases_list()` (with `touched_at`), the
  column `platform.databases.touched_at`, sealed credentials per role, the target `multi`.
- From T02A (`docs/design/part-02.md`, section 10 and 4): `packages/db/src/queue.ts`
  (`openQueue`), `packages/jobs` (worker, dispatcher `dispatchOnce`, drain pass, registry),
  `apps/worker`, the role `erp_dispatch` and its URLs, the admin cron route
  (`/api/internal/cron` in the admin API), `runJobsUntilIdle`, `job_cursor_get/set`.
- From T01C (`docs/design/part-01.md`, 2.9 and 4.8): `tools/backup` (`pnpm backup:run`,
  `pnpm backup:verify`, `BACKUP_DATABASES` as `name=url` pairs, the `file` store), the role
  `erp_backup`.

The first thing the planner does is compare these names with the code; where a name differs,
the code is right and the briefs map it.

## Requirements

- **Q30.40 Touch.** Platform migration `3020_database_activity.sql` adds
  `platform_api.database_touch(p_database_id text)` (design 3.4), executable by `erp_client` and
  `erp_admin`, listed in `client-role.extras.json`, with its row in tenancy §3. After a committed
  write transaction on a database of kind `dedicated`, `inTenantTransaction` calls it at most
  once per 60 s per process and database, after the commit, without waiting, and a failure only
  logs `db.touch_failed`. A test: a write on a shared database calls nothing; two writes within
  60 s on a dedicated one call it once; a failing call does not fail the write.
- **Q30.41 The worker follows the registry.** `openQueue({ databaseId })` resolves the `dispatch`
  credential through the registry. The worker and the drain pass keep one queue per id of
  `tenantDatabaseIds({ role: 'dispatch' })` (kinds `shared` and `dedicated`), refreshed every
  60 s: a new registry database gets a queue without a restart; a retired or disabled one loses
  it. A `restore` database never gets one. Test on target `multi` with `b` added to the registry
  while the worker runs: a job of a tenant in `b` runs within 70 s.
- **Q30.42 Idle dedicated databases sleep.** The rule of design 2.15 in
  `packages/jobs/src/sleep.ts`: after 10 minutes without a claimed pointer and without a newer
  `touched_at`, the dispatcher reads the earliest `run_at` of `jobs.due` once and stops querying
  that database until that time or a newer `touched_at` (platform list read every 10 s). Shared
  databases never sleep. Log lines `db.sleep` and `db.wake` with the database id and the reason.
  KDB9 (`packages/jobs/test/sleep.test.ts`, fake clock and a statement counter on the database):
  0 queries to a sleeping database; woken by its due time and by a touch within 10 s; every
  pointer due while it slept runs after the wake.
- **Q30.43 Capacity.** `databaseCapacityTick()` in
  `packages/server-admin/src/databases/capacity.ts`, hourly in the admin cron route (cursor
  `databases.capacity`): for each `active` shared or dedicated database, `size_bytes` from
  `pg_database_size(current_database())` as `erp_admin` and `size_measured_at`; a dedicated
  database whose `touched_at` is older than its last measure is skipped; a shared database at
  90 % of `max_tenants` or `max_bytes` gets `accepts_new = false` and the log line
  `db.capacity_full`; nothing sets it back. A test with a statement log: the tick reads no table
  of schema `tenant`.
- **Q30.44 Nightly copies of every database.** `BACKUP_DATABASES=registry` with
  `BACKUP_PLATFORM_URL` makes `pnpm backup:run` copy the platform database and every registry
  database of kind `shared` or `dedicated` in state `active` or `draining`, with the `backup`
  role's credential (environment or sealed). `pnpm backup:verify --registry` exits 1 when one of
  them has no copy younger than 26 hours, naming it. Tests with the `file` store on target
  `multi`.
- **Q30.45 Isolation cases.** The cases of design 5.3 pass: no queue on a `restore` database;
  `database_touch` changes only `touched_at` of a dedicated row; the capacity tick touches no
  tenant table; no pointer lost across a sleep. K1 0 leaks.
- **Q30.46 Documents.** Added lines only: `docs/ARCHITECTURE.md` (the worker over the registry,
  sleeping databases, the capacity tick, the backup registry mode), `docs/RUNBOOK.md` ("A
  dedicated database is asleep", "Open a closed shared database to new tenants again", the
  backup registry mode), `.env.example` (`BACKUP_PLATFORM_URL`), `docs/HUMAN_TODO.md` (the
  backup job switched to `BACKUP_DATABASES=registry` once databases are registered).

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0; every tenant table and procedure covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K3 list page | not worse than at the start (the touch is after the commit and throttled) | `pnpm kpi:k3` |
| K4 requests failed during an upgrade | 0 of at least 5,000 | `pnpm kpi:k4 --gate` |
| K5, K6, K7 | not worse than at the start | `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` |
| KDB9 sleep | 0 worker queries after 10 idle minutes; awake within 10 s of a touch; 0 pointers lost | `pnpm test packages/jobs/test/sleep.test.ts` |

## What changes for people using the app

Nothing for shared databases. A tenant with a dedicated database may wait about a second
longer on the first click after a long idle time while the database wakes. Staff: the size
column of the Databases page fills (TS6B's page, when merged).

## Frozen clauses changed

| File | Clause | Step |
| --- | --- | --- |
| `docs/contracts/tenancy.md` | §3, one row: `database_touch(database_id text)` | TS6CS01 |

With a `- CONTRACT` line and the review report of the step.

## Out of scope

- Teaching the hourly loops of parts 6 and 11 to skip a sleeping database (design 2.15 and
  section 11: a known cost).
- Moves (TS6D), restores (TS6E), creating databases and the staff page (TS6B).
- The alert rule for a closed database (TS6D, with part 11's alerts).

## Decisions taken by default

- Only dedicated databases sleep, after 10 minutes; the API's touch is throttled to once a
  minute per process and database (design 2.15).
- The capacity tick closes a shared database to new tenants at 90 % and never opens it again by
  itself (2.12).
- The nightly copy wakes a sleeping database once a day; accepted.

## Step outline

Tier and effort are suggestions. "Review" is the step's independent review by an agent that
did not see the work. No step builds on Fable. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TS6CS01 | Touch | build | Platform `3020`; `platformApi().databaseTouch`; the throttled call in `tenant-db.ts`; `client-role.extras.json`; tenancy §3 row with a record line; `packages/db/test/registry/touch.test.ts`. Proven by `pnpm db:migrate` twice, the test, `pnpm test:contract`, `pnpm kpi:k4 --gate` | opus, medium | opus, high | Q30.40 |
| TS6CS02 | Queues per registry database | build | `openQueue({ databaseId })`; the worker's and the drain pass's queue map with the 60 s refresh; `packages/jobs/test/registry-databases.test.ts`. Proven by `pnpm test packages/jobs/test packages/db/test` | opus, high | opus, high | Q30.41 |
| TS6CS03 | Sleep | build | `packages/jobs/src/sleep.ts` in the dispatcher and the drain pass; log lines; KDB9 test. Proven by `pnpm test packages/jobs/test/sleep.test.ts` | opus, high | opus, high | Q30.42 |
| TS6CS04 | Capacity tick | build | `packages/server-admin/src/databases/capacity.ts`, its entry in the admin cron route, `packages/server-admin/test/databases/capacity.test.ts` (with a statement log). Proven by the test | sonnet, high | opus, medium | Q30.43 |
| TS6CS05 | Nightly copies of every database | build | `tools/backup` registry mode, `backup:verify --registry`, tests with the `file` store on `multi`. Proven by `pnpm test tools/backup` | opus, medium | opus, medium | Q30.44 |
| TS6CS06 | Isolation cases | test | The cases of design 5.3; repairs. Proven by `pnpm kpi:k1 --gate` and the tests named above | opus, medium | opus, high | Q30.45 |
| TS6CS07 | Acceptance: run and record | accept | The commands of "A track is finished when" (`autobuild/CHAIN.md`) and the KPI table above through `pnpm accept:run` with the suites this track adds to `tools/accept/suites.json` (`sleep`, `worker-registry`, `backup-registry`); K3, K5, K6, K7 read once | sonnet, medium | none | all |
| TS6CS08 | Documents | docs | The added lines of Q30.46 | sonnet, medium | sonnet, medium | Q30.46 |

Order: TS6CS01 first; TS6CS02 after it; TS6CS03 after TS6CS02; TS6CS04 and TS6CS05 after
TS6CS01 (independent of the worker steps); TS6CS06 after TS6CS03 and TS6CS04; then TS6CS07 and
TS6CS08.
