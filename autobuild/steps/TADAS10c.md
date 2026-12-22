# TADAS10c · What starts a run

- Mark: after TADK, TADS, TADW and the budget list of part 39 (contract file, section 2: `needs` first).
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1424 Q41.1401 Q41.1428 Q41.1429`

## Outcome

Whatever should make the planner look at a tenant again is written down in the same transaction and makes it due, and nothing
that comes meanwhile is lost or put off.

## Read

- autobuild/steps/TADA-contract.md
- autobuild/steps/TADA-budget.md (its words on Q41.1424); packages/server/src/advertising/planner/state.ts,
  packages/server/src/advertising/planner/runs.ts; packages/db/src/contract.ts: `ads_due_*` and their comments
- packages/server/src/advertising/jobs.ts, core/state.ts, limits/budget.ts, accounts/life.ts; TADAS01's answers under "Waking"
- docs/HOWTO.md: "Add a job", "React to an event"; packages/server/test/isolation-jobs/README.md

## Owns

- packages/server/src/advertising/planner/causes.ts; packages/server/test/advertising/planner/causes.test.ts
- added lines: packages/server/src/advertising/jobs.ts, limits/budget.ts, accounts/life.ts (one line each: `addCause`);
  packages/server/test/isolation-jobs/advertising-tada.ts

## Do not change

- What TADS's lines around the two edits do.
- The contract file, section 3, "Never edited".

## Interfaces and what is settled

- **The causes** are those of Q41.1424, what TADA-budget.md adds, and three the spec leaves out (DECISIONS lines), because a
  wrong place or a service that is gone would else run on until the monthly run: `brief` (staff saved values or media, in that
  transaction), `facts` (the event `knowledge.item.changed`, which exists, due 60 minutes after the first change, so that a
  whole crawl makes one run), `mode` (tenant or account, by the event TADAS01 names). One table in `causes.ts`.
- **An entry has a mark.** `addCause(tx, { cause, key?, at?, takeOver?, now })`: an equal cause (same `cause` and `key`) gets a
  **new mark** and the earlier `at`; `doneCause` removes only the mark its run took. So the same cause that comes again while
  its own run is open stays and is run again.
- `refresh` has at most 30 entries; above that `addCause` answers false and `refreshAd` says `open_already`. `swap` is one
  entry, for the running version. The others are few by their kind; none of them is ever refused.
- **Waking.** The due table stands in the platform database, so the put cannot be in the tenant's transaction: an event of the
  same commit starts the small job `advertising.plan-wake`, which calls `ads_due_put`. That job also takes `advertising.started`
  (cause `start`), `knowledge.item.changed`, the mode's event and TADM's `advertising.account.changed`. Its feature is that of
  TADS's jobs, **not** `advertising.planner`: a tenant that starts while the planner is off keeps its cause.
- **A daily look repairs what an event lost** (tried ten times and given up): `nextDue(state, openRun, now)` is never later than
  24 hours while the tenant's state is `starting` or `on`. A look with nothing pending costs no AI request and no version. The
  cause `monthly` is made by the look on or after `monthlyAt(tenantId, month)` when `month_done` is another month: the 2nd to
  the 6th and an hour, both from a hash of the tenant's id.
- `nextDue` with a run open: the end of its lease, or `wait_until` when it waits, or 24 hours for a wait without an end; "now"
  only when a pending cause ends that wait (`endsWait(cause, waitingFor)`: `budget` ends `budget`). With no run open: now while
  an entry is due, else its `at`, else the monthly time, all within the 24 hours.
- `takeCause(state, now)`: the first entry that is due, `staff` before the others.

## Done when

- `causes.test.ts`: each cause from its source to a due row; **the same cause again while its own run is open**; 31 refreshes
  and a `budget`; a stop between commit and wake; a wake that is given up, found by the next day's look; key off and on again; a
  crawl of 200 facts makes one run; a later `at`
- `nextDue` as a table: every state of a run against every kind of entry; no answer is "now" while nothing can be done
- 5,000 tenants spread over the 5 days, no hour above 1.5 times the average
- the isolation case of the job; the tests of TADS unchanged
- every command of `node autobuild/steps/tada-checks.mjs gate TADAS10c` passes, last of all your `save TADAS10c` (contract file,
  section 1); the report has `Rule 14:`, `Provides:`, `Size:` and the line `Verify: exit 0 in <s> s`

## Out of scope

- The run (TADAS10d). Refresh and swap (TADAS12b). The procedures of staff (TADAS13).

## Review

By an agent that did not see the work, on Opus at high effort. Take every pair "cause arrives" and "run ends": which order loses
it? Take every wait: what wakes it, and what wakes it for nothing?
