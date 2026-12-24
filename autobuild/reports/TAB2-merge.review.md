Model: fable

# TAB2 merge of TAB1 finished with main (a15299b63): independent review

Reviewer did not see the work. Parents: af7090a31 (TAB2), 3f1acce9 (TAB1 finished, with main);
merge base 854f2429d. Subject: tenant isolation and permissions of staff access, and whether the
merge lost anything of either side there. Reviewed 24 December 2026, 07:34 to 07:43 UTC.

## Verdict

Pass. No high or medium finding. The merge lost nothing of either side in the files looked at.
One low finding (a stale table in docs/ARCHITECTURE.md) was repaired with a test; the repair is in
the working tree, not committed.

## Findings

1. Low, repaired. `docs/ARCHITECTURE.md` (table of accesses of `staffTenantDb`) named only
   `experiments.list`, `get`, `events` in the row `tests_read`; after the merge `report` and
   `forecast` write that row too. Cause: the merge added the two procedures to the code, the tests
   and docs/DECISIONS.md, not to this table, and nothing checked the table.
2. Low, not repaired (described). The source guard of `logged.test.ts` proves the order inside
   `lookInto` and that `noteStaffRead` and `staffTenantDb` are each called in one place, but not that
   every reading handler of `procedures/experiments.ts` goes through `lookInto`. A handler that
   called `opened(...)` alone (log row, no record of the look) passes `logged.test.ts`; it is caught
   by the behaviour tests instead (mutation below: 7 failures in `figures-permissions.test.ts` and
   `permissions.test.ts`). Same before the merge on main; not weaker, only noted.
3. Low, note. The loop "none of the four opens a tenant" checks `baseline`, `figures`, `report`,
   `store`, not what `figures.ts` imports (`measure.ts`, `pace.ts`, `walk.ts`). No gap follows: the
   first case of the guard scans every file of `src/` for an unlisted opener, and none of the three
   has one (read).

## Question 1: `experiments.report` and `experiments.forecast`

- Order: both handlers call `refOf` (ids only), then `lookInto`: `featuresOf` (platform
  `tenant_runtime`, no tenant database), `opened` = `staffTenantDb(..., 'tests_read',
  staffProcessRole())`, which commits the tenant's row through `commitChange` before it hands the
  database out, then `noteStaffRead`, then the read on that same database
  (`tenantReportAndFigures`, `readTenantTest`, `tenantBaselineOf`; `packages/server/src/experiments`
  holds no `getTenantDb`). Proven by `figures-permissions.test.ts` ("opens the tenant only after
  the log row", seam `write`/`opened`).
- Fail closed: a failing log row gives 500, `opened` never called, nothing in the tenant or the
  staff audit, and the body holds no figure, tenant id, host, test id or kind key (also for a test
  id the tenant does not have). A failing half of the record of the look (`tenant`, `staffAudit`)
  gives 500 without a figure, ten at once included.
- Permission: both are `adminProcedure('experiments.read')` in the contract; `permissions.test.ts`
  holds the exact map of the ten procedures; `support` has `experiments.read`, not `manage`.
- Other paths in TAB2's code: none. `server-admin/src/experiments/{baseline,figures,measure,pace,
  report,totals,walk,store}.ts` and `src/revenue/*` import only `authDb`, `platformApi`,
  `SqlRunner` types and Stripe helpers; they read `platform.*`, `auth.subscription` and Stripe.
  `delete.ts`'s last reading (`storeRevenueBeforeDelete`) reads Stripe invoices and
  `platform.revenue_entries`, not the tenant database; `purgeTenantData` stays the one listed
  exempt entry. The fleet parts: `revenue` (Stripe and platform), and the two new steps of
  `experiments` (`dueUnitsStep`, `verdictsStep`: platform tables). `apps/admin` and the other staff
  packages hold no opener; TAB2 changed nothing in `apps/admin`.

## Question 2: the tests changed in the merge

- `logged.test.ts`: importers of `experiments/` are exactly `fleet/alert-rules.ts`,
  `fleet/tick.ts`, `procedures/experiments.ts` (exact, sorted); the imports of the procedure file
  are exactly the four; `alert-rules.ts` imports exactly `figures.ts`; each of the four files must
  exist and hold no opener. Stricter than before (one file checked then). `report` and `forecast`
  are in `CASES` (`tests_read`, `client`), in the admin-role case and in the fail-closed case
  (`tried` 3 to 5). Nothing weaker or vacuous.
- `figures-permissions.test.ts`, `figures-procedures.test.ts`, `permissions.test.ts`: the tenant's
  rows are now named exactly (`OPENED`, `LOOK`), status stays `toBe(500)`/`toBe(200)`; the
  concurrent cases compare the sorted rows and the first row, which is right for ten at once. The
  shared mock `faulty-record.ts` has main's third fault `access` unchanged in meaning.
  `staff-tools.ts` `auditOf` orders by id.
- `playbooks/work.test.ts`: the exact list of fleet parts, with `revenue` added.
- Mutation (reverted): `experimentsForecast` opening with `opened(...)` instead of `lookInto(...)`
  fails 7 tests (4 in `figures-permissions`, 3 in `permissions`); `logged.test.ts` passes it
  (finding 2).

## Question 3: lists of both sides

For each of the seven files, every line each parent added since the merge base is in the merge,
except the counts of `tenant-tables.test.ts`, which the merge rightly recomputed (63 keep, 61
without the feed pair, 56 restore, three transient, three guard; the test passes against the
catalog). `fingerprint` of `world.ts` holds main's entries and TAB2's `platform.revenue_entries`
(with its seeded row); `tenant-rows.ts` and `tenant-tables.ts` hold `experiment_totals`;
`client-role.extras.json` holds `revenue_put` and `tenant.experiment_totals`; `platform-api.ts`
holds both sides' functions; `THREAT_MODEL.md` holds TAB2's CF-7 row among main's. The same line
check over those of the 130 files both sides changed that lie in `packages/{db,server-admin,permissions,
api-contract-admin}`, `packages/server/test/isolation*`, `packages/server/src/{experiments,
billing,auth}`: only merged imports and the recomputed counts differ.

## Repaired (working tree, not committed)

- `docs/ARCHITECTURE.md`: row `tests_read` names `report` and `forecast`.
- `packages/server-admin/test/tenant-access/logged.test.ts`: new case "docs/ARCHITECTURE.md names
  each of them in the row of its access" (every procedure of `CASES` stands in the table row of its
  access). Red against the unrepaired document (fails on `experiments.report`), green with it.

## Commands (from the repository root; `pg_ctlcluster 16 main start`: already running)

| Command | Exit |
| --- | --- |
| `npx vitest run packages/server-admin/test/tenant-access/logged.test.ts packages/server-admin/test/experiments/{figures-permissions,figures-procedures,permissions}.test.ts` (94 tests) | 0 |
| `npx vitest run packages/db/test/tenant-tables.test.ts packages/server-admin/test/playbooks/work.test.ts` (33 tests) | 0 |
| `npx vitest run packages/server/test/isolation/client-role.test.ts packages/server/test/isolation/experiment-figures.test.ts packages/server-admin/test/export-delete/export-delete.test.ts` (47 tests) | 0 |
| mutation of `experimentsForecast`, three test files (7 failed, as wanted; reverted) | 1 |
| new case against the unrepaired document (`-t "docs/ARCHITECTURE.md names"`) | 1 |
| `npx vitest run packages/server-admin/test/tenant-access/logged.test.ts` after the repair (49 tests) | 0 |
| `npx biome check packages/server-admin/test/tenant-access/logged.test.ts` | 0 |

`pnpm verify` was not run (forbidden for this review). A first run from `packages/server-admin`
failed before any test (`ADMIN_AUTH_SECRET is not set`): the files run from the root only.

## Not looked at

- `pnpm verify`, `pnpm check`, type check, the browser suites, the whole isolation suite (only
  `client-role` and `experiment-figures` of it ran).
- The SQL of the migrations beyond this: no number stands twice in a folder, the merge deleted no
  migration of either parent and changed none of TAB2's, `4311` protects `tenant.experiment_totals`
  with `tenant_fn.protect`, `4312` revokes `revenue_of` and `revenue_workspaces_of` from public and
  grants them to `erp_admin` (read by `grep`, not run). The SQL bodies of `platform_api.revenue_put`
  and of `platform-api.ts` were not read.
- `packages/api-contract-admin/test/contract.test.ts` (changed in the merge) and any frozen
  contract test.
- The other files of the merge outside staff access: `apps/client`, offline, playbooks, restore,
  `.github`, `autobuild/*`.
- Whether the staff UI (`apps/admin`, `blocks-staff`) shows report and forecast correctly.
- The error body of a 500 beyond what the tests assert.
