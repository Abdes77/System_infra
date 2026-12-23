# TADAS11b · Save, launch, and the first whole

- Mark: after TADK, TADS and TADW (contract file, section 2: `needs` first).
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1412 Q41.1413 Q41.1421 Q41.1427`

## Outcome

A tenant sets a budget and starts, and without a person a valid plan runs on the simulated platform; in modes `approve` and
`suggest` it waits for staff.

## Read

- autobuild/steps/TADA-contract.md, autobuild/steps/TADA-budget.md
- packages/server/src/advertising/plans/{launch,store}.ts and the test of the launch; packages/ads/src/diff.ts
- packages/server/src/advertising/planner/{stages,check,limits,budgets,causes}.ts; packages/server/test/advertising/sim/world.ts
  and its first whole
- autobuild/specs/TADP/SPEC.md: Q41.1304, "A launch passes the pace whole or is not begun"
- the lines `Provides:` and `Deviations:` of the reports since TADAS01 (one `grep`)

## Owns

- packages/server/src/advertising/planner/launch.ts, the seams `save` and `launch` of
  packages/server/src/advertising/planner/stages.ts; packages/server/test/advertising/planner/launch.test.ts,
  packages/server/test/advertising/planner/first-whole.test.ts
- packages/server/src/advertising/plans/launch.ts: the options `keepBudgets` and `onlyInModes`, and their test
- packages/server/src/advertising/index.ts and packages/server/src/index.ts (exports); any file of the track, to mend a seam at
  its cause
- docs/ARCHITECTURE.md, our section

## Do not change

- packages/server/test/advertising/planner/cases/**; briefs and plan: `Plan changes needed:`.
- The contract file, section 3, "Never edited".

## Interfaces and what is settled

- `launchPlan(db, actor, { planId, version, keepBudgets?: true, onlyInModes?: readonly Mode[] })`. `keepBudgets` leaves out
  every `set_budget` of the difference, up and down, and nothing else; TADS keeps the difference in one place where changes can
  be left out. Both options are ours. **`onlyInModes` is checked in the launch's own transaction**, under the lock on
  `ads_settings`, for the tenant and every account of the plan: another mode: `mode_changed` and nothing written. Without the
  two the launch is as before (its tests unchanged).
- `launch.ts` by Q41.1421: `savePlan` with `source: 'ai'` and the facts; a run launches with `onlyInModes: ['automatic']`, state
  `starting` or `on`, no error. Else `plan_waiting` and nothing else changed. A last version by staff other than `mayReplace`:
  `staff_plan`, looked at once more here for the race.
- `last` has two members: **`made`** is written at the save, **`launched`** at the launch, each with its version (TADAS12a
  compares with them).
- `pace_too_large` (with TADP): point 5 of Q41.1412, once; then only the pauses, or `endPlan`.
- **`launchProposed(db, actor, { runId, now })`** for `planner.launch` (TADAS13), in this order: the split again from fresh
  rows; it differs from the proposal: the new amounts are stored as the proposal (`replaceSummary` of TADAS10a, with the old
  summary as `expected`; `lost`: `CONFLICT`) and the answer is `amounts_changed` with them, nothing set; else `setSplit` with
  `allow: ['automatic', 'approve']`; the check **with today's facts, read anew, not those of the run** (a version may have
  waited for weeks: a text whose claim is gone is refused, `facts_changed`, and leaves the cause `facts`), and the preview; the
  launch with `onlyInModes: ['automatic', 'approve']`. **Refused at the check, the preview or the launch: the replaced limits
  are put back** through `setAccountLimits`, in one transaction and **each only while it still has the amount this launch set**
  (a limit staff changed meanwhile stays), and the refusal is the answer. A kill in between leaves limits within the budget and
  is repaired by the next try or run.
- `imports.test.ts` gets the paths of Q41.1413 as a table: every function through which the planner can change spending, and
  that it is called from one file.
- `first-whole.test.ts`: four businesses of both languages from `setBudget` and `start` to delivery on the simulated platforms
  over 3 simulated days; the simulator's own count of requests and spending is the witness.

## Done when

- `launch.test.ts`: a budget cut between save and launch is not raised; a budget raised by TADS in between is not lowered; each
  mode, and **a mode changed between the read and the launch**; a staff plan; a second launch of the same version makes nothing;
  a kill between save and launch
- `launchProposed`: an account that spent, and a share that changed, since the proposal; `amounts_changed`, then the second
  click launches; a fact archived since the proposal: `facts_changed`, nothing launched, a new run; two clicks at once; refused
  by guard and by pace: the limits are the old ones, but one that staff changed in between; a kill in the middle
- a takeover in `automatic` from `planner.run`'s wish to the launch
- `first-whole.test.ts` passes: one plan, no error, spending within every limit, nobody asked
- `node autobuild/steps/tada-checks.mjs proof KAD8a` passes
- every command of `node autobuild/steps/tada-checks.mjs gate TADAS11b` passes, last of all your `save TADAS11b` (contract file,
  section 1); the report has `Rule 14:`, `Provides:`, `Plan changes needed:`, `Size:` and the line `Verify: exit 0 in <s> s`

## Out of scope

- Planning again (TADAS12a), staff procedures (TADAS13).

## Review

By an agent that did not see the work, on Fable at high effort. It starts spending. Follow every path to `launchPlan` and
`setAccountLimits`; try to launch in mode `suggest`, with an old version, with an account that turned `approve` a second ago.
**Read also the money lines of earlier steps that only Opus reviewed**: the line of TADAS10c in limits/budget.ts; the stage
`limits` of TADAS10d with `splitOverRunning`; `guard`, `cutOut` and the `dates` exception of TADAS11a.

Fable is required here (the owner's rule of 22 December 2026). While the account's Fable usage of the week is 70 % or more the
orchestrator gives this review to Opus and says so; then the reviewer, not the builder, adds this line at the end of
autobuild/FABLE_OWED.md:

```
| TADA | TADAS11b | second look at the launch, its two options, and the money lines of TADAS10c, TADAS10d and TADAS11a (launches spending) (independent review done on Opus at high) | `git log --oneline --grep '^TADAS11b'` |
```
