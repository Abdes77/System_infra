# TAS5S16r · Acceptance

## Outcome

The readings of this track are taken on the finished code and written down. No code changes here: a fault is reported, not
repaired.

## Read

- `autobuild/SPEC.md`: "KPIs of this track"
- the checks of TAS5S16r in `autobuild/plan.json`: `node -e 'for(const c of JSON.parse(require("fs").readFileSync("autobuild/plan.json")).steps.find((s)=>s.id==="TAS5S16r").checks)console.log(c.cmd??c)'`
- `docs/KPI_LOG.md` lines 1 to 8 (the form of a row)
- `autobuild/reports/TAS5S01.md` to `TAS5S14r.md` (with `TAS5S06a.md` and `TAS5S11m.md`) and `TAS5S18.md` to `TAS5S28.md`: only the lines `STATUS`, `Deviations:`, `Rows for TAS8:`, `For TAS7:`, `For TUI01:`, `Suites:`, `For the chain session:`; `TAS5S14r.review.md`: the line `Verdict:`

## Owns

- `docs/KPI_LOG.md`: three new rows; `docs/DECISIONS.md`: one line; your report

## Do not change

- Everything else. `docs/acceptance/suites.json` and `autobuild/kpi.json` are written by the commands themselves. No code changes at all.

## Interfaces

1. Run `SHARE_KPI=1 pnpm test packages/server/test/share/generated.test.ts packages/server/test/share/time.test.ts` and `ERP_SLOW_TESTS=1 pnpm test packages/server/test/share/kill.slow.test.ts` (about 90 s). Copy the three lines `TAS5 KPI viewers:`, `TAS5 KPI time:`, `TAS5 KAS15:` into the report and, if `docs/KPI_LOG.md` has no row of this step yet, into rows with the ids `KTAS5A` (viewers), `KTAS5B` (the two times) and `KAS15`, step `TAS5S16r`, "target met" or "target missed; why". They are not written to `autobuild/kpi.json`.
2. Do **not** run `pnpm accept:run`, `pnpm verify`, `pnpm kpi:k1`, `pnpm kpi:k2`, `pnpm kpi:k4` or `pnpm test:e2e`: the gate runs each as a check of its own after you, on this code, cheap ones first (up to two and a half hours).
3. Write in `docs/DECISIONS.md` under `## Final build, track TAS5`: `- TAS5S16r: the full `pnpm verify` is a check of its own that must exit 0, and K1, K2 and K4 run as `pnpm kpi:<k> --gate`, in place of the suites `verify` and `kpi:*` of `pnpm accept:run` the spec names: those stop at 1,000 s and 100 to 340 s while verify takes longer on this machine; no suite limit is raised, no test left out and no new suite added (the limits add up to 12,594 of 12,600 s, and to 15,849 of 16,200 s with the extras; KAS15 and the viewers run as checks of this track).`
4. The report also has:
   - `Deploy:` with the migration `tenant/4640_shared_screens.sql` and the check behind it: `git diff --name-only origin/main...HEAD` shows no other migration of this track, no variable in `.env.example` that the app reads (`SHARE_KPI` is for tests only), no start-up check. (TAS10 came with main d156b873f, so nothing of it is in this list once `origin/main` holds that commit.)
   - `Deleted files:` with the output of `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild'`, which must be empty.
   - `Not verified:` the hosted renderer, a real mail, a link opened on a real telephone; each will be an item of `docs/HUMAN_TODO.md` (TAS5S17r writes them).
   - `For the closing merge:` the review's verdict and the model it ran on (with `opus`, its row in `autobuild/FABLE_OWED.md`); the four rows for `packages/server/src/assistant/rules/screens.ts` when TAS8 is in `main` (`share` and `sharedRevoke` `always`, `sharedList` and `sharedGet` `read`) and whether they are there; the number of TAS8's clause in `docs/contracts/permissions.md`: the design calls it 5.6, but 5.6 is the device copy without a connection (main) and 5.7 is ours, so TAS8's takes the next free number after 5.7, then `pnpm contract:record`; for T12I, the tables its erasure of a person must cover: `shared_screens` (owner, addresses, note) and `shared_screen_opens` (`user_id`); for TAS7, the one line that puts the share form beside a screen (`For TAS7:` of TAS5S19), and that a first share can only be made through the API until then, so `assistant.share` stays off; for TUI01, the menu entry of `/settings/shared` and the search member `shared` of `/login`, and whether TUI01 is in `main` and holds both; and the files in which a conflict is expected, "keep both sides, keys in the order of `features.ts`": `packages/config/src/features.ts`, both contract and procedure index files, `packages/api-contract/test/contract.test.ts`, `packages/server/src/testing.ts`, `packages/server/src/jobs/index.ts`, `packages/server/src/print/load.ts` and `build.ts` with `print/locales/en.json`, `packages/print/src/report/chart.ts`, `screen.ts` and `index.ts`, `packages/records/test/owner/callers.test.ts` (the register of `owner_id`: both sides' entries), `packages/server/src/notifications/kinds.ts` with its test and `notifications/locales/en.json`, `packages/db/src/schema/tenant.ts`, `packages/db/test/client-role.extras.json`, `packages/server/test/billing/support.ts`, `packages/server/test/billing-stage/matrix.test.ts`, `packages/server/test/isolation/world.ts`, `packages/db/src/tenant-tables.ts` and its test (counted again from the merged code), `apps/client/src/router.tsx`, `apps/client/src/views/login.tsx` and `views/root.tsx` (TUI01), `packages/runtime/src/index.ts`, `packages/runtime/src/data/RuntimeDataProvider.tsx`, `packages/i18n/src/init.ts` and both language files, `tools/accept/suites.json` (the larger `minPassed`, then the suite and `--floor --raise`), `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/DECISIONS.md`, `docs/KPI_LOG.md`, `docs/OPEN_QUESTIONS.md` (the count of open questions at its top is counted again), `tools/contract-frozen.json` (`pnpm contract:record`), `packages/i18n/test/i18n.test.ts`, `autobuild/FINDINGS.md`, `autobuild/kpi.json`.

**A reading that misses its target or a command that fails means `STATUS: BLOCKED`** at once, with the command and its last 30 lines: you may repair nothing here (what the session then does stands in `autobuild/SPEC.md`, "When the acceptance is red"). The same when a second attempt of this step finds that the gate failed on a suite.

## Done when

- The readings, the three rows (`node tools/checks/kpi-log.mjs` with `KTAS5A`, `KTAS5B` and `KAS15` passes) and the lines above are there; every server and background process you started is stopped.

## Out of scope

- Repairs, documents (S17).

## Rules for this step

- Rules 1, 7, 9 to 13 of `autobuild/RULES.md`. PostgreSQL: `pg_ctlcluster 16 main start`; stop everything you started.
