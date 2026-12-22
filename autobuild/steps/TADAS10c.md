# TADAS10c · What starts a run

- Mark: after TADK, TADS, TADW and the budget list of part 39. It does not start before TADK, TADS, TADW are in `origin/main`
  and `main` is merged in here, **and not before the corrected list of part 39 stands in autobuild/steps/TADA-budget.md**
  (contract file, section 2). Read "TADA: names that differ from the specs" in docs/DECISIONS.md first; the merged code wins
  over this brief. Run `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget` before anything else: when it fails,
  change nothing and report `STATUS: BLOCKED` with its answer.
- Requirements: Q41.1424, Q41.1401, Q41.1428. Print them in full:
  `node autobuild/steps/tada-checks.mjs req Q41.1424 Q41.1401 Q41.1428`

## Outcome

Whatever should make the planner look at a tenant again is written down in the same transaction and makes it due, and nothing
that comes meanwhile is lost or put off.

## Read

- autobuild/steps/TADA-contract.md (all of it)
- autobuild/steps/TADA-budget.md (its words on Q41.1424); packages/server/src/advertising/planner/state.ts;
  packages/db/src/contract.ts: `ads_due_*` and their comments
- packages/server/src/advertising/jobs.ts, core/state.ts, limits/budget.ts, accounts/life.ts
- docs/HOWTO.md: "Add a job", "React to an event"; packages/server/test/isolation-jobs/README.md

## Owns

- packages/server/src/advertising/planner/causes.ts; packages/server/test/advertising/planner/causes.test.ts
- added lines: packages/server/src/advertising/jobs.ts, limits/budget.ts, accounts/life.ts (one line each: `addCause`);
  packages/server/test/isolation-jobs/advertising-tada.ts

## Do not change

- What TADS's lines around the two edits do.
- What section 3 of the contract file lists under "Never edited"; every file of another track; autobuild/ but for your report
  and FINDINGS.md.

## Interfaces and what is settled

- The causes are those of Q41.1424 **and** what TADA-budget.md adds, one table in `causes.ts`.
- `addCause(tx, { cause, key?, at?, now })` writes `pending` (equal ones once, at most 50; the fifty-first is not written but
  still wakes) and sees that `plan` becomes due. TADS's due table stands in the platform database, so the put cannot be part of
  the tenant's transaction: it is made by an event of the same commit, whose small job `advertising.plan-wake` calls
  `ads_due_put`. A crash between the two is repaired by the event's own retries.
- The job `advertising.plan-wake` also takes `advertising.started` (cause `start`) and TADM's `advertising.account.changed`. Its
  feature is the one of TADS's jobs, **not** `advertising.planner`: a tenant that starts while the planner is off keeps its
  cause and is planned when the key comes on (the spec does not say it; one DECISIONS line).
- `takeCause(db)` gives the first of `pending` that is due, `doneCause(tx, …)` removes it when its run ends;
  `nextDue(state, now)`: now while another waits, a cause with a later `at` at its time, else the monthly one.
- `monthlyAt(tenantId, month)`: the 2nd to the 6th and an hour, both from a hash of the tenant's id.
- The two lines in TADS stand inside the change that puts the budget in force and the one that changes an account's status.

## Done when

- `causes.test.ts`: each cause from its source to a due row; one that comes while a run is open; equal ones; a stop between
  commit and wake; key off and on again; a later `at`
- 5,000 tenants spread over the 5 days, no hour above 1.5 times the average
- the isolation case of the job; `T` passes, the tests of TADS unchanged
- the other commands of the gate pass: `node autobuild/steps/tada-checks.mjs tests
  packages/server/test/advertising/planner/causes.test.ts packages/server/test/advertising/planner/imports.test.ts
  packages/server/test/isolation/jobs.test.ts`, `pnpm test packages/server/test/advertising`,
  `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget`, `node autobuild/steps/tada-checks.mjs scope`, and
  `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- last, **builder only**: `node autobuild/steps/tada-checks.mjs save TADAS10c` (the full `pnpm verify`; contract file, section
  1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`,
  `Size:`

## Out of scope

- The run (TADAS10d). Refresh and swap (TADAS12b).

## Review

By an agent that did not see the work, on Opus at high effort. Take every pair "cause arrives" and "run ends": which order loses
it? A reviewer does not run the full `pnpm verify`.
