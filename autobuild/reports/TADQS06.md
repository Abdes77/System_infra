STATUS: DONE

# TADQS06: Nothing older than 28 days

`copies.ts` holds the one list of the tables with words of a profile. The daily job `advertising.business-profile.clean`, the two calls in `tenants.close`
and the hourly part `businessProfiles` all go through it and know no table themselves.

## Done when

1. **The cases of the step with their ids.** Holds: the 9 state cases and the 5 attack cases of TADQS06 run in `clean-job.test.ts` against the database, the
   closings through the real staff API, `billing_advance` and the entry of `LIFECYCLE_HOURLY`.
2. **Day 29** (`day-29.test.ts`, 13 tests). Holds. Six tenants: `ready`; `ready` with the key off; `failed`; `choose`; `listing` with a cursor, with the key off;
   `ready` after a run whose write the size check of the table refused (SQLSTATE 23514; the driver's error did hold the texts). Reading and deleting go
   through the queue and the runner, except the first slice of the listing case. A text of its own stands in every member but `hours`, which holds only
   days and times and is looked at in the row. On day 27 every text is there, in the tables of `PROFILE_COPIES` and in no other table of the tenant. On day 29
   no table of the tenant holds one, nor does any table of another schema (queue, `jobs.failures`, platform) nor the captured output. The scan is shown
   to read the queue and the failures: it finds the tenant's id there.
3. **A `restricted` and a `shut` account.** Holds: "its schedule deletes in an account that is restricted" and "... shut" (`clean-job.test.ts`): `syncSchedules`,
   `runSchedules`, then `runJob`, with the state as `platform_api.billing_state` computes it. Both turn red when `main` asks for the stage and the job is not named.
4. **Closing.** Holds.
   - `tenants.close` (`close-business-profile.test.ts`): deletes, one staff audit row, twice works; a row written between the two calls goes; a second call that
     throws, healed by the hourly part; a first call that fails leaves the tenant open and the row as it was; unknown tenant 404, no id 422.
   - `billing_advance` and a reading job that waits for Google: "a trial that the billing closes" in `clean-job.test.ts`, and the cases
     `attack-closed-while-reading` and `attack-trial-closed-by-billing`.
   - The row of tenant B, which has the same `location_id`, is compared as a whole, `updated_at` and version too, in each of these tests.
   - The hourly part with 450 closed tenants (`business-profiles.test.ts`): 200, 200, 50, then from the start; those that are gone are counted and passed over; it stops
     when under a second is left and goes on there; a tenant that fails holds nobody up.
5. `node autobuild/steps/tadq-checks.mjs tests TADQS06 packages/server/test/advertising/business-profile packages/server/test/isolation/jobs.test.ts`: exit 0
   ```
    Test Files  9 passed (9)
         Tests  415 passed (415)
   cases asked for: 14 (those that need TADA left out)
   tadq-checks tests: ok
   ```
   `node autobuild/steps/tadq-checks.mjs tests - packages/server-admin`: exit 0
   ```
    Test Files  154 passed | 3 skipped (157)
         Tests  2081 passed | 8 skipped (2089)
   tadq-checks tests: ok
   ```
   Skipped are three `live` files and four tests of `jobs.test.ts`, none of this step.
6. `node autobuild/steps/tadq-checks.mjs scope TADQS06`: exit 0, `tadq-checks scope: ok`.
7. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`. The full run, `node autobuild/steps/tadq-checks.mjs full TADQS06`:

Verify: exit 0 in 2829 s (2502 test files, 106724 tests)

   Of these tests 106661 passed and 63 were skipped, as many as in the full run of TADQS05. This run is of the code after the repair of the review.

Rule 14: no search, the step is platform-specific (tenant data, the job runner, the lifecycle tick); reused `commitChange`, `defineJob`, `defineSchedule`, `updateCursor`, `readCursor`, `fake-google.ts`, `leak-support.ts`, `scratchQueue`, `runJobsUntilIdle`; nothing was copied from outside.

Provides: `PROFILE_COPIES`, `COPY_EXCEPTIONS`, `ProfileCopy`, `forgetCopies({ db, actor, before, commit? })`, `tooOldAt(now)`, `PROFILE_KEEP_MS`, `BUSINESS_PROFILE_FORGOTTEN`, `withoutText(error, what)` in `copies.ts`; `cleanBusinessProfile(ctx, clock)`, `BUSINESS_PROFILE_CLEAN_JOB` in `clean-job.ts`; `forgetBusinessProfile(tenantId, actor)` as `@erp/server/advertising/business-profile`; `readFresh(db, now)` in `store.ts`; the hourly part `businessProfiles`; `setUnpaid`, `closeByBilling`, `statusOf` in the test support

Account: advertising.business-profile.clean records (`defineJob` takes no `account` yet, and nothing asks for the stage)

Not covered: the planner's tables `tenant.ads_briefs` and `tenant.ads_planner_state`, which do not exist yet (`copies.test.ts` prints `planner copies: not covered, waits for TADA`; it turns red when a table `tenant.ads_*` comes that is in neither list, and when the port exists while a planner table is still an exception); and database backups (TADQS14 settles them in the runbook)

Also changed: packages/server/src/advertising/business-profile/read-job.ts, `withoutText` moved to `copies.ts`, which both jobs and the closing use; its text did not change but for the name of the caller

Also changed: packages/server/test/advertising/business-profile/support.ts, new helpers: an account that does not pay, a closing by the billing that touches no other test's tenant, a tenant's status

Also changed: packages/server-admin/test/lifecycle/business-profile-support.ts, new: the row for both staff tests. The helpers of the server's tests cannot be used there: they do not pass the type check of server-admin

Also changed: docs/DECISIONS.md, three lines at its end

For the screens: the screen of the profile signs in with `connections.oauth.start` on a `google_business` connection and then calls `advertising.businessProfile.refresh` with its `connectionId`; it reads everything with `advertising.businessProfile.get` (`state`, `candidates`, `more`, `facts`, `readAt`) and shows the state of the read (`listing`: looking for the location; `choose`: a list of title, city and whether Google has verified it, with a hint when `more` says that the list is not whole, and `advertising.businessProfile.choose` with the `locationId`; `ready`: the facts and when they were read; `not_verified`, `closed`, `lost`: what to do at Google or to sign in again; `failed`: the last read failed, tried again by itself each day); it says that what Google gave is deleted 28 days after it was read, which shows as no facts, also in `ready`, or as `listing` without a list, and that `refresh` reads it again (at most once an hour); `advertising.businessProfile.remove` deletes it at once, `connections.remove` takes the connection away, and a text tells how to remove the app in the Google account under third-party access; `refresh`, `choose` and `remove` follow the rights of Q41.2306 (admins for the first two).

Plan changes needed: PAUSE: run "node autobuild/ab.mjs pause waits for TADS in main" now, never "next". Corrections of later briefs: TADQS08: `remove` calls `forgetCopies({ db, actor, before: null })` of `copies.ts`, which does what the brief asks (every entry of `PROFILE_COPIES`, one transaction, nothing written when nothing is there); a loop over the entries is not needed. `get`: `readFresh` leaves the stored state, so `ready` without facts and `choose` without candidates can come between the 28th day and the next daily run. TADQS09: an entry of `PROFILE_COPIES` has a third member `holds`, the rows its `forget` would change as a query (`$1` the tenant, `$2` the time or null); `day-29.test.ts` turns red for a new entry until a text is planted in its table, and on day 27 it allows texts in the tables of the list only. TADQS14: the daily run comes up to a day after the 28th, so in the database a copy can stand until day 29, inside Google's 30; readers are given nothing from the 28th day on.

## For the reviewer

- The daily job runs once in 24 hours, so a row can stand up to a day longer than 28 days; `readFresh` gives nobody anything of it. That is how the brief and the test of day 29 have it.
- The hourly part looks at 200 closed tenants an hour. With 5,000 closed tenants a round takes 25 hours, so a trial that the billing closes can keep its row for that long, on top of the age it has.
- The facts do not go into an export of the tenant any more (`DERIVED_TABLES`).
- `billing_advance` walks over every tenant of the shared test database. `closeByBilling` holds the rows of the others with `skip locked`, asks for one tenant and rolls back when it was not its own.

Deviations: `ProfileCopy` has the member `holds` beside `table` and `forget`, because "one query looks whether something is too old" needs to know what each table holds. A failure of the second deletion of `tenants.close` is logged and not answered as an error (`docs/DECISIONS.md`). Nothing else differs.

Skipped: nothing; the step has no live check.
