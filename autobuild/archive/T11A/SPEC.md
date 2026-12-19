# Spec of track T11A: the dated audit log and outbox

Work group S5 of `docs/plan/ROADMAP.md` (first half), part 11 of `docs/plan/BUILD_ORDER.md`. The
design is `docs/design/part-11.md`: sections 2.1 to 2.8, 3.1, 4.1, 5 (T11A), 6 (T11A), 8, 9, 10.
Where this spec names a table, function or file without its full shape, the shape is there.
Requirement ids `Q11.1` to `Q11.19`; step ids `T11AS01` and so on; tenant migrations `1120` to
`1123`; online step `1150`. Branch `claude/final-build-t11a`.

Words: a **dated table** is split into **parts** by ranges of its `id` (a UUID version 7 from
`newId()`, whose first 48 bits are milliseconds); the **default part** catches any other id.
The **flag** is the row `logs` of `lifecycle.settings`: `legacy` or `v2`.

## Where the track starts

- Track T02A is merged: `tenant.jobs_done`, `jobs.*`, `@erp/jobs` (`defineJob`,
  `defineSchedule`, `runJobsUntilIdle`), the transaction limits (5 s in API processes, 30 s in
  workers), the admin cron route `/api/internal/cron` with its drain, the staff worker
  `apps/admin/server/worker.ts`, and these statements that name the outbox:
  `packages/db/src/write-path.ts` (`INSERT_AUDIT`, `INSERT_OUTBOX`, `markEventDone`,
  `settleEvents`, `failEvent`), `packages/db/src/outbox.ts` (`processOutbox`),
  `packages/jobs/src/run.ts`, `packages/jobs/src/enqueue.ts` (`cancelJob`), the rebuild,
  `@settle`, and the staff procedure `jobs.retry`. The planner first compares section 10 of
  `docs/design/part-02.md` with the code and follows the code.
- `tenant.audit_log` and `tenant.outbox` (`packages/db/migrations/tenant/0002_base_tables.sql`)
  are single tables with key `(tenant_id, id)`; `audit_log` is insert-only for `erp_client`,
  select and insert for `erp_admin` (tenancy §5.3). Every save writes one audit row and at
  least one outbox row through `commitChange`. Nothing ever deletes either.
- `packages/server-admin/src/procedures/audit.ts` reads `tenant.audit_log` ordered by `at desc,
  id desc`. The export (`export.ts`) and `tenant_fn.purge_tenant` find tables from the catalog.
- Frozen tests that name these tables: `packages/db/test/contract/write-path.test.ts` (lines 17
  and 20 read them after a commit), `rls-catalog.test.ts`, `sql-isolation.test.ts`,
  `client-role.test.ts`.
- Track T00's guard is in place (`pnpm contract:record`, `node tools/checks/frozen.mjs
  --reviewed`, `--gate` on KPI commands, `pnpm accept:run --only … --strict`).

## Requirements

- **Q11.1 Schema and flag.** Migration `1120_lifecycle_schema.sql` creates schema `lifecycle`
  with `lifecycle.settings` and `lifecycle.dated_tables` (rows of design 3.1), schema
  `tenant_time`, and `tenant_fn.uuid7_floor` and `tenant_fn.uuid7_time`, with exactly the grants
  of design 3.1. The flag is `v2` on a database whose `tenant.audit_log` is empty at migration,
  else `legacy`. A test proves `uuid7_floor(t) <= id < uuid7_floor(t + 1 ms)` for ids made by
  `newId()` at time `t`.
- **Q11.2 The dated tables.** Migrations `1121_audit_log_v2.sql` and `1122_outbox_v2.sql` create
  the parents with the columns, types, defaults and key of the old tables (a test compares them
  column by column), partitioned by range of `id`, their indexes and default parts, protected,
  with the grants of design 3.1. Row factories and `client-role.extras.json` lines are added.
- **Q11.3 Maintenance function.** `1123_dated_parts.sql` creates
  `tenant_fn.dated_parts_maintain(p_from)` and `tenant_fn.dated_parts_status()` (design 2.5,
  3.1) and calls the first. After any call: months from `p_from` (or the current month) to 3
  ahead exist for `audit_log_v2`, days from today to 7 ahead for `outbox_v2`; every part and the
  default part is forced with its one policy; app roles hold nothing on `tenant_time`.
- **Q11.4 Attach without blocking.** A new part is created as a standalone table, protected,
  given a bounds check, attached, and the check dropped; a test runs saves of another tenant
  during a call and none waits more than 500 ms.
- **Q11.5 Outbox days are dropped.** An outbox day part older than 14 days is dropped when no
  row in it has `processed_at is null and attempts < 10`, at most two per call; one pending row
  keeps the part (reported `kept`) and it stays forced.
- **Q11.6 Overflow.** Rows in a default part whose ids belong to a part being created are moved
  into it in the same call; nothing is lost and both stay forced.
- **Q11.7 Writes follow the flag.** `commitChange` inserts the audit row and the outbox rows into
  the tables `logTables(tx)` names (design 4.1); the flag is cached 30 s per process and
  database. With `legacy` nothing changes from today.
- **Q11.8 Readers read both.** `AUDIT_LOG_SOURCE`, `outboxRow`, `updateOutboxRow`,
  `settleOutboxRows` (`packages/db/src/logs.ts`, exported from `@erp/db`) behave as design 2.3;
  every reader and updater of design 4.1 uses them; `jobs.retry` answers `event_gone` when the
  row is in neither table. A test writes events in `legacy`, flips, writes more, and every event
  is delivered once by `runJobsUntilIdle()`.
- **Q11.9 Staff audit list.** `audit.list` reads `AUDIT_LOG_SOURCE`, shows rows of both tables
  once each, keeps its keyset paging, and narrows by id range when `from` or `to` is given.
- **Q11.10 The switch step.** Online step `packages/db/online/1150_logs_switch.ts` (engine
  `packages/db/src/logs-switch.ts`) and `pnpm db:logs switch|status` behave as design 3.1: flip,
  wait 60 s, per active tenant create back months, copy in batches of 1,000, delete only rows
  with an equal twin, count `copied`, `deleted`, `mismatched`. Stopped at any point and started
  again, it finishes with every row once in the union and `mismatched` 0.
- **Q11.11 Hourly maintenance.** The admin cron route calls `maintainDatedParts(databaseId)`
  once per hour per id of `platform.databases` (job cursor `lifecycle.parts:<id>`), after its
  drain and within its budget; log line `lifecycle.parts`. `pnpm db:parts` runs it as the
  migrator.
- **Q11.12 Daily sweep.** Job `lifecycle.sweep` (queue `bulk`, feature `core`, schedule every
  86,400 s) deletes old-outbox rows and `jobs_done` rows as design 2.8, in batches of 1,000, one
  `commitChange` per batch (action `lifecycle.sweep`, event `lifecycle.swept`), `again` while
  rows remain.
- **Q11.13 The check `log-tables`.** `tools/checks/log-tables.mjs` (in `tools/checks/index.json`)
  fails on the table names of design 4.1 outside the allowed folders; fixtures prove it.
- **Q11.14 Isolation.** Every T11A case of design section 5 exists and passes, including `tenant
  job lifecycle.sweep: …`.
- **Q11.15 Frozen clauses.** The changes of design section 6 (T11A) are made, each with its
  record line and an independent review.
- **Q11.16 Rehearsal.** `pnpm rehearse:logs` (`tools/rehearse/upgrade.mjs --logs`): a database
  with flag `legacy` and seeded audit rows, load on build A, migrate, build B, A and its worker
  end, `db:online` under load. Pass: KL1.
- **Q11.17 Documents.** `docs/ARCHITECTURE.md` (dated tables, the flag, the sweep),
  `docs/RUNBOOK.md` (the switch after the release; `db:parts`; what `kept` and overflow mean),
  `docs/HOWTO.md` ("Add a dated table"), `docs/HUMAN_TODO.md` (design section 8, T11A),
  `docs/BUILD_REPORT.md`; added lines only.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation leaks | 0; every tenant table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade under load | 0 failed of at least 5,000 | `pnpm kpi:k4 --gate` |
| KL1 logs switch under load | 0 failed of at least 5,000; 0 audit rows lost or doubled; 0 events lost; `mismatched` 0 | `pnpm kpi:logs --gate` |
| KL2 save time | p95 of a save with `v2` at most 10 % above `legacy` (200 saves each) | `pnpm kpi:logs --gate` |
| K3, K5 to K7 | not worse than `autobuild/kpi.json` at the start | `pnpm kpi:k3`, `pnpm kpi:k5` to `pnpm kpi:k7` |
| Browser suite | 100 % pass, none skipped | `pnpm test:e2e` |

`pnpm kpi:logs` is `tools/kpi/logs.mjs`, suite `kpi:logs` of `tools/accept/suites.json`; it
writes KL1 and KL2 into `autobuild/kpi.json` and `docs/KPI_LOG.md`.

## What changes for people using the app

Nothing visible. Saves are not paused at any moment. Staff see the audit list as before.

## Frozen clauses changed

`docs/contracts/tenancy.md` §1.4, §1.5, §1.7, §2.3, §5.1 to §5.4, and
`packages/db/test/contract/write-path.test.ts` (its two read queries cover both tables), with the
wording of design section 6. Each change has a record line in `docs/DECISIONS.md` and an
independent review.

## Out of scope

- Archiving audit months and dropping them (T11F); deletion and export (T11F).
- `tenant.record_versions`, `tenant.command_log`, `platform.usage_daily` (design 2.6).
- Dropping or renaming `tenant.audit_log` or `tenant.outbox`; changing `tenant_fn.purge_tenant`.
- Alerts about parts (T11F adds the rules).

## Decisions taken by default

- Closed tenants are not copied; their old rows stay and are read through the union.
- The flag is per tenant database, not per tenant.
- The sweep runs for active tenants only; a closed tenant's old outbox leaves with its deletion.
- Old-table rows with an id that is no UUID version 7 are copied into the default part.
- Dropping an outbox day part is the clean-up S5 asks for, not a dropped table; T11AS02 writes
  one line in `docs/DECISIONS.md` saying so (design 2.5).
- If a frozen test other than `write-path.test.ts` fails because of the new tables, it is changed
  under its own record line in the step that met it, and the reviewer is told.

## Step outline

Fable is used only for the independent reviews of the isolation changes. No design step: the
forks are decided in the design.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T11AS01 | Schema, flag, dated tables | build | `1120`, `1121`, `1122`; row factories; extras lines; tests (columns equal, `uuid7_floor` bounds, grants). Proven by `pnpm db:migrate`, `pnpm test packages/db/test/dated`, `pnpm test:contract` | opus, high | fable, high (isolation) | Q11.1, Q11.2 |
| T11AS02 | The maintenance function | build | `1123`; `maintainDatedParts`, `datedPartsStatus`; `pnpm db:parts`; tests of create, attach under load, drop and keep, overflow, forced after error. Proven by `pnpm test packages/db/test/dated-parts.test.ts` | opus, high | fable, high (isolation: owner function, security switched off inside it) | Q11.3 to Q11.6 |
| T11AS03 | Writers and readers | build | `packages/db/src/logs.ts`; `write-path.ts`, `outbox.ts`, `packages/jobs` and `jobs.retry` on the helpers; `audit.ts`; the frozen-test change and tenancy §1, §2.3, §5 with record lines; tests in both flag states. Proven by `pnpm test packages/db packages/jobs packages/server-admin`, `pnpm test:contract` | opus, high | fable, high (isolation: the write path) | Q11.7 to Q11.9, Q11.15 |
| T11AS04 | The switch step | build | `logs-switch.ts`, `1150_logs_switch.ts`, `pnpm db:logs`; tests (stop and resume at each stage, equality delete, a tenant created meanwhile). Proven by `pnpm test packages/db/test/logs-switch.test.ts`, `pnpm db:online` | opus, high | fable, high (isolation: the migrator copies and deletes) | Q11.10 |
| T11AS05 | Hourly maintenance and daily sweep | build | The admin cron call, job `lifecycle.sweep` with its schedule, tests. Proven by `pnpm test packages/server/test/background packages/server-admin` | opus, medium | opus, high | Q11.11, Q11.12 |
| T11AS06 | Check `log-tables` | build | The check, fixtures, entry in `index.json`. Proven by `pnpm check`, `pnpm check:selftest` | sonnet, high | none | Q11.13 |
| T11AS07 | Isolation hardening | harden | The cases of design section 5 (T11A), the job case. Proven by `pnpm kpi:k1 --gate` | opus, high | opus, high | Q11.14 |
| T11AS08 | Integration: rehearsal and measurement | build | `pnpm rehearse:logs`, `tools/kpi/logs.mjs`, suite `kpi:logs`; the whole stack with the switch. Proven by `pnpm kpi:logs --gate`, `pnpm kpi:k4 --gate`, `pnpm test:e2e` | opus, high | opus, medium | Q11.16, KL1, KL2 |
| T11AS09 | Acceptance: run and record | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:logs --strict`, then `pnpm kpi:k3`, `pnpm kpi:k5` to `pnpm kpi:k7` compared with the start | sonnet, medium | none | all |
| T11AS10 | Documents | docs | Q11.17 | sonnet, high | none | Q11.17 |

Order: T11AS02 needs T11AS01; T11AS03 needs T11AS01; T11AS04 needs T11AS02 and T11AS03;
T11AS05 needs T11AS02 and T11AS03; T11AS06 may run after T11AS03; T11AS07 and T11AS08 come after
every build step.
