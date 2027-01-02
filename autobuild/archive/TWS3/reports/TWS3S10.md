STATUS: DONE

A visit gets the first outcome it led to, and every outcome is counted once (job `sites.visit-outcome`). `recordSiteStep` writes signup, first use, payment, renewal and cancelling into the company whose website it was; nobody calls it yet.

## Done when

1. **The step's tests.** `pnpm test packages/server/test/sites packages/server/test/isolation/jobs.test.ts packages/server/test/isolation/sites.test.ts packages/server/test/jobs`, on the final code: exit 0, `Test Files 61 passed (61)`, `Tests 1315 passed (1315)`.
   - **outcome.test.ts**: an outcome before, after and between folds, and while a fold is open behind each of its 10 statements, and the other way round; the 30 minutes to the millisecond; with and without a visitor; the event delivered again after it was done, and run twice at once; killed after each statement and at the end.
   - **steps.test.ts**: each kind; the same told five times at once; every later step before its signup, then again: recorded once; signups without a website and their steps; a visitor of another site, of another company, and one who is gone; 24 wrong members, each named without its value.
   - **steps-races.test.ts**, nothing run again: a withdrawal before, after and while a signup or a payment is open behind each of its statements, the same with a fold open, and all at once twelve times. No deadlock, nothing left of the visitor, no step lost.
2. **The search of S06 covers `site_steps` without a change**: `placesOf` (back-support.ts, not touched) finds `site_steps.visitor_id` and `site_steps.visit_id` before a withdrawal and nothing after it (steps.test.ts, "everything").
3. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, on the final code.

**The three points handed over by S09**
- `markVisitOutcome` runs behind `saveVisits`, before the sums, through `markFirstOutcomes`, which finds the visits that have an outcome waiting. The fold's own statements never write `outcome`.
- Advertising alone taken back removes the mark of a click id from `counted` in the same change. back.test.ts looks before and after, with a page view that waited and one that came later; fold-races.test.ts looks for the mark beside an open fold.
- `fbclid` alone is channel `link`, platform `meta`; with `utm_medium=paid_social` or `gclid` it is `ads` (source.test.ts).

**What else the change can reach**: `pnpm test` of packages/server/test/automations, background, billing-stage, assistant/reactions and isolation/queue, packages/db/test/site-visits-tables, packages/jobs, apps/site, apps/worker, tools/checks and tools/kpi/test/sites.test.ts: 1,679 passed, 3 skipped, 1 failed. The failure was left over from S09 (deviation 6); that file was corrected and passes, the others were not run again.

**Broken on purpose**, and put back: nine changes, among them no exclusive lock, no lock on the subject, the visitor not locked and the steps not cleared. Eight turned a case red. One did not (`markVisitOutcome` overwriting an outcome, which its callers already prevent): a case was added for it, but the broken code was not run against that case. "The signup not read again" was red only because the number of statements changed: the lock on the visitor already protects that place, and the second reading is there because the brief asks for it.

Not run: `pnpm verify` as a whole and the list under "After the review", which the brief leaves to the orchestrator. No browser suite: the step has no screen.

## Used:

- `visitorNow`, `onConsentBack`, `DaySums`, `ctx.commit`, `writeEvent`, `parseLanding` of `@erp/ads`; in tests the gate, `busyVisitor`, `leftOf` and `placesOf` of S06 and the fold helpers of S09.
- Nothing was searched outside and no file was copied: everything here is this product's own.

## Deviations:

1. **The job locks the visitor's row alone (`for update`), not through `visitorNow`**, which holds it with others. With a shared lock an outcome told of while a fold was open was lost for its visit; the test shows it. The order of the locks is unchanged.
2. **"First" means the earliest by its own time** among the outcomes recorded when the visit is marked, not the one whose job ran first. Once written it stays, also if an earlier one is recorded later.
3. **`fbclid` with unpaid campaign values is `campaign`**, not `link`: the ruling speaks of `fbclid` alone. An unpaid `fbclid` is also no second arrival of a visit, so it does not replace an advertisement.
4. **Files outside "Owns"**: visits/days.ts (`dayOf` exported, `withoutClicks` beside the format it changes), steps-support.ts (test helpers), and tests of S06 and S09 (new cases, and the two numbers below).
5. **Two numbers in tests of S09 changed**: a fold has 10 statements instead of 9, and room is kept for the 4 ways of an outcome among the 200 refs of a page and day, so 4 links fewer count by name.
6. **schedules-may-wait.test.ts was red before this step**: S09 gave `sites.visits` the setting `mayWait` and did not name it in this list. Its handler was read (it folds rows written to the tenant's own data), and the line added.
7. A website that is not this company's is a `TypeError` too. A signup with a visitor and no website is recorded without the visitor.

## Skipped:

None.

## For the chain session:

Word for word from "Out of scope":

- **TWS15 adds one step**: a job in tenant one for each signup of a company, whether it came by the website or not, with `siteId` and `visitorId` from the token TAB5 reads at `signup.start` when there is one, else null; and one job on the platform's own events that records `first_use`, `payment`, `renewal` and `cancelled` with the id of the event as `sourceId` and the new company as `subjectId`. On `signup_missing` the job comes again; it never ends as done. Never inside the signup or the payment itself.

- **TWS13 adds one line** to its figures: steps by version, campaign and day, with amounts by currency, read from `tenant.site_steps` beside `site_visits`; it extends `siteVisitors.figures` instead of a second procedure.

Also:

- **TWS15 should run its signup job a few minutes after the signup.** A visit is made of its page views up to about a minute later. A signup recorded sooner takes the visit before it, or none, and every later step copies that for good. It is said at the function; nothing enforces it.
- **S11**: a visit a step points to has an `outcome`, so "400 days with an outcome" covers it. If visitors are deleted after 400 days without `takeBack`, their id stays in older steps; later steps are written without it.
- `autobuild/state.json` was changed before this step began and was not touched.
