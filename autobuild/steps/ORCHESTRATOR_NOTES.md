# Notes for the orchestrator of track TS6B

Rewritten on 23 December 2026 for the new order (autobuild/PLAN_REVIEW.md, "Replan of 23 December 2026"):

TS6BS06, 07, 08, 09, 10, 11, 12, 13 · **stop A** (track T11F) · TS6BS03, 04, 05, 09a, 05a · **stop B** (the security review) · TS6BS14, 15, 16

The stops are not known to `ab.mjs`. When a step passes its last gate, `gate` issues the next step in the same command, so a stop is made with `ab.mjs pause` **before** that gate: `gate` works while the run is paused, commits and pushes the finished step and answers `next: { action: "paused" }`; `current` is then null, the tree is clean, and after `resume` the next step gets
`current.base` = the HEAD of that moment, so commits made in between (a merge, the review report) are not in the next step's diff. A pause for another reason (the owner, a usage limit) that falls into a stop does not replace its steps.

`plan.models` is haiku, sonnet, opus on purpose: the ladder raises a failed step to the strongest listed model, and Fable is for one review only.

**`main` is merged into this branch only when this track's pull request is at the head of the lane** (autobuild/COORDINATION.md, section 3), never at a stop. Track TS6A came as its own head (9b907688, merge b02dd3164) and T11F comes the same way. The checks of ts6b-checks.mjs give the same answer before and after such a track lands in main.

## Now: TS6A is merged, the run is paused before TS6BS06

1. `node autobuild/ab.mjs validate`, then `node autobuild/ab.mjs replan`: it commits the corrected plan and, because the run is paused, issues nothing.
2. `node autobuild/steps/ts6b-checks.mjs ready` prints ok. (On the merged tree b02dd3164 typecheck, lint, check and the tests of TS6BS01, TS6BS02 and `pnpm db:databases` passed on 23 December 2026.) But five tests of TS6A fail in this container, in plain `pnpm test` too (TS6BS06, "The flag of target multi", repairs the cause first; TS6A's own pull request 140 needs the same repair). In a new container first `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`.
3. `node autobuild/ab.mjs resume`, then `node autobuild/ab.mjs next`: it issues TS6BS06.

T11F landing while TS6BS06 to TS6BS13 run changes nothing: it is merged at stop A and not before.

## Track TS7A and the CI job (TS6BS08)

TS6BS08 looks itself whether `tools/standby/migrate.mjs` is in the tree and builds the form that fits; do not wait for TS7A and do not merge it for this. When TS6BS08 was built without it, the first merge that brings TS7A (T11F's head at stop A if it holds it, else main at the head of the lane) needs one more thing before it counts as done: an agent on opus joins job `migrate`, `tools/checks/ci-workflow.mjs`, its fixtures and
`standby:migrate --all` by the parts "With TS7A" and "standby:migrate" of autobuild/steps/TS6BS08.md, an agent that did not see the work reviews it, and `node autobuild/steps/ts6b-checks.mjs ci` prints ok.

## Stop A: TS6BS13 done, before TS6BS03 (track T11F)

TS6BS03, TS6BS04, TS6BS05, TS6BS09a and TS6BS05a need T11F. TS6BS13 is the last step before them and has a review. When its reviewer has written `autobuild/reports/TS6BS13.review.md`:

1. `node autobuild/ab.mjs pause "waiting for T11F"`
2. `node autobuild/ab.mjs gate --wait 540`, repeated until it no longer answers `running`.
   - `result: pass`, `done: true`, `next.action: paused`: go on with 3.
   - `result: fail`: nothing is issued because of the pause. `node autobuild/ab.mjs resume`, `node autobuild/ab.mjs next`, start the agent it names, and begin again at 1 when that agent has reported.
3. The stop is met when T11F is in main or waits in the lane: `git fetch origin`, then `git ls-tree origin/main autobuild/archive/T11F` prints a line, or `node autobuild/coord.mjs lane` names T11F. Until then nothing runs here (the check-in answers "paused").
4. Merge **T11F's head**, not main, in both cases: `git status --short` prints nothing; `git merge --no-edit origin/claude/final-build-t11f` (another branch when `node autobuild/coord.mjs board` names one; when the branch is gone, the second parent of T11F's merge commit in main: `git log --first-parent --merges --format='%h %p %s' origin/main`).
5. Conflicts are resolved by an agent on opus at high, never by hand, by autobuild/CHAIN.md, "Rules that keep parallel tracks from colliding". Expected (tried on 23 December 2026 with b230194b2, before TS6BS06 to TS6BS13 were built):
   - autobuild/plan.json, state.json, SPEC.md, PLAN_REVIEW.md, steps/ and this track's reports: this branch's; `autobuild/archive/T11F/**` comes in whole; autobuild/kpi.json: the newer reading of each KPI;
   - docs/DECISIONS.md, docs/KPI_LOG.md, packages/db/src/index.ts, packages/db/test/write-path/exports.test.ts: both sides;
   - docs/contracts/tenancy.md and tools/contract-frozen.json (frozen): both sides' clauses, then `pnpm contract:record` and its merge line at the end of docs/DECISIONS.md (docs/HOWTO.md, "How to change a frozen contract", item 3);
   - tools/db/parts.mjs and packages/server-admin/src/lifecycle/parts-tick.ts: TS6BS09's list of databases with T11F's archive runs; T11F's `archive.ts` imports `platformDatabaseIds`, so that name is exported;
   - no conflict, but broken: `partsDatabasesOf` in packages/server-admin/src/lifecycle/alert-rules.ts calls `datedPartsDatabaseIds()`, which TS6A made asynchronous: add the `await`. The rest of these lists is TS6BS09a's work.
6. `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`; then `node autobuild/steps/ts6b-checks.mjs ready`, `… ready-t11f`, `… static`, `… frozen` and
   `node autobuild/steps/ts6b-checks.mjs tests packages/db/test/hosts/roles.slow.test.ts packages/db/test/hosts/create.slow.test.ts packages/db/test/hosts/remove.slow.test.ts packages/db/test/migrate/owner-lists.slow.test.ts packages/db/test/lifecycle/archive-drop.slow.test.ts packages/server-admin/test/fleet/alert-rules.test.ts packages/server-admin/test/lifecycle/alert-rules.test.ts packages/server-admin/test/lifecycle/branch.test.ts packages/server-admin/test/cron/parts.test.ts` print ok. A failure is the merge's and is repaired before 7.
7. An agent on opus at high that did not do the merge reads what it resolved and writes `autobuild/reports/TS6BmergeT11F.review.md` (each frozen file by its full path). Commit and push the merge and the report with the session's attribution lines.
8. `node autobuild/ab.mjs resume`, then `node autobuild/ab.mjs next`: it issues TS6BS03 with a `base` after the merge.

T11F moving on after this merge (it waited in the lane and merges main there) is not followed; main brings the rest at the head of the lane.

## Stop B: TS6BS05a done, before TS6BS14 (the Fable security review)

TS6BS05a is the last build step; it is of kind `integrate` and has a review. When its reviewer has written `autobuild/reports/TS6BS05a.review.md`:

1. `node autobuild/ab.mjs pause "waiting for the security review"`
2. `node autobuild/ab.mjs gate --wait 540` until it is not `running`; a `fail` as in stop A. After an `integrate` step `gate` issues nothing and points to "Plan changes needed" in its report: correct the briefs it names and run `node autobuild/ab.mjs replan`. If a step was blocked or skipped, decide first whether the track can be finished at all.
3. Start **one** agent, model `fable`, effort `high`, `subagent_type` general-purpose, whose whole prompt is the text of `autobuild/steps/TS6B-security-review.prompt.md`. It only reads and writes `autobuild/reports/TS6B-security-review.md`. While the account's Fable usage of the week is at 70 % or more, run it on `opus` at `high` instead and add the line
   to `autobuild/FABLE_OWED.md` (track, commit, the prompt file, "to be done again on Fable after the reset").
4. The report exists and `git status --short` names that file only (and `FABLE_OWED.md`). Commit and push: `git add autobuild/reports/TS6B-security-review.md autobuild/FABLE_OWED.md && git commit -m "TS6B: security review" && git push` with the session's attribution lines.
5. `node autobuild/ab.mjs resume`, then `node autobuild/ab.mjs next`: it issues TS6BS14, which repairs what the report names. Its check `findings` fails while the report is missing.

## TS6BS15 (acceptance)

Its builder makes every long run once and the gate reads the records. Its last command is the full `pnpm verify`; run no `tools/verify.mjs` command between its report and the end of the gate, because that empties `.tmp/verify`. The gate's own checks no longer do.

The text of the pull request repeats the sentence of its report: "packages/db/test/contract/sql-isolation.test.ts: not verified in split mode (fails by time there on main too, TS6A-F5)".

## The gates

The check `gate <step> <files>` runs the named tests beside typecheck, lint and check, the two lanes of `pnpm verify` on this machine; never start another test run or a step while it runs. In a new container `git rev-parse --is-shallow-repository` may print `true`; the checks that read the history fetch it themselves.
