STATUS: DONE

- `pnpm verify`: exit 0 (verify=0, includes tools/accept/test/accept.test.ts against the new entry; sum of limits 16,180 + 20 = 16,200).
- `pnpm accept:run --only regions-messages --strict`: `pass 1.6 s regions-messages`; recorded in docs/acceptance/suites.json.
- `node --import tsx autobuild/steps/ts7d-checks.mjs krg1 --seen`: `KRG1: 60 of 60 tampering, replay and key cases refused with their code`.
- `node tools/checks/kpi-log.mjs KRG1`: `kpi-log ok: row for KRG1`, exit 0.
- `git diff --stat`: tools/accept/suites.json, docs/acceptance/suites.json, docs/KPI_LOG.md, docs/DECISIONS.md (plus autobuild/state.json, written by the orchestrator).

Deviations: none.
Skipped: the long suites (test:e2e, kpi:k1, kpi:k2, frozen:reviewed, e2e-gate:reviewed) are run by the step's gate, as the brief says. The `accept` probe was not run by me. TS7DS01.review.md and TS7DS02.review.md exist in autobuild/reports.
