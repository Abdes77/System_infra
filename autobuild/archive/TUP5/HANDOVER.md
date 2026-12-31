# TUP5, hand-over (written again at every push)

Written: 25 December 2026, 20:45 UTC, chain F, session `session_016RdqYiYTuMBQvD7vyTe5LA`, branch `claude/final-build-tup5-f`; check-in `trig_0199jgLXJqXHoMbtQaapZVNi` (minute 41). The account nears its weekly limit (reset Thursday 31 December 13:00 UTC). **This section wins over everything below it.**

- 12 of 15 steps closed. S10 (be67debf9), then S10a (new step: S10's page in main's new shell; dca920f552, review ab7b509994). Full verifies: S10's review exit 0 in 3,087 s; S10a exit 0 in 4,954 s with main d6a2ca746 in it.
- Merged after S10a: main 67c333883b (bundle 2) and 44bf6a0d12, commit 51eb6b3d66. On it: typecheck, lint, check and 1,619 tests in 82 files green; the full verify on it is S09's.
- Next: S09 on fable (allowed while the account's Fable week is under 70 percent; else set its model to opus in plan.json and let it write the FABLE_OWED row). `fable` stands in `models` of plan.json for S09 ONLY: `ab.mjs pause` BEFORE S09's last gate (the review's); then take `fable` out, set S09's `model` back to opus with a `why` saying that it ran on fable, `ab.mjs replan`, `resume`. Otherwise other steps may escalate to fable.
- Then S09a (KUP4, KUP7, KUP8, KUP13, QUIET, K1 with 141 tables, K2, browser suite; tools/kpi/personal/shared.mjs changed in S10a), S09b, closing by CHAIN.md step 6 with CHAIN_F.md, draft pull request, "ready" to the chain session. TUP1, TUP2 and TUP3 wait for this track.
- For the pull request, word for word: "when TUI19 is in main, the entry moves to views/care/nav.ts right after Alerts, and the switch uses ConfirmCare (views/care/confirm.tsx)".
- Open question that S09 decides: whether a company's export keeps the audit rows `personal.changed` and the events `personal.*`.

**Stand at 23:20 UTC, 25 December (account at its weekly limit; no agent until Thursday 31 December 13:00 UTC). The run is paused.** S09 is BUILT and committed (a8d42e4558, gate passed; fable, full verify exit 0 in 5,935 s with main 67c333883b and 44bf6a0d12 in it). NOT yet reviewed: its review (opus, high) is the next action. `fable` is already out of plan.json; the lines above about taking it out are done. The rescue copies are deleted, the commit replaces them.
To go on: `node autobuild/ab.mjs resume`, `next` (S09's review), gate. Look before S09a whether `main` moved much: merge it there (small), then S09a, S09b, closing.
S09's five open findings (its report, `For the chain session:`) go into the pull request: TUP1 (TUP5-F6), TUP2, T12I, one uncovered line of the staff page, one accepted race.

What follows is the older hand-over of chain E; its places, rulings and traps still hold where the lines above do not speak.

## Wake rule (first thing after any stop of more than two hours, before any work)
1. `git fetch origin`; `node autobuild/coord.mjs board`; read the board's claim of TUP5.
2. For chain E's session: when another chain has claimed the track, or a newer copy of the branch (a name ending -f, -b, -d) holds commits that are not its own: do nothing, push nothing, two lines to the chain session. It starts again only when the chain session writes.
3. For a chain that takes the track over: claim it on the board, make your own branch from this one's head, set `"branch"` in `autobuild/plan.json` to its name, commit, push, `node autobuild/ab.mjs takeover`, make your own check-in (`ab.mjs watchdog <id>`). Chain E's check-in `trig_01C6NxEpQbkN3RBkC94E8GJs` is disabled and stays so.

## Where it stands (14 steps in `autobuild/plan.json`; `autobuild/state.json` is right when this file is late)
- Closed and reviewed: S01 e7d170c42, S02 4b322514b, S03 d25362465, S04 a1ef03543, S05 c1e1a53e6, S05a 45ba0d4c7, S06 e6fcd9f85, S07 8a18aa38a, S08 837ee2d6b.
- Closed after them: S08a 85ce84c73: five measures met; its review repaired load.ts (starts of the app could hold each other's last database connections).
- S10 is not begun: no half-done work exists, in no commit and no patch.
- Merged from `main`: f7bb759b8 (aaffa6cca), 2e056ed73 (cb441ab8a), 9d38f8b31 (117915a5c; K1 --gate 0 leaks in 3,965 cases, 134 of 134 tables, 232 s; no full verify on it yet). Then 1d977f9e2b (2b04f9a59, by chain E; see the next section). Not yet: what came after 1d977f9e2b.
- The hand-made part of 117915a5c: `withoutPersonalCounts` (procedures/audit.ts) also cuts a restore's `versions` of the personal tables; no review has read it, S09 does.
- The hand-made part of cb441ab8a (apps/client/src/api.ts `readMe`, the export `ownerOf` in packages/runtime/src/data/index.ts, told to chain C as order 599) was given to S08a's reviewer; S09 reads it again.

## The fourth merge (2b04f9a59) and its review
- Proven on 2b04f9a59: `pnpm typecheck`, `pnpm lint`, `pnpm check`, `frozen.mjs --reviewed`, and 559 tests in 43 files (exports, client-role, api-contract, billing, personal, device/open).
- OWED on it: a full `pnpm verify` to its end. One ran about 53 minutes and was stopped by the parking; two cases of tools/seed/platform.test.ts were red in it, from a row a planted fault had left in the local database (deleted, green since). S10's own full verify settles this. Not run either: `pnpm test:e2e`, K1, K2, the KUPs.
- Settled by hand: `me.ts` (both cuts of the features, `customerFeatures(await toldFeatures(..))`), `platform-api.ts` (one `readWithin` for `pingDb`, `personal_switch`, `database_touch`; main's `answerWithin` is gone), the two small test plans, `apps/client/src/api.ts`, records with main's first. The merge line of configuration.md stands in docs/DECISIONS.md.
- Independent review on Opus: `autobuild/reports/TUP5M4.review.md`. Verdict: the merge is sound, nothing lost, no way from main's new code to the personal tables; no product code changed. One test of the track was red on the merge (the fake API of shell-personal.test.tsx lacked `records`) and is repaired; three gaps in tests closed (ping-cancel, ping, plan-keys). 15 planted faults, 4 stayed green before those tests. The review was stopped while it waited for the verify; its report was complete but for that line.
- For S09 from the review: the folder list `ACCESS_CODE` of tools/checks/personal-tables.mjs lacks import-schedules, datasources, comments, offline, device, portal and knowledge (info; rules 1 and 3 cover them).

## The next steps, one after another (each brief is complete, `autobuild/steps/`)
1. S10: the two switch screens. 2. S09: the independent review of the whole wall; it is the condition of the merge.
3. Merge `main`, then S09a (full verify, browser suite, K1, K2, KUPs) and S09b (documents). 4. Close by `autobuild/CHAIN.md` step 6 with your own chain's file (`CHAIN_E.md` for chain E): archive the run, delete `autobuild/specs/TUP5`, "ready" to the chain session, wait for "at the head, merge main".

## Rulings to keep
- No agent on Fable. S09 writes the owed review into `autobuild/FABLE_OWED.md`. S08's or any sonnet step's second try runs on opus, high.
- S10: "when TUI19 is in main, the entry moves to views/care/nav.ts right after Alerts, and the switch uses ConfirmCare (views/care/confirm.tsx)"; whichever track lands second does it. This sentence also goes into the pull request. The form rule (an untouched save changes nothing) and the two users of one browser are in the brief.
- KUP13's verdict rests on `interactive` and `automation`; the wait on `bulk` is reported as a number, never as met: 14 to 17 s at p95 under the sweep of 500 tenants, up to about 2.5 minutes at 5,000 (kpi:jobs allows 5 s for its own queues). It is finding TUP5-F1, the worker's owner's; this track does not change it.
- Before each step read the board for a claim of TUP5: if there is one, push, stop, tell the chain session.
- Orders 705 and 810 are met (117915a5c). At the next merge, order 250: read the lines removed from main's side in every conflict file.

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
The review on Fable (S09's line); `pnpm test:e2e`, K1 and K2 with `--gate` on the final head; K1 as a whole command took 303 s, then 232 s on 117915a5c (suite limit 240 s).

## Traps
- `pnpm db:setup` and anything that runs `tools/db/ensure.mjs` (every `tools/verify.mjs --only ..`) must not start at the same moment: both create the databases and one fails.
- A full `pnpm verify` takes 39 to 45 minutes and nothing runs beside it. Red by chance, green alone: tools/backup heartbeat and packages/db for-each-tenant (cleanup, `drop database`), packages/records totals-tenant-parallel, packages/server/test/background/totals-plan.test.ts:508, packages/intake plan-size (milliseconds), tools/db/rebuild-grown.test.ts (one case, once). KUP8 reads 29.8 s of 30 by design (the API keeps features 30 s).
- The gate issues the next step at once. To merge or change the plan: `ab.mjs pause <reason>` BEFORE the review's gate, then the gate, the work, `ab.mjs replan`, `ab.mjs resume`.
- `frozen.mjs --reviewed` needs the whole history (`git fetch --unshallow`). After a merge run one small database test first.
- K1: a platform or auth table that names a tenant needs its line in `readFingerprint` (world.ts) or a true reason in `NOT_COMPARED`; `personal_switch` has no such column.
- A key planted in `STANDARD_PLAN` stays in `erp_test` after the code is restored (S02's report has the delete).

## Go on
`git checkout claude/final-build-tup5-e && git pull` (or your copy), `git fetch --unshallow`, `pnpm install --frozen-lockfile`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `node autobuild/ab.mjs takeover`, then `node autobuild/ab.mjs resume` (the run is paused on purpose), then `autobuild/ORCHESTRATOR.md`, "The loop".

## S09, full verify (written by a script at 25 Dec 23:04 UTC)

`exit 0 in 5935 s, tree 6ef08f76a8a0d5c6`
