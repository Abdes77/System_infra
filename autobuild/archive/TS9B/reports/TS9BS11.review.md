# TS9BS11 "Staff procedures": review

One gap in the tests repaired; no change to product code needed.

## Found

1. **Minor, repaired: the answer `CONFLICT` (reason `busy`) had no test.** A save that changes a computed value switches
   rollups off without the totals lock (`switchOffRollupsOf`), so it can come between a staff request's read and its
   write. The code maps this to `CONFLICT`, but nothing proved it. Added to `packages/server-admin/test/totals.test.ts`:
   `staff-switch: a rollup that a save switches off at the same moment is CONFLICT busy, and nothing is kept of the request`.
   It holds the row in another transaction until the request waits for it, then checks the answer, that no audit row,
   staff audit row or job is left, and that asking again holds the definition off. It passed on the code as it was.
2. **Low, not repaired (outside this step's files): the one the builder names under "Left open".** Confirmed by reading
   the code: a rollup made by the plan, switched off by staff and on again before `totals.sync` has deleted its data,
   leaves its old row `disabled`/`staff`. When the new rollup later goes away (unused, or the feature off and on),
   `planRollups` never creates that definition again; people get live totals, never wrong ones, and staff can switch it on
   by hand. Rollups with source `staff` are not affected, `planTenant` goes by the newest row. The repair is in
   `packages/records/src/rollup/plan.ts` (the newest row of a definition decides), which is protected here: a later
   step that may change that file should take it.

## Checked, nothing wrong

- Tenant boundary: every read and write goes through `getTenantDb(tenantId, 'admin')`, statements name the tenant, an id
  of another tenant is `NOT_FOUND` in all writes and changes neither tenant (own test and the isolation suite).
- Permissions: `totals.manage` is held by `owner` only, no migration; support reads and gets 403 on writes, no session 401.
- Writes: one `commitChange` each, `lockTotals(tx, 'wait')` first and rollups read again under it, `totals.sync`
  queued in the same change, staff audit row after it as `jobs.ts` does.
- `create`: each member judged by `definitionAllowed`, first wrong one named, computed fields, repeats and limits refused,
  the hash equal to the plan's.
- `rebuild` and `setEnabled`: limits, duplicates, a type that is gone, a changed schema hash, repeated "off" on the same
  row, a replaced rollup whose successor is active.
- No record value, bucket or sum in an answer, audit row, event or error.
- The deviations of the report are sound: reason `rebuild` for a replaced rollup, "off" that holds for one already off,
  no `generation`. The edits outside "Owns" are wiring or added names; no assertion was loosened.
- Reuse: no second implementation of an existing piece; nothing copied, so no `THIRD_PARTY.md` row. No screen was built.
- Frozen contract files changed by the step: none.

## Run

- `node autobuild/steps/ts9b-checks.mjs cases s11`: ok after the added test; `cases s11 legacy`: ok, run before it was added.
- The tests named under "Done when", with `packages/server-admin/test/coverage.test.ts` and
  `packages/db/test/platform/staff-roles.test.ts`: 18 files, 701 tests passed.
- `packages/server-admin/test/totals.test.ts`: 19 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok.
- The full `pnpm verify` was not run again: `autobuild/steps/TS9B-common.md` ("Reviewers") asks for it only when product
  code changed, and only a test did.
