# TADAS10c · What starts a run

- Mark: after TADK, TADS and TADW (contract file, section 2: `needs` first).
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1424 Q41.1401 Q41.1428 Q41.1429`

## Outcome

Whatever should make the planner look at a tenant again is written down in the same transaction and makes it due, and nothing
that comes meanwhile is lost or put off.

## Read

- autobuild/steps/TADA-contract.md
- autobuild/steps/TADA-budget.md, point 2; packages/server/src/advertising/planner/state.ts,
  packages/server/src/advertising/planner/runs.ts; packages/db/src/contract.ts: `ads_due_*` and their comments
- packages/server/src/advertising/jobs.ts, core/state.ts, limits/budget.ts, accounts/life.ts; TADAS01's answers under "Waking"
- docs/HOWTO.md: "Add a job", "React to an event"; packages/server/test/isolation-jobs/README.md

## Owns

- packages/server/src/advertising/planner/causes.ts, packages/server/src/advertising/planner/wake.ts;
  packages/server/test/advertising/planner/causes.test.ts, packages/server/test/advertising/planner/imports.test.ts (the rule
  for `causes.ts`)
- added lines: packages/server/src/advertising/jobs.ts, limits/budget.ts, accounts/life.ts and the file that holds
  `budgetShareChanged` (one line each: `addCause`), watch/sweep.ts (one line);
  packages/server/test/isolation-jobs/advertising-tada.ts

## Do not change

- What TADS's lines around the three edits do.
- The contract file, section 3, "Never edited".

## Interfaces and what is settled

- **The causes** are those of Q41.1424 and among them three that came with the plan (DECISIONS lines), because a wrong place, a
  service or a claim that is gone would else run on until the monthly run: `brief` (staff saved values or media, in that
  transaction), `facts` (the event `knowledge.item.changed`, which exists, due 60 minutes after the first change, so that a
  whole crawl makes one run), `mode` (tenant or account, by TADS's event `advertising.settings.changed`; an account activated or
  closed: `advertising.account.changed`, cause `account`). One table in `causes.ts`, to which others add a row and nothing else
  (`stop`: TADAS12c; `challenge`: a later track).
- **An entry has a mark.** `addCause(tx, { cause, key?, at?, takeOver?, tries?, mark?, now })` (`mark`: made by the caller with `newId()`, else made here;
  `openRun` needs `causeMark` before its `also` runs, TADAS00): an equal cause (same `cause` and `key`)
  gets a **new mark** and the earlier `at`; `takeOver` stays true once it was. So the same cause that comes again while its own
  run is open stays and is run again.
- **`settleCause(tx, { done: mark, then?: { cause, key?, at, tries }[], now })`** is the one way a run ends its cause: first the
  entry with that mark goes, then the new ones are added. So a `swap`, `retry` or `needs` that sets itself again for later gets
  its own later `at`, not the past one. `tries` counts them (`swap` 14, `retry` 3).
- A tenant that stopped: only the entries whose marks were read together with the state go; the state is read again in the same
  transaction.
- **The three lines in TADS** (budget in force, an account's status, `budgetShareChanged`): `await addCause(tx, { cause, now })`
  as the **last** statement of that change's `apply`, after every lock of TADS, because the state row is locked last (contract
  file, section 5). `budgetShareChanged(db)` splits in one `commitChange`, with its time in a variable; the watchdog runs
  afterwards in a transaction of its own, so our line stands before it, inside `apply`. `causes.ts` imports `./state.ts`,
  `@erp/db`, `@erp/jobs` and nothing of `advertising/`, so TADS's files that import it make no cycle; `imports.test.ts` holds
  this. What needs TADS (`repairPlanDue`, the wake job, the look) stands in packages/server/src/advertising/planner/wake.ts.
- `refresh` has at most 30 entries; above that `addCause` answers false and `refreshAd` says `open_already`. `swap` is one
  entry, for the running version. The others are few by their kind; none of them is ever refused.
- **Waking.** The due table stands in the platform database, so the put cannot be in the tenant's transaction: `addCause` calls
  `enqueueJob(tx, …)` of `@erp/jobs` in the same commit for the small job `advertising.plan-wake`, which calls `ads_due_put`.
  That job also takes `advertising.started` (cause `start`), `knowledge.item.changed`, the mode's event and TADM's
  `advertising.account.changed`. Its feature is that of TADS's jobs, **not** `advertising.planner`: a tenant that starts while
  the planner is off keeps its cause.
- **The daily look.** `nextDue(state, openRun, now)` is never later than 24 hours while the tenant's state is `starting` or
  `on`; each look writes `looked_at` and costs no AI request when nothing is pending. The look itself adds: `monthly`, on or
  after `monthlyAt(tenantId, month)` (the 2nd to the 6th and an hour, both from a hash of the tenant's id) when `month_done` is
  another month; **`start`**, when the state is `starting` or `on` and `looked_at` was null (the first look since advertising
  began) and no `start` is pending. A look that sees the state `off` sets `looked_at` to null. So a lost first event is
  repaired, and a run that ended `failed` is not begun anew each day.
- **A look that never began** (the event that should have made the due row was given up): `repairPlanDue(db, now)`: state
  `starting` or `on`, the key `advertising.planner` on, and `looked_at` null or older than 26 hours: `ads_due_put` now. It is
  called from TADS's `advertising.sweep` (every 30 minutes, per tenant): one added line in
  packages/server/src/advertising/watch/sweep.ts, where TADS keeps its kinds in one list and leaves out ours.
- `nextDue` as a table (an entry "counts" when it ends that wait, `endsWait(cause, waitingFor)`, and its mark is neither
  `cause_mark` nor `woken_by`):

| The run | Next look |
| --- | --- |
| ready, `attempt` 0; lease ran out; wait over | now |
| ready, `attempt` n above 0 | `progress_at` + n × 10 minutes |
| leased | `lease_until` |
| waiting, an entry counts | now |
| waiting, none counts | `wait_until`, or 24 hours without one |
| none open | now while an entry is due, else the earliest `at`, else the monthly time |

  Never later than 24 hours. "Now" only where the next job can do something: an entry `budget` that did not help is not looked
  at again for the same wait.
- `takeCause(state, now)`: the first entry that is due, `staff` before the others.

## Done when

- `causes.test.ts`: each cause from its source to a due row; **the same cause again while its own run is open**; 31 refreshes
  and a `budget`; **`budgetShareChanged` while no run, an open run and a run waiting for the budget is there**, and one that
  fails leaves neither a split nor a cause; a stop between commit and wake; a wake that is given up, found by the next day's
  look; a first `advertising.started` that is given up, found by the sweep and planned; a run that failed is not started again
  the next day; a stop and a start between the read and the end of a run; a `swap` that sets itself again is due 24 hours later;
  key off and on again; a crawl of 200 facts makes one run; a later `at`
- `nextDue`: one test per row; a run that waits for `budget` with an entry `budget` that does not help is looked at once, not
  each minute
- 5,000 tenants spread over the 5 days, no hour above 1.5 times the average
- the isolation case of the job; the tests of TADS unchanged
- every command of `node autobuild/steps/tada-checks.mjs gate TADAS10c` passes, last of all your `save TADAS10c` (contract file,
  section 1); the report has `Rule 14:`, `Provides:`, `Size:` and the line `Verify: exit 0 in <s> s`

## Out of scope

- The run (TADAS10d). Refresh and swap (TADAS12b). The procedures of staff (TADAS13).

## Review

By an agent that did not see the work, on Opus at high effort. Take every pair "cause arrives" and "run ends": which order loses
it? Take every wait: what wakes it, and what wakes it for nothing?

## From the review of TADAS10a (added 24 December 2026)

- `patchPlannerState` throws when `pending` would pass 50 entries or an entry 2,048 bytes; inside `addCause` that would roll back the change of TADS it runs in. So `addCause` stays below both itself, with a
  test on each side: a full list or a long key never throws and never loses the wake-up.
