# TSI0S08 · Licences and acceptance

## Outcome

The track is accepted: both KPIs are measured and written down as they are, missed cells included; the gate then runs the licence check and one full `pnpm verify`. This step runs one command, writes readings and changes no code.

## Read

- autobuild/SPEC.md, "KPIs"; the last 5 rows of docs/KPI_LOG.md; the head comment of tools/kpi/automations-kernel.mjs; tools/kpi/automations-kernel/misses.json
- autobuild/reports/TSI0S07.md and TSI0S07.review.md (the readings to expect)

## Owns

- autobuild/kpi.json (entries `KSI1` and `KSI2`) and docs/KPI_LOG.md (one row for each), both written by the tool only

## Do not change

- packages, tools, every check and test, `misses.json`. Never edit a reading by hand. When the command fails, report `STATUS: BLOCKED` with its output.

## Interfaces

- `node tools/kpi/automations-kernel.mjs --record --step TSI0S08`, alone on the machine, about 3 minutes: KSI1, the eight planted faults and KSI2. Run it once. If it had to run twice, keep only the last row of each KPI.
- **A miss is recorded as a miss.** KSI2 may end with `"pass": false`: then `misses.json` lists the same cells and the log row says `target missed` with the number. That does not stop the track; hiding it would. KSI1 must pass, with 8 of 8 faults found.
- The ids are spelled `KSI1` and `KSI2`, like the other ids in the file (`KAD14`, `KF2`). They are not added to `targets` of tools/kpi/lib.mjs, which holds K1 to K7.
- Do **not** run `pnpm verify` or `pnpm check:licences`: the gate runs both after your report, with nothing beside them (`pnpm verify` takes 700 s and more, limit 1,000 s). Say so in the report.

## Done when

- `node autobuild/steps/tsi0-checks.mjs readings` passes: KSI1 passed with "8 of 8", KSI2 has a reading whose verdict fits `misses.json` and a target text that names every condition of the spec, each has exactly one log row, of step TSI0S08, every other entry of kpi.json and every earlier row is as in `HEAD`, and no other file changed
- `pnpm verify` and `pnpm check:licences` exit 0 (run by the gate)
- the report has the lines `KSI1:`, `KSI2:`, `Missed cells:` (each with target and reading, or `none`), `Planted faults:`, `Deploy: nothing` (no migration, no variable, no start-up check, no feature key), and `Not verified:` (nothing uses the package yet; the database side is KSI 3 in TSI3)

## Out of scope

- Documents other than the log (S09); `pnpm test:e2e` (no app, no screen and no procedure is touched).
