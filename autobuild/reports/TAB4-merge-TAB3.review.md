# Review of the merge of TAB3 into TAB4

Read: merge ace4942e0 (ours 38dd304df, theirs 3a8c16474, base 6e466b920) and the repairs ae4cfa7d5, from commits only. The reviewer did not see the work. No test, database command or server was run: results of runs are those of the merge report, not proven again here.

## Findings

MUST: none.

SHOULD:

1. autobuild/reports/TAB4-merge-TAB3.md, `Merged by hand:`: packages/server/test/isolation/experiments-guard.test.ts is missing in the list. It is an isolation suite changed by hand (ae4cfa7d5); the report says so only further down. TAB4M3 copies this list, so it belongs there, with packages/server/src/automations/exceptions.json (the list of a guard).
2. docs/DECISIONS.md, section of TAB4: the exception for `propose/ask.ts` has no line. TSI1 (line 18804, the staff's research) and TINB4 (18971) each wrote one for theirs. Add one that names decision D8 of docs/design/part-44.md; the reason in packages/server/src/automations/exceptions.json:61-64 is right but does not say why a version of the asker itself is not wanted.
3. docs/DECISIONS.md:19903 and the head of the merge report give order 1292 for "all building steps reviewed". Order 1292 gives the track to chain F and says nothing of TAB3's state. Order 1298 names the head 3a8c16474 as finished. The fact itself holds: autobuild/archive/TAB3/state.json has every step of its plan `done` (`TAB3S14` is `todo` there, but it is no step of the plan any more; 14a and 14b took its place). Name 1298.
4. autobuild/reports/TAB4-merge-TAB3.md, "so the case also proves that a restore leaves that table out": the case proves it by the kind of the table alone. No row of `experiment_proposals` is planted in attack 30 (experiments-guard.test.ts:1535-1600), so its survival is not seen. Say it that way, or plant one row and compare it before and after.
5. packages/server-admin/test/experiments/propose/first-test.test.ts:529-532: see point 5. The case "is in no request, total, report or row" now runs one step of the tenant's job; before the merge it ran all three. For that case alone the whole list of steps would be the stronger proof. Not needed for the merge.
6. For TAB4M3, known there or near to it: packages/server-admin/src/experiments/results.ts:71-76 still says that nobody stores who put a winner into use (`experiment_applies` exists now; TAB4S07b reads it); packages/server-admin/src/experiments/result-text.ts:58 has a `WATCH_DAYS` of its own, which packages/experiment-rules/src/constants.ts:21 defines.

## 1. Was a line lost?

No. Two comparisons:

- `git merge-tree` of both parents, against ace4942e0: 27 files differ. 24 had conflicts (the 23 of the report and autobuild/kpi.json); the others are the merge report, first-test.test.ts and propose/prompt.ts, both named in the report. No other file was touched.
- Every line of the 42 files both sides changed (41 outside autobuild), counted in base, ours, theirs and result. What differs from "both changes" is only: counts and titles, the rows and comments that name both sides, and lines both sides had added alike. docs/DECISIONS.md has one line more than both together, the line of this merge; docs/KPI_LOG.md none. Against either parent neither document loses a line. Our section of DECISIONS is whole and last.

Files that only one side changed are that side's, but for the two above and the two repairs. Files absent in the result were deleted by theirs.

contract.ts was also read against each parent: all procedures, schemas and types of both are whole, none is laid over another. No frozen contract test differs from theirs.

## 2. The conflicts in isolation, permission and guard code

All right.

- procedures/experiments.ts:168 `lookInto`: theirs with the fourth argument, default `tests_read`, and our `export`. Our two callers, `proposals.list` (experiment-proposals.ts:125) and `results` (:215), only read, so `tests_read` is right for each. `proposals.decide` does not use it: it opens with `opened(…, 'tests_write')` (:176) after the tenant was found, as start, shares and stop do, and answers the `rev` alone. In both ways the log row comes before anything is read. `decide` and `undo` of theirs keep `tests_write`.
- contract.ts: results, proposals.list, ai.get `experiments.read`; proposals.decide, ai.set `experiments.manage`; limits.save alone `experiments.limits`. With theirs 12, 10 and 1, together 23, as contract.test.ts says.
- permissions.test.ts: 7 looks and 3 more reads, 8 moves, 1 of limits, 2 and 2 of the AI: 23. `support` is refused the limits and the moves of the AI too, `limits` alone everything but its own, a role without any of the three all 23. `results` is also in the cases of a record that fails. Nothing of theirs became weaker.
- logged.test.ts: 10 tried (list, get, events, report, forecast, proposals.list, results, applies.list, decide, undo). Eight moved files. The lists of files that open no tenant and of importers are the union. The pattern for the alert rules' imports is our wider one.
- tenant-tables.test.ts: counted in `TENANT_TABLES`: 83 `keep` (base 72, ours 73, theirs 82), less the five of the feed and the payments 78; 68 `restore`, 9 `transient`, 7 `guard`, 2 `counter`. Right in assertions and titles.
- isolation/experiments.test.ts: six tables (tests, units, events, totals, applies, proposals). Each tenant gets a row of the three that nothing here fills, so the attack reads and changes real rows in all six. Assertion and title agree.
- Alert rules: `FLEET_RULES` has 26 (base 14, ours +2, theirs +10), `LIFECYCLE_RULES` 11, together 37. `ads_wrong_account` is last. The open alerts of our two rules are left out of the exact list only, by their own two names.

## 3. The repair in experiments-guard.test.ts

Right. `experiment_proposals` has to be kept: it says what was asked, what it cost and which test came of it. Gone back in time, a question would be asked and paid a second time, and a proposal would no longer fit its test, which is kept as well. packages/db/src/tenant-tables.ts says `keep`. The attack proves what it did: the list is still exact, the next assertion still asks that no table of it is among those a restore replaces, and the restore and all comparisons after it are unchanged. Finding 4 is about a sentence of the report only.

## 4. The line for propose/ask.ts in exceptions.json

**An exception is right. It must not be registered as an automation.**

The check `automations-registered` asks that each file that names one of the four model functions is either under `registered` or listed with a reason of at least 20 characters. ask.ts calls `runModelSteps`. Registering means that the instruction itself gets versions that are tried against each other. Part 44 rules this out for what writes versions: "Improver, judge and watcher are not automations with versions", because "whoever is graded would then change the grader" (D8; also its "Stays out"). Its table 9.1 does not name this asker, and part 43 is the engine part 44 stands on. The staff's research is a precedent of the same form.

The reason in the file is true: the file writes nothing and decides nothing. No `track` is needed, since no later track will register it. The check does not see work that runs by a loop without `defineSchedule`; the loop here is `startProposalRunner` of the staff worker, and the same reason covers it. See finding 2.

## 5. first-test.test.ts on the real gates

Each assertion proves the same; none was changed.

- The start is now the real one: kind guarded, not switched off, version `a` in use with the same content, every version within the limits, and for the platform's test of origin `ai` the engine's two limits. The version `a` of the test is what the kind says is in use. A refusal would throw, so nothing is passed by.
- `forecastAhead` is what the staff procedure also asks before its transaction. It reads ended tests, never the kind's past figures, so "the start made its own forecast" and "asks for none" still say what they said.
- The tenant's job runs the figures step alone, as TAB3 did in whole-path.test.ts. Goals, totals, report and verdict come from that step, and the case compares two tests run alike. The watch would end or move the test and is not its subject. Finding 5 names the one case where fewer steps see less.

## 6. Does our code start or apply anything round the gate?

No. No file under propose/ of either package, nor results.ts or experiment-proposals.ts, imports or calls a function that creates, starts, shares out, stops, applies or takes back a test, and none writes a table of tests, applies or units. The loop writes proposals, the use and the cursors only. The state `started` stands in home.ts as a permitted way and in no caller in `src`; the staff API moves a proposal to `declined` alone. `afterWritten` ends at `written` or `too_few`; what TAB4S04b adds there has to go through `startGate`. The only callers of `startPlatformTest` and `startTenantTest` are the staff procedures, and both functions ask `startGate`. `passGatesForTests` is gone everywhere.

## 7. The list, the archive, our four files

- `Merged by hand:` is complete for the merge commit; the repair is missing (finding 1).
- `git diff 3a8c164740 ae4cfa7d59 -- autobuild/archive` is empty. Under autobuild nothing of theirs was changed or deleted; only TAB4's files and our four were added.
- plan.json, state.json, SPEC.md and PLAN_REVIEW.md are byte for byte ours; kpi.json is theirs.

Verdict: approved
