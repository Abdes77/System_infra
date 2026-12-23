# Notes for the orchestrator of track TS6B

The stops below are not known to `ab.mjs`. When a step passes its last gate, `gate` issues the next step in the same command (`emit()` calls `nextAction()`), so a stop is made with `ab.mjs pause` **before** that gate. Read in the code and tried on a small run on 22 December 2026: `gate` works while the run is paused, commits and pushes the finished
step, and answers `next: { action: "paused" }`; `current` is then null, the tree is clean, and after `resume` the next step gets `current.base` = the HEAD of that moment, so commits made in between (the merge of main, the review report) are not in the next step's diff.

`plan.models` is haiku, sonnet, opus on purpose: the ladder raises a failed step to the strongest listed model, and Fable is for one review only.

Before the first gate: `git rev-parse --is-shallow-repository` prints `false`, or `git fetch --unshallow origin` (the checks do it themselves too). A new container may be shallow again.

## Stop 0: now, before TS6BS03 (T11F in main, main merged)

The run is paused, TS6BS01 and TS6BS02 are done and `current` is null, so no gate is open. TS6BS03 to TS6BS05 build on track T11F's Neon stand-in and restore source.

1. The corrected plan and briefs first: `node autobuild/ab.mjs validate`, then `node autobuild/ab.mjs replan`. It commits them and, because the run is paused, issues nothing (`next.action: paused`).
2. Wait until track T11F is merged into `main` (the check-in answers "paused").
3. `git status --short` prints nothing; `git fetch origin main`; `git merge --no-edit origin/main`. Conflicts by autobuild/CHAIN.md, "Rules that keep parallel tracks from colliding" (an agent on opus does them, never by hand): in docs/DECISIONS.md both sides; in packages/db/test/write-path/exports.test.ts this track's lines beside main's. Then `pnpm install`,
   `pnpm db:setup`, `pnpm db:migrate`; commit and push what the merge changed.
4. `node autobuild/steps/ts6b-checks.mjs ready-t11f` prints ok; if not, T11F is not in: back to 2.
5. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and `node autobuild/steps/ts6b-checks.mjs tests packages/db/test/hosts/roles.test.ts packages/db/test/hosts/roles.slow.test.ts packages/db/test/hosts/local.slow.test.ts packages/db/test/hosts/postgres.slow.test.ts packages/db/test/role-safety/assert-safe-db-role.test.ts`: a failure is the merge's, and is
   repaired and committed before 6. `early` compares with the merge base of main, so main's own changes never count as this track's.
6. `node autobuild/steps/ts6b-checks.mjs ready`. If it prints ok, TS6A came with the same merge: **this merge serves stop 1 too**, stop 1 is then left out, and `early` answers ok because there is nothing left to keep apart.
7. `node autobuild/ab.mjs resume`, then `node autobuild/ab.mjs next`: it issues TS6BS03 with a `base` after the merge.

## Stop 1: TS6BS05 done, before TS6BS06 (TS6A in main, main merged)

Left out when `ts6b-checks.mjs ready` already printed ok in stop 0.

TS6BS05 has a review. When its reviewer has written `autobuild/reports/TS6BS05.review.md`:

1. `node autobuild/ab.mjs pause "waiting for TS6A in main"`
2. `node autobuild/ab.mjs gate --wait 540`, repeated until it no longer answers `running`.
   - `result: pass`, `done: true`, `next.action: paused`: the early group is done. Go on with 3.
   - `result: fail`: nothing is issued because of the pause. `node autobuild/ab.mjs resume`, `node autobuild/ab.mjs next`, start the agent it names, and begin again at 1 when that agent has reported. (If TS6BS05 falls back to its build, the pause belongs to the later review gate again.)
3. Wait until track TS6A is merged into `main` (nothing runs here; the check-in answers "paused").
4. `git status --short` prints nothing; `git fetch origin main`; `git merge --no-edit origin/main`. Conflicts: autobuild/CHAIN.md, "Rules that keep parallel tracks from colliding" (an agent on opus does them, never by hand). In packages/db/test/write-path/exports.test.ts keep this track's added lines beside main's. Then `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`, and commit and push what the merge changed.
5. `node autobuild/steps/ts6b-checks.mjs ready` prints ok. If it does not, TS6A is not in: go back to 3.
6. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` on the merged tree: a failure is the merge's, and is repaired and committed before 7.
7. `node autobuild/ab.mjs resume`, then `node autobuild/ab.mjs next`: it issues TS6BS06. Never run `resume` before 6 is done.

TS6BS06 is of kind `integrate`: after it `gate` issues nothing; read "Plan changes needed" in its report, correct the briefs, `node autobuild/ab.mjs replan` (or `next` when there are none).

## TS7A and the CI job (TS6BS08)

Before TS6BS08 is issued, look whether `tools/standby/migrate.mjs` is in the tree. TS7A should be in main by then; if it is there but not merged here, pause before the gate that ends TS6BS07's review, merge main as in stop 1 (steps 4 to 7), and go on. If TS7A is not in main at all, do not wait: TS6BS08 builds the job with `pnpm db:migrate --all` and says so under
"Plan changes needed". Then, at the first merge of main that brings TS7A (at the latest at the closing), `tools/checks/ci-workflow.mjs` and job `migrate` conflict or fail: before that merge is reported as done, an agent on opus joins them by the sections "standby:migrate" and "CI" of autobuild/steps/TS6BS08.md, an agent that did not see the work reviews it, and
`node autobuild/steps/ts6b-checks.mjs ci` prints ok.

## Stop 2: TS6BS13 done, before TS6BS14 (the Fable review)

TS6BS13 is the last build step in the order of the plan; it has a review. When its reviewer has written `autobuild/reports/TS6BS13.review.md`:

1. `node autobuild/ab.mjs pause "waiting for the security review"`
2. `node autobuild/ab.mjs gate --wait 540` until it is not `running`; a `fail` as in stop 1. If a step before it was blocked or skipped, decide first whether the track can be finished at all.
3. Start **one** agent, model `fable`, effort `high`, `subagent_type` general-purpose, whose whole prompt is the text of `autobuild/steps/TS6B-security-review.prompt.md`. It only reads and writes `autobuild/reports/TS6B-security-review.md`. While the account's Fable usage of the week is at 70 % or more, run it on `opus` at `high` instead and add the line
   to `autobuild/FABLE_OWED.md` (track, commit, the prompt file, "to be done again on Fable after the reset").
4. The report exists and `git status --short` names that file only (and `FABLE_OWED.md`). Commit and push: `git add autobuild/reports/TS6B-security-review.md autobuild/FABLE_OWED.md && git commit -m "TS6B: security review" && git push` with the session's attribution lines.
5. `node autobuild/ab.mjs resume`, then `node autobuild/ab.mjs next`: it issues TS6BS14, which repairs what the report names. Its check `findings` fails while the report is missing.

A pause for any other reason (the owner, a usage limit) that falls into one of these stops does not replace its steps.

## TS6BS15 (acceptance)

Its builder makes every long run once and the gate reads the records. Its last command is the full `pnpm verify`; run no `tools/verify.mjs` command between its report and the gate, because that empties `.tmp/verify`. A gate that fails after `fullrun` has emptied it as well: the next attempt runs `pnpm verify` again as its last command.
