# TAB4M3: review (ahead)

Read: cc8b2a6986 with its brief, the common page, the merge review, autobuild/archive/TAB3, and the code each statement names. I did not see the work. By order nothing was run (the whole verify of this code was running) and nothing was changed but this file; results of runs are those of the step's report. The gate's `needs TAB2 TAB3` is red until TAB3 is in `main`: known, no fault of the step.

## Findings

MUST, in the report and the briefs made from it, not in code:

1. autobuild/reports/TAB4M3.md:97 (TAB4S05e, first point): wording. End the point after "is the one for a watched winner", and carry no more of it into the brief.
2. The same section, TAB4S07b: a change is missing. The new case of packages/server-admin/test/experiments/results.test.ts (from line 469) expects `done.applied` at lines 526 and 538, and the same lines for the moved test as for the planted one. The moved test has a row in `experiment_applies` with `by` staff, the planted one has none. As soon as TAB4S07b reads `apply`, the moved one says `done.appliedStaff` and the case is red. Repair in the brief of TAB4S07b: it plants an apply by staff for the planted test and expects `done.appliedStaff` in this case; no other expectation of it changes.
3. The same section, TAB4S04b, the type of `Reader.platform` without the seven functions: "here is its place" does not fit the brief, which owns only comments in packages/server/src/experiments/kinds.ts ("no line of code there"), where `Reader` is defined. Repair: open the type `Reader` in "Owns" of TAB4S04b, or give the point to another step by name.

SHOULD, for the same briefs:

4. TAB4S04b, step 3: the reader. `home.read` of the platform is `platformApi('admin')` (propose/store.ts:93) and does not refuse a call with a time limit; the gate reads with `readerOn(tx)` and does. A kind whose `facts` makes such a call passes step 3, `prepare` makes its version, and only the start says `fact_missing`. Step 3 has to read with `readerOn(authDb('admin'))`.
5. TAB4S04b, step 3: `startGate` checks every version, `a` too (`versionRefusal`, gates.ts:156-171), with `heldTo(..., 'a')`. The step checks the new one alone. When what is in use breaks a limit, `prepare` is called and the start then refuses. Step 3 should ask `useRefusal` for version `a` as well; TAB4S08a counts a `prepare` for a refused one as a fault.
6. TAB4S04b, a wait for a lock that ran out (55P03): the report says that the row stays `written` and is tried a day later, but the brief's list of what stays has no code for it. It needs one. The steps 2, 3, 5 and 6 are also called for staff (TAB4S07b), who need a refusal they can read and not an error of ours.
7. TAB4S07b, `gateRun`: "export it there or add one function there; store.ts is not under Owns" is settled already. The brief of TAB4S04a owns the `export` before `gateRun` and names TAB4S07b as the reason. No second way in TAB4S07b.
8. TAB4S04a, the list of exports: gates.test.ts is one of two. `proposalForStart` is in `server-admin`, so the two comparisons and `whatToConfirm` also go through packages/server/src/experiments/index.ts and the exact list in packages/server/test/experiments/kinds.test.ts.
9. General part: "it compares amounts of staff whenever they were sent" holds for a kind with `confirmsMissing` only; for every other one `startGate` ends before it (gates.ts:221). Say so, since TAB4S07b sends amounts for both sorts.
10. TAB4S05c: in `commitMove` the `write` runs before the test's row is written, so `proposalStarted` is not the last statement there, as the brief of TAB4S04a says of the platform. No harm: one transaction, and the proposal is locked since `proposalForStart`. One sentence in the brief saves the question.

LOW, in a test:

11. packages/server-admin/test/experiments/propose/start-by-ai.test.ts:66: the amounts are checked by their currency alone. `lowMinor: 900, highMinor: 900` belongs there; the kind says 900 for both versions.

## Is the evidence in `Condition:` true?

Yes, each part, read from plan.json, state.json and the files: 26 steps, of them 24 that build, all `done`; each report begins `STATUS: DONE`; each `verify.json` has exit 0. Ten steps plan a review, all ten are `applied` with their file; the other 14 plan none, so none was dropped. The guard passed TAB3S07.review.md (own fault planted and found, its verify exit 0), the way into use and back TAB3S14a and TAB3S14b.review.md, the merge of `main` TAB3S14c.review.md (`Verdict: pass`), the amounts TAB3S09d.review.md, the contracts TAB3CONTRACT.review.md. state.json also has `TAB3S14` as not done: no step of the plan any more. Order 1298 does name head 3a8c164740 as finished.

`Frozen:` is right: these six files differ from our side before the merge, and none differs from TAB3's head. The archive of TAB3 is unchanged since that head.

## The points of the merge review

All six are settled: 1 in both lists; 2 by a line in docs/DECISIONS.md that gives D8 rightly; 3 in both places; 4 reworded, and true; 5 by running the whole job of the tenant; 6 by the comment in results.ts, with the reason why the 14 days stand twice (`WATCH_DAYS` is in constants.ts and not in index.ts of experiment-rules: true).

## Are the new cases proof?

- results.test.ts: yes. The moves are the engine's (the look, staff's apply, the look of day 27), in both homes. It fails when the engine does not move: the state is asserted at each stage, the events with their origins at the end, and that `new` is in use. The comparison cannot pass on two missing rows, because more than three lines are asked of the moved one, and codes are named at each stage. Day 26, 23:00 shows that the watch does not end early. The test begins as a planted running row; the brief asks for the moves from `waits` on. What both homes made is taken away again.
- start-by-ai.test.ts: yes. The first case fails when the gate asks the AI for amounts or for a confirmation though nothing is missing. The second fails when a missing value lets the AI start; it shows that nothing was written and that the same draft starts once the list is complete. The third fails when `current` is not asked or only the `ref` is compared. All three are of the platform; a tenant's kind cannot confirm, so the first two have no form there.
- first-test.test.ts: no assertion changed, and more of the job runs than before.

## Does anything of ours go round the gate?

No. Searched in propose/ of both packages, results.ts and experiment-proposals.ts: no call that creates, starts, shares out, stops, applies or takes back a test. The only statements on tables of tests in results.ts read. In all `src` the two starts are called by the staff procedure alone, and both ask `startGate`.

## The statements under `Plan changes needed:`

Right against the code, but for the findings above:

- General: no function of its own, the three helpers, the code, the detail, no comparison of codes once none is missing, other amounts beside a missing code.
- TAB4S04a: the order after `startMove` and `openTestIdOf`; `isAsShown` says yes without amounts; the shared three lines of `withConfirmation`.
- TAB4S04b: limits as stored; `missing`; `isInUse` with version `a` alone; the 2 seconds of `tickTransaction`; the seven functions; `experiment_off` without a limit; `returnedAt` by the outcome `returned` alone, and that two ways back since TAB3 do not count there.
- TAB4S05c: where the two calls fit; `billing_state` has the stage and what the trial switches off, and `jobFeatures` takes it; `gateRun` stays private.
- TAB4S05e: `endOverChange` is a member of `WatchMoves`; the four files to read exist; R1 to R3.
- TAB4S07b: no detail for a kind without `confirmsMissing`, also for an old `rev`; `decide` without errors of its own; the two codes; `undone`. A test has one row in `experiment_applies` at most (unique index), so one statement a page is enough.
- TAB4S07c: codes may be empty while the amounts differ; every member is optional.
- TAB4S08a: what `startGate` alone lets pass; what a kind of the run needs; `saveLimits`; `Child` and `Pool` are not exported.
- No brief calls `apply`; what `current` has to answer at a start and at the end of a watch.

While this was written the briefs were being corrected: in the working tree findings 3, 6, 7 and 8 are met already. Findings 2, 4 and 5 were not in them when I looked.

Verdict: changes needed
