# TADQS15 · Licences and acceptance

- Needs TADQS14 and `main` as merged for TADQS07. Covers all requirements. Merging `main` again and the browser suites belong to the closing by the orchestrator.

## Outcome

One reading of everything the track promised, on the finished code, with nothing left out quietly.

## Read

- `autobuild/SPEC.md`, "KPIs", "Rules for the steps", "Step outline"; `autobuild/steps/TADQ-common.md`; the first page of each report of the track
- `autobuild/CHAIN.md`, "A track is finished when"; `autobuild/CHAIN_C.md`, difference 9

## Owns

- `docs/BUILD_REPORT.md`
- `autobuild/reports/TADQS15.md`

## Do not change

- `packages/server/test/advertising/business-profile/cases/**`

## Done when

- `pnpm check:licences` exits 0; no file was copied without its row in `THIRD_PARTY.md`
- `node autobuild/steps/tadq-checks.mjs tests all packages/server/test/advertising/business-profile packages/server/test/connectors packages/server/test/workflows packages/db packages/server-admin` exits 0: every case of TADQS01 ran
- **run once by you**, although the gates run them again: `node tools/kpi/ads-business-profile.mjs --gate`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate`, `pnpm kpi:k6 --gate`, each exit 0; you copy the readings, and those of `docs/KPI_LOG.md` before the track, into the
  report and `docs/BUILD_REPORT.md`
- `node tools/checks/frozen.mjs --reviewed` exits 0 (in a shallow clone first `git fetch --unshallow origin`: known, TADB-F7)
- `node autobuild/steps/tadq-checks.mjs planner TADQS15` and `... clean` exit 0
- the full run ends with exit 0 and its line is in the report; typecheck, lint and check pass
- the report has, ready for the "ready" message: `Deploy:` (the spec's line), `planner: waits for TADA` with `For TADA:` (the port **and** both planner tables, `ads_briefs` and `ads_planner_state`, in the 28 days, the closing and the
  test of day 29) when TADA is missing, `Not verified:`, `Deleted files:` (must be "none"), and the lines `Rule 14:` and `Requirements:` with one proof per requirement id
- `node autobuild/steps/tadq-checks.mjs scope TADQS15` exits 0

## Out of scope

- Repairs of size: a missed target or a red test of ours is reported as `STATUS: BLOCKED` with its cause, never closed and never explained away.
