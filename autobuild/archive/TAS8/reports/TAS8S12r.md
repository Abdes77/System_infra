STATUS: DONE

# TAS8S12r: Acceptance and documents

`main` at 6dac108cf is merged in (`git rev-parse --is-shallow-repository`: `false`; `git rev-parse origin/main`: 6dac108cf2a0, also the merge base). No code, test, check, migration or limit was changed.

## Readings of this step (25 December 2026)

Verify: exit 0 in 4229 s

(`pnpm verify`, once, `.tmp/verify-TAS8S12r.log`: 2657 test files passed, 34 skipped; 115396 tests passed, 63 skipped. Longer than the 17 to 45 minutes of the brief.)

`K4_STEP=TAS8S12r pnpm accept:run --only test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k1:selftest,kpi:k4 --strict`: exit 1 after 3356 s, as the brief expects for the three suites over their limits.

| Suite | Result | Seconds |
| --- | --- | --- |
| test:e2e | pass (212 passed, 0 failed, 0 flaky) | 2354.4 of 2400 |
| check:selftest | pass | 24.6 |
| frozen:reviewed | pass | 2.9 |
| e2e-gate:reviewed | pass | 0 |
| kpi:k1 | fail, `timedOut` | 240.1 |
| kpi:k2 | fail, `timedOut` | 100.1 |
| kpi:k1:selftest | fail, `timedOut` | 300.1 |
| kpi:k4 | pass | 332.5 |
| kpi:k6 (`K6_STEP=TAS8S12r`, run by itself) | pass | 177.3 |

Direct runs (`pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k1:selftest --whole`):

K1 direct: exit 0 in 287 s (limit 240 s, stopped at 240.1 s): missed on time, complete run passed
K1: 0 leaks (4000 cases, 0 failed; tenant tables covered 134 of 134; tenant procedures covered 318 of 318; tenant jobs covered 69 of 69)
K2 direct: exit 0 in 108 s (limit 100 s, stopped at 100.1 s): missed on time, complete run passed
K2: 100% (23864 of 23864 matrix cases pass, 0 fail (frozen matrix 737, preview matrix 5890, workflow principal matrix 988, key matrix 371, views resolve 165, webhook payloads 150, matrix folder 15563))
K1 selftest direct: exit 0 in 1304 s (limit 300 s, stopped at 300.1 s): missed on time, complete run passed
k1-selftest ok: green without a fault, red for each of the four, and for a job without a case

The three stopped suites stay recorded as fail in `docs/acceptance/suites.json`; nobody edited it by hand.

`KAS_STEP=TAS8S12r pnpm kpi:assistant --gate`: exit 0 in 81 s. KAS1 8752 of 8752 answers the same (305 procedures, 16 cells); KAS2 0 of 12000 differ; KTAS8F p95 1.321 ms (target 5 ms). K4: 0 of 6489 requests failed, 1948 job events, 0 lost, 0 twice, `4600` and `4601` applied under load.

K6 compared: navigation p95 89.3 ms is within the noise of the start (80.3 ms, bound 98.9 ms) and the shell of 323.47 kB is above the start (319.71 kB, bound 320.2 kB) but 0.09 kB above `main` itself (323.38 kB, built from `git archive` of the merge base with `pnpm bundle:report`, folder deleted), so it is not worse than `main`.

## Done when

- History: `false`, and `origin/main` resolves (above).
- `docs/acceptance/suites.json`: `pass` for test:e2e, check:selftest, frozen:reviewed, e2e-gate:reviewed, kpi:k4; kpi:k1, kpi:k2, kpi:k1:selftest fail with `timedOut` and their direct runs pass; kpi:k6 has a reading. All from this step, after the last commit that changed code (10:26 UTC).
- `K1 selftest direct` line: above.
- `autobuild/kpi.json`: KAS1, KAS2, KTAS8F, K1, K2, K4 pass; K1 and K2 are this step's direct runs (4000 and 23864 cases). `docs/KPI_LOG.md` has TAS8S12r rows for K4, K6, KAS1, KAS2, KTAS8F.
- Documents: new sections at the end of `docs/ARCHITECTURE.md`, `docs/THREAT_MODEL.md`, `docs/RUNBOOK.md` (headings as given) and `docs/BUILD_REPORT.md`; the three edits in `docs/plan/decisions/023-ai-layer.md`; `docs/DECISIONS.md` under `## Final build, track TAS8: acceptance`. `docs/HOWTO.md`: both sections exist once, the closed list equals `WRITE_ROWS`, nothing needed correcting. `autobuild/UI_DEFERRED.md` still has the TAS8S09r line (line 449), unchanged.
- After the documents: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node tools/checks/findings.mjs --schema` all exit 0.
- `git diff --stat $(git merge-base origin/main HEAD) -- e2e tools/accept/suites.json`: empty.

## Requirements and their proof

| Requirement | Proof |
| --- | --- |
| Q46.1 one gate | `packages/server/src/middleware/gate.ts`; `packages/server/test/assistant/gate.test.ts` and the unchanged request-path, billing-stage, limits and permissions suites in the full run |
| Q46.2 rules | `packages/server/test/assistant/rules.test.ts` |
| Q46.3 check | `tools/checks/assistant-actions.mjs` with `tools/checks/fixtures/assistant-actions/` (`check`, `check:selftest`) |
| Q46.4 finding | `packages/server/test/assistant/find.test.ts` |
| Q46.5 running | `packages/server/test/assistant/run.test.ts`, `for-model.test.ts` |
| Q46.6 grounds | `packages/server/test/assistant/grounds.test.ts` |
| Q46.7 card | `packages/server/test/assistant/card.test.ts` |
| Q46.8 deciding | `decide.test.ts`, `decide-table.test.ts`, `permit.test.ts`, `resolve.test.ts` in `packages/server/test/assistant/` |
| Q46.9 the switch | `packages/server/test/procedures/assistant.test.ts`, `packages/db/test/assistant-tables.test.ts` |
| Q46.10 stop for all | `packages/server/test/assistant/mode.test.ts`, `packages/server-admin/test/assistant-switch.test.ts` |
| Q46.11 features | `packages/config/src/features.ts`; `packages/server/test/procedures/assistant.test.ts` |
| Q46.12 isolation | `packages/server/test/isolation/assistant.test.ts`, `packages/server/test/assistant/parity.test.ts` |
| Q46.13 documents | the sections listed above |
| Q46.14 reactions | `packages/server/test/assistant/reactions.test.ts` |

Deploy: a merge runs tenant migration 4600 and platform migration 4601 on the hosted app; no new variable (`KAS_FULL` is for tests only), nothing is checked at start, and both new keys (`assistant.core`, `assistant.autosave`) are off and in no plan.

Reused (rule 15): the existing acceptance, KPI, prune and check commands; no code written and no outside code searched or copied.

Findings: none opened; no suite failed for anything but its time limit.

Deviations:
- The brief gives `main`'s newer K6 reading as 139.4 ms and 319.4 kB; `autobuild/kpi.json` as committed after the latest merge held 65.5 ms and 323.35 kB. Neither was used as the bound.
- The runbook also says what the switch does not stop for `ai.converse` (key `ai.history`), and the threat model marks the audit wording "by this user, assistant, without asking", the "yes" wall and the file wall as not built, because they are not.
- While `pnpm verify` ran I only read files and wrote drafts into the scratch folder; the repository documents were edited after the last measurement.
- `autobuild/state.json` was already modified when the step started; not touched.

Skipped: none.

For the chain session: `kpi:k1` (direct 287 s, limit 240 s), `kpi:k2` (108 s, limit 100 s) and `kpi:k1:selftest` (1304 s, limit 300 s) are recorded as failed on time; each complete run passed.
For the chain session: `test:e2e` passed in 2354 s of its 2400 s limit; the next tests added to it are likely to stop it.
For the chain session: the staff page for assistantSwitch.get and .set (see and change the mode, with a reason) has no track; proposed for part 59.
