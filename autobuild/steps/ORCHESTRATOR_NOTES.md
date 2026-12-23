# Notes for the orchestrator of track TS7B

`ab.mjs` knows none of the stops below. When a step passes its last gate, `gate` issues the next step in the same command, so a stop is made with `ab.mjs pause` **before that gate**: `gate` works while the run is paused, commits and pushes the finished step and answers `next: { action: "paused" }`; after `resume` the next step's base is the HEAD of that moment
(tried by track TS6B on 22 December 2026). Never pause before a *build* gate of a step with a review: the review would be withheld. The reason of a pause names this file, because a restarted session sees only that text.

**Standing rules**

- **Which model.** autobuild/COORDINATION.md section 13 (on main, or `git show origin/claude/fervent-bell-si90zv:autobuild/COORDINATION.md`) says: "Fable is required for, and only for: 1. the independent review, before the merge, of a change to **tenant isolation, sign-in or permissions** (docs/REQUIREMENTS.md section 12) …", and "A chain starts a Fable review only while its account's Fable usage for the week is under 70 %; above that the review is written to autobuild/FABLE_OWED.md with the track, done on Opus so that the merge does not wait, and done again on Fable after the reset."
  It is newer than, and replaces, "Fable reviews wait for the owner" in autobuild/CHAIN.md and "No Fable" in autobuild/CHAIN_C.md.
- `plan.models` is haiku, sonnet, opus: no step builds on Fable, and a replan never adds it.
- `max_attempts` is 2. In a rescue always `replan`, never `retry`. A step that failed on sonnet is replanned **under its own id with model opus, effort high** and its brief corrected by what failed (section 13: a step that failed once is Opus work). A step that failed on opus is split or its brief corrected by one opus agent at high.
- Before the first gate: `git rev-parse --is-shallow-repository` prints `false`, or `git fetch --unshallow origin`. A new container may be shallow again.

The order since the replan of 23 December 2026: TS7BS08, 09, 10, 12, 13, 11, 14, 15, 16 (nothing of TS6B) · **stop 1b** (TS6B) · TS7BS16b, 11b · **stop 2** (security review) · TS7BS17 · **stop 3** · TS7BS18, 19.

## Stop 1: done (TS6A and TS7A)

Both waited in the lane, which counts as met (COORDINATION.md, section 2). Merged into this branch on 23 December 2026: TS6A 1d8fa6c3 and its final head 97c0c027 (309cdd5d, f858bc33), TS7A 3e2d258f (84aa571d); reports autobuild/reports/TS7B-merge-TS6A.md and TS7B-merge-TS7A.md, with a full `pnpm verify` at exit 0 on the merged tree. `main` itself was not merged: that happens at the head of the lane only (section 3).
The name check against that tree is autobuild/reports/TS7B-name-check.md, and the briefs and the plan were rewritten by it. Now: commit and push them, `node autobuild/ab.mjs replan`, `resume`, `next`: it issues TS7BS08.

- TS7BS08, TS7BS15 and TS7BS16b are of kind `integrate`: read "Plan changes needed" in the report, have one opus agent at high correct the briefs and the review prompt, then `node autobuild/ab.mjs replan` (or `next` when there are none).
- **Decided 23 December: T12D is merged here before TS7BS12**, which builds on the same provisioning code. When the reviewer of the last step in front of TS7BS12 (TS7BS10) has written its review: `node autobuild/ab.mjs pause "merge T12D (autobuild/steps/ORCHESTRATOR_NOTES.md, Decided 23 December), then resume"`, `gate`, check that T12D is still in the lane or in `main`, have one opus agent at high merge its head the way autobuild/reports/TS7B-merge-TS7A.md was done, `resume`, `next`. If it left the lane, go on without it: TS7BS12 is right both ways.
- **T12D's founder repair** (pull request 134, claude/final-build-t12d-a) is in the lane too, not in this branch. TS7BS12 looks for it and is right both ways. If it is merged here before TS7BS12 (tried on 23 December: of product code only packages/server/src/procedures/signup.ts conflicts), nothing has to be joined later; both sides stay whole there: TS7BS03b's `signup.status` and T12D's `provisionState`, `resumeProvision` and `ready()`. A founder removed from a finished workspace stays out, in every region, and the EU still opens no database of another region for it.
- TS7BS11 or TS7BS14 blocked for good must not cancel the track: `replan` with the `depends_on` of TS7BS16b (and of TS7BS11b) without it, and the notes on closing say what is then missing.

## Stop 1b: every step free of TS6B is done, before TS7BS16b (track TS6B)

The last step before TS7BS16b is TS7BS16, or whatever replaced it. The stop belongs before the **last gate, `block` or `replan` of the last unfinished step in front of TS7BS16b**; with TS7BS16 built normally that is when its reviewer has written `autobuild/reports/TS7BS16.review.md`:

1. `node autobuild/ab.mjs pause "stop 1b, do autobuild/steps/ORCHESTRATOR_NOTES.md stop 1b items 3 to 8 before resume: waiting for TS6B in main or in the lane"`
2. `node autobuild/ab.mjs gate --wait 540`, repeated until it is not `running`. `pass` with `next.action: paused`: go on with 3. `fail`: `resume`, `next`, start the agent it names, and begin again at 1.
3. **The wait.** It ends with a message of the chain session, or a check-in that finds TS6B in `main` or in the lane: `git fetch -q origin main claude/coord && git ls-tree -d --name-only origin/main autobuild/archive/TS6B && git show origin/claude/coord:state.json | node -e "const l=JSON.parse(require('fs').readFileSync(0)).lane.find(e=>e.track==='TS6B');if(l)console.log('lane',l.pr,l.branch)"` prints a line.
   Tell the chain session once that everything free of TS6B is done and the track waits; then only wait, the hourly check-in stays. A check-in during the wait runs that one command and nothing else, reads no file, and ends in one line. (TS6B itself waits for track T11F before its Neon part.) If TS6B is there already, there is no wait: go on.
4. `git status --short` prints nothing; merge **TS6B's head**, not `main`: `git merge --no-edit origin/<the branch the lane names, else claude/final-build-ts6b>` (when the branch is gone, the second parent of its merge commit in `main`). It brings T11F with it. Conflicts by autobuild/CHAIN.md, "Rules that keep parallel tracks from colliding": an opus agent does them, never by hand; both sides' added lines stay. Expected (tried on 23 December with d57dfaf72, the part of TS6B built then):
   - autobuild/plan.json, state.json, SPEC.md, PLAN_REVIEW.md, steps/ and this track's reports: this branch's; autobuild/archive/** comes in whole; autobuild/kpi.json and docs/acceptance: rules 5 and 8 of CHAIN.md; tools/accept/suites.json: the suites of both sides;
   - autobuild/FINDINGS.md, docs/DECISIONS.md, docs/KPI_LOG.md, packages/db/src/schema/platform.ts (`regions` and `database_versions` both), package.json, packages/db/test/write-path/exports.test.ts, and the documents both tracks add to: both sides;
   - tools/db/databases.mjs: TS6B's (the functions moved to packages/db/src/registry-write.ts); packages/db/src/role-safety.ts: TS7A's `unsafeRoleReason`, TS7BS13's regional check and TS6B's `assertSafeDbRoleAt`, over one `check`;
   - .github/workflows/ci.yml, tools/checks/ci-workflow.mjs, its test: TS6B's job `migrate` (with `pnpm standby:migrate --all`; if it is still without `--all`, TS6B's own notes say what is owed), this track's North American step in job `deploy`; the fixtures `deploy-na-*` are TS7BS16b's;
   - T11F's side: docs/contracts/tenancy.md with tools/contract-frozen.json, packages/db/src/index.ts, .env.example.
   Then `pnpm install`. **While the merge commit is HEAD or still open**, `pnpm contract:record`: it prints `- CONTRACT … merge of: …` for docs/contracts/tenancy.md only then. Append that line unchanged to the end of docs/DECISIONS.md, together with the manifest, in the merge commit or the very next one; later the tool would ask for a clause and a review instead.
   Then `pnpm db:setup`, `pnpm db:migrate`, `pnpm db:migrate --target multi --all`. The agent writes `autobuild/reports/TS7B-merge-TS6B.md` in the form of the two earlier merge reports. Commit and push.
   **T12D**, when it is in `main` or in the lane and still not in this branch: its head the same way, in a merge commit of its own, right after; TS7BS16b joins it, so that the security review sees sign-up, provisioning and guard as they will be in `main`.
5. `ls packages/db/src/registry-write.ts packages/db/src/migrate-targets.ts packages/db/src/create.ts packages/db/src/hosts/regions.ts tools/db/create.mjs tools/db/versions.mjs` finds all six. If not: back to 3.
6. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` on the merged tree: a failure is the merge's, repaired by an opus agent and committed before 7.
7. **The name check still due**, for what TS6B brings: start one agent, `sonnet` at `medium`, `subagent_type` `autobuild-reviewer`, whose whole prompt is the text of `autobuild/steps/TS7B-name-check.prompt.md`. It writes `autobuild/reports/TS7B-name-check-2.md`. Commit and push it.
8. `node autobuild/ab.mjs resume`, then `node autobuild/ab.mjs next`: it issues TS7BS16b.

If TS7BS16b was issued before the merge all the same: start no agent, `pause` with the text of item 1, do 3 to 7, then `resume` and `next`.

## Stop 2: TS7BS11b done, before TS7BS17 (the Fable review)

TS7BS11b is the last step that changes product code. When its reviewer (or that of what replaced it) has written its review:

1. `node autobuild/ab.mjs pause "stop 2, do autobuild/steps/ORCHESTRATOR_NOTES.md stop 2 items 3 to 5 before resume: security review of TS7B"`
2. `node autobuild/ab.mjs gate --wait 540` until it is not `running`; a `fail` as in stop 1. If a step before it was blocked or skipped, decide first whether the track can be finished.
3. **The Fable usage of the week.** Read it from this session's own rate-limit events; if they do not show it, ask the chain session once and wait for its answer until the next check-in. Only after both gave nothing does "unknown" count as 70 %.
   *Under 70 %:* one agent, model `fable`, effort `high`, `subagent_type` `autobuild-reviewer` (a quarter of the base context of general-purpose), whose whole prompt is the text of `autobuild/steps/TS7B-security-review.prompt.md`. It writes only `autobuild/reports/TS7B-security-review.md`.
   *70 % or more:* the same agent on `opus` at `high` now, and a line in `autobuild/FABLE_OWED.md`: TS7B, what (independent review of regions, section 12, tenant isolation and sign-in), the head commit, the prompt file, "done on Opus; to be done again on Fable after the reset".
4. The report exists and `git status --short` names only it (and FABLE_OWED.md). Commit and push as "TS7B: security review" with the session's attribution lines.
5. `node autobuild/ab.mjs resume`, then `node autobuild/ab.mjs next`: it issues TS7BS17. A finding it marks `left` because it needs a contract clause becomes a step of its own (opus, high, reviewed) by `replan` before TS7BS18.

## Stop 3: TS7BS17 done (and any step replanned from it), before TS7BS18 (Fable on the repairs)

Repairs of isolation or sign-in are such a change themselves. With `<head>` the commit in the line "Head reviewed" of the security review:
`git diff --name-only <head>..HEAD -- packages/db/migrations packages/db/src packages/server/src packages/server-admin/src packages/jobs/src`

- It prints nothing after the last gate of TS7BS17: no stop, go on. So pause before that gate as at stop 2 (reason: "stop 3, …ORCHESTRATOR_NOTES.md stop 3 before resume"), run the gate, then look.
- It prints files: one agent as in stop 2, item 3 (same model rule, same line in FABLE_OWED.md), with this prompt: "You are an independent security reviewer; you built nothing of this. Repository /home/user/System_infra. Read the findings of autobuild/reports/TS7B-security-review.md, their answers in autobuild/reports/TS7BS17.md, and only this diff: `git diff <head>..HEAD -- packages/db packages/server packages/server-admin packages/jobs`. For each finding: is it closed, by a test that would fail without the repair? Does a repair open anything new in tenant isolation, sign-in or permissions?
  The rule of your agent type to fix what you find does not apply; write only autobuild/reports/TS7B-security-review-2.md, in the form of the first report. Do not run pnpm verify." Commit and push the report.
- A critical or high finding there: `replan` one repair step (opus, high, reviewed) before TS7BS18, and look once more at its diff the same way. Then `resume`, `next`.

The same look is due when a repair after a failed acceptance, or in the closing merge of main, touches those paths **and** this track's guard, sweeps, provisioning, hand-off or host stage.

## TS7BS18 (acceptance)

Its builder makes every long run once and the gate reads the records. Its last command is the full `pnpm verify`; run no `tools/verify.mjs` command between its report and the gate, because that empties .tmp/verify. The three `--only` checks stand last in its list for that reason; when the gate failed after them, the next attempt runs `pnpm verify` again as its last command.
Its strict run is the first of the browser suites on the joined code, and its item 4 the first of K3 and K5 to K7.
**If it reports BLOCKED** (a suite red twice): the rescue is known. `replan` two steps in its place: a repair step (opus, high, reviewed) for exactly the failing test and its cause, then the acceptance again with this brief. A suite that fails on main too is the keeper's: a line in the report and in the message to the chain session, no repair here.

## Closing

`main` is merged when this track's pull request is at the head of the lane. If T12D comes only then (the report of TS7BS16b says `T12D: not in the tree`), an opus agent joins it by "The founder repair of track T12D" in autobuild/steps/TS7BS12.md, tests included, and the look of stop 3 at that diff follows. Track TS6C, if it comes then: item 4 of TS7BS16b's "What to do".
Fixtures of other tracks that hold a whole ci.yml, and new code of theirs that opens a client pool or walks tenants or databases, are looked at in that merge: `node tools/checks/region-sweeps.mjs` and the tests of packages/server/test/isolation/regions.test.ts say so.
Before the release, once, on the hosted platform database (read only, by the owner or as docs/ACCOUNTS.md allows): `select 'database', id, region from platform.databases union all select 'tenant', id::text, region from platform.tenants` must name no region but `eu`; another word would be refused by the guards. It belongs in the "ready" message and in docs/HUMAN_TODO.md (TS7BS19).
The `Deploy:` line of the "ready" message: migrations 3110, 3111, 3112 (and 3113 to 3119 if a step made any); no variable is needed to start (`APP_REGION` empty means `eu`; `HOSTING_PROJECT_ID_NA`, `HOSTING_PORTAL_PROJECT_ID_NA`, `VERCEL_CLIENT_NA_PROJECT_ID` and `SWITCH_CLIENT_NA_PLATFORM_DATABASE_URL` stay empty until North America is opened, which waits for track TS6C).
