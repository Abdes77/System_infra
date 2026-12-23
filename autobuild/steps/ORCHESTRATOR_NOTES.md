# Notes for the orchestrator of track TS7B

`ab.mjs` knows none of the stops below. When a step passes its last gate, `gate` issues the next step in the same command, so a stop is made with `ab.mjs pause` **before that gate**: `gate` works while the run is paused, commits and pushes the finished step and answers `next: { action: "paused" }`; after `resume` the next step's base is the HEAD of that moment
(tried by track TS6B on 22 December 2026). Never pause before a *build* gate of a step with a review: the review would be withheld. The reason of a pause names this file, because a restarted session sees only that text.

**Standing rules**

- **Which model.** autobuild/COORDINATION.md section 13 (on main, or `git show origin/claude/fervent-bell-si90zv:autobuild/COORDINATION.md`) says: "Fable is required for, and only for: 1. the independent review, before the merge, of a change to **tenant isolation, sign-in or permissions** (docs/REQUIREMENTS.md section 12) …", and "A chain starts a Fable review only while its account's Fable usage for the week is under 70 %; above that the review is written to autobuild/FABLE_OWED.md with the track, done on Opus so that the merge does not wait, and done again on Fable after the reset."
  It is newer than, and replaces, "Fable reviews wait for the owner" in autobuild/CHAIN.md and "No Fable" in autobuild/CHAIN_C.md.
- `plan.models` is haiku, sonnet, opus: no step builds on Fable, and a replan never adds it.
- `max_attempts` is 2. In a rescue always `replan`, never `retry`. A step that failed on sonnet is replanned **under its own id with model opus, effort high** and its brief corrected by what failed (section 13: a step that failed once is Opus work). A step that failed on opus is split or its brief corrected by one opus agent at high.
- Before the first gate: `git rev-parse --is-shallow-repository` prints `false`, or `git fetch --unshallow origin`. A new container may be shallow again.

## Stop 1: the early part is done, before TS7BS08 (TS6A, TS7A and TS6B in main)

The last step before TS7BS08 is TS7BS07, or whatever replaced it. The stop belongs before the **last gate, `block` or `replan` of the last unfinished step in front of TS7BS08**, whatever its id; with TS7BS07 built normally that is when its reviewer has written `autobuild/reports/TS7BS07.review.md`:

1. `node autobuild/ab.mjs pause "stop 1, do autobuild/steps/ORCHESTRATOR_NOTES.md items 3 to 8 before resume: waiting for TS6A, TS7A and TS6B in main"`
2. `node autobuild/ab.mjs gate --wait 540`, repeated until it is not `running`. `pass` with `next.action: paused`: go on with 3. `fail`: `resume`, `next`, start the agent it names, and begin again at 1.
3. Tell the chain session once that the early part is done and the track waits. Then only wait; the hourly check-in stays. The wait ends with the chain session's message or a check-in that finds all three: `git fetch -q origin main && git ls-tree -d --name-only origin/main autobuild/archive/TS6A autobuild/archive/TS7A autobuild/archive/TS6B` prints three lines.
   A check-in during the wait runs that one command and nothing else, reads no file, and ends in one line.
4. `git status --short` prints nothing; `git merge --no-edit origin/main`. Conflicts by autobuild/CHAIN.md, "Rules that keep parallel tracks from colliding": an opus agent does them, never by hand; both sides' added lines stay (expected in packages/db/src/{contract,env,index,platform-api}.ts, schema/platform.ts, client-role.extras.json, client-functions.test.ts, isolation-inputs/platform-api.ts, exports.test.ts,
   feed/expire-job.ts, packages/server/src/index.ts, .env.example, docs/contracts/tenancy.md with its manifest and record lines). Then `pnpm install`.
   **While the merge commit is HEAD or still open**, `pnpm contract:record`: it prints `- CONTRACT … merge of: …` for docs/contracts/tenancy.md only then. Append that line unchanged to the end of docs/DECISIONS.md, together with the manifest, in the merge commit or the very next one; later the tool would ask for a clause and a review instead.
   Then `pnpm db:setup`, `pnpm db:migrate`; commit and push.
   Track T12D's founder repair (`provisionState`, `resumeProvision`, `ready()` in packages/server/src/{provision,procedures/signup}.ts) meets TS7BS03b's `signup.status` there: both stay whole. A founder removed from a finished workspace stays out, in every region, and the EU still opens no database of another region for it.
5. `ls packages/db/src/registry.ts packages/db/src/registry-write.ts tools/db/create.mjs tools/deploy/regions.mjs tools/standby/targets.json` finds all five. If not: back to 3.
6. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` on the merged tree: a failure is the merge's, repaired by an opus agent and committed before 7.
7. Start one agent, `sonnet` at `medium`, `subagent_type` `autobuild-reviewer`, whose whole prompt is the text of `autobuild/steps/TS7B-name-check.prompt.md`. It writes `autobuild/reports/TS7B-name-check.md`. Commit and push it.
8. `node autobuild/ab.mjs resume`, then `node autobuild/ab.mjs next`: it issues TS7BS08.

If TS7BS08 was issued before the merge all the same: start no agent, `pause` with the text of item 1, do 3 to 7, then `resume` and `next`.
TS7BS08 depends on TS7BS01 to TS7BS04 only; when TS7BS03b, 05, 06 or 07 was blocked, the steps that need it are skipped later, and the notes on closing say what is then missing.
TS7BS08 is of kind `integrate`: read "Plan changes needed" in its report, have one opus agent at high correct the briefs and the review prompt, then `node autobuild/ab.mjs replan` (or `next` when there are none).

## Stop 2: TS7BS16 done, before TS7BS17 (the Fable review)

When the reviewer of TS7BS16 (or what replaced it) has written its review:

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
**If it reports BLOCKED** (a suite red twice): the rescue is known. `replan` two steps in its place: a repair step (opus, high, reviewed) for exactly the failing test and its cause, then the acceptance again with this brief. A suite that fails on main too is the keeper's: a line in the report and in the message to the chain session, no repair here.

## Closing

Before the release, once, on the hosted platform database (read only, by the owner or as docs/ACCOUNTS.md allows): `select 'database', id, region from platform.databases union all select 'tenant', id::text, region from platform.tenants` must name no region but `eu`; another word would be refused by the guards. It belongs in the "ready" message and in docs/HUMAN_TODO.md (TS7BS19).
The `Deploy:` line of the "ready" message: migrations 3110, 3111, 3112 (and 3113 to 3119 if a step made any); no variable is needed to start (`APP_REGION` empty means `eu`; `HOSTING_PROJECT_ID_NA`, `HOSTING_PORTAL_PROJECT_ID_NA`, `VERCEL_CLIENT_NA_PROJECT_ID` and `SWITCH_CLIENT_NA_PLATFORM_DATABASE_URL` stay empty until North America is opened, which waits for track TS6C).
