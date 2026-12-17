STATUS: DONE

# TS7DS04 · Documents of track TS7D

## Done when

- `pnpm verify` exits 0: `verify: ok in 652.0 s`, EXIT 0.
- `node autobuild/steps/ts7d-checks.mjs docs`: `docs: ok`.
- `node tools/checks/report.mjs` exit 0; `node tools/checks/kpi-log.mjs KRG1` exit 0 (`kpi-log ok: row for KRG1`).
- Names: every function, constant, code, command, variable and file used in the new lines was taken from packages/regions/src, scripts/keygen.ts, tests and design 2.21/2.29.

## What was added (added lines only; `git diff --numstat` shows 0 removed in every document)

- docs/ARCHITECTURE.md: section 1 row, section 2 table line, section 2 bullet.
- docs/HOWTO.md: `## Make and rotate the region signing keys` (keys, variables, four rotation lines).
- docs/THREAT_MODEL.md: new section before `## What is accepted`, 10 table rows, receiver duties, residual risks.
- docs/BUILD_REPORT.md: `## Final build, track TS7D` (requirements Q31.20 to Q31.25, readings from KPI_LOG, kpi.json and suites.json: KRG1 60 of 60, K1 0 leaks, K2 12134 of 12134, test:e2e 184 passed, regions-messages pass; Not verified line).
- docs/DECISIONS.md: line `- TS7DS04: …` at the end.

Deviations: none. In the bullet and a threat row I added wording the checker needs on the first line ("server-only", "replay").
Skipped: none.
