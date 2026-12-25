# Review of TADHS07: manager table, its functions, the two staff permissions (migration 4101)

The step's own work (4101, typed methods, permissions, tests) needed no change. The defect of TADHS06 that the step's
report names was real; it was repaired here in 4100, by the orchestrator's instruction for this review.

## Problems found

1. **Medium (a scan under a lock; TADHS06), fixed.** The clean-up of `platform_api.ads_pace_take` joined the old
   windows to the table. With statistics from a time of mostly old windows, or of a nearly empty table, PostgreSQL
   plans that as a scan of the whole table, while the call holds the bucket's lock. Confirmed: in a scratch database
   264 of 384 combinations of statistics, old rows, table size and warm plans read more than 300 rows, up to 16,302.
   - `packages/db/migrations/platform/4100_ads_pace.sql`: both deletes go through a cursor in the order of the index
     and delete its current row (`where current of`), which is always by address. In the same 384 combinations: 102
     rows read at most. The repair the report proposed (`ctid = any (array(...))`) was measured too: it still scanned
     in 140 of them, on tables planned while small, so it was not used.
   - What is deleted, the limit of 100 and `skip locked` are the same.
2. **Low (the same risk in the other delete of 4100), fixed.** The clean-up of `ads_alarm_note` looks for one tenant's
   rows, but no index began with the tenant, so it read the alarms of all tenants under the tenant's row lock. New
   index `ads_alarms_tenant_idx (tenant_id, day)` (also in `packages/db/src/schema/platform.ts`) and the same cursor.
   With the index and a plain delete 71 of 144 combinations still scanned; with the cursor 6, all planned on an
   empty table.
3. 4101 deletes nothing, and its updates name the primary key of a table of at most six rows: no such risk.

`docs/DECISIONS.md` has one line at its end. No assertion was loosened.

## Tests (`packages/db/test/ads-pace.test.ts`)

- "reads the old windows alone when ..." (two cases): takes statistics while the tables hold old windows only, then
  fills them with recent ones. The second case also switches the nested loop off, because the first alone passes on
  the old function when other files left 100,000 rows. The old windows of other files go first, inside the
  transaction that is rolled back, so they cannot use up the 100 of the call.
- "does not read the rows of other tenants to find its old ones" (`ads_alarm_note`).
- On the old 4100: all three fail; with 100,000 rows of others in each table the second and third still fail. On the
  new 4100: all pass, also with those rows.
- The existing case "does not read the windows of the last hour ..." keeps its assertions; only its row counter moved
  into a helper the new cases share.
- By hand: `pgbench`, 24 connections for 20 seconds, takes beside inserts and updates of old windows: 142,938 calls, no
  failed one, no error in the server log, no bucket above its maximum.

## Checked, no change needed

- 4101 against the brief: checks, lease by id, store and release only under the held id, a new credential beats an old
  refresh (also while the store waits for that write), `verified_at`, error text without row values, grants to
  `erp_client` only, the grant to `support` applied once.
- The attack cases of the brief, each present and run through `platformApi()`; `withManagerRows()`; isolation inputs;
  `client-role.extras.json`; row CF-8 of `docs/THREAT_MODEL.md`; labels; `OWNER_BY_DEFINITION` in both places.
- No copied file, no new dependency, no secret. No frozen contract file changed, by the step or by this review.

## Remaining limits

- The lookups by primary key in `ads_pace_take` can, like any query, be planned as a scan while the table is nearly
  empty, and a session keeps that plan until the next automatic analyze. Not measured, not changed.
- 4100 changed in place: any other database that applied the earlier file must be rebuilt, as the brief says.

## Commands, after the last change

- The five local databases were dropped and rebuilt (`pnpm db:setup`, `pnpm db:migrate`, `--target test`,
  `pnpm test tools/seed/platform.test.ts`). `pnpm db:migrate` twice more: exit 0, `0 file(s) applied`.
- `pnpm test` with the paths of "Done when" and `packages/server-admin/test/export-delete`: exit 0, 119 files, 3,613 tests.
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks in 2,401 cases.
- `node tools/verify.mjs --only typecheck`, `--only lint`: exit 0. `--only check`: exit 0 before the last edit of the
  test file, and again inside the full run.
- Full `pnpm verify` into `.tmp/verify-TADHS07.log`: 1,392 files and 50,993 tests passed, 26 files and 46 tests skipped,
  `verify: ok in 1475.4 s`, last line `exit 0`.
- It was the third start. The first was stopped by this review to correct its own new test. The second ended with
  `exit 1` on one test: `packages/server/test/auth/signin-social.test.ts`, "every token column of auth.account stays null
  across three sign-ins, and the account is never rewritten". It compares `created_at` with `updated_at`; Better Auth
  fills such pairs with two separate `new Date()` calls, so a millisecond between them is the likely cause (not
  proven). This step touches neither that test nor sign-in; it passed five times out of five alone. It can fail again.

Verify: exit 0
