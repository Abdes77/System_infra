# Notes for the orchestrator of track TS7B

`ab.mjs` knows none of the stops below. When a step passes its last gate, `gate` issues the next step in the same command, so a stop is made with `ab.mjs pause` **before that gate**: `gate` works while the run is paused, commits and pushes the finished step and answers `next: { action: "paused" }`; after `resume` the next step's base is the HEAD of that moment
(tried by track TS6B on 22 December 2026). Never pause before a *build* gate of a step with a review: the review would be withheld. The reason of a pause names this file, because a restarted session sees only that text.

**Standing rules**

- **Which model.** autobuild/COORDINATION.md section 13 (on main, or `git show origin/claude/fervent-bell-si90zv:autobuild/COORDINATION.md`) says: "Fable is required for, and only for: 1. the independent review, before the merge, of a change to **tenant isolation, sign-in or permissions** (docs/REQUIREMENTS.md section 12) …", and "A chain starts a Fable review only while its account's Fable usage for the week is under 70 %; above that the review is written to autobuild/FABLE_OWED.md with the track, done on Opus so that the merge does not wait, and done again on Fable after the reset."
  It is newer than, and replaces, "Fable reviews wait for the owner" in autobuild/CHAIN.md and "No Fable" in autobuild/CHAIN_C.md.
- `plan.models` is haiku, sonnet, opus: no step builds on Fable, and a replan never adds it.
- `max_attempts` is 2. In a rescue always `replan`, never `retry`. A step that failed on sonnet is replanned **under its own id with model opus, effort high** and its brief corrected by what failed (section 13: a step that failed once is Opus work). A step that failed on opus is split or its brief corrected by one opus agent at high.
- Before the first gate: `git rev-parse --is-shallow-repository` prints `false`, or `git fetch --unshallow origin`. A new container may be shallow again.

The order since the second replan of 23 December 2026 (chain session, 18:20 UTC: TS7B lands before TS6B): TS7BS08 to TS7BS16 **done** · `main` 4f3f199ba merged · **TS7BS16c** · **stop 2** (security review) · TS7BS17 · **stop 3** · TS7BS18, 19 · closing.

## Stop 1: done (TS6A and TS7A)

Both waited in the lane, which counts as met (COORDINATION.md, section 2). Merged into this branch on 23 December 2026: TS6A 1d8fa6c3 and its final head 97c0c027 (309cdd5d, f858bc33), TS7A 3e2d258f (84aa571d); reports autobuild/reports/TS7B-merge-TS6A.md and TS7B-merge-TS7A.md, with a full `pnpm verify` at exit 0 on the merged tree. `main` itself was merged later: stop 1b, item 1.
The name check against that tree is autobuild/reports/TS7B-name-check.md; the briefs of TS7BS08 to TS7BS16 were rewritten by it.

- **T12D and its founder repair** (pull request 134) are here (6c0367db, autobuild/reports/TS7B-merge-T12D.md) and in `main`; nothing of them is owed. A founder removed from a finished workspace stays out, in every region, and the EU still opens no database of another region for it.

## Stop 1b: settled, there is no wait for TS6B

Decision of the chain session, 23 December 2026, 18:20 UTC: **TS7B lands first**; TS6B lands second and takes the former steps TS7BS16b and TS7BS11b into its own last steps, by `autobuild/specs/TS7B-JOIN.md` on this branch. TS6B's head is never merged here. Conditions: North America stays closed until TS6B has joined, with tests that a signup for it is refused (TS7BS16c), and the documents say so (TS7BS19).

Before TS7BS16c is issued, in this order:

1. The merge of `main` (4f3f199ba) is committed and pushed, its report `autobuild/reports/TS7B-merge-main-1.md` written, typecheck, lint and check exit 0 on it. That report says which conflicts were in the guard, sweeps, provisioning, hand-off or host stage: the security review reads it.
2. The replan (this file, plan.json, the briefs, TS7B-JOIN.md) is committed and pushed. Then `node autobuild/ab.mjs replan`; when the run is paused `resume`; `next` issues TS7BS16c.
3. **Tell the chain session** (`send_message`): "TS7B: what TS6B takes over is `autobuild/specs/TS7B-JOIN.md` on claude/final-build-ts7b, commit <hash of the commit that holds the file>; in short: two steps before TS6B's stop B, both opus high and reviewed. `pnpm regions:set` refuses to open North America on a hosted database until TS6B **and TS6C** took their names out of `OPENING_WAITS_FOR` (tools/regions/set.mjs): please tell TS6C too." A later change of the file: the new commit, the same way.

## Stop 2: TS7BS16c done, before TS7BS17 (the Fable review)

TS7BS16c is the last step that changes product code before the review. When its reviewer (or that of what replaced it) has written its review:

1. `node autobuild/ab.mjs pause "stop 2, do autobuild/steps/ORCHESTRATOR_NOTES.md stop 2 items 3 to 5 before resume: security review of TS7B"`
2. `node autobuild/ab.mjs gate --wait 540` until it is not `running`; a `fail` as in stop 1. If a step before it was blocked or skipped, decide first whether the track can be finished.
   Then look at the prompt once, without reading code: `git merge-base HEAD origin/main` prints the `main` commit that was merged (4f3f199ba; the second parent of the merge that TS7B-merge-main-1.md names), and the first command under "Your scope" in the prompt lists about 150 files.
3. **The Fable usage of the week.** The chain session said on 23 December 2026 that it is far under 70 % (the week was reset at 17:07 UTC that day): the review runs on Fable, nothing has to be asked. Only when this session's own rate-limit events show 70 % or more, or a Fable agent ends with a usage limit, the second line below holds.
   *Under 70 %:* one agent, model `fable`, effort `high`, `subagent_type` `autobuild-reviewer` (a quarter of the base context of general-purpose), whose whole prompt is the text of `autobuild/steps/TS7B-security-review.prompt.md`. It writes only `autobuild/reports/TS7B-security-review.md`.
   *70 % or more:* the same agent on `opus` at `high` now, and a line in `autobuild/FABLE_OWED.md`: TS7B, what (independent review of regions, section 12, tenant isolation and sign-in), the head commit, the prompt file, "done on Opus; to be done again on Fable after the reset".
4. The report exists and `git status --short` names only it (and FABLE_OWED.md). Commit and push as "TS7B: security review" with the session's attribution lines.
5. `node autobuild/ab.mjs resume`, then `node autobuild/ab.mjs next`: it issues TS7BS17. A finding it marks `left` because it needs a contract clause becomes a step of its own (opus, high, reviewed) by `replan` before TS7BS18. One it marks `left | TS7B-JOIN.md: …` is written into that file by one opus agent, committed, and its commit sent to the chain session.

## Stop 3: TS7BS17 done (and any step replanned from it), before TS7BS18 (Fable on the repairs)

Repairs of isolation or sign-in are such a change themselves. With `<head>` the commit in the line "Head reviewed" of the security review:
`git diff --name-only <head>..HEAD -- packages/db/migrations packages/db/src packages/server/src packages/server-admin/src packages/jobs/src`

- It prints nothing after the last gate of TS7BS17: no stop, go on. So pause before that gate as at stop 2 (reason: "stop 3, …ORCHESTRATOR_NOTES.md stop 3 before resume"), run the gate, then look.
- It prints files: one agent as in stop 2, item 3 (same model rule, same line in FABLE_OWED.md), with this prompt: "You are an independent security reviewer; you built nothing of this. Repository /home/user/System_infra. Read the findings of autobuild/reports/TS7B-security-review.md, their answers in autobuild/reports/TS7BS17.md, and only this diff: `git diff <head>..HEAD -- packages/db packages/server packages/server-admin packages/jobs`. For each finding: is it closed, by a test that would fail without the repair? Does a repair open anything new in tenant isolation, sign-in or permissions?
  The rule of your agent type to fix what you find does not apply; write only autobuild/reports/TS7B-security-review-2.md, in the form of the first report. Do not run pnpm verify." Commit and push the report.
- A critical or high finding there: `replan` one repair step (opus, high, reviewed) before TS7BS18, and look once more at its diff the same way. Then `resume`, `next`.

The same look is due when a repair after a failed acceptance, or the closing merge of `main`, touches those paths **and** this track's guard, sweeps, provisioning, hand-off or host stage. For the merge its diff is `git show --remerge-diff <merge commit>` and the repairs after it.

## TS7BS18 (acceptance)

Its builder makes every long run once and the gate reads the records. Its last command is the full `pnpm verify`; run no `tools/verify.mjs` command between its report and the gate, because that empties .tmp/verify. The three `--only` checks stand last in its list for that reason; when the gate failed after them, the next attempt runs `pnpm verify` again as its last command.
Its strict run is the first of the browser suites, of the slow standby tests and of K4 on the joined code, and its item 4 the first of K3 and K5 to K7.
**K1 over 240 s with 0 leaks is accepted** (chain session, 23 December 2026): the gate runs K1 itself, for up to 600 s. Never lower a cap or drop a case for it.
**If it reports BLOCKED** (a suite red twice): the rescue is known. `replan` two steps in its place: a repair step (opus, high, reviewed) for exactly the failing test and its cause, then the acceptance again with this brief. A suite that fails on main too is the keeper's: a line in the report and in the message to the chain session, no repair here.

## Closing

- **The archive** (CHAIN.md on `main`, step 6 a): it deletes the folder `autobuild/specs/TS7B/`. **`autobuild/specs/TS7B-JOIN.md` is not in that folder and stays on `main`**: TS6B builds from it and deletes it. Look with `git ls-files autobuild/specs/TS7B-JOIN.md` after the archive commit.
- **`main` is merged once more** before the pull request, and once at the head of the lane when it moved (section 3 of COORDINATION.md). In each merge:
  - **ci.yml**: claude/final-build-ci-shards-a, which splits the test job over several machines, may have landed. Then its shape is right: take `main`'s file and put this track's lines into it (in job `deploy` the variable `VERCEL_CLIENT_NA_PROJECT_ID` in the job's `env` and the last step "Deploy the North American client app"), and give the fixtures `deploy-na-*` of tools/checks/fixtures/ci-workflow the same shape. `node tools/checks/ci-workflow.mjs`, `pnpm check:selftest` and `pnpm test tools/checks/test/ci-workflow` say whether it is right.
  - New code of other tracks that opens a client pool, walks tenants or databases, or adds an open webhook: `node tools/checks/region-sweeps.mjs` and the tests of packages/server/test/isolation/regions.test.ts say so; docs/HOWTO.md has the two rules (TS7BS16c).
  - A new file that creates `platform_api.provision_tenant` after 3111 would drop the tenant's region: `git grep -ln "function platform_api.provision_tenant" -- packages/db/migrations | sort | tail -1` names 3111.
  - The two caps of tools/accept/suites.json: `pnpm test tools/accept/test`. Suites that came with `main` can use up the room TS7BS18 made.
  - `git diff --numstat` of the merge shows no line of TS7B-JOIN.md lost.
- If TS6B or TS6C is in `main` by then after all: TS7B-JOIN.md is then this track's to do (`replan` with its two steps), and the chain session is told first.
- Before the release, once, on the hosted platform database (read only, by the owner or as docs/ACCOUNTS.md allows): `select 'database', id, region from platform.databases union all select 'tenant', id::text, region from platform.tenants` must name no region but `eu`; another word would be refused by the guards. It belongs in the "ready" message and in docs/HUMAN_TODO.md (TS7BS19).
- **The "ready" message** to the chain session: the pull request and its head, KPI readings (K1's time), what is not verified (nothing hosted), open lines of FABLE_OWED.md, and:
  - `Join: autobuild/specs/TS7B-JOIN.md, commit <hash> on main after the merge; TS6B builds from it; TS6C takes its name out of OPENING_WAITS_FOR.`
  - `Deploy: platform migrations 3110, 3111, 3112 (and 3113 to 3119 if a step made any), all additive; no variable is needed to start (APP_REGION empty means eu); no feature key. North America is closed in the database and pnpm regions:set refuses to open it until TS6B and TS6C have landed: HOSTING_PROJECT_ID_NA, HOSTING_PORTAL_PROJECT_ID_NA, VERCEL_CLIENT_NA_PROJECT_ID and SWITCH_CLIENT_NA_PLATFORM_DATABASE_URL stay empty. Before the release: the read-only query on regions.`
