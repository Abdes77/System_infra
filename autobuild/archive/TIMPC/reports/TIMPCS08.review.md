# Review of TIMPCS08 · Harden: the independent rights review

Two gaps in the tests, both repaired. No fault found in the product code, and none of it was changed. No frozen contract file and no path under "protect" was changed.

Verify: tests of the changed parts, typecheck, lint, check exit 0

This report was written a second time after the gate removed it. Only the paragraph on GitHub's run and the whole run is new; both test files are as the review left them, and no command was repeated.

## Found and repaired

1. **Medium: a new test passed only by the state of the database** (`setup-ops.test.ts`, "rights: a preview that is read-only or as other roles is not allowed"). A preview as roles counts only in a workspace with the feature `builder.role_preview`; without it the header is ignored. The workspaces of this file did not ask for the feature. The shared test plan `isolation` has it only after the world of the isolation suite was made in that database.
   Here the test failed twice out of two runs on the build as it was (`ready` instead of `not_allowed`). It can fail the same way on GitHub, depending on which files share a shard. The file now grants the feature itself. It passed alone and in the whole intake run. With `readOnlyPreview` taken out of `ops` the test fails.
2. **Low: a part of the new cap had no test** (`cutOptions` in `setup-wishes.ts`). Of a long list, an option is also kept when the plan names it by its label while the column holds ids. With `named.has(given)` taken out, all 43 tests passed. "limits: keeps of the options of a long list those the plan names, wherever they stand" now has such an option, and fails without that condition.

## Checked

- **Each repair's test fails without the repair.** Taken out one at a time, then put back:

  | Taken out | Tests that failed |
  | --- | --- |
  | an undo without `kept` stands (finding 1) | 2 |
  | the cap of 750 (finding 3) | 1 |
  | options the plan names, by cell / by label (finding 3) | 2 / 1, the second since this review |
  | what is not read counts in `passedOver` (finding 3) | 4 |
  | `__proto__` is never open (finding 4) | 1 |
  | the client sends `expectedVersion` (item 7) | 2 |
  | the preview check in `ops` (item 4) | 1 |

  The other rows of the builder's table were not tried again.
- **`setup-wishes.ts`, old against new, line by line:** below the cap I found no difference in meaning. The builder's 12,000 random comparisons were not repeated.
- **A gap in the cap that I tried:** options the plan names are not capped. The size of a plan bounds them: 200 fields on one column with 14,000 named options (a plan of 465 kB) took at most 562 ms in `wishesOf`.
- **`expectedVersion`:** it is given only where the round's version is the published one, and the store compares it under its lock.
- **Finding 2, the staff's rollback:** the report says it was not run. I did not run it either. The code bears the statement in docs/ARCHITECTURE.md out: `publishCheck` does not judge roles for staff without a user.
- **Commands of "Done when", after my changes:**
  - `cases 53 54 55 56 57 58`: exit 0, 46 s
  - `pnpm test packages/server/test/intake/`: 124 files, 7,257 tests passed, 692 s
  - `pnpm test packages/server/test/intake-setup packages/server/test/isolation/intake.test.ts`: 13 files, 392 tests passed, 71 s
  - `pnpm kpi:k1 --gate`: 0 leaks, 4,974 cases, 328 s
  - `pnpm kpi:k2 --gate`: 100%, 26,275 cases, 88 s
  - `static`: typecheck 97 s, lint 68 s, check 201 s, each exit 0. It ran before the test runs, not last; no code changed after it.
  - Besides: the restore test, 3 passed.
- **Pruning:** before K1 and K2 it was done. Before the two test runs my call failed (plain `node` cannot run the script, it needs `tsx`), so those ran without it.
- One slip: I put `setup-wishes.ts` back once with `git checkout` on that file, after a trial of mine. It held no other change.

## For the chain session

- **There is no green whole run yet.** What follows is what the coordinator told me; I did not look at the pull request or the log myself.
  - GitHub made no whole run of the build's commit `d8e38e270c`: pull request 338 conflicts with main.
  - The local whole verify, on the tree with my two repairs, was green in static and shards 1 to 4 and stopped at shard 5, in `packages/server-admin/test/lifecycle/archive.test.ts`. Shards after that have no result.
  - The cause given: that test takes the real time as its NOW and ticks one and two hours ahead. On 31 December after 22:00 UTC that falls in January, so one more month becomes due.
  - The test is not of this track, was reported to the chain session, and was not changed here. A whole run is started anew after midnight UTC.
- If a run of `d8e38e270c` itself is made later and is red in `setup-ops.test.ts` on the test of point 1, the cause is known and repaired here; that commit lacks the repair.
- `pnpm test packages/server/test/intake/` takes about 700 s of the gate's 900 s.

Changed after the whole run:
- packages/server/test/intake/setup-ops.test.ts
- packages/server/test/intake/setup-wishes.test.ts
