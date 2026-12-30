# TAS5S16r · Acceptance

## Outcome

The readings of this track are taken on the finished code and written down. No code changes here: a fault is reported, not
repaired.

## Read

- `autobuild/SPEC.md`: "KPIs of this track"
- the checks of TAS5S16r in `autobuild/plan.json`: `node -e 'for(const c of JSON.parse(require("fs").readFileSync("autobuild/plan.json")).steps.find((s)=>s.id==="TAS5S16r").checks)console.log(c.cmd??c)'`
- `docs/KPI_LOG.md` lines 1 to 8 (the form of a row)
- `autobuild/reports/TAS5S01.md` to `TAS5S14r.md` (with `TAS5S06a.md` and `TAS5S11m.md`) and `TAS5S18.md` to `TAS5S28.md`: only the lines `STATUS`, `Deviations:`, `For TAS7:`, `Suites:`, `NOT FROM BLOCKS:`, `For the chain session:`; `TAS5S14r.review.md`: the line `Verdict:`

## Owns

- `docs/KPI_LOG.md`: three new rows; `docs/DECISIONS.md`: one line; your report

## Do not change

- Everything else. `docs/acceptance/suites.json` and `autobuild/kpi.json` are written by the commands themselves. No code changes at all.

## Interfaces

1. Run `SHARE_KPI=1 pnpm test packages/server/test/share/generated.test.ts packages/server/test/share/time.test.ts` and `ERP_SLOW_TESTS=1 pnpm test packages/server/test/share/kill.slow.test.ts` (about 90 s). Copy the three lines `TAS5 KPI viewers:`, `TAS5 KPI time:`, `TAS5 KAS15:` into the report and, if `docs/KPI_LOG.md` has no row of this step yet, into rows with the ids `KTAS5A` (viewers), `KTAS5B` (the two times) and `KAS15`, step `TAS5S16r`, "target met" or "target missed; why". They are not written to `autobuild/kpi.json`.
2. Do **not** run `pnpm accept:run`, `pnpm verify`, `pnpm kpi:k1`, `pnpm kpi:k2`, `pnpm kpi:k4` or `pnpm test:e2e`: the gate runs each as a check of its own after you, on this code, cheap ones first (up to three hours). The browser suite runs there whole, in the three parts GitHub runs (`node tools/e2e/shard.mjs 1/3`, `2/3`, `3/3`): every test, no limit raised. A last check adds up what the parts wrote to `.tmp/tas5-e2e-<n>.txt`: more passed than `minPassed` of `test:e2e`, and none failed, skipped, flaky or not run. Its entry in `docs/acceptance/suites.json` stays as main left it.
3. Write in `docs/DECISIONS.md` under `## Final build, track TAS5`: `- TAS5S16r: the full `pnpm verify` runs as its phases (`node tools/verify.mjs --only typecheck`, `lint`, `check` and `--only test --shard 1/4` to `4/4`, as GitHub does in eight parts), each a check of its own that must exit 0, because the whole ran into 3,600 s on this machine on 29 December 2026 with no test failed; every test runs, no limit is raised; and K1, K2 and K4 run as `pnpm kpi:<k> --gate`, in place of the suites `verify` and `kpi:*` of `pnpm accept:run` the spec names: those stop at 1,000 s and 100 to 340 s while verify takes longer on this machine; no suite limit is raised, no test left out and no new suite added (the limits add up to 12,594 of 12,600 s, and to 15,849 of 16,200 s with the extras; KAS15 and the viewers run as checks of this track); `test:e2e` runs as its three parts of GitHub, because the whole ran into its 2,400 s on this machine before this track had a browser test (docs/acceptance/suites.json, 25 December 2026); the board, order 132, allows it in place of the line of autobuild/CHAIN.md that `pnpm test:e2e` exits 0.`
4. The report also has:
   - `Deploy:` with the migration `tenant/4640_shared_screens.sql` and the check behind it: `git diff --name-only origin/main...HEAD` shows no other migration of this track, no variable in `.env.example` that the app reads (`SHARE_KPI` is for tests only), no start-up check. (TAS10 came with main d156b873f, so nothing of it is in this list once `origin/main` holds that commit.)
   - `Deleted files:` with the output of `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild'`, which must be empty.
   - `test:e2e: not run whole locally`, in these words, with the reason and the rule that allows it (board, order 132), that its three parts and their sum are checks of this gate, and that GitHub's own `e2e` is asked for by the closing merge.
   - `Not verified:` the hosted renderer, a real mail, a link opened on a real telephone; each will be an item of `docs/HUMAN_TODO.md` (TAS5S17r writes them).
   - `For the closing merge:` the review's verdict and the model it ran on (with `opus`, its row in `autobuild/FABLE_OWED.md`); that the four rows in `packages/server/src/assistant/rules/screens.ts` are there (`share` and `sharedRevoke` `always`, `sharedList` `read`, `sharedGet` `never`); the number of our clause in `docs/contracts/permissions.md`: 5.8 today, and when main took 5.8 meanwhile ours moves to the next free number, as it moved from 5.7 in the merge of c235e15c7, then `pnpm contract:record`; GitHub's `e2e` green on the pull request, and beside it the line `three parts: <n> passed` with the seconds of each part, which the chain session copies from the gate of this step (it runs after you); for T12I, the tables its erasure of a person must cover: `shared_screens` (owner, addresses, note) and `shared_screen_opens` (`user_id`); for TAS7, the one line that puts the share form beside a screen (`For TAS7:` of TAS5S19), and that a first share can only be made through the API until then, so `assistant.share` stays off; for part 60, the `NOT FROM BLOCKS` lines of TAS5S18, S19 and S28: when `tools/checks/blocks-first-allow.json` is in `main` (TBLK1), our addresses get their lines there (`/settings/shared` with the track `TBLK12` and `"added": "TAS5"`, without which the check is red; `/shared/<id>` with `stays` and its reason; `docs/design/part-60.md` 4.10); and the files in which a conflict is expected, "keep both sides, keys in the order of `features.ts`": `packages/config/src/features.ts`, both contract and procedure index files, `packages/api-contract/test/contract.test.ts`, `packages/server/src/testing.ts`, `packages/server/src/jobs/index.ts`, `packages/server/src/print/load.ts` and `build.ts` with `print/locales/en.json`, `packages/print/src/report/chart.ts`, `screen.ts` and `index.ts`, `packages/records/test/owner/callers.test.ts` (the register of `owner_id`: both sides' entries), `packages/server/src/notifications/kinds.ts` with its test and `notifications/locales/en.json`, `packages/db/src/schema/tenant.ts`, `packages/db/test/client-role.extras.json`, `packages/server/test/billing/support.ts`, `packages/server/test/billing-stage/matrix.test.ts`, `packages/server/test/isolation/world.ts`, `packages/db/src/tenant-tables.ts` and its test (counted again from the merged code), `apps/client/src/router.tsx`, `apps/client/src/next-path.ts` and `views/root.tsx`, `packages/server/src/assistant/rules/screens.ts`, `packages/server/test/shell/entries.test.ts`, `packages/server-admin/src/lifecycle/export-columns.ts`, `tools/e2e/reset.mjs`, `e2e/README.md`, `packages/runtime/src/index.ts`, `packages/runtime/src/data/RuntimeDataProvider.tsx`, `packages/i18n/src/init.ts` and both language files, `tools/accept/suites.json` (the larger `minPassed`, then the suite and `--floor --raise`), `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/DECISIONS.md`, `docs/KPI_LOG.md`, `docs/OPEN_QUESTIONS.md` (the count of open questions at its top is counted again), `tools/contract-frozen.json` (`pnpm contract:record`), `packages/i18n/test/i18n.test.ts`, `autobuild/FINDINGS.md`, `autobuild/kpi.json`.

**A reading that misses its target or a command that fails means `STATUS: BLOCKED`** at once, with the command and its last 30 lines: you may repair nothing here (what the session then does stands in `autobuild/SPEC.md`, "When the acceptance is red"). The same when a second attempt of this step finds that the gate failed on a suite. (The first attempt failed only because the whole `pnpm verify` timed out with no test failed; its check is now split into parts, so attempt 2 goes on: the rows of attempt 1 stay, its report is written anew, and the line of attempt 1 in `docs/DECISIONS.md` gets the words of point 3.)

## Done when

- The readings, the three rows (`node tools/checks/kpi-log.mjs` with `KTAS5A`, `KTAS5B` and `KAS15` passes) and the lines above are there; every server and background process you started is stopped.

## Out of scope

- Repairs, documents (S17).

## Rules for this step

- Rules 1, 7, 9 to 13 of `autobuild/RULES.md`. PostgreSQL: `pg_ctlcluster 16 main start`; stop everything you started.
