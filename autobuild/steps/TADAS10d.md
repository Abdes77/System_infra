# TADAS10d · The run

- Mark: after TADK, TADS, TADW and the budget list of part 39. It does not start before TADK, TADS, TADW are in `origin/main`
  and `main` is merged in here, **and not before the corrected list of part 39 stands in autobuild/steps/TADA-budget.md**
  (contract file, section 2). Read "TADA: names that differ from the specs" in docs/DECISIONS.md first; the merged code wins
  over this brief. Run `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget` before anything else: when it fails,
  change nothing and report `STATUS: BLOCKED` with its answer.
- Requirements: Q41.1423, Q41.1424, Q41.1428, Q41.1430. Print them in full:
  `node autobuild/steps/tada-checks.mjs req Q41.1423 Q41.1424 Q41.1428 Q41.1430`

## Outcome

A due tenant's run is taken stage by stage up to a plan that is built and has its limits, and a kill at any point goes on where
it was.

## Read

- autobuild/steps/TADA-contract.md (all of it); autobuild/steps/TADA-budget.md
- packages/server/src/advertising/planner/runs.ts, state.ts, causes.ts, and the exports of the other files of
  packages/server/src/advertising/planner/; packages/server/src/advertising/jobs.ts
- docs/HOWTO.md: "Add a job", "Add a schedule" (the lines on `due`)

## Owns

- packages/server/src/advertising/planner/run.ts, packages/server/src/advertising/planner/stages.ts;
  packages/server/test/advertising/planner/run.test.ts
- added lines: packages/server/src/advertising/jobs.ts; packages/server/test/isolation-jobs/advertising-tada.ts

## Do not change

- packages/server/test/advertising/planner/cases/**.
- What section 3 of the contract file lists under "Never edited"; every file of another track; autobuild/ but for your report
  and FINDINGS.md.

## Interfaces and what is settled

- Job `advertising.plan`, queue `automation`, feature `advertising.planner`; its schedule names the due tenants of kind `plan`.
  **Put wakes, begin takes, done moves later**: `ads_due_begin` is the first act of a job, `ads_due_done` with `nextDue` the
  last.
- `stages.ts`: the ten stages of Q41.1423 as a table `name → { run, next }`; `check`, `guard`, `save` and `launch` are seams
  that TADAS11a and TADAS11b fill; until then a run ends `done` after `limits` with the plan in its summary, and saves nothing.
- Each slice: read the switch for all, the key, billing and the tenant's state (Q41.1428); `takeRun`; one thing; `storeStage`,
  `waitRun` or `endRun`; answer `again`. No model call while a transaction is open.
- `allowance` waits for the next UTC day, no budget in force for the cause `budget`: neither costs an attempt or the 48 hours.
  Attempt above 5 or the deadline passed: `failed`, `plan_invalid`, and `splitOverRunning` when the split was made. The first
  slice deletes old runs.
- `MAX_ASKS` 25: 3 ideas, 16 texts, 6 repairs, by `countAsk`; `counted` of TADAS08 and TADAS10b is that. At 25 what is not
  repaired is left out.

## Done when

- `run.test.ts`: from the cause `start` to the built plan for three businesses with the stand-in; each wait and each end; the
  switch, the key and a billing stage between two slices; never more than 25 requests; a stop (a throw) in each stage, then the
  run goes on with at most one request more
- the isolation case of the job: tenant A with a run of tenant B does nothing and asks no model
- `pnpm test packages/jobs packages/server/test/advertising` passes
- the other commands of the gate pass: `node autobuild/steps/tada-checks.mjs tests
  packages/server/test/advertising/planner/run.test.ts packages/server/test/advertising/planner/causes.test.ts
  packages/server/test/advertising/planner/imports.test.ts packages/server/test/isolation/jobs.test.ts`,
  `pnpm test packages/jobs packages/server/test/advertising`,
  `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget`, `node autobuild/steps/tada-checks.mjs scope`, and
  `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- last, **builder only**: `node autobuild/steps/tada-checks.mjs save TADAS10d` (the full `pnpm verify`; contract file, section
  1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`,
  `Size:`

## Out of scope

- Check, save, launch (TADAS11a, TADAS11b). Planning again (TADAS12a), refresh and swap (TADAS12b).

## Review

By an agent that did not see the work, on Opus at high effort. Take every stage: what is paid for twice after a kill? Take every
wait: what wakes it? A reviewer does not run the full `pnpm verify`.
