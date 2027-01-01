STATUS: DONE

# TS10BS28e: a part of the lifecycle tick counts its time from its own start

## Done when

1. `pnpm test packages/server-admin/test/lifecycle`: exit 0, `Test Files 25 passed (25)`, `Tests 481 passed (481)`, with the three titles:
   - "a slice of the archive that starts late in a tick holds its run for the whole lease" (`archive-keep.test.ts`)
   - "a worker of the archive that stood still before its claim saves before it writes" (`archive-keep.test.ts`)
   - "every part of a tick is given the time at which it starts" (`tick.test.ts`)
2. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, on the final code.
3. `node autobuild/steps/ts10b-suites.mjs TS10BS28e`: exit 0 (`packages/server-admin` and `packages/server/test/isolation`; 339 files passed, 3 skipped; 8,723 tests passed, 8 skipped), in the background. No code changed after it. No full `pnpm verify`, as the brief says.

The runs of 1 and 3 began at 00:01 UTC on 1 January 2027, on purpose. An earlier run of the lifecycle folder, 31 December 23:34 UTC, had four red cases in `archive.test.ts`. One came from this step (see Deviations). The other three fail the same on the code of before: I put the three source files back to `HEAD`, ran the file and saw the same three. They pass since midnight, without a change to them; the cause is in the final message.

### Red first, on the code of before

- First title: 20,000 ms of lease left right after the claim, not 60,000.
- Second title: at both writes the lease in the row had been over for 10,000 ms. The worker stands still 70 s in the question for the databases and 31 s between the claim and the first write. Now it saves, and the row holds a whole lease at each write.
- Third title: all four parts got the start of the tick.

## What was built

- `tick.ts`: each part gets a context made when it starts (`startPart`); an hourly part after it took its hour. The hour slot is worked out once, before any work of the tick.
- `archive.ts`, `createArchiveSlice`: `startLeft` and `at` come before the first wait.
- `operations.ts`: the comment of `LifecyclePartContext.now`.

No new setting and no new write to the database.

## For the reviewer: every use of `ctx.now` in the parts of the tick

| Part | Use | Meant | What changes |
| --- | --- | --- | --- |
| the tick | the hour slot | start of the tick | nothing; no longer read from a part's context |
| `archiveSlice` | `at()`: claim, leases, `hold`, times noted | now | right also late in a tick and after a wait before the claim |
| `archiveRuns` | is a month older than 13 months | now | later by what ran before it in the tick |
| `retainedExpiry` | `expires_at` before it; `removed_at` | now | as above; one time for the whole part, as before |
| `exportExpiry` | finished over 7 days ago; `removedAt` | now | as above |
| `exportBranches` | branches older than the limit | now | as above |
| `autoDeletions` | what is due, `closed_at`, distance to the database's clock | now | as above; the work before it no longer counts as a difference of the clocks |
| `sendDeletionNotices` (in `autoDeletions`) | `noticeTriedAt`, for the order only | now | as above; the days in the mail come from `databaseNow` |

Only `archiveSlice` works out a lease, so no other part had the mistake. The runners (`delete.ts`, `export.ts`) get `SliceContext`, whose `now` was already the start of the slice.

## Deviations

- `archive.test.ts`, "removes a file and notes it once its years are over, not before": two of its ticks now get `{ clock: () => 0 }`, as its third already had. The brief allows new cases only in existing files. The case compares `removed_at` to the millisecond with the time given to the tick, on the real clock; the part now starts a millisecond later, and that is what this step asks for. No assertion changed.
- The quarter of the time that the slice leaves is still worked out after the question for the databases. Taken from the new first look, a slow answer would have made slices stop earlier.

Package search: none, as the brief says. No command was refused.

Skipped: none.
