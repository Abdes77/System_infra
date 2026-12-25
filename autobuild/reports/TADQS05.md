STATUS: DONE

# TADQS05: Reading

The job `advertising.business-profile` finds the tenant's location with its own sign-in and reads its facts into `tenant.ads_business_profiles`.
`states.ts` is the table "States" as pure functions, `store.ts` reads and updates the row, `read-job.ts` is the handler, `jobs.ts` registers it with
its daily schedule (one line in `registerServerJobs()`).

## Done when

1. **Every case of the step with its id.** Holds. `states.test.ts` runs the 66 state cases on the pure functions; `read-job.test.ts` runs the same 66 and
   the 6 attack cases through the job, `callConnector`, the real gate, the fake Google and the database. No test waits: requests move the clock, each
   continuation is a call of the handler. One code is made at the gate instead of by Google: `timeout`, whose request goes out and whose answer is then
   thrown away, because the real one takes 5 seconds.
2. **Rules without a case, each with a test.** Holds: "5, 30 and 120 minutes, each from the end of the attempt before it, all of one try" (both files);
   "the second read is made by a daily run too, although the next one is days away", which also holds the `error_code` of R5; "none verified and a page
   left at the 20th request" (both files); "is found in `choose` by a daily run".
3. **The time budget.** Holds: "a renewal, a request and the writing after the last start stay under the limit" (2 + 10 + 5 + 2 = 19 of 20 s); "the token is
   renewed in front of the second request"; "a run that is cut off", with one test for each of L1, L2, L3, L5, R1, R4, C1, C3 first and second, C4 and C5,
   and one for a limit that comes during the write.
4. **The row and its rivals.** Holds: microseconds of the column defaults; 200 locations in 3 accounts, one twice, in 5 slices; a location in Hamburg ends in
   `ready` with address and areas; two runs at once in both orders; a run cut off between answer and write; key off (`skipped`, no request); without the
   variables nothing changes.
5. **The isolation entry.** Holds: `packages/server/test/isolation-jobs/advertising-business-profile.ts`. B and C have due rows with their marks and
   sign-ins of their own; every request carried A's token, and nothing of B or C changed or showed.
6. `node autobuild/steps/tadq-checks.mjs tests TADQS05 packages/server/test/advertising/business-profile packages/server/test/isolation/jobs.test.ts packages/jobs`: exit 0
   ```
    Test Files  23 passed | 1 skipped (24)
         Tests  539 passed | 3 skipped (542)
   cases asked for: 72 (those that need TADA left out)
   tadq-checks tests: ok
   ```
   The skipped file and tests are in `packages/jobs` and are not of this step.
7. `node autobuild/steps/tadq-checks.mjs scope TADQS05`: exit 0, `tadq-checks scope: ok`.
8. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`. The full run, `node autobuild/steps/tadq-checks.mjs full TADQS05`:

Verify: exit 0 in 2881 s (2497 test files, 106667 tests)

   Of these tests 106604 passed and 63 were skipped, as many as in the full run of TADQS04.

Rule 14: no search, the step is platform-specific (a state table, the job runner, tenant isolation); reused `callConnector`, `commitChange`, `enqueueJob`, `defineJob`, `defineSchedule`, `platformApi().tenant_runtime`, `fake-google.ts`, `runJobsUntilIdle`; nothing was copied from outside.

Provides: job `advertising.business-profile`, `registerBusinessProfileJobs()`; `readBusinessProfile(ctx, clock)`, `BUSINESS_PROFILE_JOB`, `BUSINESS_PROFILE_READ`, `LAST_START_MS`, `WRITING_MS`; `dueAt`, `signedInAgain`, `ProfileRow`, `ProfileChange` and `ANOTHER_SIGN_IN` in `states.ts`; `readProfile(db)`, `updateProfile(tx, row, change)`, `profileStands` in `store.ts`; test helpers in `test/advertising/business-profile/support.ts`

Account: advertising.business-profile waits (`defineJob` takes no `account` yet, and the handler asks for no stage)

Also changed: packages/server/test/advertising/business-profile/support.ts, new: rows, contexts and comparisons that both tests and the isolation entry use

Also changed: docs/DECISIONS.md, three lines at its end

## For the reviewer and later steps

- A continuation keeps the payload of its run. So a retry whose `of` no longer matches ends, except for what a retry's own run left open: a row with `tried_at`
  null and the second read of R4. Side effect: an old retry that meets a row made anew lists it beside that row's own job; one of the two writes.
- Last writes use `ctx.commit`, so a retry and the next one it queues are recorded together. Writes of a run that goes on use `commitChange(ctx.db, ...)`.
- Every write also asks that `connected_at` is still what was read before the request. One gap stays: a sign-in whose transaction began before our request
  and commits after our write is not seen.
- `readProfile` reads `connected_at` in the same query, not with `readOAuthStatus`, because a run with nothing due makes one query. It is rounded up to the millisecond.
- A listing that fails in the middle of a slice loses the pages of that slice and goes on from the stored place, so it can make a few more than 20 requests in all.
- `ProfileChange` does not hold `connectionId` and `askedAt`: TADQS08 adds them where it needs them.

Deviations: `store.ts` has one more function than the brief names, `profileStands`: the commit that only queues a retry checks the row with the same condition as `updateProfile`. Nothing else differs.

Skipped: nothing; the step has no live check.
