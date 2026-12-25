# TUP5, hand-over (written again at every push)

Written: 25 December 2026, 05:50 UTC, during the review of S08a. Branch `claude/final-build-tup5`. Session `session_01Mqro99PJznzbAJRwRLe4tm` of chain D; from about 05:45 UTC its account is empty until 29 December 21:00 UTC. Enough is here to go on without asking.

## Wake rule (first thing after any stop of more than two hours, before any work)
1. `git fetch origin`; `node autobuild/coord.mjs board`; `node autobuild/coord.mjs orders --chain d`.
2. Track claimed by another chain, or this branch or a copy of it (a name ending -b, -e, -f) holds commits that are not this session's: do nothing, push nothing, send the chain session two lines and wait.
3. Only if the track is still chain D's and the branch is as it was left: go on below, first merging `main` (8bd90d915 or later) between two steps.

## Where it stands (14 steps in `autobuild/plan.json`; `autobuild/state.json` is right when this file is late)
- Closed and reviewed: S01 e7d170c42, S02 4b322514b, S03 d25362465, S04 a1ef03543, S05 c1e1a53e6, S05a 45ba0d4c7, S06 e6fcd9f85, S07 8a18aa38a, S08 837ee2d6b.
- Under way: S08a (the measures, tools/kpi/personal/): built, all five measures pass, full verify exit 0 in 2699 s. The commit "TUP5S08a: Measuring" is its build; its independent review is nearly done: it found that starts of the app could hold each other's last database connections (load.ts) and left processes of an interrupted measure running (tools/kpi/personal/shared.mjs); its repairs are `autobuild/handoff/TUP5/S08a-review-unfinished.patch`, NOT proven: their full verify was running at 05:50 UTC. Taken over without `autobuild/reports/TUP5S08a.review.md`: `git apply` the patch, then the whole review again (`node autobuild/ab.mjs next` prints it) with a full verify and the five measures (`load.ts` changed, so the readings are stale).
- Merged from `main`: f7bb759b8 (aaffa6cca), 2e056ed73 (cb441ab8a). Not yet: f4948a84c and later.
- Not reviewed yet: the hand-made part of cb441ab8a: apps/client/src/api.ts (`readMe`) and the export `ownerOf` in packages/runtime/src/data/index.ts (chain C's file, told to it as order 599). S08a's reviewer and S09 read both.

## The next steps, one after another (each brief is complete, `autobuild/steps/`)
1. S08a's gate and review. 2. Merge `main` (pause first, see traps), then S10: the two switch screens. 3. S09: the independent review of the whole wall; it is the condition of the merge.
4. Merge `main`, then S09a (full verify, browser suite, K1, K2, KUPs) and S09b (documents). 5. Close by `autobuild/CHAIN.md` step 6 with `CHAIN_D.md`: archive the run, delete `autobuild/specs/TUP5`, "ready" to the chain session, wait for "at the head, merge main".

## Rulings to keep
- No agent on Fable. S09 writes the owed review into `autobuild/FABLE_OWED.md`. S08's or any sonnet step's second try runs on opus, high.
- S10: "when TUI19 is in main, the entry moves to views/care/nav.ts right after Alerts, and the switch uses ConfirmCare (views/care/confirm.tsx)"; whichever track lands second does it. This sentence also goes into the pull request. The form rule (an untouched save changes nothing) and the two users of one browser are in the brief.
- KUP13's verdict rests on `interactive` and `automation`; the wait on `bulk` is reported as a number, never as met: 13.9 s at p95 under the sweep of 500 tenants, up to about 2.5 minutes at 5,000 (kpi:jobs allows 5 s for its own queues).
- At the next merge of `main` (order 705): lists sorted by a time page by microseconds, an old cursor is refused; use `utcText` (packages/records/src/store/get.ts) and `afterSql` (store/cursor.ts), drop own copies if any. Order 250: read the lines removed from main's side in every conflict file.

## Foreign commits carried
None. `claude/final-build-tas8` was only read for its form.

## Deploy
Migrations 4700_personal_users (tenant) and 4701_personal_switch (platform), both additive. No new variable, no new start-up check. One new daily job, `personal.sweep`. All four `personal.*` keys start off.

## HUMAN_TODO
None of this track's own. 12.TUP2-1 (privacy notice before `personal.fields` is switched on) stands there already; C47-6 (sharing) is open in docs/OPEN_QUESTIONS.md, so `share` stays off.

## What others build on
- TUP1 to TUP4: `PersonalUser`, `ownRows`, `ownColumns`, the makers, `markPersonal` (the FIRST write of every change of a part, else a deadlock with forgetting), `PERSONAL_PARTS`, `loadOwn`. TUP1 draws a part only when `me.features` holds its key too. A part that queues a job at a user's change adds its `job.personal.*` topic to the cut in the restore's audit rows.
- T12I: `forgetPersonal(tenantId, userId)`, and `forgetPersonalIn(tx, who)` in the replay after a restore.

## Owed
The review on Fable (S09's line); `pnpm test:e2e`, K1 and K2 with `--gate` on the final head; K1 as a whole command took 303 s here (suite limit 240 s): S09a measures it against main alone.

## Traps
- A full `pnpm verify` takes 39 to 45 minutes and nothing runs beside it. Red by chance, green alone: tools/backup heartbeat and packages/db for-each-tenant (cleanup, `drop database`), packages/records totals-tenant-parallel, packages/server/test/background/totals-plan.test.ts:508, packages/intake plan-size (milliseconds).
- The gate issues the next step at once. To merge or change the plan: `ab.mjs pause <reason>` BEFORE the review's gate, then the gate, the work, `ab.mjs replan`, `ab.mjs resume`.
- `frozen.mjs --reviewed` needs the whole history (`git fetch --unshallow`). After a merge run one small database test first.
- K1: a platform or auth table that names a tenant needs its line in `readFingerprint` (world.ts) or a true reason in `NOT_COMPARED`; `personal_switch` has no such column.
- A key planted in `STANDARD_PLAN` stays in `erp_test` after the code is restored (S02's report has the delete).

## Go on
`git checkout claude/final-build-tup5 && git pull`, `pnpm install --frozen-lockfile`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `node autobuild/ab.mjs takeover`, then `autobuild/ORCHESTRATOR.md`, "The loop".
