# TAB1 merge of main: independent review of tenant isolation and staff access

Merge commit 46e3d2b23 (parents c1002c874 = TAB1, 564ffce5f = main). Reviewed: what the merge
changed, not the track. The reviewer did not see the work.

Model: fable

## Verdict per point

1. **Records before a read or a move: one fault found and repaired (MUST).** No test of a tenant
   was shown or moved without its records, and none went on after a record failed. But the merge
   wrote TAB1's daily record of a look (`noteStaffRead`) before main's log row, and
   `noteStaffRead` opens the tenant itself. See finding 1. After the repair the order is: log row
   of the request, then the record of the day, then the read. Nothing is recorded twice in a way
   that misleads: a look leaves `staff_access.tests_read` per request and `experiments.staff_read`
   (with its notification and its `platform.staff_audit` row) once per staff member and UTC day; a
   move leaves `staff_access.tests_write`, the engine's own change with the staff id, and the staff
   audit row. Different actions, each true.
2. **Exempted openers: four right, one wrongly classed (repaired).** `close.ts` (twice),
   `steps/mend-index.ts` and `steps/upkeep.ts` are reached only from `fleet/tick.ts` (worker or
   cron route, no staff session); each change they write is a `commitChange` of its own. The
   `staff-read.ts` opener was listed as `own-change` ("committed ... before anything is read"):
   false, see finding 1; it is now `logged`. The exemptions did not loosen the guard: an entry is
   one file and one exact expression and must be met exactly once. What was missing was a guard
   that no staff procedure reaches the exempt tick units (main has one for the rollout tick); added.
3. **Changed expectations in `permissions.test.ts`: not weakened.** There were two, not three (the
   DECISIONS line miscounted; a constant was the third hunk). Both only added the new rows to an
   exact list. One thing had changed silently: the fault `tenant` of the test's mock hits every
   `commitChange`, so after the merge it failed both records at once and no longer proved either
   alone. Now split in three halves, each with exact rows during and after the fault.
4. **Refused move leaves `tests_write`; the log shows the display name: yes, that is main's rule.**
   Every access of main writes the row when the tenant is opened, whatever the answer is after
   (`logged.test.ts` accepts any status under 500 and asks for the row). A move refused before the
   tenant is opened (malformed id, `feature_off`, unknown tenant) leaves none. Main's
   `auditStaffNames` shows the display name beside every row with a staff actor, so it now shows
   beside `experiments.staff_read` too. TAB1's comment "What the tenant can read names no staff
   member" was no longer true; corrected (main's rule wins). The row and the notification
   themselves still hold no name.
5. **Shared isolation files: nothing lost, no right widened.** For 23 hand-resolved files, every
   line either side added against the merge base (dac7efae5) is in the merge, and the merge has no
   line that is in neither parent, except: the kind counts of `tenant-tables.test.ts` (46 keep, 44
   without the feed tables, 55 restore: main's 43/41/55 plus TAB1's three `keep` tables; test
   passes), the semicolon after `DATABASE_NOT_ACTIVE` in `contract.ts`, `money.packs &&` in
   `testing.ts`, and the two new accesses. `client-role.extras.json` is the union (main's two
   grants, TAB1's four). `world.ts`: TAB1's three platform tables stand in main's new fingerprint
   statement; the `owner` key works with main's literal ids. `docs/contracts/tenancy.md` is main's
   file plus TAB1's four rows of section 3; its hash in `tools/contract-frozen.json` and its
   CONTRACT record line in `docs/DECISIONS.md` (merge of 486d789e..., 3551e7cf...) match the file.
6. **Second connection inside a transaction: none introduced.** `staffTenantDb` reads the display
   name on the platform pool with no transaction open, then runs one tenant transaction whose
   `apply` asks for nothing. `experiments.ts` calls it outside every transaction. Proven by a case
   with 16 callers at once; the case fails (10 s transaction limit) when a second tenant connection
   is asked for inside the row's transaction (tried, then undone).

## Findings

1. **MUST. A look opened and read the tenant before main's log row, and told the tenant of a look
   when that row failed.** `lookInto` called `noteStaffRead` first. That function opens the tenant
   on `admin` (`getTenantDb`), reads its audit log, and on the first look of a day reads the
   tenant's configuration and the roles of its members (`tenantAdmins` -> `loadConfigInput`, an
   opener the guard names) before it commits anything; on every later look of the day it commits
   nothing at all. So: (a) a staff request read a tenant database with no `staff_access` row
   before it, against "nothing was read" of main's rule; (b) when the row then could not be
   written, the tenant already had `experiments.staff_read`, a notification to its administrators
   and the staff audit row for a look nobody had, and that row had no name beside it in the
   tenant's log (the name comes from the `staff_access` row). Proven red first: the new case in
   `logged.test.ts` found `experiments.staff_read` in the tenant after three refused reads.
   Repair: `lookInto` writes the row first (`opened(context, tenantId, 'tests_read')`), then
   `noteStaffRead`, then hands the database on. Guard entry `own-change` -> `logged`, a request
   path entry, and a source test of the order.
2. **SHOULD. No guard kept a staff procedure from the exempt tick openers.** `closeTenantTests` is
   exported from `experiments/index.ts`; a procedure calling it would open a tenant unlogged and
   the guard would stay green. Added the test (no file of `procedures/` names a tick unit or its
   files; the folder is imported by `fleet/tick.ts` and `procedures/experiments.ts` only).
3. **SHOULD. The fault test no longer told the two tenant records apart** (point 3). Repaired in
   the test's mock; three halves.
4. **MINOR. Stale comment** in `packages/server/src/experiments/staff-read.ts` (point 4) and the
   count "three expectations" in the merge's DECISIONS line. Comment corrected; a new DECISIONS
   line at the end states the count and the new order.

## What I changed

- `packages/server-admin/src/procedures/experiments.ts`: `lookInto` order; header comment.
- `packages/server-admin/src/experiments/staff-read.ts`, `packages/server/src/experiments/staff-read.ts`: comments only.
- `packages/server-admin/test/tenant-access/logged.test.ts`: entry of `staff-read.ts` is `logged`;
  request path entry; tests "writes the record of a look after the log row, in one place", "no
  staff procedure runs the units of the experiments tick", and fail closed for `experiments.list`,
  `get`, `events` on a fresh tenant (nothing in the tenant or the staff audit, then row before
  record).
- `packages/server-admin/test/experiments/permissions.test.ts`: rows in the new order
  (`[OPENED, LOOK, OPENED, OPENED]`); faults `access`, `tenant`, `staffAudit` each alone with exact
  rows; a refused move (404 leaves `tests_write`, 422 leaves nothing, a failed row makes no move
  and changes no stored test); 16 looks and moves at once.
- `docs/ARCHITECTURE.md` (TAB1's paragraph "Staff looking at a tenant's test"), `docs/DECISIONS.md`
  (one line at the end).
- No migration, no frozen contract file, no copied code, nothing under `autobuild/` but this report.

Frozen contract files the merge changed against one or both parents (none by this review):
`docs/contracts/tenancy.md` (union of both sides, record line present);
taken whole from main, TAB1 had not touched them: `docs/contracts/configuration.md`,
`docs/contracts/permissions.md`, `docs/contracts/records.md`,
`packages/config/test/contract/resolve-cases.json`,
`packages/db/test/contract/client-role.allow.json`, `packages/db/test/contract/client-role.test.ts`,
`packages/db/test/contract/write-path.test.ts`,
`packages/records/test/contract/field-types.test.ts`,
`packages/server/test/contract/preview-rights.test.ts`;
taken whole from TAB1, main had not touched it: `packages/db/test/contract/platform-api.test.ts`.
All hashes in `tools/contract-frozen.json` match (`check: frozen` ok).

## What I ran (final tree)

- `ERP_CONTRACT=1 vitest run packages/server-admin/test/experiments packages/server-admin/test/tenant-access packages/server/test/isolation/experiments.test.ts packages/server/test/experiments packages/server/test/notifications/kinds.test.ts`: 18 files, 455 tests passed.
- Before the last test-only edit, the same with `packages/db/test/tenant-tables.test.ts`,
  `packages/db/test/contract/client-role.test.ts`, `packages/db/test/contract/platform-api.test.ts`: 20 files, 1490 passed.
- `permissions.test.ts` three times in a row: green each time.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: all exit 0.
- Baseline before any change: the step's tests green (10 files, 289 tests).

## What I did not check

- The full `pnpm verify`, `pnpm test:e2e`, `pnpm test:a11y`, the split and legacy lanes.
- `world.ts` and the other shared files beyond the line comparison above and the tests named; the
  other isolation suites were not run here.
- The 2,500 other files of the merge, and anything of track TAB1 from before the merge. One thing
  seen there and left as it is: a move answers `not_found`, `wrong_state` or a `rev` without the
  daily record of a look; it now always leaves `staff_access.tests_write` first.
- Whether `commitChange` itself (main) holds a second connection; only that this merge adds none.
