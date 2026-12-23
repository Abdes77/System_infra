# TSI1S13 · Licences and acceptance

## Outcome

Every number the track is judged by is measured on the finished code and written down, met or not. This step changes no product code: what fails goes into the report as it is.

## Read

- autobuild/steps/TSI1-common.md; autobuild/SPEC.md, "KPIs"; autobuild/CHAIN.md, "A track is finished when"
- tools/accept/run.mjs lines 1 to 25 (its options); tools/accept/suites.json (the ids below)
- docs/KPI_LOG.md, the last ten lines; tools/kpi/automations-server.mjs, its head

## Owns

- docs/acceptance/suites.json, autobuild/kpi.json, docs/KPI_LOG.md (written by the commands), `minPassed` in tools/accept/suites.json (only by `--floor --raise`)

## Do not change

- packages/**, apps/**, e2e/**, tools/** (but `minPassed`), any migration

## The runs, one after another, each in the background, nothing beside them

1. `pg_ctlcluster 16 main start`, `pnpm install --frozen-lockfile`, `pnpm db:setup`, `pnpm db:migrate`, `pnpm check:licences`.
2. `pnpm accept:run --only verify,check:selftest --strict`. `verify` has a limit of 1,000 s there. If it runs out of time with every test passing, run `pnpm verify` on its own (common rules, "Machine and commands") and say so; the limit is never raised. A red test is run alone once; if it is of this track, the report says `STATUS: BLOCKED` and names it; if not, it is named with its log.
3. `pnpm accept:run --only kpi:k1,kpi:k2,kpi:k4 --strict`. K4 is `pnpm rehearse:upgrade`: this track adds migrations 4400 to 4402. Then `node tools/kpi/validate.mjs --pass K1`, the same for K2 and for K4.
4. `node tools/kpi/automations-server.mjs --gate --record --step TSI1S13` (KSI 5 part 1, KSI 11, KSI 3 part `units`).
5. KSI 9: `pnpm exec vitest run packages/server/test/automations/knowledge-extract-requests.test.ts`; its row in docs/KPI_LOG.md and `autobuild/kpi.json` (`KSI9`, "200 of 200") is written with `writeReading` of tools/kpi/lib.mjs from the test's own count.
6. `pnpm accept:run --only test:e2e,test:a11y --strict` (45 minutes), then `node tools/accept/run.mjs --floor --raise`.
7. `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed`, `git diff --name-only $(git merge-base HEAD origin/main) -- 'packages/*/test/contract' docs/contracts`.

K3, K5, K6 and K7 are not run: the track changes neither the record store, nor sign-up, nor the client app; main's readings stand. Say so in the report.

## Done when

- `node autobuild/steps/tsi1-checks.mjs readings` exits 0: `K1`, `K2`, `K4`, `KSI9`, `KSI5-pick`, `KSI11`, `KSI3-units` have a reading of this step in `autobuild/kpi.json` and a row in docs/KPI_LOG.md whose note begins with the verdict, `check:selftest`, `kpi:k1`, `kpi:k2`, `kpi:k4`, `test:e2e` and `test:a11y` are `pass` in docs/acceptance/suites.json, and nothing outside "Owns" changed
- the report has the line `Verify: exit 0 in <seconds> s`, from the run in 2, and the line `Browser seconds: ` of the two files of S10c as this run measured them
- `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/e2e-gate.mjs --reviewed` exit 0; the list of changed frozen files is in the report (expected: none)
- the report has a table: each requirement Q44.201 to Q44.212 with the test that proves it, and each KPI with target, reading and verdict; a missed target is written as missed
- `node tools/verify.mjs --only check` exits 0 after the files were written

## Out of scope

- Repairs (the orchestrator plans one), documents other than the log (S14), the closing merge.
