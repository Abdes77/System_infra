# TAB3S02a · Tables of modes, limits, applies and touches, and two functions to read them

## Outcome

Migrations `4320_experiment_policy.sql` and `4321_experiment_policy_functions.sql` (platform) and `4322_tenant_experiment_applies.sql` (tenant) hold what the brake of the test engine needs to remember: the mode and the hard limits of each kind with their history, what a test put into use, and which acts a limit refused. A tenant's process has no right on the platform tables and reads them through two functions only. This step needs nothing of the tracks TAB1 and TAB7: none of their files or tables is named, only ids are stored. **It is built weeks before the code that uses it, and an applied migration is not edited: every column, length and default below is meant exactly.**

## Read

- autobuild/steps/TAB3-common.md
- docs/HOWTO.md: "Add a migration", "Add a tenant table", "Add a table that names a tenant outside schema tenant", "How to add a definer function" whole, "How to change a frozen contract"
- packages/db/migrations/platform/3600_inbox_routes.sql; packages/db/migrations/tenant/0110_launch_staff_access.sql (append-only rights), 3721_schedule_holds.sql
- packages/db/test/schedule-tables.test.ts and schedule-routes.test.ts (the shape of the tests); tenant-rows.ts and tenant-tables.test.ts lines 85 to 165; client-role.extras.json; contract/platform-api.test.ts lines 1 to 35 and 155 to 175
- packages/db/src/contract.ts lines 580 to 640; packages/db/src/platform-api.ts lines 1 to 60 and the wrappers of `inbox_route_*`
- packages/server-admin/src/procedures/delete.ts lines 85 to 150; test/export-delete/export-delete.test.ts where it names `inbox_routes`; src/restore/outside.ts
- packages/server/test/isolation-inputs/platform-api.ts (the entries of `inbox_route_claim`, `tenant_runtime`, `module_setting_presets_of`); packages/server/test/isolation/client-functions.test.ts where it names `schedule_route_claim`; world.ts where it names `inbox_routes`

## Owns

- the three migrations; packages/db/test/{experiment-policy-tables,experiment-policy-functions}.test.ts (new)
- added entries in packages/db/src/tenant-tables.ts (`experiment_applies`: `keep`, because a restore must not forget what a test put into use), packages/db/src/schema/{platform,tenant}.ts, packages/db/src/{contract,platform-api}.ts, packages/db/test/{tenant-rows.ts,tenant-tables.test.ts,client-role.extras.json}, the isolation inputs, client-functions.test.ts, world.ts
- added lines in src/restore/outside.ts (`platform.experiment_touches`: `keep`) and src/procedures/delete.ts of packages/server-admin, with the export-delete test
- packages/db/test/contract/platform-api.test.ts: **only** the two names in the list `FUNCTIONS`; tools/contract-frozen.json by the command; a record line in docs/DECISIONS.md

## Interfaces: the tables

Times `timestamptz`, JSON `jsonb`. Every text has a length check, every closed list a check. No foreign key. `kind` everywhere ≤ 80, `^[a-z][a-z0-9_.:]*$`. **Every limit code and every code of an undo is 1 to 80 characters**, because it ends up in `outcome_code` of a test, which holds 80. Name every constraint and index after its table (`experiment_kinds_…`).

**`platform.experiment_kinds`**: `kind` pk (a kind, or `family:<family>` with one of `plan`, `price`, `offer`, `text`, `site`, `automation`), `mode` (`staff_first`, `ai_applies`) null (none stored: the family or the default decides), `limits` jsonb object default `{}` (code → value, at most 16 KB), `limits_rev` int default 0, `confirmed_at`, `confirmed_by` uuid (both null or both set), **`rev` int default 0** (0: nobody saved anything yet; a row that only a lock made reads like no row), `updated_at`. A `family:` row holds no limits: `{}`, `limits_rev` 0, not confirmed.

**`platform.experiment_limit_history`**: pk `(kind, limits_rev)`, `limits` jsonb, `by` uuid, `reason` (3 to 500), `at` default now(). Insert only.

**`platform.experiment_applies`**: `id` uuid pk, `test_id` uuid null, `kind`, `subject` (1 to 200), `version` (1 to 200: the key `a` to `d` for a version of a test, else its ref), `before` jsonb, `after` jsonb (each at most 64 KB), `by` (`ai`, `kind`, `staff`, `watch`), `staff_id` uuid null (set exactly for `staff`), `reason` (1 to 500), `at` default now(), and all null at first: `undone_at`, `undone_by` (`ai`, `kind`, `staff`, `watch`), `undone_staff_id` uuid, `undo_refused_at` timestamptz, `undo_code` (1 to 80), `undo_reason` (1 to 500). `undone_at` and `undone_by` are set together; `undone_staff_id` exactly for `undone_by` `staff`; `undo_code` is set exactly when `undone_at` or `undo_refused_at` is; `undo_reason` only with `undo_code`. `undo_refused_at` without `undone_at`: the last undo was refused at that time, because something else was in use; it stays when a later undo works. **Unique `(test_id)` where not null**: a test applies once. Index `(kind, subject, at desc)`.

**`platform.experiment_touches`**: pk `(kind, test_id, version, code, day)`, `test_id` uuid not null (the test; without an open one the tenant's id, and for a thing of the platform the nil uuid), `version` (`a` to `d`), `code` (1 to 80), `day` date, `tenant_id` uuid null, `count` int8 ≥ 1, `last_at`. Index `(tenant_id)` where not null; index `(last_at)`.

**`tenant.experiment_applies`**: as the platform's with `tenant_id` first in key, unique and index; `tenant_fn.protect`.

**Rights.** `erp_client` holds none on the four platform tables. `erp_admin` gets the four verbs through the default privileges of 0001, so take away by name: UPDATE and DELETE on the history; DELETE on `platform.experiment_kinds` and `platform.experiment_applies` (whether something was applied, and every undo, hangs on that row). On `tenant.experiment_applies` both app roles lose DELETE; `purge_tenant` runs as the owner. `experiment_touches` keeps DELETE for the deletion of a tenant.

## Interfaces: the functions

`revoke … from public`, then `grant execute` by name to `erp_client, erp_admin`; `stable`, no dynamic SQL, no table or column name as an argument.

- **`experiment_policy(p_kind text)`** returns `(kind, mode, limits, limits_rev, confirmed bool, rev)`: the row of `p_kind` when there is one, and every `family:` row, in one statement, so that the caller sees one state of the list and decides the family in code. Never who confirmed, a reason or the history. Wrapper `experiment_policy(kind): Promise<ExperimentPolicyRow[]>`.
- **`experiment_touch_counts(p_tenant uuid, p_test uuid, p_since date)`** returns `(version, code, refused int8)`: the sums from `p_since` on, only of rows whose `tenant_id` is `p_tenant` and whose `test_id` is `p_test`. A null tenant answers nothing: staff read the platform's rows themselves. Wrapper `experiment_touch_counts(tenantId, testId, since)`. It is not in design 7.5: the rules need the refusals of `most` limits, the tenant's hourly job runs as the client role, and "the platform only gets the count" (Q43.306). Write this into its comment and into the record line.

In the isolation world A and B each get a touch row, and the fingerprint covers `experiment_touches` by `tenant_id = $1`. It does **not** cover `experiment_kinds`: that table names no tenant, an entry without `$1` is refused, and other test files write kinds at the same time. The input of `experiment_policy` follows `module_setting_presets_of`: the text `k1-<tenant id>` with the id swapped, because an entry with an argument must swap one; no kind can have such a name, so it answers the family rows only (say so in its comment). `return_wanted` on the tests' own tables is **not** here (the spec puts it into 4320): those tables belong to TAB1, and TAB3S02c adds it.

## Done when

- `pnpm db:migrate`, `--target test` and `--target split` exit 0; a second run applies nothing; `pnpm test packages/db` passes, `packages/db/test/security` among it. In tenant-tables.test.ts the two counts of `keep` grow by one each (39 and 37 on this branch) and their titles name TAB3
- `pnpm test packages/server-admin/test/restore packages/server-admin/test/export-delete` and `pnpm test packages/server/test/isolation/{tables,client-role,platform-api,client-functions}.test.ts` pass
- `experiment-policy-tables.test.ts` has: each check with a value that breaks only it, codes of 80 and 81 characters in all three places (the touch's `code`, `undo_code` in both applies tables); each of the five undo columns set without the ones it belongs to; the defaults (`rev` 0, `limits_rev` 0); a second apply of one test refused, two without a test allowed; each verb of each app role on each table as the paragraph on rights says; `purge_tenant` removes one tenant's applies and leaves another's; the deletion of a tenant removes its touches, those of a row without a test too, and no other row; a second tenant sees nothing. `pnpm test:split` of the file passes too
- `experiment-policy-functions.test.ts` has: a kind without a row, a family row alone, both; A's tenant id with B's test and the reverse answer no row; `p_since` on the first day; a temporary table of the caller named like one of them changes nothing
- no migration names a table of TAB1, not in a comment either (the gate searches for `platform.experiments` and the like); `pnpm check:migrations` exits 0
- `pnpm contract:record` ran, its printed line is completed and appended at the end of docs/DECISIONS.md: clause "§3, the list of platform functions", reason "tests of everything: processes of the client role check limits and count refusals", review `autobuild/reports/TAB3S07.review.md` (that step reviews this one); `pnpm check:frozen` exits 0
- the three phases and one full `pnpm verify` exit 0; the report has `Verify: exit 0 in <n> s`, `Rights:` (every right granted or taken away), `Frozen files changed:` with the full path, `Rule 14:`, `Settled details:`, `For later steps:`

## Out of scope

- `experiment_touch`, `return_wanted`, `experiments_open` (TAB3S02c), any server code. No review follows this step: TAB3S07 reviews it with the guard.
