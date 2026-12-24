STATUS: DONE

# TADOS05 · Quota

The fleet part `adsQuota` adds the one-second windows of `platform.ads_pace` up into `platform.ads_quota_slots`, one row per platform and 10 minutes, kept for 35 days. `quotaOf` answers use, peak and gaps of the last 24 hours. It comes last in the tick, after `sweep`.

## Done when

Unless another command is named, the proof is `node autobuild/steps/tado-checks.mjs tests packages/server-admin/test/advertising/overview/quota.test.ts packages/server-admin/test/fleet`: `Test Files 14 passed (14)`, `Tests 139 passed (139)`, 22 of them in `quota.test.ts`.

1. **Two runs at once and a repeat change nothing; a killed run is completed.**
   - "a repeat writes no row again" and "a repeat after the windows were cleaned up keeps what was counted" compare `xmin` and `ctid` of every row, so a write of the same values would show.
   - "of two runs at once the second changes nothing": two real connections, the second one seen waiting for the first (`pg_blocking_pids`). "ten runs at once write every row once": 20 rows written in all.
   - "of two runs at once the higher value stays, whichever is written last": higher, lower, and a lower sum with a higher second.
   - "a run killed between two platforms is completed by the next one": the database fails at the third statement, two platforms stay, the next run writes the other 12 rows and leaves the first 8 alone. The kill is a failing connection, not a killed process; each platform is one statement and one transaction, so the state left is the same.
2. **Explicit 0, gap, test prefix, slot not ended.**
   - "sum and peak per slot, an explicit 0 for a quiet platform"; "neither a test prefix nor the window of one object".
   - "an hour without a tick is a gap and never a 0".
   - "none that has not ended a minute ago by the clock of the database": tested to the microsecond, as is "none that began more than 50 minutes ago".
3. **Rows older than 35 days go; no transaction on a tenant schema.**
   - "rows older than 35 days go, the others stay".
   - "in the tick: as erp_admin, on platform tables only, no tenant database opened": `getTenantDb` called 0 times; the statements name `platform.ads_pace` and `platform.ads_quota_slots` only.
4. **The gate's other commands**, each exit 0: `protected TADOS05`, `needs tadh`, `scope`, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
   The two changed lists of parts outside `test/fleet` were also run by themselves: `pnpm test packages/server-admin/test/fleet packages/server-admin/test/advertising packages/server-admin/test/experiments/tick.test.ts packages/server-admin/test/playbooks/work.test.ts`: 20 files, 2062 tests passed.
5. **The full run**, `node autobuild/steps/tado-checks.mjs save TADOS05`. 34 test files (63 tests) are skipped by the suite itself, none of them in this track's folder:

Verify: exit 0 in 3225 s (2398 test files, 98501 tests)

I also broke the statement on purpose, one change at a time, to see that a test fails: `now()` for `clock_timestamp()`, no minute after the end, no `greatest` for `used`, no `where` on the conflict, a peak of 1 for a quiet slot. The missing `greatest` was not noticed at first; the race test got a third slot for it and now fails. The code was put back after each.

## For the review: can a slot be written too low for good?

- **Clean-up in the middle.** The lower limit (began at most 50 minutes ago) is asked of `clock_timestamp()`, read after the statement took its view of the table. The clean-up takes windows older than an hour, so none of a slot that is written was missing from that view. With `now()` a statement held up for more than 10 minutes between its start and its view could write a low number; a test stages this.
- **A window still being counted.** The upper limit (ended a minute ago) is asked of `now()`, which is never later than the view. `ads_pace_take` takes nothing after the end of its window. **What is left:** a take that counted in time but needs more than a minute to commit is missing from the slot for good, because the spec writes only slots without a row. I found no statement timeout on that connection that rules it out. The minute is the spec's own margin; I kept it.
- **Two clocks.** Windows and slots use the clock of the same database; the tick's `now` is not used. `quotaOf` takes the caller's `now`, for reading only.

## Rule 14

Platform-specific, so nothing was searched. Existing code used: `CursorDbOption`, `authDb('admin')`, the frame of the tick, `createScratchPlatform`, `withConn`.

## Provides

- `packages/server-admin/src/fleet/ads-quota.ts`:
  - `adsQuotaPart(deps?: CursorDbOption): FleetPart`, name `adsQuota`; `units` is the number of rows written, `detail.deleted` the rows cleaned up.
  - `quotaOf(db: SqlRunner, now: Date): Promise<Record<QuotaPlatform, AdsQuota>>` with `AdsQuota { used24h, peakPerSecond, gaps }`, always all five platforms. A platform without any row has `used24h` 0 and every slot as a gap, so a reader must show `gaps` beside the number.
  - `QUOTA_PLATFORMS`, `QuotaPlatform`, `QUOTA_BUCKET`, `QUOTA_KEEP_DAYS`.
- `packages/server-admin/src/fleet/tick.ts`: `FleetPartName` has `adsQuota`; it is the last of `defaultFleetParts()`.
- TADH's names in the merged code: table `platform.ads_pace (platform, bucket, window_start, used)`, bucket `app` in windows of one second. The name stands inside `takeSlot` and is not exported, so a test calls `takeSlot` and compares what it asks for with `QUOTA_BUCKET`, and the platforms with `ADS_APP_RATE`.

## For the chain session

Nothing.

## Hand-over

None: `daily_limit` is neither read nor written here.

## Deviations

- **Gaps:** a slot counts as a gap from 5 minutes after its end. The spec says "a slot of the last 24 hours without a row"; word for word, the slot that is still running would always be one. In `docs/DECISIONS.md`.
- **Files outside "Owns":** no test in `packages/server-admin/test/fleet/**` lists the default parts, so nothing changed there. The lists are in `packages/server-admin/test/experiments/tick.test.ts` and `packages/server-admin/test/playbooks/work.test.ts`; each got the line `'adsQuota'`.
- **The test's clock:** in its scratch database `now()` and `clock_timestamp()` are functions the test sets, through the database's search path. The product code has no seam for it.
- `autobuild/PLAN_REVIEW.md` and `autobuild/state.json` are changed in the working tree, not by this step.

## Skipped

No live check; nothing for `docs/HUMAN_TODO.md`.
