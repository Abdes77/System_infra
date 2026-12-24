# TAB1S09 · Staff procedures, three permissions and the off switch

## Outcome

Staff can list, read, create, start, grow and stop tests of both homes and switch testing off for all, one kind or one tenant, through the admin API. Before staff see a tenant's own test the record of TAB1S09a is written; if it cannot be written, the read is refused.

## Read

- autobuild/steps/TAB1-common.md
- docs/HOWTO.md: "Add a staff permission"
- packages/api-contract-admin/src/roles.ts; contract.ts: the group `fleet`/`alerts` (from `const fleet = {`) and the export of `adminContract`; test/contract.test.ts lines 20 to 66 and 126 to 175
- packages/server-admin/src/procedures/{base,fleet,index}.ts, plans.ts lines 100 to 260, tenant-config.ts lines 30 to 115; src/audit.ts (`READ_ONLY_PROCEDURES`, `REDACTED_INPUT`, `staffAudit`); src/fleet/alerts.ts where it encodes and decodes a cursor
- packages/server-admin/src/experiments/{store,staff-read}.ts, packages/server/src/experiments/{index,tenant-store,errors}.ts
- packages/db/migrations/platform/1205_fleet_staff_permissions.sql; packages/server-admin/test/coverage.test.ts lines 80 to 160

## Owns

- packages/db/migrations/platform/4302_experiments_staff_permissions.sql (it belongs to `STAFF_ROLES.support`, which the tests compare with the rows, so it is made here and not with the tables; the migrator applies it although 4303 is applied already)
- packages/api-contract-admin/src/{contract,roles}.ts (group `experiments`, three permissions); packages/server-admin/src/procedures/experiments.ts and lines in index.ts and audit.ts; permission texts in packages/i18n/locales (en.json, and ar-XB.json by `pnpm i18n:test-language`)
- packages/server-admin/test/experiments/procedures.test.ts (new); added names in the tests that list groups, permissions or roles

## Interfaces

Permissions: `experiments.read` (owner and `support`), `experiments.manage`, `experiments.limits` (owner only; track TAB3 uses it, this track only lists it). Every procedure names the feature `admin.core`.

| Procedure | Permission | Input → output |
| --- | --- | --- |
| `experiments.list` | read | `{ scope?, tenantId?, kind?, state?, cursor?, limit? }` → `{ rows, nextCursor }`, at most 50 rows, newest first |
| `experiments.get`, `experiments.events` | read | `{ testId, tenantId?, … }` → the test with versions, stages and goals; its events, paged |
| `experiments.create` | manage | `TestInput` (goals may be left out: then `kind.goals(subject)`), `tenantId?` → `{ testId, rev }` |
| `experiments.start` | manage | `{ testId, tenantId?, rev }` → `{ rev }`; another rev: `CONFLICT`, reason `changed_since` |
| `experiments.setShares` | manage | `{ testId, tenantId?, shares, rev? }` → `{ stage, rev }` |
| `experiments.stop` | manage | `{ testId, tenantId?, reason, rev? }` → `{ rev }`; always the outcome `stopped`, the reason (3 to 500 characters) in the staff audit, a code in the event |
| `experiments.switch` | manage | `{ scope: 'all' \| 'kind:<key>' \| 'tenant:<id>', off, reason }` → the row |

- `list`: without `scope` and `tenantId` it means `platform`; `tenantId` implies `tenant` (with `scope: 'platform'` it is `VALIDATION`). Each answer is one of two shapes, told apart by `scope` in every row. A **full row** (platform tests, newest `created_at` first; one tenant's tests, after the record): id, kind, subject, name, state, outcome, shares of the newest stage, rev, created, started and ended times. An **index row** (`scope: 'tenant'` without `tenantId`, newest `updated_at` first, from `platform.experiment_index` alone): tenant id, test id, kind, state, outcome, rev, changed time; no name, subject or content, and no record is due. The cursor belongs to its shape; one of another shape is `VALIDATION`.
- For a tenant's test the handler checks the id, that the tenant exists, opens `getTenantDb(tenantId)` with the actor `{ userId: null, staffId, requestId }` and calls the tenant store, so the tenant's audit row carries the staff id; the staff audit row has the target `tenant:<id>` and the test id in its detail. A tenant without `experiments.core` is refused for `create` and `start` (`CONFLICT`, `feature_off`), not for reading and stopping.
- Writes to platform tables run in one `authDb('admin').transaction` with `context.audit.record(tx, { target })`, target `experiment:<id>` or `experiment_switch:<scope>`. `versions` and `goals` are redacted in the staff audit (`REDACTED_INPUT`): a version's content is never kept there.
- `ExperimentError` maps to `VALIDATION` (`invalid`, `unknown_kind`, `wrong_home`, with the issues), `NOT_FOUND` (`not_found`) or `CONFLICT` with the code as reason. The three reads are in `READ_ONLY_PROCEDURES`. A malformed id or cursor is `VALIDATION`.
- `rev` of `setShares` and `stop` (added by TAB1S08c to both stores): the number the caller saw, passed on to the store; another one is refused with `changed_since`, for each home a case. Without it the call goes through as before.
- `experiments.switch` for `tenant:<id>` locks the tenant's row first in the same transaction (`select … from platform.tenants … for key share`, as `experiment_index_put` does) and answers not found when there is none, so that no switch outlives a tenant that is being deleted (the deletion removes the switch rows after the tenant's row; see procedures/delete.ts and its two-session case in packages/server-admin/test/export-delete). One case.
- A switch is a row that stays (`off: false` when switched on again), and it takes effect through `platform_api.experiment_off`.

**`noteStaffRead(tenantId, staff)`** of `../experiments/staff-read.ts` (TAB1S09a) is awaited **before** a tenant's rows are read, in `list` with a `tenantId`, in `get` and in `events`. When it throws, the procedure answers an error and nothing of the test.

## Done when

- `pnpm db:migrate` for the three targets; `pnpm test packages/api-contract-admin packages/server-admin/test/experiments packages/server-admin/test/coverage.test.ts packages/server-admin/test/staff-roles packages/db/test/platform apps/admin/test/staff-catalog.test.ts` passes
- `procedures.test.ts`: every procedure for a platform test and for a tenant's test; `support` reads and is refused every write with no audit row; a role with `manage` without `limits`; 51 rows and the next page; each case of `list` above; **the switch really switches**: after `experiments.switch` for `all`, `kind:<key>` and `tenant:<id>`, `platformApi('client').experiment_off` says true for that case and false for a neighbour, and false again after `off: false`; a failing record (`noteStaffRead` throws) answers nothing of the test for `list`, `get` and `events`; no content of a version in `platform.staff_audit`, in the index or in the list over all tenants (a planted mark is searched)
- `grep -rn "Manage alerts" e2e apps packages/blocks-staff` shows no list of permissions that must grow (say in the report what you found); no screen changes
- the three phases and one full `pnpm verify` exit 0; the report has `Verify: exit 0 in <n> s`, `Rule 14:`, `Settled details:`, `For later steps:` and two `Screen:` lines (the list with one test; the off switch) with their procedures

## Out of scope

- `report`, `forecast`, `kinds.*`, `limits.*`, `decide`, `undo`, `proposals.*`. No review follows this step: TAB1S11 reviews it.

## Added after the build, for the reviewer

- `authDb` and `platformApi` share one small pool per process (4 connections, no time limit). Code inside an open transaction that asks for a second connection of that pool can hang for ever when four callers do it at once, and PostgreSQL sees no deadlock. Look for such a place in this step's handlers and in `noteStaffRead`; repair it by taking the reads or calls one after the other, with a case of at least 8 calls at once. TAB3 adds a helper `platformApiIn(tx)`: do not build it here.
