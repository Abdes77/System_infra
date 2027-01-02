STATUS: DONE

The job `sites.visits` makes visits and sums of the day out of page views, each counted once, and runs only for companies that have page views (`among`). Nobody calls `markVisitOutcome` yet (S10); nothing is exported to other packages.

## Done when

1. **The step's tests.** `pnpm test packages/server/test/sites/visits packages/server/test/isolation/jobs.test.ts packages/server/test/jobs packages/jobs`, on the final code: exit 0, `Test Files 39 passed | 1 skipped (40)`, `Tests 564 passed | 3 skipped (567)`. What is skipped needs the split databases and was skipped before.
   - **fold.test.ts**: 200 generated histories in three rounds, late messages, bursts and invented parts among them, folded 1,000, 333 and 97 at a time, equal to a second count over plain lists in every visit and every sum; every beacon is in a visit or has a reason in the audit rows. Also the 30 minutes to the millisecond, a reload, a way back, a second advertisement, each reason of dropping, and a visit at the cap (its `counted` fits the column, with room for 200 pages).
   - **fold-races.test.ts**, nothing run again: killed after each statement; two and five at once; a withdrawal, "only statistics", an outcome and a beacon, each before, during (begun behind each of the nine statements of an open fold, and the other way round) and after; all at once twelve times. No deadlock.
   - **fold-flood.test.ts**: 86,400 messages of one visitor in a day are one visit with 200 views and 20 clicks; 50 visitors who invent parts, links and versions stay within 203 rows a page, version and day (200 refs, `other`, and `view` and `visit`, which have no ref), and an honest visitor after them is still counted in full.
2. **schedules.test.ts and among.test.ts**: 100 companies, 3 with beacons: 3 jobs; the one without the feature is not asked; an id that was not asked about gets nothing; one that throws is not claimed, the next pass claims it, the others run; a company whose question fails gets its job.
3. **5,000 companies, 50 of them with 1,000 beacons each** (one-off measurement in `erp_test`, file removed; 4 cores, database with `fsync=off`; the compiler ran beside part of it):

   | What | Time |
   | --- | --- |
   | The question alone, nothing known yet / asked again at once | 10.4 s / 6.5 s, 50 named |
   | Whole pass before (another schedule only), twice | 5.8 s, 5.7 s |
   | Whole pass with `among`, twice | 9.6 s, 10.1 s; 50 jobs |
   | For comparison, a job for each company | 10.8 s; 5,000 jobs |
   | The other schedule is claimed after: before, twice / with `among`, twice | 5.8 s, 5.7 s / 5.7 s, 6.6 s |

   The limit of 10 s holds: the other schedule is claimed before the question is asked. The question is far slower than the 0.9 s of the spec: each transaction looks up the company and checks the database it lands in.
4. **One change of 1,000 rows of 300 visitors** (same one-off way): 107 ms the first time, 43 to 54 ms later; its locks are held 31 to 66 ms. With 40 events a message 71 ms. The longest measured was 355 ms, when all 300 visits had a full memory. Twenty withdrawals during a fold of 20,000 rows waited at most 393 ms (limit 2 s). One million beacons of visitors who are gone were dropped in 9 runs of about 4 s.
5. `node tools/checks/automations-registered.mjs`: exit 0. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, on the final code.

**What the change can reach**: `pnpm test` of packages/server/test/sites, test/automations, isolation/sites and isolation/queue, apps/worker, apps/site, tools/checks and tools/kpi/test/sites.test.ts: 88 files, 2,059 tests passed. That run was before two cases were added to fold-races.test.ts; no product code changed after it.

**Broken on purpose**, and put back: nine changes, among them no fold lock, visitors not locked, 30 minutes and 1 ms, and ids nobody asked about. Seven turned a case red at once. Two did not (no fold lock; a beacon somebody else holds): a case was added for each, and both are red now.

Not run: `pnpm verify` as a whole and the list under "After the review", which the brief leaves to the orchestrator. No browser suite: the step has no screen.

## Used:

- `parseLanding` of `@erp/ads`, `cutLanding`, `eventOf` and `BEACON` of `@erp/site`, `keyedList`, `getTenantDb`, `ctx.commit`, `BULK_BATCH_ROWS` and `SLICE_MS`.
- In tests: the gate, `busyVisitor`, `leftOf` and `placesOf` of S06.
- New: a short list of search hosts as data (source.ts). Nothing was searched outside and no file was copied; everything else is this product's own.

## Deviations:

1. **The schedules with `among` are asked and claimed after the others of their pass**, in a second claim; `onClaimed` can be called twice in a pass. The brief has one claim after the question, which would have delayed the others by about 4 s here.
2. **Two visits that are there are never joined** when a late message would stand between them: S10 and TWS6 name a visit by its id. It goes to the earlier one. So "30 minutes in the order of `at`" does not hold for a message that arrives after a later visit was folded.
3. **A late message before the beginning of a visit moves the beginning**, and one `visit` from the old day and page to the new: a second small statement, in that case only.
4. **Only links become `other`**: room is kept for the page's parts, depths and channels, else a stranger's links would push them out. A page with 3 parts counts 182 different links a day, one with 30 parts 101.
5. The 200 things a visit can add do not include its pages; those have a list of their own of 200.
6. `section` in the audit row counts messages with nothing left of their events; single invented events are in `strange`. The 60 a minute count only messages that are otherwise good, by the minute of the clock, and a visit remembers its last 60 minutes.
7. A run goes on with `again` and `loop`, so runs do not pile up under a lasting flood.
8. **sites/index.ts is unchanged**: only the job needs the fold, and an export would load `@erp/ads` into the website's own app.
9. A further test file, fold-support.ts, holds helpers.

## Skipped:

None.

## For the chain session:

- **S11**: empty `counted` of visits that *ended* a day ago, not of those that began then. A visit can go on for more than a day, and would add everything again. `BEACON_KEPT_MS` (22 hours) is exported by visits/fold.ts; `tenantsWithRows('any')` is there and tested.
- **S10**: call `markVisitOutcome` behind `saveVisits` in `fold`, before the sums. The fold never writes `outcome`, neither the column nor the sum.
- **S16**: the question for `among` took about 4 s in a pass of 5,000 companies, every minute. At 20 s the rest get a job without a question, so several times as many companies in one database end up with a job each again.
- `fbclid` counts as `ads`, as the brief says ("a click id"). Facebook adds it to unpaid links too, so unpaid visits from Facebook appear as advertising.
- **S19**: docs/HOWTO.md, "Add a schedule", does not know `among` yet; its rule stands at `defineSchedule`.
- `autobuild/state.json` was changed before this step began and was not touched.
