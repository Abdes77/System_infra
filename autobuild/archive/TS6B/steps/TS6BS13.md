# TS6BS13 · Staff procedures `databases.list` and `databases.update`

**Where this step stands.** `main` (b97228fce, with TS6A, TS7A, TS10A and T12G) and track T11F are merged into this branch, and TS6BS01, 02, 06, 07 and 08 are built; files, names and signatures below were checked in this checkout at a909c34c5 (23 December 2026). Where the code differs all the same, the code wins and the difference goes under "Deviations".

## Outcome

Staff can see the registry and change its non-secret settings through the staff API (Q30.30; design 4.2, 5.2). **No screen is built** (Q30.31 stays deferred, owner's rule of 9 December 2026); its line is already in `autobuild/UI_DEFERRED.md`: repeat it in your report.

## Read

- packages/server-admin/src/procedures/plans.ts lines 1 to 170 (the pattern: one transaction with the row locked, `conflict`, the audit row in it), base.ts, index.ts (`implemented`, line 123 on); packages/server-admin/src/tenant-access.ts lines 1 to 45; packages/server-admin/src/audit.ts lines 1 to 80 and 195 to 269 (`context.audit.record(conn, { target, detail })`)
- packages/api-contract-admin/src/roles.ts; packages/api-contract-admin/src/contract.ts lines 1355 to 1412 (`fleet`, `alerts`, `isolation`) and its last 40 lines (`adminContract`); packages/api-contract-admin/test/contract.test.ts lines 285 to 330
- packages/server-admin/test/fleet/permissions.test.ts, packages/server-admin/test/coverage.test.ts lines 55 to 150 (its list of the write side gets `databases.manage` and `databases.read`); docs/HOWTO.md "Add a staff permission"
- packages/db/migrations/platform/3000_database_registry.sql, 3002_database_placement.sql (`databases_state_guard` raises `DATABASE_IN_USE`), 3010_database_versions.sql

## Owns

- packages/server-admin/src/procedures/databases.ts, packages/server-admin/test/databases.test.ts (new); procedures/index.ts, audit.ts (`databases.list` in `READ_ONLY_PROCEDURES`)
- packages/api-contract-admin/src/roles.ts, contract.ts, index.ts and test/contract.test.ts; packages/i18n/locales/en.json (`permissions` of namespace `admin`: label and description of the two names) and ar-XB.json (`pnpm i18n:test-language`)
- the lists of expected names in packages/server-admin/test/coverage.test.ts and packages/server-admin/test/staff-roles/** (two added names); docs/DECISIONS.md (new lines at the end)

## Interfaces

- `STAFF_PERMISSIONS` gains `databases.read` and `databases.manage`, after `fleet.read` and `alerts.manage`; held by `owner` only, `STAFF_ROLES.support` unchanged, so no migration.
- `databases.list`: `adminProcedure('databases.read')`, no input, output `{ rows: [{ id, kind, host, region, state, acceptsNew, maxTenants, maxBytes, tenants, sizeBytes, sizeMeasuredAt, touchedAt, schema: { status, applied, latest, migratedAt } | null, note }] }` by id, every state. Times are ISO strings or null; `maxBytes` and `sizeBytes` numbers; `tenants` counts the
  `platform.tenants` rows of any status (what the guard counts). `provider_ref` is not returned.
- `schema` comes from `platform.database_versions` (null without a row). The API bundle has no migration files, so `status` compares rows: the reference is the row with the highest `applied` (ties: the newest `migrated_at`); equal `files_sha256`: `ok`; fewer files: `behind`; else `changed`.
- `databases.update`: `adminProcedure('databases.manage')`, input `{ id, acceptsNew?, state?: 'active' | 'draining' | 'disabled', maxTenants?, maxBytes?, note? }` with at least one change, `maxTenants` 1 to 2,147,483,647, `maxBytes` 1 to `Number.MAX_SAFE_INTEGER`, `note` at most 500 characters (`storableText`); output `{ ok: true }`.
  One transaction of `authDb('admin')`: the row `for update` (unknown id: `VALIDATION`, `unknown_database`), the checks, the update with `updated_at`, and `context.audit.record(tx, { target: 'database:<id>', detail: { before, after } })` with the changed fields only.
  `CONFLICT` with reason `DATABASE_IN_USE` when the guard raises it (disabling a database that serves tenants); `DATABASE_NOT_READY` for any change of state, or `acceptsNew: true`, while the row is `preparing` or `retired` (only `pnpm db:create` and `pnpm db:databases` move those), with one exception: `preparing` to `disabled` is allowed, so that staff can take a creation that broke off out of the release
  (design 2.9; `pnpm db:create` then refuses that id for good);
  `DATABASE_BEHIND` when a `disabled` database is set `active` or `draining` and its schema status is not `ok`: `--all` leaves disabled databases out, so the operator first runs `pnpm db:migrate --database <id>`.
- **Track T12G's rule** (docs/ARCHITECTURE.md, "Staff access to a tenant database"): a staff request that opens a tenant database, or links to a file of a tenant's data, first writes a row in that tenant's log through `staffTenantDb`. These two do neither: they read and change rows of `platform.databases`, `platform.database_versions` and a count of `platform.tenants`, and no tenant's data. So the verdict is exempt, no `staff_access` value is added, and `platform.staff_audit` holds the update. procedures/databases.ts names no tenant opener, not even in a comment: the guard of logged.test.ts reads the source and must pass unchanged. A size or a schema version is never read from the tenant database itself; that would fall under the rule.
- A lost connection is answered by the app (`SERVICE_UNAVAILABLE`, 503, before a transaction; 500 inside one): do not catch it.
- Never select from `platform.database_credentials` (`erp_admin` holds nothing there).

- Nothing is created at a real host and no live key is used: unset `NEON_API_KEY` in every command you run.
- A new test file that creates or migrates a database is named `*.slow.test.ts` (docs/HOWTO.md, "Add a dated table"), so `pnpm verify` stays under its limit; run it with `ERP_SLOW_TESTS=1 pnpm test <file>`. The gate runs every one of them and fails when a named file did not run.
- No message, log line, thrown error or stack carries a URL, a password or a key; an error of this code is a fixed sentence with ids, role names and an SQLSTATE or HTTP status at most, without `cause`.
- The shared test database holds rows of other tests in `platform.databases` (`dbflt…`, `rgflt…`: up to 129, `active`, without a credential; autobuild/FINDINGS.md, TS6A-F6). Never assert on a whole list or a count there, and never run a command over every registry database there.

## Tests (`databases.test.ts`)

On the shared test platform database: rows with ids and a region of the file's own and `accepts_new` false, so that no other test's tenant is placed there; removed in `afterAll` (versions and credentials first). `databases.list` answers the rows of other tests too: look only at the file's own rows, and never at the number of rows or at who stands first. Other tests see these rows: since TS6BS09 and TS6BS09a no reading command and no fleet rule stops on a row without a usable URL. If one does, repair that command's list, never this test. Both outputs; the three schema statuses and null (only this file writes `platform.database_versions` rows there, so its own row with the highest `applied` is the reference); each field; each conflict, with nothing changed and no audit row; `preparing` to `disabled`; the guard with a real tenant row; one audit row per update with before and after; the staff matrix: 401 without a session, the owner passes, `support` and a role
with `databases.read` alone are refused `update` with 403, a role without either is refused both; every answer of the file (errors too), as text, holds neither `postgres://` nor `postgresql://` nor `v1.`, with a sealed credential stored for one of the rows.

The refusal of every state change of a `retired` row must stay, with a test on a row that also holds the mark `removing` in `provider_ref`: a begun removal skips the looks inside the database, so such a row must never come back into use (review of TS6BS10a). The staff row lock and the condition are in the UPDATE itself, as `setDatabase` in packages/db/src/registry-write.ts does.

## Done when

- `pnpm verify` exits 0: one full run to its end (about 27 minutes here: start it in the background with its output in `.tmp/`, wait for it), and the report has the line `Verify: exit 0 in <seconds> s`. A reviewer who changed
  anything does the same and writes that line into the review report; one who changed nothing starts it with `No changes needed.`
- `node autobuild/steps/ts6b-checks.mjs tests packages/server-admin/test/databases.test.ts:16 packages/server-admin/test/coverage.test.ts packages/server-admin/test/staff-roles/matrix.test.ts packages/server-admin/test/staff-roles/roles.test.ts packages/server-admin/test/staff-roles/main-permissions.test.ts packages/db/test/platform/staff-roles.test.ts packages/api-contract-admin/test/contract.test.ts packages/server-admin/test/tenant-access/logged.test.ts` prints ok
- `pnpm kpi:k2 --gate` exits 0
- docs/DECISIONS.md has lines `- TS6BS13: …` for the verdict under T12G's rule, the status compared between rows, `preparing` to `disabled`, `DATABASE_NOT_READY` and `DATABASE_BEHIND` (all beyond design 4.2)
- the report has the line for the deferred page, and `git status --short` names nothing under `apps/`

## Out of scope

The page (deferred), creating or removing a database from the console, sizes and `touched_at` (TS6C fills them), alerts. Rule 14: no search.
