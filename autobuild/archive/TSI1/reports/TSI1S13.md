STATUS: DONE

# TSI1S13 · Licences and acceptance

Every KPI of the track was measured on the finished code and met its target. No product code changed; all stamps in `TSI1S13.runs.json` carry one tree (`7bb57f58...`).

Not met: none

Verify: exit 0 in 7347 s

## The full verify

The first run (`tsi1-checks.mjs full TSI1S13`, started by this step) was **stopped from outside** when the builder's turn ended, after 5,338 s, with no failed test. The session ran it again, detached: exit 0 in 7347 s, 3,225 test files passed and 39 skipped, 144,132 tests passed, 86 skipped, 0 failed. The stamp and the line above are of that second run. Both runs were far longer than the 20 to 30 minutes the brief expects.

## Not run through `pnpm accept:run`

- K1 took 348 s; the suite `kpi:k1` allows 240 s and would be stopped on time. Its entry in `docs/acceptance/suites.json` stays `fail` (240 s, timed out).
- `verify` took 7347 s; the suite `verify` allows 1,000 s and would be stopped on time. Its entry stays `fail` (1001.1 s, timed out).

Neither is written there as passed. K3, K5, K6 and K7 were not run: the track changes neither the record store, nor sign-up, nor the client app; main's readings stand.

## Done when

1. `node autobuild/steps/tsi1-checks.mjs readings` -> exit 0 (output at the end).
2. `Not met: none` (above).
3. `Verify: exit 0 in 7347 s` (above).
4. `node tools/checks/frozen.mjs --reviewed` -> exit 0, `frozen ok: 54 frozen files match the manifest and are reviewed`. `node tools/checks/e2e-gate.mjs --reviewed` -> exit 0, `0 recorded exceptions are reviewed`. Changed frozen files (`git diff --name-only $(git merge-base HEAD origin/main) -- 'packages/*/test/contract' docs/contracts`): none.
5. Tables below.

## Runs

| Command | Result |
| --- | --- |
| `pnpm install --frozen-lockfile`, `db:setup`, `db:migrate`, `check:licences` | exit 0; `licences ok: 922 packages`; 0 migrations left to apply |
| `record K1 -- pnpm kpi:k1 --gate` | exit 0, 348 s |
| `record K2 -- pnpm kpi:k2 --gate` | exit 0, 116 s |
| `pnpm accept:run --only check:selftest,kpi:k4,test:e2e --strict` | exit 0: e2e 236 passed, 0 failed or skipped (2242.6 s); selftest pass (24.3 s); K4 pass (277.3 s) |
| `node tools/accept/run.mjs --floor --raise` | exit 0: `test:e2e` 217 -> 236; `test:a11y` 34 -> 37 (from the recorded a11y run of 25 December, not rerun here) |
| `record KSI -- automations-server.mjs --gate --record` | exit 0, 78 s |
| `record KSI9` / `unreadable` / `builds` | exit 0: 6 / 33 / 47 tests passed |
| `browser TSI1S13` | exit 0, 23.3 of 60 s |
| `log TSI1S13` | exit 0 |

## Requirements

| Requirement | Proof |
| --- | --- |
| Q44.201 Tables | `packages/db/test/automation-tables.test.ts`, `automation-units-table.test.ts`; `packages/server/test/isolation/automations.test.ts` |
| Q44.202 Registering | `packages/server-admin/test/automations/register.test.ts`, `part.test.ts` |
| Q44.203 Picking | `packages/server/test/automations/with-version.test.ts`, `unreadable.test.ts` |
| Q44.204 The record | `.../automations/note.test.ts`; `with-version.test.ts` ("a kill, by an error at each point") |
| Q44.205 Totals | `.../automations/totals.test.ts`, `results-job.test.ts`; `packages/server-admin/test/automations/queue-results.test.ts` |
| Q44.206 Limits of the code | `with-version.test.ts` ("the check before an act") |
| Q44.207 Staff | `packages/server-admin/test/automations/procedures.test.ts` |
| Q44.208 First automation | `.../automations/knowledge-extract-requests.test.ts`, `knowledge-extract.test.ts`, `results-job.test.ts` ("the figure of knowledge.extract") |
| Q44.209 The recipe | **No proof yet.** `docs/HOWTO.md` has no section "Make an automation improvable"; TSI1S14 writes it and `tsi1-checks.mjs docs` proves it |
| Q44.210 Deletion, retention | `packages/server/test/background/lifecycle-sweep.test.ts` (180 days); `packages/server-admin/test/export-delete/export-delete.test.ts` (deleted tenant) |
| Q44.211 Every automation accounted for | `tools/checks/test/automations-registered.test.ts`; `pnpm check` |
| Q44.212 Screens | `e2e/admin/automations.spec.ts`, `e2e/a11y/automations.spec.ts` |

## KPIs

| KPI | Target | Reading | Verdict |
| --- | --- | --- | --- |
| K1 | 0 leaks | 0 of 4,600 cases | met |
| K2 | 100 % | 24,545 of 24,545 | met |
| K4 | 0 failed of >= 5,000; 0 jobs lost or twice | 0 of 5,471; 0 lost, 0 twice | met |
| KSI9 | 200 of 200 recorded inputs | the recorded requests equal | met |
| KSI5-pick | p95 <= 10 ms | p95 6.76 ms | met |
| KSI11 | 0 of 1,000 | 0 of 1,007 | met |
| KSI3-units | 500 of 500 | 500 of 500 | met |
| TSI1-unreadable | 100 of 100 finish; none runs the returned base | every case of unreadable.test.ts passed | met |
| TSI1-builds | last build in use after 5 minutes; no swinging | every case of register.test.ts passed | met |
| TSI1-browser | <= 60 s | 23.3 s | met |

Deviations: the full verify was run twice (see above), the second time by the session. `pg_ctlcluster` answers 2 when the cluster already runs; the step's commands were run one by one.

Skipped: none of this step's; no live check belongs to it.

For the documents (S14): the two suite limits that K1 (348 s of 240) and `verify` (7347 s of 1,000) exceed on this machine; K4's latency under the rehearsal was p50 8410 ms, p95 10761 ms (no target).

Frozen files changed: none. Searched: nothing (no code written).

## Output of `node autobuild/steps/tsi1-checks.mjs readings`

Exit 0: `tsi1 readings ok`
