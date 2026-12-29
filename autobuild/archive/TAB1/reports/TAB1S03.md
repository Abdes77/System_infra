STATUS: DONE

# TAB1S03 Tables of both homes

Verify: exit 0 in 1308 s

## Done when

1. `pnpm db:migrate`, `--target test`, `--target split`: on newly made databases `ok, 148 / 148 / 230 file(s) applied`, exit 0; the second run of each: `migrate: ok, 0 file(s) applied`.
2. - `pnpm test packages/db`: 108 files, 3055 tests passed.
   - `pnpm test packages/server-admin/test/restore packages/server-admin/test/export-delete`: 15 files, 145 tests passed.
   - `pnpm test packages/server/test/isolation/tables.test.ts packages/server/test/isolation/client-role.test.ts`: 2 files, 397 tests passed.
3. `packages/db/test/experiments-tables.test.ts` passes, and also with `pnpm test:split` (run there together with the frozen sql-isolation test: 2 files, 130 tests passed). It runs in schema `platform` and in every tenant database, and has:
   - each check with values that break only it. The conditions of all checks of the table are read from the catalog and worked out for each bad row: exactly the named one is false, and the insert fails with that constraint's name. A check without a case fails the test. The values at the limits are accepted.
   - the unique index over all nine pairs of open states, also when a draft is started;
   - each guarded field changed after the start (in `running`, `waits`, `watching`, `ended`) as each app role and as the migrator: `23001`; before the start: allowed. What may change in a started test does.
   - an event: update refused for both app roles (`42501`, no right) and for the migrator (`23001`); delete refused for both app roles, allowed for the owner of the table. A superuser, who holds every right but is not the owner, is refused both: this proves the guard behind the rights. On `platform` the only app role that can sign in to the table is erp_admin; that erp_client has no right there is read from the catalog.
   - `purge_tenant` removes all three tables of a tenant with three events and leaves the other tenant's rows; a third tenant sees nothing, and a row that names another tenant is refused.
   - besides: rights, keys and indexes from the catalog, no foreign key, the columns, checks and guards of the two homes compared with each other, and the Drizzle definitions of the five platform tables compared with the catalog.
4. `pnpm check:migrations`: `migrations ok: 148 migration files`. `pnpm check:frozen`: `frozen ok: 53 frozen files match the manifest`. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `git diff --stat -- packages/db/test/contract docs/contracts tools/contract-frozen.json` is empty.
5. One full `pnpm verify`: the line at the top.

## Rights granted and revoked

- No `grant` in either migration. Everything comes from the default privileges of 0001 and is then narrowed.
- `platform.experiments`, `experiment_units`, `experiment_switches`, `experiment_index`: erp_admin holds SELECT, INSERT, UPDATE, DELETE; erp_client holds nothing.
- `platform.experiment_events`: `revoke update, delete … from erp_client, erp_admin`; erp_admin keeps SELECT and INSERT, erp_client holds nothing.
- `tenant.experiments`, `tenant.experiment_units`: both app roles hold SELECT, INSERT, UPDATE, DELETE, under row-level security (`tenant_fn.protect`).
- `tenant.experiment_events`: the same revoke; both app roles keep SELECT and INSERT, under row-level security.
- The four guard functions run with the rights of the caller, not of the owner (no `security definer`), with a fixed `search_path` that ends in `pg_temp`. Nobody was granted EXECUTE; a trigger needs none.
- New lines in `client-role.extras.json`: the three tenant tables with exactly those rights.

Rule 14: nothing generic (tables, rights and triggers of this platform); nothing searched, copied or added.

Settled details:

- Of a version of a started test only `droppedAt` and `dropCode` may change. The brief names `key`, `ref` and `content`; any other field is refused as well. Versions are compared by their place, so their order is fixed too.
- Checks the brief does not name, with the limits `checkTest` has: 2 to 4 versions, 1 to 4 goals, at least one stage, each entry an object; `min_days` from 1 and `max_days` not below it; an event's `detail` is an object; `waived` at most 4,096 bytes as PostgreSQL writes it (its text length check); `goals_done` not below 0.
- `experiment_switches.at` and `experiment_index.updated_at` default to now(). `experiment_index.state` may be `draft`; its `kind`, `state` and `outcome` have the checks of `experiments`.
- `detail` is measured as PostgreSQL writes JSON (a blank after `:` and `,`), so a little more than `JSON.stringify` gives.
- Restore: the three tenant tables are `keep`; the two platform tables that name a tenant are `keep`, and `deleteTenant` removes their rows.
- `docs/DECISIONS.md` has the line TAB1S03.

Deviations:

- `tenant_fn.experiment_events_guard()` refuses one kind of update with `42501` instead of `restrict_violation`: moving an event to another tenant. The frozen test sql-isolation.test.ts (docs/contracts/tenancy.md 2.4) asks that code of every tenant table, for the owner too, and a `before` trigger runs ahead of row-level security. An update is still always refused. `platform.experiment_events_guard()` has no such case.
- `packages/db/test/tenant-tables.test.ts` counts the kinds of all tables: `keep` went from 38 to 41 and from 36 to 39, for the three new tables.

For later steps:

- Refusals a store must translate: `23505` with constraint `experiments_open_idx` is `subject_busy`; `23505` with `experiments_key_key` is a key that has a test already; `23001` is a guard. For a story's `tamper`, `refused` is `23001` (`kind`, `subject`, `goals`, `ref`, `content`) or `42501` (`event_update`, `event_delete` in an app role).
- A start sets `state`, `started_at` and `intake_until` in one update; an end sets `state`, `ended_at` and `outcome` in one update. In two updates the checks refuse the first.
- `outcome` stays null until the test is `ended`: a test that is `watching` after an apply holds only its `winner`.
- Not guarded by the database: `id`, `stages`, `min_days`, `max_days`, `intake_until`, a step back in `state` between started states, and the deletion of a started test or of its units (both app roles hold DELETE on them, erp_client only in schema `tenant`). The store has to keep these; TAB1S11 may want to look at the deletion.
- Drizzle names, in both schema files: `experiments`, `experimentUnits`, `experimentEvents`; in platform.ts also `experimentSwitches`, `experimentIndex`.
- Row factories for a started test, a unit and an event are in `packages/db/test/tenant-rows.ts`.

Skipped: none.
