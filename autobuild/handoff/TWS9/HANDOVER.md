# TWS9: hand-over (chain E, 25 December 2026, 07:40 UTC)

**State: ready, waits for TWS18 in `main`.** Branch `claude/final-build-tws9-e`; the code is that of 20f6e7670, which holds `main` f4948a84c. All 22 steps are done, the run is in `autobuild/archive/TWS9/`, no stronger-model review is owed, no pull request is open. The chain session opens it with `PR_BODY.md` of this folder when TWS18 is in the lane (not before the account's reset on 31 December 2026, 21:00 UTC).

Until then: no merge of `main`, no push. The hourly check-in `trig_0111kNixByECZZXbMopdWXBG` stays on.

## Why it waits
The branch holds TWS18's history up to 6c3259f7, not only `countDoor`. TWS18 has rebuilt the door since (`counters.ts`, `index.ts`, `table.ts`, `ticket.ts` changed, `browser/ticket.ts` removed, migration 4579 added; 4578 is unchanged). Landing first would bring the old door into `main`.

## At the head (CHAIN.md step 6 f)
1. `git fetch origin main && git merge --no-edit origin/main`. Dry run of 25 December against 8a8fd3a7b: 14 files in conflict (eight documents or reading files, `pnpm-lock.yaml`, `tools/contract-frozen.json`, and the tests api-contract `contract`, db `tenant-tables`, billing-stage `matrix`, isolation `world`); more after chain E's bundle.
2. Take `main`'s `packages/server/src/sites/door`, the pictures code and their tests whole. This branch changed two door files in its own merge (`request.ts`: `new URL` in a try; `browser/ticket.ts`: an unawaited call): drop both changes for `main`'s version. Then check what this track calls of the door: `countStranger` in `packages/server/src/tenant-payments/seams.ts` and its tests.
3. `TWS18S09.review.md` in `autobuild/archive/TWS9/reports/` is there because the contract record of `countDoor` names it; `main` brings it in TWS18's archive then, so remove the copy here.
4. `tools/accept/suites.json` stays `main`'s (order 764). New tables of `main` and ours in `whole.ts`; the restore's `versions.ts` (order 810): no table of this track has a column `version`.
5. An independent Fable review of the merge if it touches isolation, permissions or money code by hand; then the checks of step 6 f, K1, K2 and `node tools/kpi/payments.mjs --only KWS20 --gate`.
6. Remove this folder in the last commit.

## Follow-ups of others
TWS9-F1 (refunds and payment events of a closed workspace): chain E, spec in `TWS9-F1.md` of this folder. Before this folder is removed the spec moves to where the new track keeps it (`autobuild/specs/`). `isActiveSiteAddress`: TWS1.
