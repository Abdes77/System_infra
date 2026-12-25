# Plan review of track TS6C

The planning agent (opus, high) wrote the plan from `autobuild/SPEC.md`, `docs/design/part-30.md` and TS6A's branch (not in `main`
yet). Three read-only critics (opus, high) reviewed it: completeness and architecture (A), step design (D), model, effort and cost (C).
Two rounds. The first plan had 15 steps, this one has 16. The orchestrator ruled on the conflicts between them.

## Architecture (A)

| # | Finding | Outcome |
| --- | --- | --- |
| A1 | The product's own schedules keep every database awake | Applied, in another form. Checked: `records.counts` 600 s for every tenant. Schedules that may wait run once after the opening, after a new touch, and after an hour at the latest (`mayWaitDue`, TS6CS03); the worker's jobs run `withoutTouch` (TS6CS06). So nothing has to be marked in a pointer. Tag `sleep-product-schedules:` in TS6CS09a |
| A2 | A throttled touch loses the wake-up | Applied: a fresh `touched_at` that differs is activity now, spelt out as step a. of falling asleep; tags for the client and the staff lane |
| A3 | The Operations page keeps databases awake | Applied in TS6CS10: the overview answers for a sleeping database from its note; failures and retry may wake one; a cursor keeps the position of an id that left the list |
| A4 | A database without a usable credential disappears silently | Applied: the rules list from `databases_list()`; missing or unreachable is `worker_down` for that database only |
| A5 | The touch may never be sent on Vercel | Applied in TS6CS06: `waitUntil` through the existing lookup, moved to `packages/db`; 5 s limit; one-shot commands wait |
| A6 | No off switch | Applied: cursor `jobs.sleep`, command `pnpm db:databases sleep on or off`, off for everybody until switched on (Q30.42 (e), TS6CS09a, TS6CS09b, HUMAN_TODO in TS6CS15). One cursor with a list of ids instead of one per database: the watch reads it with one call |
| A7 | The capacity look can stop all sign-ups | Applied in TS6CS11; deviation from design 2.12 named in Q30.43 |
| A8 | A schedule run is lost before migration 3022 | Applied in TS6CS01: fallback on SQLSTATE 42883 |
| A9 | The hosted copy job cannot be switched over | Applied in TS6CS12 as optional parameters under conditions; one number in `aws-files.test.ts` (two schedules) becomes three |
| A10 | The drain walks every database each minute | Applied in TS6CS08 (`jobs.serves:<kind>`) and TS6CS11 (3 s of the route kept for parts and capacity) |
| A11 | Polling load at 300 dedicated databases | Applied in the simple form: `oneTenant` queues (TS6CS07), 8 lanes opened at once, measured `Load:` line (TS6CS08) |
| A12 | The note is trusted too much | Applied: `isAsleep` refuses what the rule could not have written; threat-model row |
| A13 | Changes only the platform sees | Accepted limit of one hour, written in SPEC and the runbook; no code |
| A14 | The watch is not one query | Applied: the watch reads the list and the switch only; "none" and "does not open" are kept 60 s; a platform error closes no lane |
| A15 | Final failures of staff jobs wait | Applied in TS6CS09b: an explicit touch at both hand-overs between the client and the staff lane |

## Step design (D)

| # | Finding | Outcome |
| --- | --- | --- |
| D1 | The stop does not stop | Applied as ruled: `ab.mjs pause` during TS6CS04, order in SPEC "Where the build stops", STOP in the title, probe `merged` kept. Checked in `ab.mjs`: a pause before the *build* gate would withhold the review, so it goes before the gate after the review |
| D2 | A reviewer can never repair a migration | Applied: compared with the commit the step started from; 3024 to 3029 for repairs, also in TS6CS13; rebuild command in the common file (without `erp_perf`, whose data set is slow to make) |
| D3 | TS6CS02's test recipe proves nothing | Applied: a second database of its own |
| D4 | `nextWork` cannot be tested on the shared database | Applied: seam `tenantIds`, tag `next-empty:` |
| D5 | TS6CS07 misses TS6CS06 | Applied the other way: the probe asks each step only for its own files, so TS6CS07 can be built when TS6CS06 is blocked |
| D6 | A blocked copy step makes the end impossible | Applied: `docs`, `suites` and `accepted` read `state.json` |
| D7 | TS6CS13 must depend on TS6CS10 | **Not applied.** Its reason is gone: sleeping is off for everybody (A6). With the dependency a blocked TS6CS10 would skip acceptance and documents. Instead TS6CS15 then writes that sleeping must stay off |
| D8 | The time budget is enforced too late | Applied: a budget per step in `cases` |
| D9 | The KPI check cannot fail | Applied with C2: probe `accepted` |
| D10 | TS6CS09 is too big | Applied: 09a (client lane, note, switch, KDB9) and 09b (drain, starting worker, staff, command) |
| D11 | Nothing checks a reviewer's full verify | **Not applied** (ruling): reviewers run none, see C4 |
| D12 | `docs()` fails right work late | Applied: "new lines only" in the common file, checked after every step |
| D13 | The common file contradicts two briefs | Applied |
| D14 | `backupSources` loses secrets, breaks restore | Applied: `backupSecrets`, and `optional` for restore |
| D15 | TS6CS05 leaves two briefs and one step unchecked | Applied |

## Model, effort and cost (C)

| # | Finding | Outcome |
| --- | --- | --- |
| C1 | TS6CS11 spans two packages | Applied: `databaseSizeBytes` in TS6CS07; TS6CS11 depends on it and owns `packages/server-admin` only |
| C2 | Acceptance runs twice | Applied: `accepted` reads the records and compares every KPI with main's |
| C3 | The stop is only a title | As D1 |
| C4 | Reviewers run a second full verify | Applied as ruled |
| C5 | K1, K4, `kpi:jobs` run too often | Applied: "The gate also runs"; the builder runs K1 only in TS6CS13 |
| C6 | Gate checks run files twice | Applied: folders in `cases`, the second command gone |
| C7 | TS6CS13 proves things again | Applied: `s6c-1` to `s6c-4` are written by the steps that build the functions; `s6c-4` stands in the test of `server-admin`, which `packages/server` may not import |
| C8 | Three agents for one name comparison | Applied: probe `names` (tried on TS6A's branch: it misses only what `main` brings and TS6CS03 adds) |
| C9 | Too many Fable reviews owed | Applied: one line for the track, written by TS6CS15. Whether it is deferred at all depends on the account's Fable usage (under 70 %: do it before the merge); the track session asks the chain |
| C10 | A failed Sonnet step is retried on Sonnet | Models stay (ruling). **Deviation from COORDINATION section 13:** `ab.mjs` gives attempt 2 to the same model at a higher effort and Opus only at attempt 3; the tool is the same on every branch and no track edits it. It concerns TS6CS04, 10, 11, 12, 14 and 15; their briefs leave no open choice |
| C11 | Nothing keeps output short | Applied in the common file |
| C12 | TS6CS12 leaves a decision open | Applied. Tried on Node 22.24: `seal.ts` does not load in plain `node` (parameter properties in `contract.ts`); `tsImport` works and is what `online.ts` uses |
| C13 | Large files without a range | Applied |
| C14 | The drain's cursor is not asked for | Applied: gone; the start rotates with the minute. The cursor `jobs.serves` is A10's, for another purpose |
| C15 | Everything runs again at closing | Applied: SPEC says `main` is merged just before TS6CS14; the three `--only` checks left its gate |

## Round 2 (the last one)

| Finding | Outcome |
| --- | --- |
| Staff jobs make work for the client lane that nobody sees | Applied. Checked: a restore ends with `rebuildPointers({ role: 'client' })`, which commits. Only the client worker and client drain run jobs inside `withoutTouch`, which now names its database; tag `sleep-staff-writes:` (corrects A1 and A15 of round 1) |
| A restored copy the environment names is opened before the first list | Applied in TS6CS08: only `main` opens before a list answered; the drain and the staff overview fall back to the last list or `main`, not to the environment's ids (TS6CS08, TS6CS10) |
| The cursor `jobs.serves` breaks tests that share one platform | Applied: cursor and notes obey `workerIds` and `now`; a worker or drain with `tenantIds` or `schema` writes neither unless asked. Checked: all five named tests pass `workerIds`; `records-index-fill.test.ts` is in the paths of TS6CS08 |
| `mayWaitDue` with one common time starves a schedule | Applied: each schedule by its own last real claim. That also settles the 3,600 s period (due seconds after each hourly wake). Where sleep is not allowed, schedules run as on `main` |
| The test recipe of TS6CS02 cannot be carried out | Applied: two scratch databases, all variables stubbed before the first import, no `schema`, seam `reopenMs` |
| A shallow clone has no merge base | Applied: "History first" in SPEC; `base()` fails instead of answering HEAD |

## Changes after the review (chain session, 23 December 2026)

| Change | Where |
| --- | --- |
| A staff alert while the last open shared database is past its limit | TS6CS11 (`alert-last-open:`), Q30.43 |
| The independent review of the track runs on Fable at high when the account is under 70 % | review of TS6CS13, switched on just before that step (a plan that lists `fable` would let failed build steps climb to it); SPEC "The Fable review"; replaces the ruling of C9 |
| TS6A is merged from its pull request in the lane, not from main; the probes `merged` and `base()` follow | SPEC "What happened"; `ts6c-checks.mjs` |

## Changes after TS6CS05 (23 December 2026)

Sources: `Plan changes needed:` of TS6CS05, its review, the reviews of TS6CS01 to 04, findings TS6A-F3, F5 and F6, TS6A's second head, the
orchestrator's rulings. Each was compared with the code first.

| Change | Where |
| --- | --- |
| `routedTransaction` and `onDatabase` named: only they know the database really used | TS6CS06, Read |
| The portal's sign-in now opens a write transaction for unknown addresses too: the touch may not show in the answer; two portal tests in `cases`, the folder protected | TS6CS06 (second head) |
| Credentials are read one at a time; only the one `dispatch` case of registry.test.ts changes | TS6CS07 |
| An evicted pool gets the transaction limit of the process instead of 5 s; tag `pool-evicted:` | TS6CS07 (F3) |
| lane.ts named; the list of databases gets a time limit of 30 s; how a lane learns the kind | TS6CS08 |
| An attempt used in a read-only window is left to TS6D: nothing sets that state before moves | TS6CS08, SPEC "Out of scope" (F3) |
| lane.ts and schedules.ts named. **Not as the review proposed:** `runSchedules` gets an option `onClaimed` instead of a new field in its answer, since tests compare the answer whole | TS6CS09a |
| The 20 s of an idle pool, a handler that outlives the grace, the real 70 minutes of a `mayWait` schedule | TS6CS09a |
| lane.ts named; the switch is written behind one advisory lock | TS6CS09b |
| `feed-expire` leaves a sleeping database out, through one function of sleep.ts; tag `feed-expire-asleep:`; its files owned, its test in `cases` | TS6CS09b, SPEC Q30.42 (g) and "Decisions taken by default" (ruling; replaces the report's lines for TS6CS09a, 13 and 15 that called it a known cost) |
| Leftover rows of `platform.databases`: tests speak about their own ids only | common file, TS6CS10 (F6) |
| Two reads at once; the hour stays open when the registry cannot be read; a failing database goes last; no credential is one log line; tag `capacity-no-credential:` | TS6CS11 (report, second head, F6) |
| The cron route runs no capacity look in an app that was given a test's list of databases; `capacityTick: false` in the other tests that call it | TS6CS11 (F6; the tests of test/cron count reports and stay unchanged) |
| `staleCopies` is asked for one name at a time, since a sidecar that is no JSON makes it reject | TS6CS12 (review of TS6CS04) |
| K1: the builder runs the folder and keeps the report, line `K1 run:`; a failed assertion is never called flaky | common file, TS6CS06, 07, 13, 14 (ruling) |
| K1 gate checks 600 s instead of 400 s | plan.json, TS6CS06, 07, 13 (the finished steps stay) |
| `test:split` out of the strict suites; run once beside them, new probe `split` with the nine names, line `Split run:` | TS6CS14 (F5, ruling) |
| Room: K1 measured first, 1.5 times its time, also for the two extras suites with the same command; where the room is; probe `suites` compares timeouts with the recorded times | TS6CS14 (ruling) |
| The values compared with are those of the commit `base` prints | TS6CS14 |
| Section 20.8 and the table of narrow functions, the HOWTO sentence "Until TS6C", the pool sentence, `feed-expire`, 70 minutes | TS6CS15 |
| TS6CS12: nothing in the report; the setup of `multi` and `parts-tick.ts` as exemplar still hold with the lines above | checked |
| TS6CS08 also closes the gap TS6CS07 found (a retired database, restored copies among them, that a variable still names was served after a restart) and makes the 60 s look real | TS6CS08 items 4 and 5, tag `registry-unlisted:` |
| Briefs of TS6CS14 and TS6CS15 brought up to the merge of main 4258035c0: room from core suites, K4's known cause in main, what else wakes a database, TS7B's request | autobuild/reports/TS6CmergeMain.md |

## Warnings of `node autobuild/ab.mjs validate`

| Warning | Answer |
| --- | --- |
| the last step should be kind "accept" | The documents come after the acceptance run by `autobuild/CHAIN.md`, as in T16V, T17P and TADF |
| milestone M1 has 4 steps but no "integrate" step | TS6CS05 is that step; it stands in its own milestone because it can only run after the merge |
| milestone M3 has 8 steps but no "integrate" step | TS6CS13, right after it, reads the diff of the whole track and the seams |
