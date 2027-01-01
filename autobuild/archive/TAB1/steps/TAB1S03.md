# TAB1S03 · Tables of both homes

## Outcome

Migrations `4300_experiments.sql` (platform) and `4301_tenant_experiments.sql` (tenant) make the tables of the test engine, and every list of the repository that must know a new table knows them.
After the start of a test nobody, not even a wrong program, can change what is being tested; events can only be added; a subject has at most one open test.

## Read

- autobuild/steps/TAB1-common.md
- docs/HOWTO.md: "Add a migration", "Add a tenant table", "Add a table that names a tenant outside schema tenant", and rules 2 to 4 of "How to add a definer function" (they hold for a trigger function with a `search_path` too)
- packages/db/migrations/tenant/0110_launch_staff_access.sql (append-only rights), 3721_schedule_holds.sql, 0003_purge_tenant.sql; platform/3600_inbox_routes.sql, 0002_platform_tables.sql lines 145 to 190 (a guard trigger)
- packages/db/test/schedule-tables.test.ts (the shape of the test); tenant-rows.ts and tenant-tables.test.ts where they name `schedule_calendly` and `staff_access`; client-role.extras.json
- packages/server-admin/src/procedures/delete.ts lines 85 to 150; test/export-delete/export-delete.test.ts where it names `inbox_routes` or `email_sends`; src/restore/outside.ts

## Owns

- packages/db/migrations/platform/4300_experiments.sql, packages/db/migrations/tenant/4301_tenant_experiments.sql (new)
- packages/db/test/experiments-tables.test.ts (new); added entries in packages/db/src/tenant-tables.ts (three, `keep`: a test and who saw which version is a record of what happened outside), packages/db/src/schema/{platform,tenant}.ts, packages/db/test/{tenant-rows.ts,tenant-tables.test.ts,client-role.extras.json}
- added lines in packages/server-admin/src/restore/outside.ts (`platform.experiment_switches`, `platform.experiment_index`: `keep`) and src/procedures/delete.ts (both), with the export-delete test

## Do not change

- packages/db/test/contract/**, docs/contracts/** (nothing of them needs a change here: `erp_client` gets no right on a platform table); the stories of TAB1S02

## Interfaces

Times `timestamptz`, ids `uuid`, JSON `jsonb`. Every text has a length check, every closed list a check. No foreign key.

**`platform.experiments`**: `id` pk, `key` (null, else unique, ≤ 120), `kind` (≤ 80, `^[a-z][a-z0-9_.:]*$`), `subject` (1 to 200), `name` (1 to 200), `delivery` (`drawn`, `outside`), `watched_by` (`engine`, `kind`),
`state`, `versions`, `stages`, `goals` (JSON lists), `forecast` null, `min_days`, `max_days` int, `limits_rev` int null, `waived text[]` default `{}`, `waived_by` uuid null, `waived_rev` int null, `winner` (`a` to `d`) null,
`outcome` (the eight of `Outcome` in packages/experiments/src/types.ts) null, `outcome_code` (≤ 80) null, `origin` (`ai`, `staff`, `kind`), `staff_id` uuid null, `started_at`, `intake_until`, `watch_from`, `watched_until`, `ended_at` null,
`rev` int default 1, `created_at`, `updated_at` default now(). Checks: `draft` exactly when `started_at` is null; `intake_until` set exactly when `started_at` is; `ended` exactly when `ended_at` is set and exactly when `outcome` is. A draft's shares are stage 1 of `stages`; the start sets its `from`.
Unique index on `(kind, subject)` where `state in ('running','waits','watching')`; index for the list `(created_at desc, id desc)`; index on `(ended_at)` where not null.

**`platform.experiment_units`**: pk `(test_id, unit)`, `unit` (1 to 120), `version`, `stage` int ≥ 1, `share` int 0 to 10,000, `counted` bool default true, `user_id` uuid null (of a visitor: the first person that took the row over), `seen_at`, `goals_done` int default 0
(how many goals, in the order of `afterHours`, are read), `due_at` null. Index `(test_id, due_at)` where `due_at is not null`; index `(user_id)` where not null.

**`platform.experiment_events`**: `id` pk, `test_id`, `event` (≤ 40, `^[a-z_]+$`), `detail` jsonb default `{}` (codes and numbers, ≤ 4,096 bytes), `origin` (`ai`, `staff`, `kind`, `watch`), `staff_id` null, `at` default now(). Index `(test_id, at, id)`.

**`platform.experiment_switches`**: `scope` pk (`all`, `kind:<kind>`, `tenant:<id>`), `tenant_id` null (set exactly for `tenant:<id>` and equal to it), `off` bool, `reason` (3 to 500), `set_by` uuid, `at`.

**`platform.experiment_index`**: pk `(tenant_id, test_id)`, unique `(test_id)` (a test belongs to one tenant), `kind`, `state`, `outcome` null, `rev`, `updated_at`. One row per tenant test, so that staff find it. No figure, no name, no content, no subject. Index on `(tenant_id)` where the state is open; index for the list `(updated_at desc, test_id)`.

**`tenant.experiments`, `tenant.experiment_units`, `tenant.experiment_events`**: the same with `tenant_id` first in every key and index, unique `(tenant_id, key)`; units without `user_id`; each `tenant_fn.protect`.

**Guards.** Trigger functions `platform.experiments_guard()` and `tenant_fn.experiments_guard()` (`before update`): once `old.started_at` is set they refuse (`errcode = 'restrict_violation'`) a change of `kind`, `subject`, `goals`, `key`, `started_at`, of the number of versions
and of any version's `key`, `ref` or `content`; `droppedAt` and `dropCode` may change. `…experiment_events_guard()` (`before update or delete`): an update is always refused, a delete unless the current user owns the table (`tenant_fn.purge_tenant` runs as the owner and deletes a tenant's rows). Rights: both app roles lose UPDATE and DELETE on both event tables.

## Done when

- `pnpm db:migrate`, `--target test` and `--target split` exit 0; a second run applies nothing
- `pnpm test packages/db`, `pnpm test packages/server-admin/test/restore packages/server-admin/test/export-delete` and `pnpm test packages/server/test/isolation/tables.test.ts packages/server/test/isolation/client-role.test.ts` pass
- `experiments-tables.test.ts` has: each check with a value that breaks only it; the unique index over every open state; each guarded field changed after the start (refused, as the app role and as the migrator) and before it (allowed); an event: update refused for both app roles and for the migrator; delete refused for both app roles, allowed for the owner of the table, because `purge_tenant` runs as the owner; `purge_tenant` removes all three tables of a tenant with events and
  leaves another tenant's; a second tenant sees nothing. `pnpm test:split packages/db/test/experiments-tables.test.ts` passes too
- `pnpm check:migrations`, `pnpm check:frozen` and the three phases exit 0; `git diff` shows no change under test/contract or docs/contracts
- one full `pnpm verify` exits 0; the report has `Verify: exit 0 in <n> s`, `Rule 14:`, `Settled details:`, `For later steps:`

## Out of scope

- The definer functions (TAB1S04), the staff permission migration 4302 (TAB1S09), totals, limits and applies (other tracks). No review follows this step: TAB1S11 reviews it with the others, so describe every right you grant or revoke in the report.
