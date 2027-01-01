No changes needed.

# Review of TS10BS28e

## The code

- `tick.ts`: every part gets a context made when it starts; an hourly part after its slot was claimed, so the wait for the slot counts too. The hour slot is worked out at the same point as before, ahead of any work, and no longer comes from a part's context.
- `archive.ts`: `startLeft` is taken before the first wait, right after the tick made `ctx.now`. The claim, `save`, `hold` and the noted times all use that clock. The quarter a slice leaves is worked out where it was before.
- No new setting, no new write, no frozen path changed. The two scripts under `autobuild/steps` are as they were.

## Every use of `ctx.now` in the parts of the tick

Read one by one: `archiveRuns`, `archiveSlice`, `retainedExpiry`, `exportExpiry`, `exportBranches`, `autoDeletions` and its `sendDeletionNotices`. The table in the builder's report is right.

- None of them means the start of the tick. Only the hour slot does, and the tick keeps that itself.
- Only `archiveSlice` works out a lease, so no other part had the mistake.
- The expiries and the age limits are read later by what ran before in the tick: never before the time is over.
- `autoDeletions`: `closed_at` and the earliest day of a deletion are counted from the part's start, which is closer to the truth. The comparison with the database's clock (limit 5 minutes) no longer includes the work before the part.
- The runners `delete.ts` and `export.ts` get a `SliceContext`; its `now` was already the start of the slice.

## The tests

Each source file put back alone to the code of before, then restored:

| Put back | Red |
| --- | --- |
| `tick.ts` | "a slice of the archive that starts late in a tick holds its run for the whole lease" (20,000 ms, not 60,000); "every part of a tick is given the time at which it starts" |
| `archive.ts` | "a worker of the archive that stood still before its claim saves before it writes" (the lease over for 10,000 ms at both writes) |

So each half of the repair has a test of its own.

## The changed case of `archive.test.ts`

"removes a file and notes it once its years are over, not before": the brief allowed new cases only, and two ticks of this one now run with a clock held still. The change is right and stays.

- It is needed. The case as it was fails on the new code at its first assertion: it gives the tick the exact end of the 7 years and expects nothing to go, and on the real clock the part starts a little later, when the years are over.
- It proves as much as before. No assertion changed. With the clock still, the part gets exactly the time the case names, which is what it got before this step. The case says nothing about the budget, the only other thing the clock drives.
- Tried with two faults put into `retainedExpiry`, then taken out: `<=` in the place of `<`, and `removed_at` from the database's clock. The case fails on both.
- The other way would be to allow a range of time in the assertions, which would be weaker.

## Commands

- `pnpm test packages/server-admin/test/lifecycle`: exit 0, 25 files and 481 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `node autobuild/steps/ts10b-suites.mjs TS10BS28e`: exit 0. It accepted the builder's green run of 00:15 UTC, since the code is the very same; the suites did not run a second time.
- No full `pnpm verify`: the session runs it.

Not looked into: the three cases of `archive.test.ts` the builder saw red in the last hour of 31 December, with and without this step. They are green now.

No frozen contract file changed. Nothing was copied from elsewhere.
