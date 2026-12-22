# TIMPPS08b · KIMP1a: read, recognised, planned, applied

**Waits for: TIMPKS09 (`proposePlan`, `applyPlan` in `packages/intake`; used by our `planFromProfile` too) and TIMPRS06 (zip bundles in `readSource`, with TIMPRS03ba to TIMPRS05), merged into this branch by the orchestrator.** The orchestrator may merge heads of TIMPK and TIMPR that are further along than this. If one is missing in the tree: `STATUS: BLOCKED`. Never merge, never write a stand-in.

## Outcome

Every fixture file goes the whole way a customer's file will go, and the three figures of KIMP1a are measured per system and asserted by tests; beside them stand the rows the plan format cannot serve. No test asserted the figures before; from this step on they hold. (Q40.45)

## Read

- `autobuild/SPEC.md` Q40.45 and "KPIs of this track"; `autobuild/steps/TIMPP-DETAILS.md` A to F
- `tools/seed/crm-exports-score.ts`; `packages/intake/src/index.ts`, `src/profile-plan.ts`; `packages/intake-files/src/index.ts`, `src/result.ts`; `tools/seed/template-intake.ts`
- `tools/kpi/lib.mjs`; `tools/kpi/intake.ts` with its test if TIMPKS09B is merged, else `tools/kpi/ai.mjs` (how a command writes a reading and a `docs/KPI_LOG.md` row)

## Owns

- tools/seed/crm-exports-run.ts, tools/seed/crm-exports-run.test.ts, tools/kpi/crm-exports.ts, tools/kpi/test/crm-exports.test.ts (new)
- repairs of our own files where a figure misses: templates/crm/intake/profiles/*.json with README.md, packages/intake/src/profile*.ts with an added case in test/profile-plan.test.ts; packages/intake/test/surface.test.ts only as TIMPP-DETAILS A allows; docs/DECISIONS.md (added lines)

## Do not change

- The fixtures and their expected values, `crm-exports.test.ts`, the scorer and its tests, `profile-issues.ts`, the tests of the format and of recognising (TIMPP-DETAILS A "A wrong fixture or test"). Every other file of `packages/`. A fault of a reader or of `applyPlan`: `## Fault for the chain session`; if a figure cannot be reached because of it, `STATUS: BLOCKED`.

## Interfaces

- `runExport(export): Promise<ExportRun>` in `crm-exports-run.ts` (wiring only; the measure is `score`): `readSource` on each file → all tables → `detectColumns` → `matchProfile` with **all** profiles → `planFromProfile` (dictionary `en` and `sv`, the workspace of TIMPP-DETAILS E, new fields allowed) → `applyPlan` on every row. `mapped` is read from the plan's fields.
- `tools/kpi/crm-exports.ts`: `--print` (a line per system with the three figures; under it `limits` with the rows per key and `missing required` with the rows per field; each wrong column with its first wrong row; last line `READINGS ` and one JSON object; writes nothing), `--step <id>` (writes `KIMP1a` with `value: { recognised, wrong, rows, columns }`, target, `pass`, `detail` per system with its limits and refused rows, and
  one `docs/KPI_LOG.md` row), `--gate` (exit 1 below target for any system). Unknown flag: exit 2.

## Done when

- `pnpm verify` exits 0 (TIMPP-DETAILS A; the report has `Verify: exit 0`)
- `crm-exports-run.test.ts` passes with, for each of the 13 exports, `1a read: <export>` (the reader's tables equal the generator's), `1a recognised: <export>`, `1a rows: <export>`, `1a columns: <export>`, `1a plan: <export>` (`planSchema`, no error in `planIssues`, every column with data used or in `open`), and `left out: …` (no object of any plan has a table with `type: null` as its source, but for a customer's own sheet; every left-out table is in `open`)
- `tools/kpi/test/crm-exports.test.ts` passes: `print: …`, `write: …` (into a temporary root), `gate: …` (each figure missed once), `flags: …`
- `pnpm exec tsx tools/kpi/crm-exports.ts --print --gate` exits 0 and its `READINGS` line stands in the report, copied exactly; the report has `KIMP1a:` per system, `Rows beside the figure:` (limits, missing required), `Repaired:` and `Fixture findings:` (or "none")
- at most three rounds of measuring and repairing, then `STATUS: BLOCKED` with the misses by cause

## Out of scope

- Writing the reading into the log (TIMPPS10); loading into a database (KIMP1b is TIMPS's).
