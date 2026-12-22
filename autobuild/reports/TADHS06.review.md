# Review of TADHS06: pacing, stop and alarm tables (migration 4100)

## Problems found

1. **Medium (performance under a lock), fixed.** The clean-up in `platform_api.ads_pace_take` compared
   `window_start` with `clock_timestamp() - 1 hour` inside the query. `clock_timestamp()` is volatile, so
   PostgreSQL cannot use it to bound the index scan: `explain analyze` showed it as `Filter`, with every row of the
   last hour read (`Rows Removed by Filter: 7468`, 3 ms). Every take did this on both tables while it held the lock
   of the bucket row, and one-second windows make thousands of rows an hour.
   - `packages/db/migrations/platform/4100_ads_pace.sql`: the limit is computed once into the variable `v_before`,
     which both deletes use. What is deleted is the same.
   - `packages/db/test/ads-pace.test.ts`: new case "does not read the windows of the last hour to find the old
     ones". It counts the rows read. With the old function body it fails (5,031 rows read, limit 2,500); with the
     new one it passes.
   - `docs/DECISIONS.md`: one line at the end.
   - 4100 was corrected in place, as the brief says, and the five databases of `tools/db/lib.mjs` were dropped and
     rebuilt (`pnpm db:setup`, `pnpm db:migrate`, `--target test`, `tools/seed/platform.test.ts`).

No other problem needed a change.

## Checked

- The SQL against the brief and `docs/HOWTO.md`: `search_path`, qualified names, grants by name, keys, checks, input
  refusals, share rule under the tenant row's lock, all or nothing, streak, 24-hour limit, never shortened.
- Locks, by reading and with `pgbench` before the fix: 50 separate connections on a bucket of 8 took exactly 8;
  30 connections with mixed buckets, tenants and windows for 20 seconds, beside inserts of old rows and deletions of
  tenant rows, gave no failed call, no deadlock in the server log and no bucket above its maximum.
- `delete.ts`: the two deletions after the tenant's own row are right for `ads_alarm_note`. A take for a tenant that
  was just deleted can still leave a pacing row; the clean-up of a later take removes it once it is an hour old.
- Typed methods, Drizzle tables, `client-role.extras.json`, isolation inputs, `RESTORE_OUTSIDE`, the pinned list of
  `client-functions.test.ts` and row CF-8 of `docs/THREAT_MODEL.md`.
- The test of "50 takers" uses 10 connections with 5 queued calls each, so 10 run at once. Left as it is: the run
  with 50 real connections above gave the same result.
- No copied file, no new dependency, no secret. No frozen contract file was changed, by the step or by this review.

## Commands, after the fix

- `pnpm db:migrate`, twice: exit 0, `0 file(s) applied`.
- `pnpm test packages/db packages/server-admin/test/restore/outside.test.ts packages/server-admin/test/export-delete packages/server/test/connectors/oauth-golden.test.ts`:
  the first run had one failure, the repeated run exit 0 (111 files, 3,135 tests). The failure was
  `packages/db/test/storage-state.test.ts`, "currentTenantStorage throws outside a tenant transaction and once it has
  ended": a 30 ms timer that ran before the commit under it had ended. This step does not touch that file or the code
  it tests; it passed three times out of three alone and in the full run below. The race itself is still there.
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks in 2,368 cases.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Full `pnpm verify` into `.tmp/verify-TADHS06.log`: 1,391 files and 50,884 tests passed, 26 files and 46 tests
  skipped; `verify: ok in 1366.7 s`, last line `exit 0`.

Verify: exit 0
