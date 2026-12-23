# TSI0S08 · Licences and acceptance

## Outcome

The track is accepted: licences are clean, both KPIs are measured and written down, and one full `pnpm verify` has passed. This step runs commands and writes readings; it changes no code.

## Read

- autobuild/SPEC.md, "KPIs"; the last 5 rows of docs/KPI_LOG.md; the head comment of tools/kpi/automations-kernel.mjs
- autobuild/reports/TSI0S07.md (the readings to expect)

## Owns

- autobuild/kpi.json (entries `KSI1` and `KSI2`) and docs/KPI_LOG.md (one row for each), both written by the tool only

## Do not change

- packages/automations, tools/kpi, every check and test. Never edit a reading by hand. When a command fails, report `STATUS: BLOCKED` with its output.

## Interfaces

- The commands, one after the other and nothing beside them:
  `pnpm check:licences`;
  `node tools/kpi/automations-kernel.mjs --gate --record --step TSI0S08` (both KPIs);
  `node tools/kpi/automations-kernel.mjs --plant all --gate`.
- Run the recording once. Ran it twice: keep the last row of each KPI and remove your own earlier one.
- The ids are spelled `KSI1` and `KSI2` in the file and the log, like the other ids there (`KAD14`, `KF2`). They are not added to `targets` of tools/kpi/lib.mjs, which holds the platform's K1 to K7.
- Do **not** run `pnpm verify` yourself. The gate runs it alone after your report (limit 1,000 s; it takes 700 s and more), and a second run beside it makes tests fail. Say so in the report.

## Done when

- `pnpm verify` exits 0 (run by the gate)
- `pnpm check:licences` exits 0; `fast-check` 5.0.1 and `pure-rand` 8 are MIT and development only
- `autobuild/kpi.json` has `KSI1` and `KSI2` with `"pass": true`, a target text with every number of the spec's table, and the readings in `detail`
- `node tools/checks/kpi-log.mjs KSI1` and `node tools/checks/kpi-log.mjs KSI2` pass
- `git diff --stat` shows only the two files (and your report)
- the report has the lines `KSI1:`, `KSI2:`, `Planted faults:`, `Licences:`, `Deploy: nothing` (no migration, no variable, no start-up check, no feature key), and `Not verified:` (nothing uses the package yet; the database side is KSI 3 in TSI3)

## Out of scope

- Documents other than the log (S09); `pnpm test:e2e` (no app, no screen and no procedure is touched).
