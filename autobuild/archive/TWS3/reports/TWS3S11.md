STATUS: DONE

The hourly job `sites.visits-clean` removes what was kept of visitors when its time is over, also with the features off. `forgetVisitorsOf` forgets the visitors behind a record as a refusal on the site would, and `eraseSitePerson` runs it before its list. No product code calls `eraseSitePerson` or `forgetVisitorsOf` yet (S12, T12I).

## Done when

1. **The step's tests.** `pnpm test packages/server/test/sites packages/server/test/isolation/jobs.test.ts packages/server/test/isolation/sites.test.ts packages/server/test/jobs packages/server/test/background`, on the final code: exit 0, `Test Files 83 passed (83)`, `Tests 1532 passed (1532)`. (`background` is added for schedules-may-wait.test.ts.)
   - **keep.test.ts, the borders**: page view, visit, visit that led to something, visitor, both arrival addresses, outcome address, `counted`: each a millisecond before its time and at it. Consents: a day less than 25 months is refused by the database, and a run whose clock is ahead does not try it and does not fail.
   - **The promise**: the constants against `legal.visits.time` and `visits.time` in en, sv and ar, against clause 5.1, and `2 * MAX_SLEEP_MS < LATE_MS` (22 + 2 < 25).
   - **Page views**: two days of them with the fold off, passes at the latest moment `mayWaitDue` allows (gap 2 hours less a minute): looked at directly before each pass, none was older than 25 hours.
   - **Lost visitors**: 59 and 61 minutes, 23 and 25 hours, and the borders; one with a visit, a page view, an outcome or a step stays; without script still there after 2 hours, 23 hours and 300 days; day 91 with all visits gone: the visitor stays and the next page view becomes a visit; a first page view that arrives before the lock, behind it and behind the deletion. With real answers through the site app: two tabs at once, a yes whose cookie never arrived, a yes overtaken by a refusal with another ticket.
   - **Runs**: killed after each statement; slices; three runs and a fold at once; `sites.core` and `sites.tracking` off, through the queue.
   - **forget.test.ts**: two sites, two visitors, a stranger's outcomes untouched; the line with the key `a` finds no visitor; killed after each statement; a second visitor's outcome written between the two readings; an erasure, a withdrawal, a deleted record, a fold and the cleaning all at once, eight times. Nothing is run again there, so a deadlock fails the case.
   - **Another company with the same ids**: keep.test.ts, forget.test.ts, isolation/sites.test.ts and isolation-jobs/sites.ts.
   - **The search of every table** (`placesOf`): after 400 days and after a request the visitor's id stands in `site_consents.visitor_id` alone. A case pins which tables name a website's visitor.
2. **`pnpm test packages/jobs`**: exit 0, `Tests 316 passed | 3 skipped (319)`. Only tests of packages/server changed after that run.
3. `node tools/checks/job-account.mjs`: exit 0, `job-account ok: 78 jobs`. `node tools/checks/automations-registered.mjs`: exit 0. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, on the final code.

**What else the change can reach**: packages/server/test/automations, billing-stage and isolation/queue, packages/db (site tables, site-beacons), apps/site, apps/worker, tools/checks and the consent texts of packages/site: 1,145 passed, exit 0.

**Broken on purpose**, and put back: 15 changes. 14 turned a case red at once. Locking the outcomes in the order of their ids turned none red: a case was added, and the broken code fails it. The case for a page view thrown away unread did not notice its breakage either (another one did); it was rewritten with three rhythms of passes and now does.

**Measured once**: a pass that finds nothing in a company with 300,000 visitors and 300,000 visits took 95 to 188 ms. Several of its questions have no index of their own.

Not run: `pnpm verify` as a whole and the list under "After the review", which the brief leaves to the orchestrator. No browser suite: the step has no screen.

## Used:

- `takeBack`, `addConsent`, `markFirstOutcomes`, `BEACON_KEPT_MS`, `tenantsWithRows`, `BULK_BATCH_ROWS` and `SLICE_MS`, `ctx.commit`, the savepoint pattern of import-schedules/arm.ts; in tests `busyVisitor`, `placesOf`, `gate`, `Browser` and the fold helpers.
- Nothing was searched outside and no file was copied: everything here is this product's own.

## Deviations:

1. **Item 4 against the line "From the steps before"**: one leaves outcomes as they are, the other lets nothing name a visitor who is gone. Done: `visitor_id` is emptied in outcomes and steps, and nothing else of them changes.
2. **A visit outlives its visitor** (up to 300 days when it led to something) and its `visitor_id` takes no null. It gets the visit's own id there. Its whole landing address and `counted` go in the same change, for nobody could find it again to forget it.
3. **Visitors go three hours before 400 days**: the text says "at most", and a pass can be two hours late. What is kept "for" a time goes at the first pass after it, so up to about two hours late.
4. **A visitor whose page view waits unread for 20 hours gets `created_at` of a day ago.** Otherwise, with the fold stuck, the page view is deleted after 22 hours and the visitor is then taken for a lost one at 23. The time in the row is then up to four hours wrong.
5. **A visit whose outcome was never written at it** (its job does not run while the feature is off) gets it before its age is judged.
6. **`tenantsWithRows("any")` asks about outcomes too** (visits/among.ts, outside "Owns"): an outcome without a visitor can have a landing address that must end after 30 days.
7. **Other files outside "Owns"**: outcomes.ts (`visitorsOfRecord`, `lockOutcomesOf`, beside `OF_RECORD`), schedules-may-wait.test.ts (the line the brief gives this step), among.test.ts, isolation/sites.test.ts. In seams.test.ts the empty stand-in for a change now answers a question with no rows, because an erasure asks for visitors first; what the case checks is the same.
8. The proof `on_request` has the first language of the version visitors see, else of the newest version, else `en`; its country is null.

## Skipped:

None.

## For the chain session:

- **TWS8 and TWS17**: a table of theirs that names a website's visitor needs its part in `agedVisitors` (visits/keep.ts) beside its line of `onConsentBack`. The case "every table that names a visitor of a website is known to the cleaning" turns red until it has one.
- **T12I must call `eraseSitePerson` before the record is deleted.** `sites.forget` empties the record's id out of the outcomes on `record.deleted`, and then nothing leads to the visitors any more.
- **S12**: `forgetVisitorsOf(tx, typeId, recordId)` gives the number of visitors. It locks visitors, so the procedure may lock no outcome, step or visit before it.
- **Still possible**: a visitor whose first page view never reached us (a broken connection), or was dropped by the fold as one of an unknown page or version, is deleted as lost after an hour; the next page view then ends as a refusal. That follows from Q45.310. The same happens when the fold starts again after a standstill in which no cleaning pass came for over two hours.
- `autobuild/state.json` was changed before this step began and was not touched.
