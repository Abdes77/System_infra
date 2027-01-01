# TS9BS16 · Review

I read the step's diff (`ead6cc790..5c2545e19`) as new code, with the files it changes in full, and of the rest of the track the
answer path (`constraints.ts`, `match.ts` from `align` on, `store-totals.ts`, `answer.ts`, `directory.ts`), the staff
procedures, the plan, migration 3200 and `packages/db/src/records-split.ts`. No way was found to make a stored total show
something its reader may not see. Two faults were found in the repairs themselves; both are repaired.

Verify: exit 0

## Found and repaired

1. **A staff "off" could be undone by the replacement of a damaged rollup** (SHOULD; new with repair 3 of the step).
   After `TotalsMismatch` the job replaces the rollup in a second change, without reading it again under the lock.
   `rebuildRollups` also gives a rollup that is off already a new one, so a staff "off" that committed between the two changes
   was undone at once. No wrong number. Now the rollup is read again under the lock; when it is no longer active the run ends as
   any other that finds a rollup switched off (`TotalsBusy`, work left): `packages/server/src/jobs/totals-sync.ts`, `inChanges`.
   Test: `packages/server/test/background/totals-sync.test.ts`, "a rollup with damaged rows that staff switch off just before
   it is replaced stays off: no new one is made". It failed before the repair.
2. **Staff's "off" of an older row answered ok and had no effect** (SHOULD; new with repair 2 of the step). Since the rollup of
   a definition made last decides, an older row with reason `staff` no longer holds the definition off when a newer one is off
   for `unused`. `setEnabled(false)` on that older row did nothing, because it said `staff` already, and the daily plan
   made the rollup again. Now the definition is held off anew, as for a row that is off for another reason; asked twice, nothing
   further is stored: `packages/server-admin/src/procedures/totals-rollups.ts`, `isLastWord`.
   Test: `packages/server-admin/test/totals.test.ts`, "staff-switch: off is the last word also when it is asked of the older
   row that says so already". It failed before the repair.

Two lines at the end of `docs/DECISIONS.md` record both.

## Looked at, not changed

- **TS9B-16-2** (adoption or revert of a tenant without a state row), left open by the step although a stored total can then
  be wrong. I agree with SHOULD: such a tenant is one made between the last walk of `0250_records_split` and its change of the
  database's default, and it must also have the feature and a built rollup before the next walk adopts it (or before an operator
  reverts it). `packages/db/online` is protected here. The runbook lines the step names for TS9BS19 are needed: finish 0250
  before the feature is granted; after a revert rebuild the rollups or raise the feed epoch.
- **TS9B-16-1** (held horizon): costs work and live answers, never a wrong number, as the finding says (read, not reproduced).
- After a replacement for `TotalsMismatch` the new rollup is built by the next run, up to 15 s later. Harmless.
- `checkMembers` through `forLookups`: the records are still read in id order by an index on tenant, type and id in both record
  layouts, so the setting takes no better plan away there. The time at 2,000,000 members was not measured here (TS9BS17).
- `rollup-importers`: the narrowed rule refuses every other file of the folder; the fixture proves it. The files inside the
  folder are not read by the check, as before.
- The changed tests lost no case and no assertion of a rule. None of the step's five or more breaks is left in its diff.

## Run

- `ts9b-checks.mjs cases` for s01, s02, s08, s09, s10, s11, s12, s13: each ok.
- `pnpm kpi:k1 --gate`: 0 leaks (2538 cases, 0 failed). `pnpm kpi:k2 --gate`: exit 0, 100% (13948 of 13948).
- Full `pnpm verify`, once, alone, after the last edit of any file but this report, because product code outside
  `packages/records/src/store/rollup/` changed: 1,516 files and 58,939 tests passed, 48 skipped, `verify: ok in 1447.2 s`,
  exit 0. It contains the test files of `pnpm test:rollups`, which was not run a second time by itself.
- `ts9b-checks.mjs fullrun TS9BS16`: ok. `node tools/checks/frozen.mjs`: 53 frozen files match.

Not checked: the step's fourteen breaks were not repeated; the slow oracle (`cases s07 slow`) and the legacy layout
(`pnpm test:legacy`) were not run; of `match.ts`, `constraints.ts` and `records-split.ts` only parts were read.

No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) was changed by the step or by this review. No file
was copied from elsewhere, so `THIRD_PARTY.md` needs no row.
