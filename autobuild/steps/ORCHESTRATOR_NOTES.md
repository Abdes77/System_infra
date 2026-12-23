# Notes for the orchestrator of track TS6B

Rewritten on 23 December 2026 after TS6A (head 97c0c027) and T11F (its reviewed commit b230194b2, merge 702481b8f) were merged (autobuild/PLAN_REVIEW.md, "Replan after the merge of T11F"). TS6BS01, 02, 06 and 07 are done. No step waits for another track.

TS6BS08, 09, 09a, 03, 04, 05, 10, 10a, 11, 12, 13 · **stop B** (the security review) · TS6BS14, 15, 16 · closing

The stop is not known to `ab.mjs`. When a step passes its last gate, `gate` issues the next step in the same command, so it is made with `ab.mjs pause` **before** that gate: `gate` works while the run is paused, commits and pushes the finished step and answers `next: { action: "paused" }`; `current` is then null, the tree is clean, and after `resume` the next step gets
`current.base` = the HEAD of that moment, so commits made in between (a merge, the review report) are not in the next step's diff. A pause for another reason (the owner, a usage limit) that falls into a stop does not replace its steps.

`plan.models` is haiku, sonnet, opus on purpose: the ladder raises a failed step to the strongest listed model, and Fable is for one review only.

**`main` is merged into this branch only when this track's pull request is at the head of the lane** (autobuild/COORDINATION.md, section 3), never before. The checks of ts6b-checks.mjs give the same answer before and after TS6A and T11F land in main.

## Now: the run is paused before TS6BS08

1. What the merge's review changed is committed with a subject that starts `TS6B: `, never `TS6BS<n>: `: the check `docs` of TS6BS16 lets a merge and its repair correct lines of T11F or TS6A, a step not. The merge's review stands at `autobuild/reports/TS6BmergeT11F.review.md`, names docs/contracts/tenancy.md by its full path (the record line in docs/DECISIONS.md points to it) and is committed. `node autobuild/steps/ts6b-checks.mjs frozen` prints ok.
2. `node autobuild/ab.mjs validate`, then `node autobuild/ab.mjs replan`: it commits the corrected plan and, because the run is paused, issues nothing.
3. `node autobuild/ab.mjs resume`, then `node autobuild/ab.mjs next`: it issues TS6BS08.

A full `pnpm verify` can fail on this machine in tools/kpi/test/kpi.test.ts (its hook's 10 s; TS6B-F3) or where migrate.test.ts and extra.test.ts meet (TS6B-F2). That is a failed run: the builder runs the whole verify again and reports both, and no limit or test is changed for it.

## Track TS7A and the CI job (TS6BS08)

TS6BS08 looks itself whether `tools/standby/migrate.mjs` is in the tree and builds the form that fits; do not wait for TS7A and do not merge it for this. When TS6BS08 was built without it, the merge of main at the head of the lane, if it brings TS7A, needs one more thing before it counts as done: an agent on opus joins job `migrate`, `tools/checks/ci-workflow.mjs`, its fixtures and
`standby:migrate --all` by the parts "With TS7A" and "standby:migrate" of autobuild/steps/TS6BS08.md, an agent that did not see the work reviews it, and `node autobuild/steps/ts6b-checks.mjs ci` prints ok.

## Stop B: TS6BS13 done, before TS6BS14 (the Fable security review)

TS6BS13 is the last build step and has a review. When its reviewer has written `autobuild/reports/TS6BS13.review.md`:

1. `node autobuild/ab.mjs pause "waiting for the security review"`
2. `node autobuild/ab.mjs gate --wait 540`, repeated until it no longer answers `running`.
   - `result: pass`, `done: true`, `next.action: paused`: go on with 3.
   - `result: fail`: nothing is issued because of the pause. `node autobuild/ab.mjs resume`, `node autobuild/ab.mjs next`, start the agent it names, and begin again at 1 when that agent has reported.
   If a step was blocked or skipped, decide first whether the track can be finished at all.
3. Start **one** agent, model `fable`, effort `high`, `subagent_type` general-purpose, whose whole prompt is the text of `autobuild/steps/TS6B-security-review.prompt.md`. It only reads and writes `autobuild/reports/TS6B-security-review.md`. While the account's Fable usage of the week is at 70 % or more, run it on `opus` at `high` instead and add the line
   to `autobuild/FABLE_OWED.md` (track, commit, the prompt file, "to be done again on Fable after the reset").
4. The report exists and `git status --short` names that file only (and `FABLE_OWED.md`). Commit and push: `git add autobuild/reports/TS6B-security-review.md autobuild/FABLE_OWED.md && git commit -m "TS6B: security review" && git push` with the session's attribution lines.
5. `node autobuild/ab.mjs resume`, then `node autobuild/ab.mjs next`: it issues TS6BS14, which repairs what the report names. Its check `findings` fails while the report is missing.

## TS6BS15 (acceptance)

Its builder makes every long run once and the gate reads the records. Its last command is the full `pnpm verify`; run no `tools/verify.mjs` command between its report and the end of the gate, because that empties `.tmp/verify`. The gate's own checks no longer do.

The text of the pull request repeats the sentence of its report: "packages/db/test/contract/sql-isolation.test.ts: not verified in split mode (fails by time there on main too, TS6A-F5)".

## Closing: after T11F, at the head of the lane

This track's pull request lands **after T11F's** (and after TS6A's): join the lane behind them, and do not land while `git ls-tree origin/main autobuild/archive/T11F` prints nothing. At the head, after `git merge origin/main`:

1. **docs/DECISIONS.md conflicts again.** T11F's last line for docs/contracts/tenancy.md (sha256 8d39085f…) was `merge of: 57463036…, e71cd33e…`; the merge 702481b8f turned it into a change record, because TS6A's merge line names e71cd33e… too and a hash can be a merge parent once. Main brings T11F's line in the form T11F landed it. Keep one line per hash; when both of T11F and TS6A are in main, main has solved the same question: take main's lines for the hashes main has,
   keep of this branch's only what main lacks, then `pnpm contract:record` (docs/HOWTO.md, "How to change a frozen contract", item 3) and `pnpm check`.
2. `node tools/checks/frozen.mjs --reviewed` itself exits 0, without the help of ts6b-checks.mjs: T11F's archive brought `T11FS01.review.md`, and `TS6BmergeT11F.review.md` is in this track's archive. Then `pnpm accept:run --only frozen:reviewed --strict`, which TS6BS15 left out.
3. T11F's later steps can have touched packages/server-admin/src/lifecycle/branch.ts, its test, `.env.example` or a document that says an export falls back to `NEON_PROJECT_ID`: this track's rule holds (TS6BS09a: no fallback), and a sentence that says otherwise gets an added line. Run `node autobuild/steps/ts6b-checks.mjs tests packages/server-admin/test/lifecycle/branch.test.ts packages/server-admin/test/fleet/registry-rows.slow.test.ts packages/db/test/migrate/owner-lists.slow.test.ts`.
4. TS7A, if main brought it: the section above.

## The gates

The check `gate <step> <files>` runs the named tests beside typecheck, lint and check, the two lanes of `pnpm verify` on this machine; never start another test run or a step while it runs. In a new container `git rev-parse --is-shallow-repository` may print `true`; the checks that read the history fetch it themselves.
