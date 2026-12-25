# TADRS19 · [after TADS, TADM] Licences and acceptance

Brief to be corrected from TADRS04. `main` is merged into this branch directly before this step starts (notes of `plan.json`), so its readings are those of the merged tree.

## Outcome

Every number of the track was measured once more on the finished code, the whole repository passes, and the "ready" message can be written from the report.

## Read

- `autobuild/steps/TADR-common.md`; the tables of A3 and B4 and the last line ("Deploy") of `autobuild/SPEC.md`; `C req Q41.1513`
- of the reports only the labels `Deviations:`, `Not verified:`, `For other tracks:`, `For the chain session:`, `Shared types changed:`

## Owns

- `autobuild/kpi.json`, `docs/KPI_LOG.md`, `docs/BUILD_REPORT.md`, `docs/acceptance/suites.json`, `THIRD_PARTY.md`, `autobuild/FABLE_OWED.md`

## Settled

- **The builder runs each number once, alone, before the full verify**: `C start TADRS19 KAD48 KAD2 KAD3 KAD17 K1 K2 K4 K6`, recorded with this step's id. The gate asks for the runs and compares the readings (`kpis`).
- With the sample, not recorded: `C start TADRS19 sample-KAD26 sample-KAD27 sample-KAD28 sample-KAD29 sample-KAD30 sample-KAD31 sample-KAD43 sample-KAD26-plant sample-KAD27-plant sample-KAD28-plant sample-KAD29-plant sample-KAD43-plant KAD48-plant`. Their lines stand in the report. `node tools/kpi/ads-bindings.mjs --platform all --only KAD26 --gate` must fail with "no binding".
- K6 and K4 are not worse than on `origin/main` (`git show origin/main:autobuild/kpi.json`); both readings stand in the report.
- `tools/accept/suites.json` is not touched. The report lists under `Not in the acceptance run yet:` every suite of the track with its command (KAD48 and the KPIs with the sample; test files that `pnpm verify` runs are no suite of their own); `docs/BUILD_REPORT.md` says the same in one line.
- `pnpm check:licences`; every copied file has its row in `THIRD_PARTY.md` (none is expected).
- The full verify comes last.

## Done when

- `C kpis TADRS19 KAD48 KAD2 KAD3 KAD17 K1 K2 K4 K6` passes; all lines of the sample stand in the report (`KPIs:`)
- `pnpm check:licences` passes; `C deleted` passes
- the list `BINDINGS` is empty, no feature key was switched on, no variable was added (`git diff origin/main -- .env.example` is empty)
- `C types`, `C needs`, `C scope TADRS19` pass; the full verify ended with exit 0 (`C verified TADRS19`)
- the report has `Verify: exit 0`, `KPIs:`, `Not in the acceptance run yet:`, `Not verified:`, `Leads and results:` (the line of Q41.1513), `Shared types changed:` (for the five bindings, or "none"), `Deploy:` (the spec's line), `Deleted files:`, `For the chain session:` (at most six lines)

## Out of scope

- The browser suite and the closing runs of `autobuild/CHAIN.md`, step 6: the track session does them when it closes. Switching anything on.
