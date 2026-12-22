# Notes for the orchestrator of track TS6B

Two stops are not known to `ab.mjs`. When a step passes its last gate, `gate` issues the next step in the same command (`emit()` calls `nextAction()`), so a stop is made with `ab.mjs pause` **before** that gate. Read in the code and tried on a small run on 22 December 2026: `gate` works while the run is paused, commits and pushes the finished
step, and answers `next: { action: "paused" }`; `current` is then null, the tree is clean, and after `resume` the next step gets `current.base` = the HEAD of that moment, so commits made in between (the merge of main, the review report) are not in the next step's diff.

`plan.models` is haiku, sonnet, opus on purpose: the ladder raises a failed step to the strongest listed model, and Fable is for one review only.

Before the first gate: `git rev-parse --is-shallow-repository` prints `false`, or `git fetch --unshallow origin` (the checks do it themselves too). A new container may be shallow again.

## Stop 1: TS6BS05 done, before TS6BS06 (TS6A in main, main merged)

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
