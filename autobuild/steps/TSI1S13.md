# TSI1S13 · Licences and acceptance

## Outcome

Every number the track is judged by is measured on the finished code and written down, met or not. This step changes no product code: what fails goes into the report as it is, and a number below its target makes the track "not finished", never a pass.

## Read

- autobuild/steps/TSI1-common.md; autobuild/SPEC.md, "KPIs"
- the head of autobuild/steps/tsi1-checks.mjs (`record`, `full`, `browser`, `log`, `readings`); tools/accept/run.mjs lines 1 to 25; the head of tools/kpi/automations-server.mjs

## Owns

- docs/acceptance/suites.json, autobuild/kpi.json, docs/KPI_LOG.md, all three only as the commands write them; `minPassed` in tools/accept/suites.json (only by `--floor --raise`); autobuild/reports/TSI1S13.runs.json (written by the commands)

## Do not change

- packages/**, apps/**, e2e/**, tools/** (but `minPassed`), any migration. A changed file of code makes every stamp worthless.

## The runs

One after another, each in the background with its own log, nothing beside them. `C` is `node autobuild/steps/tsi1-checks.mjs`.

1. `pg_ctlcluster 16 main start`, `pnpm install --frozen-lockfile`, `pnpm db:setup`, `pnpm db:migrate`, `pnpm check:licences`.
2. `C record TSI1S13 K1 -- pnpm kpi:k1 --gate`, `C record TSI1S13 K2 -- pnpm kpi:k2 --gate`.
3. `pnpm accept:run --only check:selftest,kpi:k4,test:e2e --strict` (about 45 minutes). K4 is `pnpm rehearse:upgrade`: this track adds migrations 4400 to 4402. `test:e2e` holds the accessibility files too. Then `node tools/accept/run.mjs --floor --raise`.
4. `C record TSI1S13 KSI -- node tools/kpi/automations-server.mjs --gate --record --step TSI1S13` (KSI 5 part 1, KSI 11, KSI 3 part `units`).
5. `C record TSI1S13 KSI9 -- C tests packages/server/test/automations/knowledge-extract-requests.test.ts` (write `C` out in both places), the same with `unreadable` and `packages/server/test/automations/unreadable.test.ts`, and with `builds` and `packages/server-admin/test/automations/register.test.ts`. `C browser TSI1S13`.
6. `C log TSI1S13`: writes the readings of K1, K2, KSI9, `TSI1-unreadable`, `TSI1-builds` and `TSI1-browser` from the stamps. Nothing is typed by hand.
7. `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed`, `git diff --name-only $(git merge-base HEAD origin/main) -- 'packages/*/test/contract' docs/contracts`.
8. `C full TSI1S13`: the one full `pnpm verify` of the acceptance, directly and timed.

**K1 and `verify` are not run through `pnpm accept:run`**: its limits (240 s and 1,000 s) are shorter than these commands take on this machine today (K1 224 to 275 s, verify 20 to 30 minutes), no limit may be raised and no suite left out of the list. Their entries in docs/acceptance/suites.json stay what they are; the report says so with the two times, and says that the suites would be stopped on time. They are never written there as passed.
A run that is red: once more, then it stands. K1, K2, K4, `check:selftest`, `test:e2e` or `verify` red: `STATUS: BLOCKED` with the logs. K3, K5, K6 and K7 are not run: the track changes neither the record store, nor sign-up, nor the client app; main's readings stand. Say so.

## Done when

- `node autobuild/steps/tsi1-checks.mjs readings` exits 0: every stamp is of this code; K1, K2, K4, KSI9, KSI5-pick, KSI11, KSI3-units, TSI1-unreadable, TSI1-builds and TSI1-browser have a reading and a row with their verdict; the three suites passed in this step; nothing outside "Owns" changed
- the report has the line `Not met: none`, or `Not met: <ids>` with every KPI below its target, and then says in its first paragraph that the track is not finished
- the report has the line `Verify: exit 0 in <seconds> s`
- `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/e2e-gate.mjs --reviewed` exit 0; the list of changed frozen files is in the report (expected: none)
- the report has a table: each requirement Q44.201 to Q44.212 with the test that proves it, and each KPI with target, reading and verdict

## Out of scope

- Repairs (the orchestrator plans one), documents other than the log (S14).
