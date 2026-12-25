# TADRS19 · [after TADS, TADM] Licences and acceptance

Brief to be corrected from TADRS04.

## Outcome

Every number of the track was measured once more on the finished code, the whole repository passes, and the "ready" message can be written from the report.

## Read

- `autobuild/steps/TADR-common.md`; the tables of A3 and B4 and the last line ("Deploy") of `autobuild/SPEC.md`; `C req Q41.1513`
- of the reports only the labels `Deviations:`, `Not verified:`, `For other tracks:`, `For the chain session:`, `Shared types changed:`

## Owns

- `autobuild/kpi.json`, `docs/KPI_LOG.md`, `docs/BUILD_REPORT.md`, `docs/acceptance/suites.json`, `THIRD_PARTY.md`, `autobuild/FABLE_OWED.md`

## Settled

- **The builder runs each number once, alone**, one after another, before the full verify, and records it with this step's id: `node tools/kpi/ads-bindings.mjs --only KAD48 --gate`; `node tools/kpi/ads-server.mjs --only KAD2 --gate`, `--only KAD3 --gate`; `node tools/kpi/ads-managed.mjs --only KAD17 --gate`; `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate`, `pnpm kpi:k6 --gate`. The gate compares the records (`kpis`) and runs none again.
- With the sample, not recorded: `--platform sample` for KAD26 to KAD31 and KAD43 with `--gate`, and `--plant all --gate` for KAD26, KAD27, KAD28, KAD48. Their lines stand in the report. `--platform all --only KAD26 --gate` must fail with "no binding".
- K6 and K4 are not worse than on `origin/main` (`git show origin/main:autobuild/kpi.json`); both readings stand in the report.
- `pnpm check:licences`; every copied file has its row in `THIRD_PARTY.md` (none is expected).
- The full verify comes last.

## Done when

- `C kpis TADRS19 KAD48 KAD2 KAD3 KAD17 K1 K2 K4 K6` passes; all lines of the sample stand in the report (`KPIs:`)
- `pnpm check:licences` passes; `C deleted` passes
- the list `BINDINGS` is empty, no feature key was switched on, no variable was added (`git diff origin/main -- .env.example` is empty)
- `C types`, `C needs`, `C scope TADRS19` pass; the full verify ended with exit 0 (`C verified TADRS19`)
- the report has `Verify: exit 0`, `KPIs:`, `Not verified:`, `Leads and results:` (the line of Q41.1513), `Shared types changed:` (for the five bindings, or "none"), `Deploy:` (the spec's line), `Deleted files:`, `For the chain session:` (at most six lines)

## Out of scope

- The browser suite and the merge of `main`: the track session does them when it closes. Switching anything on.
