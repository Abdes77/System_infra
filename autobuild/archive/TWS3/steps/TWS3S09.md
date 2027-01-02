# TWS3S09 · Folding

## Outcome

The page views of a company become visits and sums of the day, every one counted exactly once, whatever is killed and whoever runs twice; never for a visitor who took it back, never beyond a ceiling a stranger could push, and only for companies that have page views, without standing in the way of anybody's workflows.

## Read

- autobuild/SPEC.md, Q45.306, Q45.301, "Contracts" (`BEACON`, `foldBeacons`, `onVisitsFolded`, `tenantsWithRows`, `among`, Locks), Q45.311
- docs/HOWTO.md: "Add a job", "Add a schedule", "Do bulk work in slices"; packages/server/src/sites/jobs.ts (`cleanSites` as pattern); packages/jobs/src/ account.ts, registry.ts (`defineSchedule`), schedules.ts (`runSchedules`, `wouldRun`, `wakingSchedules`)
- packages/jobs/test/ schedules.test.ts, sleep.test.ts from line 567 on (it counts the schedules that may wait: 5); packages/server/src/automations/exceptions.json with tools/checks/automations-registered.mjs
- packages/server/src/sites/ visitor.ts, consent/back.ts, visits/message.ts, visits/folded.ts; packages/site/src/client/words.ts
- packages/ads/src/landing.ts (`parseLanding`: it needs a whole address); .dependency-cruiser.cjs near `T('ads-text')` in the list of packages/server
- packages/server/test/isolation-jobs/README.md and sites.ts; packages/server/test/sites/clean-job.test.ts

## Owns

- packages/server/src/sites/visits/ fold.ts, days.ts, source.ts, among.ts, jobs.ts (new); one line in packages/server/src/jobs/index.ts; sites/index.ts; packages/server/src/automations/exceptions.json (one name, under housekeeping)
- packages/jobs/src/ registry.ts and schedules.ts (item 6), packages/jobs/test/ schedules.test.ts (added cases) and sleep.test.ts (5 becomes 6, with the reason; its case waits until each such schedule ran, so its company gets a page view, or the case leaves out a schedule nobody is due for)
- packages/server/package.json, pnpm-lock.yaml and one line in .dependency-cruiser.cjs for `@erp/ads`, if it is not there yet (another track adds the same line)
- packages/server/test/sites/visits/ fold.test.ts, fold-races.test.ts, fold-flood.test.ts, source.test.ts, among.test.ts (new); isolation-jobs/sites.ts (one entry); docs/DECISIONS.md (end)

## Interfaces

From the steps before: a reload, and a way back that loads the page anew, tell the source again, because `document.referrer` stays (S08). The fold does not count that as a second arrival of the same visit: the first source of a visit stands until a new one with a campaign or a click id comes. A case for a reload, one for a way back, one for a second advertisement in the same visit.

From the steps before: visits/folded.ts (S04) holds the list `onVisitsFolded` and its keys, not yet a function that runs it: it comes here, with its first caller; this step owns that file too.

From the steps before: `counted` of `site_visits` must be an object (emptied: `{}`) and holds at most 65,536 bytes. Stop at the cap of the spec BEFORE writing: a row above the limit fails the whole change, and with it the same beacons again and again. A case with a visit at the cap.

1. **One change**, at most 1,000 beacons: the tenant's fold lock (`pg_try_advisory_xact_lock` on a key of its own; taken by another: end, nothing written); the ids and visitors of the oldest beacons, **without a lock**; the visitors `for share` in the order of the id; the beacons again, `for update skip locked`; the visits; the sums; the beacons deleted; `onVisitsFolded` with the views (its keys first). The visitor's row is never changed. A run makes changes until nothing is left or its time is used, then `again`; one that finds no beacon commits nothing. The longest change is measured: a withdrawal that waits for it must stay within 2 s.
2. **Dropped, and counted in the audit row by reason**: visitor gone; a version that is not this site's; a page the version does not have; a section that is not on that page; above 60 messages a minute of a visitor; older than 22 hours (the same constant as the cleaning, S11). There is no ceiling of the site here: the route has one, with shares of networks; the fold cannot tell a stranger's message from a flood's. The outline of a version (pages, sections) is read once a run, not the whole document.
3. **A visit** goes on while no more than 30 minutes lie between two messages, in the order of `at`, across runs and for messages that arrive late.
4. **What counts** is decided here and nowhere else, by `counted` of the visit: `seen`, `depth`, `form`, `sent` and a visited page once a visit, page, version and ref; views 200, clicks 20 a visit; at most 200 refs a page, version and day, then `other`. The sums are added in one statement, rows in the order of their key.
5. **source.ts**, pure: `sourceOf(from, ref)` → `utm`, `platform`, `channel`, path, host. `from` is a path, so it is put behind a fixed origin before `parseLanding` reads it; a test has a path with a click id, one with `//`, one with a fragment. `ads`: a click id or a paid campaign of ours; `campaign`: any `utm` value; `search`: a host of a short list as data; `link`; `direct`. The visit's `landing` keeps the whole address only from a `whole` source.
6. **`defineSchedule({ …, among })`**: `among(databaseId, tenantIds): Promise<readonly string[]>`. `runSchedules` holds the active tenants of its database already; for each due schedule that has `among` it asks once, **before the claim**, with those for which `wouldRun` holds, and queues only for the ones named that it had asked for. If `among` throws, that schedule is not claimed in this pass (so its turn is not lost), it is logged, and the others go on. A schedule with `among` never wakes a sleeping database by itself. Without `among` nothing changes for any schedule.
   **`tenantsWithRows(what)`** (among.ts) goes over the ids with `getTenantDb(id).read` and one `select exists (…)` by the primary key, at most 4 at once: each company is asked in its own context, so no function of the database sees two. One that fails or is busy is named: its job then finds out. After 20 s the rest are named without a question. No definer function, no mark on the platform (PLAN_REVIEW.md, round 2, 1).
   **Measured here with 5,000 companies with the feature, 50 of them with beacons**: the time of the question, of the whole pass before and after, and that another schedule due in the same pass is claimed no more than 10 s later than without it. If it does not hold, do not raise a number: stop with `Plan changes needed:`; the way then is a function of the database that is given the ids and sets the tenant for each, which needs clauses 1.4 and 2.1 and so a reviewed step of its own.
7. The job `sites.visits`: queue `bulk`, feature `sites.tracking`, `account: 'records'`, every 60 s, `mayWait: true`, `among: tenantsWithRows('beacons')`. The audit row and the event hold numbers and codes.

## Done when

- `pnpm test packages/server/test/sites/visits packages/server/test/isolation/jobs.test.ts packages/server/test/jobs packages/jobs` passes. fold.test.ts: 200 generated histories against a second, simple way of counting written in the test, equal in every visit and every sum. fold-races.test.ts, retry off: killed after each statement and run again; two at once; a withdrawal, an answer changed to "only statistics", an outcome being written, a beacon arriving, each before, during and after; **no deadlock**. fold-flood.test.ts: one visitor who sends all it can for a day, 50 visitors who invent sections, links and versions: the rows of `site_days` stay below the ceiling the spec gives.
- schedules.test.ts and among.test.ts: 100 companies of which 3 have beacons: 3 jobs; a company without the feature is not even asked; `among` that names a stranger's id queues nothing for it; one that throws: not claimed, claimed by the next pass, the others run; one company whose question fails gets its job; the 5,000 of item 6, with the times in the report.
- One change of 1,000 rows of 300 visitors: its time is in the report. `node tools/checks/automations-registered.mjs` exits 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass.

## Lines for docs/DECISIONS.md

- a visit belongs to the UTC day it began, a page view to its own day; what is seen or read counts once a visit and page.
- one fold a company at a time, by a lock of the transaction: two at once would open two visits for one visitor.
- a schedule can name the companies it is for (`among`): folding costs one small read for those without page views, and runs in `bulk`, behind nobody's workflow. Each company is asked in its own context, by the process that queues the jobs; a function that sees all companies was turned down.
- the fold never changes a visitor's row; the newest landing address stands at the visit. So it holds its lock with others and never waits for one it blocks.

## For the reviewer

You did not see the work and try to break it. Count a beacon twice or lose one. Bring back a visitor who said no. Make company A's job touch company B, or `among` queue a job for a company it was not asked about. Hold one company's question for a minute: who else waits? Push `site_days` past its ceiling. Find two writers who take two rows in two orders. What does a million dropped beacons do to the next run? Read every schedule of the product: does one behave otherwise now?

## Out of scope

The outcome of a visit (S10), the cleaning (S11), the measurement (S16).

## Do not change

packages/server/src/images/**, packages/server/src/knowledge/**, packages/server/src/auth/**, packages/server/src/middleware/stage.ts, packages/server/src/sites/door/** (but what "Owns" names), tools/kpi/sites.mjs, tools/build/site-script.mjs, packages/site/**, docs/contracts/**: other tracks own them. A test that is wrong there is reported under `For the chain session:`, never worked round. TWS1 (steps S11 to S13) and TWS8 (forms) are built at the same time: into a list several tracks share goes one line, in the order of the key; everything else goes into files of our own.

## Proving it

- **Never start `pnpm verify`, as builder or as reviewer.** "Keep `pnpm verify` passing" in your instructions means: break nothing it checks. The orchestrator runs it once, after the review.
- `pg_ctlcluster 16 main start` before any database command. Made-up people and companies under `.example.test`. A new test file that changes process-wide things (environment, modules, clocks) needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project: `--project node` alone leaves out most isolation files. Own experiments use the database `erp_test`, never `erp_dev`.
- Red now and then without a reason of this step (order 1278, the keeper repairs both in main): brand-pictures.test.ts with `picture_broken`, after a file that left `--expose-gc` on; one case at its 5 s limit while door-marks.test.ts holds connections. Run such a file alone and name both results. Never loosen, skip or raise a test, a check or a limit.
- Existing code first (builder rule 14): the table **Used:** of autobuild/reports/TWS3S01.md names what is there; add what you found. Everything here is this product's own; search outside only when a generic piece turns up.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS3S09: ` (a `CONTRACT` line as the command prints it). The report has `Used:`, `Deviations:`, `Skipped:` and `For the chain session:`.
- The reviewer runs the step's tests, follows each new function to all its callers, and lists what was run and what was only read. If anything outside autobuild/ and docs/ was changed, the first line of the review report says so.

## After the review

Run once by the orchestrator after the review ended, on the final code (autobuild/SPEC.md, "Gates"): `bash autobuild/handoff/TWS3/after-review.sh TWS3S09 TWS3S10 TWS3S11`, one shared run of these steps when the last of them is reviewed (order 1214), always with the whole `pnpm verify` in place of the package tests below. **Neither builder nor reviewer runs these or writes their line `Package tests: …`**; of the tests of other packages they run what their change can reach.

  - `pnpm test packages/jobs packages/server packages/server-admin apps/admin apps/client apps/portal apps/site apps/worker apps/workspace tools`
