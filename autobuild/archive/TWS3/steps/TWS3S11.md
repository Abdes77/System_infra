# TWS3S11 · Kept and forgotten

## Outcome

Nothing is kept longer than the privacy text says, also after the feature was switched off. A person who asks the company is forgotten as if he or she had refused on the site.

## Read

- autobuild/SPEC.md, Q45.308 (the landing of an outcome), Q45.310, Q45.312, "Contracts" (`tenantsWithRows`, Locks)
- packages/server/src/sites/ jobs.ts, erase.ts, outcomes.ts (`eraseOutcomePerson`, `OF_RECORD`), register.ts, consent/back.ts, visits/ fold.ts, steps.ts, jobs.ts
- packages/server/test/sites/clean-job.test.ts, packages/server/test/isolation-jobs/sites.ts; packages/server/test/isolation/ the file that calls `eraseSitePerson` (sites.test.ts)
- packages/jobs/src/registry.ts (`among`, S09), sleep.ts (`mayWaitDue`: up to just under two hours); packages/server/src/automations/exceptions.json; tools/checks/job-account.mjs with job-account-listed.json

## Owns

- packages/server/src/sites/visits/ keep.ts (new), jobs.ts; packages/server/src/sites/consent/forget.ts (new); sites/erase.ts (item 3); sites/index.ts
- packages/server/src/automations/exceptions.json (one name, under housekeeping); packages/jobs/test/sleep.test.ts (the number of schedules that may wait, with the reason)
- packages/server/test/sites/visits/keep.test.ts, packages/server/test/sites/consent/forget.test.ts (new); isolation-jobs/sites.ts (entries); docs/DECISIONS.md (end)

## Interfaces

From the steps before: a schedule that may wait also needs its line in packages/server/test/background/schedules-may-wait.test.ts, which pins the list (S09 had forgotten it); this step owns that line and runs the file. And: a visitor deleted after 400 days without `takeBack` would leave his or her id in older rows of `site_steps` (S10). Nothing may name a visitor who is gone: empty the id in the same change, in steps and wherever else it stands but the proofs of consent, and let a case search every table for it.

From the steps before: empty `counted` of visits that ENDED a day ago, not of those that began then: a visit can go on for more than a day and would count everything again. `BEACON_KEPT_MS` (22 hours) is exported by visits/fold.ts, `tenantsWithRows("any")` is there and tested (S09).

From the steps before: call `takeBack(tx, { siteId, visitorId, all: true })` (S06: it has no `basis`) and, when it says true, `addConsent(tx, { …, basis: "on_request" })` of consent/back.ts in the same change; the table wants a language, which no request gives here: take the first language of the site. Two kinds of visitors nobody can name are left for the cleaning of this step: a yes whose cookie never arrived, and a yes overtaken by a refusal with another ticket. A case for each.

1. **`sites.visits-clean`**: **hourly**, queue `bulk`, feature `core`, `account: 'records'`, `mayWait`, `among: tenantsWithRows('any')` (beacons, visitors, visits, consents); slices of 1,000 rows and `again`. The times are Q45.310, as constants in keep.ts that a test compares with the numbers in the privacy text of the catalog and in clause 5.1. A beacon goes after **22 hours**, whoever failed to fold it: on a database that sleeps a pass with `mayWait` can come just under two hours after the last, so none is older than 25. The constant is one with the fold's, and a test holds 22 + 2 < 25 against `MAX_SLEEP_MS`.
2. It also deletes the lost twin of two tabs that answered at once: a visitor with `scripted`, **made between 1 and 24 hours ago**, without visit, beacon, outcome or step. Never an older one: after 90 days a visitor whose yes still holds has no visit left, and its next page view would end as a refusal nobody gave. Never one without script: it sends no page view at all. Both go with the 400 days. It empties `counted` of visits a day old and `landing` of outcomes older than 30 days, and takes the locks in the one order: visitor first.
3. **`forgetVisitorsOf(tx, typeId, recordId)`**: the visitors of the outcomes that name the record or have it as their lead, found without a lock, locked in the order of their ids, their outcomes read again, `takeBack` with `all` and `on_request` for each, and one consent row each. **`eraseSitePerson` runs it before its list**, not as a line of it: any line, whatever its key, may lock a row of a visitor or empty the id that leads to the visitor. In erase.ts: the list is read first (it throws while nothing is registered, and a test of TWS1 holds that), then the visitors, then the list. Nobody can register anything before it. The import must close no circle; if it does, a setter in erase.ts filled by register.ts. A test registers a line with the made-up key `a` that reads the outcome's visitor and tries its lock: the visitor is gone by then.
4. A visitor who is gone after a clean-up by age leaves outcomes as they are; the id in them names nothing.

## Done when

- `pnpm test packages/server/test/sites packages/server/test/isolation/jobs.test.ts packages/server/test/isolation/sites.test.ts packages/server/test/jobs` passes: each time on both sides of its border with a moved clock; the feature and `sites.core` off: still cleaned; a killed slice; consents 25 months less a day refused by the database. Beacons: the fold off for two days **and a database that sleeps, the passes as late as `mayWaitDue` allows**: none older than 25 hours at any moment. The two tabs; a visitor at 59 minutes, 61 minutes, 23 and 25 hours; **day 91, all visits deleted: the visitor stays and its next page view is written**; a yes without script after 2 hours and after 300 days: still there; a visitor whose first beacon arrives while the pass looks at it; an erased person with two sites, two visitors and an outcome of somebody else.
- `pnpm test packages/jobs` passes. `node tools/checks/job-account.mjs` and `node tools/checks/automations-registered.mjs` exit 0; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass.

## Lines for docs/DECISIONS.md

- the cleaning runs every hour, not every day: "at most 25 hours" for a page view must be true also when the fold is stuck.
- the cleaning of visits runs under `core`: what a visitor was told about how long things are kept must hold after the feature was taken away.
- `eraseSitePerson` forgets the visitors before it runs its list, so no line of any track can empty the way to them or take a lock in another order.
- page views are deleted after 22 hours so that "at most 25" is true on a database that sleeps, too.
- only a visitor of the last day can be taken for a lost one: an older one without visits is somebody whose visits have run out.

## For the reviewer

You did not see the work and try to break it. Find a row that outlives its time, and one that is deleted too early (a visit with an outcome). Forget a person: what of another person, another site, another company went with it? What of this person is still there, in which column?

## Out of scope

The procedure around it (S12); origins (S20).

## Do not change

packages/server/src/images/**, packages/server/src/knowledge/**, packages/server/src/auth/**, packages/server/src/middleware/stage.ts, packages/server/src/sites/door/** (but what "Owns" names), tools/kpi/sites.mjs, tools/build/site-script.mjs, packages/site/**, docs/contracts/**: other tracks own them. A test that is wrong there is reported under `For the chain session:`, never worked round. TWS1 (steps S11 to S13) and TWS8 (forms) are built at the same time: into a list several tracks share goes one line, in the order of the key; everything else goes into files of our own.

## Proving it

- **Never start `pnpm verify`, as builder or as reviewer.** "Keep `pnpm verify` passing" in your instructions means: break nothing it checks. The orchestrator runs it once, after the review.
- `pg_ctlcluster 16 main start` before any database command. Made-up people and companies under `.example.test`. A new test file that changes process-wide things (environment, modules, clocks) needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project: `--project node` alone leaves out most isolation files. Own experiments use the database `erp_test`, never `erp_dev`.
- Red now and then without a reason of this step (order 1278, the keeper repairs both in main): brand-pictures.test.ts with `picture_broken`, after a file that left `--expose-gc` on; one case at its 5 s limit while door-marks.test.ts holds connections. Run such a file alone and name both results. Never loosen, skip or raise a test, a check or a limit.
- Existing code first (builder rule 14): the table **Used:** of autobuild/reports/TWS3S01.md names what is there; add what you found. Everything here is this product's own; search outside only when a generic piece turns up.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS3S11: ` (a `CONTRACT` line as the command prints it). The report has `Used:`, `Deviations:`, `Skipped:` and `For the chain session:`.
- The reviewer runs the step's tests, follows each new function to all its callers, and lists what was run and what was only read. If anything outside autobuild/ and docs/ was changed, the first line of the review report says so.

## After the review

Run once by the orchestrator after the review ended, on the final code (autobuild/SPEC.md, "Gates"): `bash autobuild/handoff/TWS3/after-review.sh TWS3S09 TWS3S10 TWS3S11`, one shared run of these steps when the last of them is reviewed (order 1214), always with the whole `pnpm verify` in place of the package tests below. **Neither builder nor reviewer runs these or writes their line `Verify: …`**; of the tests of other packages they run what their change can reach.

  - `pnpm verify`
