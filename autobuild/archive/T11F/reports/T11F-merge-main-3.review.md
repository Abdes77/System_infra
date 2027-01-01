# Review of T11F-merge-main-3 (merge commit 41ba16ad3, main 406ae9800 into T11F)

Independent review (docs/REQUIREMENTS.md section 12); the reviewer did not see the work.
Branch `claude/final-build-t11f-a`, HEAD `41ba16ad3`. Nothing committed, nothing pushed; the
changes below are in the working tree.

**Verdict: ready to merge, with the working-tree changes of this review committed.** One real
fault was found and repaired (finding 1). The four repairs of the merge hold and are tested. Two
tests for moved record types were added; the behaviour was right.

## Findings

### 1. Automatic deletion without the ops store mailed customers a deletion day it could not keep (medium, repaired)

Item 7 of the task and COORDINATION section 7 ("a new feature stays off and says so").
`autoDeletions` (`packages/server-admin/src/lifecycle/auto.ts`) did not look at the ops store. In
production without `OPS_S3_BUCKET` (the owner's item 2.T11F-1, not done yet) the hourly part made
an operation for every closed tenant 7 days before its day and mailed the notice to its billing
user. On the day the deletion cancelled the Stripe subscriptions in `check`, then ended `no_store`
in `retain`. After the 24 hour pause for a failed deletion the part made a new operation, with a
new notice (the idempotency key is per operation). So a closed tenant got a deletion notice about
every 8 days and was never deleted. The automatic deletion starts with this merge.

Repair: without an ops store the part leaves out steps 3 and 4 (no operation, no notice) and
reports `skipped: 'no_store'`, as `archiveSlice`, `exportExpiry` and `retainedExpiry` do. Steps 1
and 2 (dating a closed tenant, cancelling a stale waiting deletion) need no store and still run.
New seam `store` in `AutoDeletionsDeps`. `tenants.delete` by staff is not changed.

- `packages/server-admin/src/lifecycle/auto.ts`
- `packages/server-admin/test/lifecycle/auto.test.ts`, case "makes no deletion and sends no notice
  without an ops store, and says so; with one it goes on" (the seam, then the product's own store
  under `APP_ENV=production`). Without the guard it fails: `units: 2` instead of 0.
- `docs/ARCHITECTURE.md` (one sentence in "Automatic deletion"), `docs/DECISIONS.md` (one line at
  the end).

### 2. Moved record types had no lifecycle test (no fault; two tests added)

Read and run: deletion and export take the generated tables by catalog and are right.

- `packages/db/test/lifecycle/purge-moved.test.ts` (target `moved`, in `pnpm verify`):
  `purge_order` names both generated tables and the three tables of 3301 once each;
  `purgeTenantBatch` on the admin role empties A's generated table, its two column rows, its dirty
  row and its placement in state `created`; every row of B stays, also the one planted in A's
  table. The same placement deleted directly as `erp_admin` is refused `RECORD_TYPE_DELETE`, so
  the test fails if the function stops running as the owner.
- `packages/server-admin/test/lifecycle/export-moved.test.ts` (in `pnpm verify`): the real export
  runner, its tenant rows read on `moved` through the `source` seam with `tenantDbFor`. The archive
  holds the tenant's one row of its generated table, its placement and its two column rows; B's
  table is listed with count 0 and no entry; `record_type_move_dirty` is left out; no id of B and
  no row of B is anywhere in the archive, also not the one planted in the tenant's table. The
  source hides the generated tables of other test files, which come and go on `moved`.

Both ran together with `packages/db/test/generated` and the K1 file `record-type-moves.test.ts`.

Main's other new tenant tables (`import_schedules`, `network_policy`, `ai_conversations`,
`ai_messages`, `country_pack_entities`, `inbox_widget_sessions`, `inbox_wa_templates`, the three
of 3301) each have a row factory in `packages/db/test/tenant-rows.ts`; `purge.test.ts` and the
slow `purge-all`, `delete-all` and `export-full` plant every table and pass. The tables on which
`erp_admin` has `SELECT` only are purged by the owner function and read by the export.

### 3. The batch purge and the snapshot export follow a route cached for 60 s, without `hosting.enter` (low today, not changed; for the track that builds the tenant move)

`purgeTenantBatch` (as main's `purgeTenantData`) is one statement on the pool of
`databaseIdOf(tenant)`, cached up to 60 s, and does not pass `hosting.enter`, which is what moves
a transaction of `getTenantDb` to the new database. If `platform.tenants.database_id` changed
within those 60 s, the purge would run on the tenant's previous database. It deletes only rows
with that tenant's id there (the function filters on `tenant_id` and sets `app.tenant_id` under
forced row security; `packages/server/test/isolation/lifecycle.test.ts`), never another tenant's.
But it could answer 0 for tables whose rows are in the new database, and a deletion that ends
inside the window would leave them and still write its certificate. `purgeOrder` takes the
database from the cursor (read live in `check`), the batch from the cache: two sources.
`snapshotTenantDb` has the same shape for an export from a branch.

Nothing on main changes the database of an existing tenant (only
`tools/db/prune-test-tenants.mjs`, a test tool), so this cannot happen today. The mover must
refuse a tenant with an open lifecycle operation, or the purge must pass `hosting.enter` first.
Not changed: it is the pattern of `purgeTenantData`, and TS6B and TS6D hold these files.

### 4. `tenants.delete` without a store cancels the Stripe subscriptions before it ends `no_store` (low, not changed)

`check` cancels them, `retain` is the first phase that asks for the store. No row and no file is
removed (`delete.test.ts`, "fails with no_store before anything is removed when production has no
ops store"). The tenant is closed and staff asked for its deletion, so the cancel is wanted.

### 5. An export lists the generated tables of every tenant of the database (low, not changed)

The catalog walk is per database, so the manifest of a tenant names the `rt_m_<40 hex>` tables of
the other tenants with count 0 (a hash of tenant and type id, no content), and each such table
costs an export two read transactions and a checkpoint and a deletion one purge call. Main's own
export did the same before the merge, and design part-33 2.3 says the catalog walk is used. A note
for TS10 when many types are moved.

### 6. Smaller remarks (info, not changed)

- After a deletion the tenant's generated table stays as an empty table, and its rows in
  `hosting.tenants` and `meta.generated_migrations` stay: main's rule, as the report says.
- A link made for a tenant in the last moments of its deletion writes a log row that
  `purge_tenant` then removes without a retained copy; `platform.staff_audit` keeps the record.
- When the registry cannot be read, the two parts rules of `alert-rules.ts` throw (they write and
  resolve nothing) instead of falling back to the environment as the archive does. That matches
  the file's own header.
- The guard's self-test "reports an unlisted call of each opener" does not list
  `purgeTenantBatch`; the guard's two patterns have it and an unlisted call fails the first case.
- The report says the slow command ran 24 files and 238 tests. The command named in the task runs
  20 files without this review's two (22 files, 182 tests now). All pass; the builder probably ran
  more folders.

## Checked and found right

**1. Lists of databases, pools.** Every `datedPartsDatabaseIds()` is awaited (`archive.ts`,
`alert-rules.ts`, `branch.ts`); none is left synchronous in `packages`, `apps` or T11F's tools.
`archiveRuns`, `archiveSlice` and the alert rules take the registry; the archive falls back to the
environment when the registry cannot be read and reports it (new case in `archive.test.ts`).
`purgeOrder` and `purgeTenantBatch` open with `openTenantPool` and `tenantStatement` (case 5c of
`sealed-path.test.ts`: a database only the registry names). Deletion, retained rows, the archive
copy and the live export read through `getTenantDb`. The environment alone is read in two places,
both on purpose: `sourceOf` (a snapshot read reaches only a database the environment names) and
the migrator's `finishArchiveRuns` (main's `pnpm db:migrate` and `pnpm db:parts` are also
environment only). Main's changes to files both sides touched are all there; `exportTenant` and
`exportResponse` have no user left; main's `MOVE_NOTES` in `export-delete.test.ts` is kept.

**2. The tenant's log row.** `tenants.export`: the row is committed before the operation is made,
so a row that cannot be written leaves no operation for the tick. `exportLink` and `archiveLink`:
`logLink` before `signGet`; a throw leaves no link. A deleted tenant: `exportLink` answers
expired, `archiveLink` links its retained file and writes nothing. Taken out (the call in
`export.ts` and both calls in `lifecycle.ts`): 8 cases of `logged.test.ts` fail. `signGet` is
called in `procedures/lifecycle.ts` only. The other T11F procedures read platform rows only; the
local download route serves only a signed token. Permissions: the contract's `adminProcedure(...)`
lines are the same as on T11F, and against main only T11F's are added. A closed tenant exports and
links, each with its row (probed with a temporary test, removed).

**3. `exportSourceFor`.** No fallback to `NEON_PROJECT_ID` for another database; `sourceOf` also
asks that the environment names the database. With `sourceOf` weakened, `branch.test.ts` fails
("reads live without a project of its own, and when the environment does not name the database").
The changed expectation (`b` without its own project is `live`) is right and recorded.

**4. Isolation.** New queries: `logLink` (one platform row by id), `unreachedArchiveRuns`
(platform, migrator tool). The log rows go through `commitChange` on `getTenantDb`. See finding 3
for the cache.

**6. Frozen contracts and tests.** Frozen file changed by the merge:
`/home/user/System_infra/docs/contracts/tenancy.md` (sha256 `7d524467…`, a merge of T11F's
`8d39085f…` and main's `3551e7cf…`). Against main it differs by exactly T11F's sentence in clause
1.7 and its sentence in 2.5. No file under `packages/*/test/contract` differs from main.
`node tools/checks/frozen.mjs --reviewed` exits 0. `tools/accept/suites.json`: 100 suites, none of
either side dropped, no `minPassed` changed, no timeout raised (five take the lower of both
sides, seven are lowered). `tools/verify.mjs`, `tools/checks` and `.github` equal main. No test
file of either side deleted, no `skip` added. The changed tests (`parts-cli`, `branch`,
`export-delete`, `stack.slow`, `export-support`) follow changed behaviour. K3 and T11F-KL5 read
`missed` in `autobuild/kpi.json` and `docs/BUILD_REPORT.md`.

**7. Start-up.** `opsStore()` is read at use, never at load; the local route is not mounted in
production. See findings 1 and 4.

`THIRD_PARTY.md`: the merge and this review copy nothing.

## Commands

| Command | Result |
| --- | --- |
| `pnpm typecheck` | exit 0 |
| `pnpm lint` | exit 0 |
| `pnpm check` | exit 0 |
| `node tools/checks/frozen.mjs --reviewed` | exit 0, 53 files |
| `pnpm test` on server-admin `lifecycle`, `tenant-access`, `export-delete`, `cron`; db `lifecycle`, `generated`, `dated`, `registry`; server `isolation/record-type-moves`, `isolation/lifecycle` | exit 0: 45 files, 559 tests |
| `ERP_SLOW_TESTS=1 pnpm test packages/server-admin/test/lifecycle packages/db/test/lifecycle` | exit 0: 22 files, 182 tests |
| `pnpm kpi:k1 --gate` | exit 0: 0 leaks, 3,043 cases, tables 106 of 106, procedures 250 of 250, jobs 54 of 54 |

Not run, as asked: `pnpm verify`, `pnpm test:e2e`. All runs were after the last edit. No process
and no worktree is left; `autobuild/kpi.json` is unchanged.

## Changed by this review

- `packages/server-admin/src/lifecycle/auto.ts`
- `packages/server-admin/test/lifecycle/auto.test.ts`
- `packages/db/test/lifecycle/purge-moved.test.ts` (new)
- `packages/server-admin/test/lifecycle/export-moved.test.ts` (new)
- `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`
