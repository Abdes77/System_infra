# TS7E: hand-over, 25 December 2026, 10:15 UTC

## PARKED, 1 January 2027, 03:00 UTC (wins over everything below)

Parked by chain E's chain session for the account's usage (board order 1343), not for a fault. Work goes on from 5 January (chains A, C, D) or 7 January 21:00 UTC (chain E).

**State.** Branch claude/final-build-ts7e-a-e; all work is pushed, nothing is half done. 3 of 31 steps through their gates (TS7ES01, 02a, 02b); 2 of these (02a, 02b) are owed a whole run by batch B. No builder, reviewer, server or check-in is running; no draft pull request was opened. The run is paused and no step is issued.

| Step | Built | Review (Fable, high) | Proof so far |
| --- | --- | --- | --- |
| TS7ES02a, migration 3122 | 02531ee374 | no change needed | 101,519 passed, 0 failed |
| TS7ES02b, migration 3123 | cb759a4ea5 | no change needed | 12,725 passed, 0 failed; K1 0 leaks; 1,352 more by hand |

**Due.** The whole run of batch B (02a, 02b, 02c), after TS7ES02c.

**The next builder does, in this order**
1. On a new machine: `pg_ctlcluster 16 main start`, `git fetch --unshallow origin` if shallow, `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`.
2. If the track moves to another branch: `branch` in autobuild/plan.json is that branch, the session link in `commit_trailer` is the new session's (keep `[skip ci]` at its start), and the branch name in autobuild/steps/ORCHESTRATOR_NOTES.md too. Before `takeover`, because that pulls from `plan.branch`.
3. `node autobuild/ab.mjs takeover --lean`; an hourly check-in of its own (the old one is deleted) and `watchdog <id>`.
4. Read autobuild/steps/ORCHESTRATOR_NOTES.md, "Proofs": short gates, one whole run for three steps, at GitHub on this track's one draft pull request or here.
5. `node autobuild/ab.mjs resume`, `next`: TS7ES02c. After its second gate the run of batch B, then TS7ES03a, then TS7ESVB.

**Do not**
- run a gate that closes a step when the plan must still change: it issues the next step in the same call and `replan` then refuses. `pause` first, gate, change the plan, `replan`, `resume`. There is no second reset of state.json.
- merge `main` before TS7ESVB has closed its batch (a merge between a run and its proof makes it void). The branch holds main 2efc83bb8f.
- write any file but the report and the review between the two gates of a step.
- start a GitHub run with an empty commit: the hand-over commit starts it.

**Where things are.** The plan as corrected against main 2efc83bb8f, and why: docs/DECISIONS.md, the three TS7E sections at its end. The merge: autobuild/reports/TS7E-merge-main-3.md and TS7EmergeMain3.review.md. What the reviews of 02a and 02b leave to later steps stands in the briefs of those steps.

## State, 31 December 2026 (wins over everything below)

- Chain E holds the track: branch claude/final-build-ts7e-a-e, made from ae0820bad4; report to chain E's session only.
- The owner allowed the one reset (orders 1000, 1270 point 20, 1272). Done: state.json back to 1e8676ba1, taken over, paused, planfix/ copied in and deleted here, `replan`. 28 steps, TS7ES01 done, nothing issued. docs/DECISIONS.md has the lines. No second reset is allowed.
- 1 January 2027: `main` 2efc83bb8f is merged (0fb6b1ae22), reviewed on Fable (PASS, autobuild/reports/TS7EmergeMain3.review.md) and run whole: red only in archive.test.ts by the date (order 1297), green when run again after midnight (TS7E-merge-main-3.md). Do not merge `main` again before the closing.
- The plan was corrected against that code, read by an independent critic, and has 31 steps: a whole verify after every third step (order 1263, TS7ESVB to VH). `autobuild/steps/ts7e-batch.mjs` holds the gates; its list of tests that may be skipped is autobuild/steps/ts7e-tests.json. Between the two gates of a step write no file but its report and review, or the long run is made again.
- Two low faults of `main` are repaired here and known to the chain session by message; their steps stand in no file.
- `node autobuild/coord.mjs orders` fetches every branch and is slow in a fresh clone; the board alone is `state.json` on branch claude/coord.

The track moves to another machine: this container became too slow for a full `pnpm verify` (2,552 s on 24 December; then 4,317, 5,014 and 5,791 s, red on time limits alone).

## Done
- TS7B's reviewed head b0c04a8bf is merged in and reviewed (autobuild/reports/TS7E-merge-ts7b.md, .review.md).
- `main` 8a8fd3a7b is merged in (1e510a2c65) and independently reviewed: PASS (autobuild/reports/TS7E-merge-main-1.md, .review.md).
- Two changes after that review have not been seen by a reviewer: fb1edec915 (one export-delete case of TS7B split into three) and the swap in 80e664de5e that makes `check:selftest` an acceptance extra. The review of the next merge of `main` takes them in. Core stands at 12,590 of 12,600 s, so TS7ES12 has 10 s of room.
- TS7ES01 is written and committed. Its own checks pass; an independent reading found nothing that must change (readings/s01-reading.md). It is NOT closed: no full verify has ended with exit 0, so no gate and no formal review yet. Its report is autobuild/reports/TS7ES01.md (STATUS: BLOCKED for that reason alone).
- The run is started: 0 of 23 steps done in autobuild/state.json; the plan there is the old one. The corrected plan, 28 steps, is in planfix/.

## State, 25 December 2026, 14:10 UTC (wins over what is below)
- TS7ES01 is done: verify exit 0, gate, required Fable review (no change), gate (1e8676ba1). 1 of 23 steps.
- `main` f91b68c12 is merged, reviewed twice and proven by a full verify with exit 0 (3,332 s): autobuild/reports/TS7E-merge-main-2.md. Point 5 is done.
- WAITS FOR THE OWNER: the corrected plan of 28 steps (planfix/) is not in force. The gate that closed TS7ES01 issued TS7ES02a in the same call, and `replan` refuses while a step is issued. No builder was started. Going on needs `autobuild/state.json` put back to its version in 1e8676ba1 (`git show 1e8676ba1:autobuild/state.json`), then `pause`, the copy of planfix, `replan`. The permission check of the session refused this, and chain F's chain session leaves it to the owner. Until the owner allows it: no build step, no other way to the same end (no BLOCKED report for TS7ES02a either), nothing edited in state.json.
- After that: the text for docs/DECISIONS.md with one line about this exception, planfix/ deleted, then TS7ES02a. For TS7ES02a to 02c read the four notes at the end of autobuild/reports/TS7ES01.review.md.

## State on the new machine, 25 December 2026, 11:10 UTC
- Points 1 to 3 below: set-up, takeover and speed done (3,556 to 4,345 ms). Full verify on 782f41ec6: exit 0 in 3,582 s, 114,571 passed, 0 failed (`.tmp/ts7e-verify-s01-run8.log` on that machine). Next: the report, the gate and the formal review of TS7ES01.
- planfix/ was corrected again against the code (batches B to F) and passed an independent review (readings/briefs-batch-*.md, readings/review-planfix*.md). Still 28 steps; point 4 below copies it.
- Point 5: `main` is 6dac108cf now, with pull requests 138, 220, 243 and 214. Read readings/merge-main-2-forecast.md first: 19 conflicts, a region filter that main's `queueDatabases` lacks.

## First, in the new session
1. `pg_ctlcluster 16 main start`; `git fetch --unshallow origin` if shallow; `pnpm install`; `pnpm db:setup`; `pnpm db:migrate`. A check-in of its own (autobuild/CHAIN_F.md, difference 4); `node autobuild/ab.mjs takeover`, `watchdog <its id>`, `lean on`.
2. How fast is the machine: `node -e 't=Date.now();let x=0;for(let i=0;i<1e9;i++)x+=i%7;console.log(Date.now()-t)'` took 6,400 ms idle on the slow one. If it is no better, say so to the chain session before anything else.
3. One full `pnpm verify` with nothing beside it. If exit 0: a builder (opus, high) brings autobuild/reports/TS7ES01.md up to date (STATUS: DONE, a line that starts `Verify: exit 0`, all earlier runs left told), then `node autobuild/ab.mjs gate --wait 540`, then the formal review the gate prints (fable, high, while the account's Fable usage is under 70 %). Never run the gate on the BLOCKED report: it would open a rescue. A builder that `next` prints finds the work already committed: tell it so.
4. When TS7ES01 has passed its review: `cp -r autobuild/handoff/TS7E/planfix/. autobuild/`, `node autobuild/ab.mjs replan`; put the text "For docs/DECISIONS.md" of steps/ORCHESTRATOR_NOTES.md into docs/DECISIONS.md, with the chain session's second answer (below); delete planfix/ here. If the review changed `region_mark_tenants()` or `region_usage_seen` in 3120, compare the brief of TS7ES02a first.
5. Merge `main` in the same place (pull request 220, TS6C, is in it: 25691b4a5d, platform 3020 to 3023), reviewed independently, proven by batch B's full verify.

## Rulings of the chain session, 25 December 2026
- 09:56 UTC: one full verify may prove up to four steps, not one per milestone. Only a run that ended with exit 0 counts; a red by time alone is no exception. Nothing heavy runs beside a full verify. No step is reported, and no next batch is begun, before its batch's run is exit 0.
- 10:03 UTC: inside a batch, in packages/server only the test folders of the code the step changes, plus the isolation tests whole, `test:contract` with the named contract folders, and every other changed package whole.

## Rules that are easy to miss
- TS7E lands only after pull request 192 (TS7B, held until 29 December). No pull request is opened before the closing, no work waits on GitHub's runners (order 675).
- `ab.mjs` counts a step as done before its batch is proven: say "built, full verify owed by batch X". If a batch step (TS7ESVB to TS7ESVF) repaired code, start an Opus high reviewer before its gate.
- No step is built on Fable: `replan` in place of `retry`.
- F3, F4 of this track are with the keeper, F5 (Stripe webhook, proven by a run) with TUI08 or chain F's repairs: leave them alone. F6 is a note for TIMPL1 and TS7ES07.
- The acceptance limits were corrected in the merge of `main`; the rule and the figures are in the brief of TS7ES12.
