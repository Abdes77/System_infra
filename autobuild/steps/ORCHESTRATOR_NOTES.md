# Notes for the orchestrator of track TS7C

Four stops. TS7CS01, TS7CS02 and TS7CS11 are of kind `integrate`, because after such a step `gate` prints `milestone_closed` and issues nothing (`emit()` in autobuild/ab.mjs). That alone does not hold the run: a check-in or a fresh container would call `next`. So each stop also uses `ab.mjs pause` **before** the last gate: `gate` works while the run is paused,
commits and pushes the finished step together with `"status": "paused"`, and `current` is then null. `pause` and `resume` by themselves write autobuild/state.json and neither commit nor push. Commits made between two steps (the merge, the briefs, the review report) are in no step's diff, because `next` takes the HEAD of that moment as the step's base.

`plan.models` is haiku, sonnet, opus on purpose: `validate` refuses a step or review on a model that is not listed, and the retry ladder raises a failed step to the strongest listed one, so listing fable would let it build. The Fable review is started by hand (stops 3 and 4).

**The retry ladder stays as ab.mjs prints it.** COORDINATION.md section 13 puts "one that failed once" on Opus at high; the ladder gives attempt 2 the same model with the effort raised and the failure explained, and Opus from attempt 3. Only TS7CS08 (a build step on sonnet) is touched by that; TS7CS13 and TS7CS14 are no build steps. The plan has no field for it, ORCHESTRATOR.md forbids changing a printed model, and the step has an opus review: so nothing is overridden.

**Which rule holds for models.** Section 13 of autobuild/COORDINATION.md is on branch `claude/fervent-bell-si90zv` (commit 12db6efa, `git show origin/claude/fervent-bell-si90zv:autobuild/COORDINATION.md`), not in this checkout until main has it. It is the owner's rule of 22 December 2026 and says of itself: "It replaces the rule of 9 December 2026 that kept every Fable review for the very end." So for the review of stops 3 and 4 it replaces autobuild/CHAIN.md, "Fable reviews wait for the owner", and CHAIN_C.md, difference 4 ("No Fable"); both still hold for every step and step review. Fable is "required for, and only for": (1) "the independent review, before the merge, of a change to **tenant isolation, sign-in or permissions**", (2) code that moves or limits money, (3) the guards of parts 43 and 44, (4) one review of the design of a new part. This track is item 1. "A chain starts a Fable review only while its account's Fable usage for the week is under 70 %; above that the review is written to `autobuild/FABLE_OWED.md` with the track, done on Opus so that the merge does not wait, and done again on Fable after the reset."
**Reading the usage** (COORDINATOR_RUNBOOK.md there): `list_events(<a session of the account that ran lately>, kinds ["rate_limit_event"])`; in `rate_limit_info`, `unifiedWindows.seven_day.utilization` (0 to 1) is the week of all models and `usageScopes.*.utilization` the second meter, taken as Fable's. The higher of the two counts. No reading: treat it as not available.

Before the first gate: `git rev-parse --is-shallow-repository` prints `false` (so it was on 22 December 2026); a new container may be shallow again: `git fetch --unshallow origin`.

## Stop 1: TS7CS01 done, before TS7CS02 (TS6A, TS6B and TS7A in main, main merged)

When the reviewer has written `autobuild/reports/TS7CS01.review.md`, also when all three tracks are in main already:

1. `node autobuild/ab.mjs pause "waiting for TS6A, TS6B and TS7A in main"`
2. `node autobuild/ab.mjs gate --wait 540`, repeated until it no longer answers `running`.
   - `result: pass`, `done: true`: go on with 3.
   - `result: fail`: `node autobuild/ab.mjs resume`, `node autobuild/ab.mjs next`, start the agent it names, and begin again at 1 when that agent has reported.
3. `git show origin/claude/final-build-ts7c:autobuild/state.json` says `"status": "paused"`. If it does not: `git add autobuild/state.json && git commit -m "TS7C: paused, waiting for TS6A, TS6B and TS7A in main" && git push`. Tell the chain session: the early step is done, the track waits for the three.
4. Wait for the chain session's word that all three are in main. A check-in answers "paused" and does nothing. Before going on: `git fetch origin main` and `git ls-tree --name-only origin/main autobuild/archive/ | grep -E 'TS6A|TS6B|TS7A'` prints three lines.
5. Merge **while paused**: `git status --short` prints nothing; `git merge --no-edit origin/main`. Conflicts by autobuild/CHAIN.md, "Rules that keep parallel tracks from colliding", rules 4 to 8 (an agent on opus does them, never by hand; expected only in docs/DECISIONS.md and docs/KPI_LOG.md, both sides kept, and autobuild/kpi.json, main's). `pnpm install`; `pg_ctlcluster 16 main start`; `pnpm db:setup`; `pnpm db:migrate`; `node tools/checks/frozen.mjs`.
6. `node autobuild/steps/ts7c-checks.mjs ready` prints ok. When it names a single file although the archive folders are there, a need gave it another name: correct the list `NEEDS` in ts7c-checks.mjs and commit. When an archive folder is missing, go back to 4.
7. One full `pnpm verify` to its end on the merged tree (the commands of autobuild/steps/TS7C-common.md). A builder agent on opus repairs what the merge broke. Only when it is green: commit, push.
8. `node autobuild/ab.mjs resume`, commit and push autobuild/state.json, then `node autobuild/ab.mjs next`: it issues TS7CS02. **Never run `next` or `resume` before 7 is done:** TS7CS02 would report BLOCKED and use up its one rescue.

## Stop 2: TS7CS02 done (the corrected briefs)

A run that says `running` with no step in progress goes on by itself after a compaction, a check-in or in a new container, with the uncorrected briefs, and `replan` is then refused ("Step TS7CS03 is in progress"). So always hold it. When the reviewer has written `autobuild/reports/TS7CS02.review.md`:

1. `node autobuild/ab.mjs pause "putting the corrected briefs in place"`, then `gate --wait 540` as in stop 1.
2. Read `Open:` in autobuild/reports/TS7CS02.md and decide it. Do not have the briefs rewritten:
   `for f in autobuild/reports/TS7CS02-briefs/*; do case $f in */plan.json) cp $f autobuild/;; *) cp $f autobuild/steps/;; esac; done`
   (briefs, the common file, the prompt, and ts7c-checks.mjs). Then `node autobuild/ab.mjs replan`: it works while paused, validates, commits, and answers `paused`.
3. `git status --short` prints nothing (else commit); `git push`.
4. `node autobuild/ab.mjs resume`, commit and push autobuild/state.json, `node autobuild/ab.mjs next`: it issues TS7CS03.

The step cannot do this itself: the guard takes back every edit of plan.json and steps/*.md an agent makes, and the attempt counts as failed.

## Stop 3: TS7CS11 done, before TS7CS12 (the security review)

When the reviewer has written `autobuild/reports/TS7CS11.review.md`:

1. `node autobuild/ab.mjs pause "waiting for the security review"`, then `gate --wait 540` as in stop 1. If a step before it was blocked or skipped, decide first whether the track can be finished at all. Correct the briefs TS7CS12 to TS7CS14 if "Plan changes needed" asks for it, and `replan` while paused.
2. Read the account's usage of the week (above). Under 70 %: start **one** agent, model `fable`, effort `high`, `subagent_type` `autobuild-reviewer` (a base context of about 19,000 tokens instead of 79,000, re-read on every turn; general-purpose only when that type does not exist), whose whole prompt is the text of `autobuild/steps/TS7C-security-review.prompt.md`. It only reads and writes `autobuild/reports/TS7C-security-review.md`.
3. If Fable is not available or the usage is at 70 % or more: the same on `opus` at `high`, and a line in `autobuild/FABLE_OWED.md`: `| TS7C | security review before TS7CS12 | independent review (section 12, tenant isolation) of the sealed standby credentials and the credential swap; done on Opus at high, to be done again on Fable after the reset | autobuild/steps/TS7C-security-review.prompt.md, head <commit> |`.
4. The report exists and `git status --short` names that file only (and `FABLE_OWED.md`). Commit and push both with the session's attribution lines.
5. `node autobuild/ab.mjs resume`, then `node autobuild/ab.mjs next`: it issues TS7CS12, whose check `findings` fails while the report is missing, or when its `Model:` line does not name Fable and autobuild/FABLE_OWED.md has no line for TS7C.

## Stop 4: TS7CS12 done, before TS7CS13 (the second look at the repairs)

The review of stop 3 read the code before it was repaired. When the reviewer has written `autobuild/reports/TS7CS12.review.md`:

1. `node autobuild/ab.mjs pause "second look at the repairs"`, then `gate --wait 540` as in stop 1.
2. `node autobuild/steps/ts7c-checks.mjs relook`. It prints ok when no file of the isolation path changed since the security review: go on with 5. Else it names the files and the two commits.
3. Start one agent as in stop 3 (same model rule, same agent type, same `FABLE_OWED.md` line on Opus) with this prompt: "Your agent type carries rules for reviewing one build step; its rules 3, 4 and 6 do not apply: you change nothing but your report. Read autobuild/reports/TS7C-security-review.md, autobuild/reports/TS7CS12.md and only this diff: `git diff <commit reviewed> HEAD -- packages/db tools/standby tools/db`. Is each critical and high finding closed, is each answer `wrong` right, and does any repair open something new in tenant isolation, a credential's path or the swap? Write autobuild/reports/TS7C-security-relook.md: `Model:`, `Head reviewed: <git rev-parse HEAD>`, `Findings:` in the format of the first report with ids G1, G2, ... or `none`."
4. Commit and push the report. With a critical, high or medium finding: add a step `TS7CS12b` to plan.json (the entry of TS7CS12 with `findings TS7CS12b relook` as its check, its brief a copy of TS7CS12.md naming the second report), let TS7CS13 depend on it, `replan`; after it, stop 4 again for its diff.
5. `resume`, commit and push autobuild/state.json, `next`: it issues TS7CS13, whose check `relook` fails while a needed second look is missing.

A pause for any other reason (the owner, a usage limit) that falls into one of these stops does not replace its steps.

## TS7CS13 (acceptance)

Its builder makes every long run once and the gate reads the records. Its last verify command is the full `pnpm verify`; run no `tools/verify.mjs` command between its report and the gate, because that empties `.tmp/verify`. The gate copies a passed record to `.tmp/ts7c/`, so a gate that fails later does not cost a second full run. Records count as current while nothing outside `autobuild/` was committed after them, so a commit of state.json does not void them.

**BLOCKED on a suite: never `ab.mjs retry`.** That is one more attempt of the same step, which may repair nothing, and it repeats over an hour. Replan: a repair step (opus, high, opus review, one full verify; stop 4 applies to its diff), then the acceptance step again under a new id that depends on it.

Never merge main while a step is current: `next` fixes the step's protected paths, and a merge then fails that step. After stop 1 the next merge is at closing.

**The interim in CI.** Agreed between the chains and passed to TS6B: job `migrate` runs `pnpm standby:migrate --all`, then `pnpm db:versions --gate`, and `ci-workflow.mjs` requires exactly that. TS7CS02 writes down what was really merged; TS7CS05b replaces it.
