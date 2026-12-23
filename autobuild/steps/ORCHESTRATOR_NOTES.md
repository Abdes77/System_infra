# Notes for the orchestrator of track TS7C

Order since the replan of 23 December 2026: TS7CS01 (done) · **stop 1** (TS6A and TS7A merged) · TS7CS02a, 03, 04, 08, 09a · **main merged** (TS9A, TS10A) · TS7CS09c, 09b, 09d · **stop 2** (TS6B merged) · TS7CS02b · **stop 3** (corrected briefs) · TS7CS05a, 05c, 05b, 06, 07, 10, 11 · **stop 4** (security review) · TS7CS12 · **stop 5** (second look) · TS7CS13, 14.

The stops are not known to `ab.mjs`: when a step passes its last gate, `gate` issues the next one in the same call (`emit()`); only after a step of kind `integrate` (TS7CS02b, TS7CS11) it prints `milestone_closed` and issues nothing, and even then a check-in or a fresh container would call `next`. So each stop uses `ab.mjs pause` **before** the last gate: `gate` works while the run is paused,
commits and pushes the finished step together with `"status": "paused"`, and `current` is then null. `pause` and `resume` by themselves write autobuild/state.json and neither commit nor push. Commits made between two steps (the merge, the briefs, the review report) are in no step's diff, because `next` takes the HEAD of that moment as the step's base.

`plan.models` is haiku, sonnet, opus on purpose: `validate` refuses a step or review on a model that is not listed, and the retry ladder raises a failed step to the strongest listed one, so listing fable would let it build. The Fable review is started by hand (stops 4 and 5).

**The retry ladder stays as ab.mjs prints it.** COORDINATION.md section 13 puts "one that failed once" on Opus at high; the ladder gives attempt 2 the same model with the effort raised and the failure explained, and Opus from attempt 3. Only TS7CS08 (a build step on sonnet) is touched by that; TS7CS13 and TS7CS14 are no build steps. The plan has no field for it, ORCHESTRATOR.md forbids changing a printed model, and the step has an opus review: so nothing is overridden.

**Which rule holds for models.** Section 13 of autobuild/COORDINATION.md is on branch `claude/fervent-bell-si90zv` (commit 12db6efa, `git show origin/claude/fervent-bell-si90zv:autobuild/COORDINATION.md`), not in this checkout until main has it. It is the owner's rule of 22 December 2026 and says of itself: "It replaces the rule of 9 December 2026 that kept every Fable review for the very end." So for the review of stops 4 and 5 it replaces autobuild/CHAIN.md, "Fable reviews wait for the owner", and CHAIN_C.md, difference 4 ("No Fable"); both still hold for every step and step review. Fable is "required for, and only for": (1) "the independent review, before the merge, of a change to **tenant isolation, sign-in or permissions**", (2) code that moves or limits money, (3) the guards of parts 43 and 44, (4) one review of the design of a new part. This track is item 1. "A chain starts a Fable review only while its account's Fable usage for the week is under 70 %; above that the review is written to `autobuild/FABLE_OWED.md` with the track, done on Opus so that the merge does not wait, and done again on Fable after the reset."
**Reading the usage** (COORDINATOR_RUNBOOK.md there): `list_events(<a session of the account that ran lately>, kinds ["rate_limit_event"])`; in `rate_limit_info`, `unifiedWindows.seven_day.utilization` (0 to 1) is the week of all models and `usageScopes.*.utilization` the second meter, taken as Fable's. The higher of the two counts. No reading: treat it as not available.

Before the first gate: `git rev-parse --is-shallow-repository` prints `false` (so it was on 22 December 2026); a new container may be shallow again: `git fetch --unshallow origin`.

## Stop 1, where the run stands now: TS7CS01 done, TS6A and TS7A being merged

The run is paused. Another agent merges the heads of TS6A (1d8fa6c3a) and TS7A (3e2d258fb), both finished and in the lane, into this branch; not main. Before `resume`:

1. The merge is committed and `git status --short` prints nothing. Both archives are there: `node autobuild/steps/ts7c-checks.mjs ready early` prints ok (with the new ts7c-checks.mjs of item 4). When it names one file although the archive folder is there, correct the list `NEEDS` and commit.
2. `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate` exit 0, and **one full `pnpm verify` on the merged tree ended with 0** (the commands of autobuild/steps/TS7C-common.md). What the merge broke is repaired by an agent on opus, not by hand. The agent that merged writes no verdict on its own work: TS7CS02a is the independent review, and its builder did not see the merge.
3. In autobuild/ the merge keeps this branch's plan.json, state.json, SPEC.md, PLAN_REVIEW.md, steps/ and reports/TS7CS*; `autobuild/archive/TS6A` and `autobuild/archive/TS7A` come in whole.
4. Put the replanned files in place (plan.json, PLAN_REVIEW.md, steps/; `steps/TS7CS02.md` goes), `node autobuild/ab.mjs validate`, then `node autobuild/ab.mjs replan`: it works while paused, commits and answers `paused`. Push.
5. `node autobuild/ab.mjs resume`, commit and push autobuild/state.json, `node autobuild/ab.mjs next`: it issues TS7CS02a. **Never before 1 to 4 are done:** the step would report BLOCKED and use up its one rescue.

TS6A and TS7A landing in main later changes nothing here: main is merged between TS7CS09a and TS7CS09c (next section) and at closing. If one of them gets a new commit while it waits in the lane, it is not followed; main brings it.

## Main merged, between TS7CS09a and TS7CS09c

Decided on 23 December 2026: main b97228fce or later holds TS9A (the reporting copy) and TS10A (generated tables), and TS7CS09c and TS7CS09b build on both. Held like every stop: `pause` before the last gate of TS7CS09a, `gate --wait 540` until it is not running; then the merge, its repairs and one full `pnpm verify` by an agent on opus; put plan.json, PLAN_REVIEW.md and steps/ of this replan in place, `replan` while paused, commit, push. `node autobuild/steps/ts7c-checks.mjs ready main` prints ok; `resume`, push state.json, `next`: it issues TS7CS09c. The merge joins TS9A's reads on a copy with TS7CS09a's refetch in packages/db/src/tenant-db.ts without a conflict git would show; the reviewer of TS7CS09c is asked to judge that.
Track TS10B is told: the open points of the finding "bundle of TS7A and TS10A" in autobuild/FINDINGS.md are settled here, in TS7CS05c.

## Stop 2: TS7CS09d done, before TS7CS02b (track TS6B)

TS7CS09d is the last step that needs nothing of TS6B; it is of kind `build`, so its last gate would issue TS7CS02b at once. When its reviewer has written `autobuild/reports/TS7CS09d.review.md`, also when TS6B is ready already:

1. `node autobuild/ab.mjs pause "waiting for TS6B"`
2. `node autobuild/ab.mjs gate --wait 540`, repeated until it no longer answers `running`.
   - `result: pass`, `done: true`, `next.action: paused`: go on with 3.
   - `result: fail`: nothing is issued because of the pause. `node autobuild/ab.mjs resume`, `node autobuild/ab.mjs next`, start the agent it names, and begin again at 1 when that agent has reported.
   If an early step was blocked or skipped, TS7CS02b is skipped with it: decide first how the track goes on (`replan`), before anything is merged.
3. `git show origin/claude/final-build-ts7c:autobuild/state.json` says `"status": "paused"`. If it does not, commit and push autobuild/state.json. Tell the chain session: the early group is done, the track waits for TS6B.
4. Wait until the chain session says that TS6B is in main or in the lane, **and names its head**. Until then nothing runs (a check-in answers "paused"). TS6B brings T11F with it. Check: `git fetch origin`; `git ls-tree <head> autobuild/archive/TS6B` prints a line.
5. Merge **that head** while paused, not main, in both cases (when main has it, the head is the second parent of its merge commit): `git status --short` prints nothing; `git merge --no-edit <head>`. An agent on opus at high resolves the conflicts by autobuild/CHAIN.md, "Rules that keep parallel tracks from colliding", never by hand. Expected:
   - autobuild/plan.json, state.json, SPEC.md, PLAN_REVIEW.md, steps/ and this track's reports: this branch's; the archives of TS6B and T11F come in whole;
   - docs/*.md, packages/db/src/index.ts, packages/db/src/schema/platform.ts, packages/db/test/write-path/exports.test.ts, package.json, tools/accept/suites.json: both sides;
   - docs/contracts/tenancy.md and tools/contract-frozen.json: both sides' clauses, then `pnpm contract:record` and its merge line in docs/DECISIONS.md;
   - packages/db/src/migrate.ts: TS7A's refusal while `STANDBY_URLS` is set stays the first thing the command does, also with TS6B's new flags;
   - **job `migrate`, tools/checks/ci-workflow.mjs, its fixtures and `standby:migrate --all`**: when TS6BS08 was built without TS7A, the same agent joins them by the parts "With TS7A" and "standby:migrate" of autobuild/archive/TS6B/steps/TS6BS08.md. That is the interim the chains agreed on: the job runs `pnpm standby:migrate --all`, then `pnpm db:versions --gate`, and one rule in the check requires exactly that. TS7CS05b replaces it.
6. `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`, then `node autobuild/steps/ts7c-checks.mjs ready all` (a single name that differs: correct `NEEDS`), `static`, `frozen`, and one full `pnpm verify` to its end. Repairs by the agent on opus. Commit.
7. **An independent review of this merge:** one agent, `autobuild-reviewer`, opus, high, that did not do it, with this prompt: "Your agent type carries rules for reviewing one build step; read `git log --merges -3` and `git show --remerge-diff <merge>` in place of a step's diff. Judge how the merge of track TS6B into track TS7C was resolved: read each file named under `TS7C-merge-2` in autobuild/steps/ts7c-checks.mjs as merged, and what each side meant. Look for a line of either side that was lost, a rule of ci-workflow.mjs that was weakened, a tenant database reached without `hosting.enter`, a credential in an error. Repair what is wrong, with a test. Write autobuild/reports/TS7C-merge-2.md with the parts `Merges reviewed:`, `Files:` (one line for each of those files: `- <path>: right` or `- <path>: repaired: <what>`), `Findings:` (`M1 | severity | <file>:<lines> | <what> | repaired in <test>`, or `none`), `Not checked:`." `node autobuild/steps/ts7c-checks.mjs merge TS7C-merge-2` prints ok; after a repair the full verify once more.
8. Commit and push; `node autobuild/ab.mjs resume`, commit and push autobuild/state.json, `node autobuild/ab.mjs next`: it issues TS7CS02b. **Never run `next` or `resume` before 7 is done.**

TS6B moving on after this merge is not followed; main brings the rest at closing.

## Stop 3: TS7CS02b done (the corrected briefs)

A run that says `running` with no step in progress goes on by itself after a compaction, a check-in or in a new container, with the uncorrected briefs, and `replan` is then refused ("Step TS7CS05a is in progress"). So always hold it. When the reviewer has written `autobuild/reports/TS7CS02b.review.md`:

1. `node autobuild/ab.mjs pause "putting the corrected briefs in place"`, then `gate --wait 540` as in stop 2.
2. Read `Open:` in autobuild/reports/TS7CS02b.md and decide it. Do not have the briefs rewritten:
   `for f in autobuild/reports/TS7CS02b-briefs/*; do case $f in */plan.json) cp $f autobuild/;; *) cp $f autobuild/steps/;; esac; done`
   (briefs, the common file, the prompt, and ts7c-checks.mjs). Then `node autobuild/ab.mjs replan`: it works while paused, validates, commits, and answers `paused`.
3. `git status --short` prints nothing (else commit); `git push`.
4. `node autobuild/ab.mjs resume`, commit and push autobuild/state.json, `node autobuild/ab.mjs next`: it issues TS7CS05a.

The step cannot do this itself: the guard takes back every edit of plan.json and steps/*.md an agent makes, and the attempt counts as failed.

## Stop 4: TS7CS11 done, before TS7CS12 (the security review)

When the reviewer has written `autobuild/reports/TS7CS11.review.md`:

1. `node autobuild/ab.mjs pause "waiting for the security review"`, then `gate --wait 540` as in stop 2. If a step before it was blocked or skipped, decide first whether the track can be finished at all. Correct the briefs TS7CS12 to TS7CS14 if "Plan changes needed" asks for it, and `replan` while paused.
2. Read the account's usage of the week (above). Under 70 %: start **one** agent, model `fable`, effort `high`, `subagent_type` `autobuild-reviewer` (a base context of about 19,000 tokens instead of 79,000, re-read on every turn; general-purpose only when that type does not exist), whose whole prompt is the text of `autobuild/steps/TS7C-security-review.prompt.md`. It only reads and writes `autobuild/reports/TS7C-security-review.md`.
3. If Fable is not available or the usage is at 70 % or more: the same on `opus` at `high`, and a line in `autobuild/FABLE_OWED.md`: `| TS7C | security review before TS7CS12 | independent review (section 12, tenant isolation) of the sealed standby credentials and the credential swap; done on Opus at high, to be done again on Fable after the reset | autobuild/steps/TS7C-security-review.prompt.md, head <commit> |`.
4. The report exists and `git status --short` names that file only (and `FABLE_OWED.md`). Commit and push both with the session's attribution lines.
5. `node autobuild/ab.mjs resume`, then `node autobuild/ab.mjs next`: it issues TS7CS12, whose check `findings` fails while the report is missing, or when its `Model:` line does not name Fable and autobuild/FABLE_OWED.md has no line for TS7C.

## Stop 5: TS7CS12 done, before TS7CS13 (the second look at the repairs)

The review of stop 4 read the code before it was repaired. When the reviewer has written `autobuild/reports/TS7CS12.review.md`:

1. `node autobuild/ab.mjs pause "second look at the repairs"`, then `gate --wait 540` as in stop 2.
2. `node autobuild/steps/ts7c-checks.mjs relook`. It prints ok when no file of the isolation path changed since the security review: go on with 5. Else it names the files and the two commits.
3. Start one agent as in stop 4 (same model rule, same agent type, same `FABLE_OWED.md` line on Opus) with this prompt: "Your agent type carries rules for reviewing one build step; its rules 3, 4 and 6 do not apply: you change nothing but your report. Read autobuild/reports/TS7C-security-review.md, autobuild/reports/TS7CS12.md and only this diff: `git diff <commit reviewed> HEAD -- packages/db tools/standby tools/db`. Is each critical and high finding closed, is each answer `wrong` right, and does any repair open something new in tenant isolation, a credential's path or the swap? Write autobuild/reports/TS7C-security-relook.md: `Model:`, `Head reviewed: <git rev-parse HEAD>`, `Findings:` in the format of the first report with ids G1, G2, ... or `none`."
4. Commit and push the report. With a critical, high or medium finding: add a step `TS7CS12b` to plan.json (the entry of TS7CS12 with `findings TS7CS12b relook` as its check, its brief a copy of TS7CS12.md naming the second report), let TS7CS13 depend on it, `replan`; after it, stop 5 again for its diff.
5. `resume`, commit and push autobuild/state.json, `next`: it issues TS7CS13, whose check `relook` fails while a needed second look is missing.

A pause for any other reason (the owner, a usage limit) that falls into one of these stops does not replace its steps.

## TS7CS13 (acceptance)

Its builder makes every long run once and the gate reads the records. Its last verify command is the full `pnpm verify`; run no `tools/verify.mjs` command between its report and the gate, because that empties `.tmp/verify`. The gate copies a passed record to `.tmp/ts7c/`, so a gate that fails later does not cost a second full run. Records count as current while nothing outside `autobuild/` was committed after them, so a commit of state.json does not void them.

**BLOCKED on a suite: never `ab.mjs retry`.** That is one more attempt of the same step, which may repair nothing, and it repeats over an hour. Replan: a repair step (opus, high, opus review, one full verify; stop 5 applies to its diff), then the acceptance step again under a new id that depends on it.

Never merge main or a track while a step is current: `next` fixes the step's protected paths, and a merge then fails that step. Main is merged once between TS7CS09a and TS7CS09c; after stop 2 the next merge is main at closing.
