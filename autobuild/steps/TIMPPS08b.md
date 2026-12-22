# TIMPPS08b · KIMP1a: all thirteen exports, every file read

**Waits for: TIMPRS06 (zip bundles in `readSource`), merged into this branch by the orchestrator.** Everything else it needs is in the tree: the runner and the command since TIMPPS08a, the vCard since TIMPPS07b. The orchestrator may merge heads of TIMPK and TIMPR that are further along than this. If `readSource` still answers `unknown_format` for the zip of `salesforce`: `STATUS: BLOCKED`. Never merge, never write a stand-in.

## Outcome

Every fixture file goes the whole way a customer's file will go, the zips of Salesforce and Zoho CRM included, and the three figures of KIMP1a are measured over all systems and hold; beside them stand the rows the plan format cannot serve. Until now the two zips went in by the generator's tables. (Q40.45)

## Read

- `autobuild/SPEC.md` Q40.45 and "KPIs of this track"; `autobuild/steps/TIMPP-DETAILS.md` A to G
- `tools/seed/crm-exports-run.ts` with its test, `tools/seed/crm-exports-score.ts`, `tools/kpi/crm-exports.ts`; `packages/intake/src/profile-plan.ts`; `packages/intake-files/src/index.ts`, `src/result.ts`
- of the reports only: `grep -hE '^(- |## )?(KIMP1a|Limits|Fixture findings|Fault)' -A6 autobuild/reports/TIMPPS0[4-9]*.md`

## Owns

- repairs of our own files where a figure misses: tools/seed/crm-exports-run.ts, tools/kpi/crm-exports.ts, templates/crm/intake/profiles/*.json with README.md, packages/intake/src/profile*.ts with an added case in test/profile-plan.test.ts; packages/intake/test/surface.test.ts only as TIMPP-DETAILS A allows; docs/DECISIONS.md (added lines)

## Do not change

- The fixtures and their expected values, `crm-exports.test.ts`, `crm-exports-run.test.ts`, `tools/kpi/test/crm-exports.test.ts`, the scorer and its tests, `profile-issues.ts`, the tests of the format and of recognising, `autobuild/steps/timpp-noted.*` (TIMPP-DETAILS A "A wrong fixture or test"). Every other file of `packages/`. A fault of a reader or of `applyPlan`: `## Fault for the chain session`;
  if a figure cannot be reached because of it, `STATUS: BLOCKED`.

## Interfaces

- With TIMPRS06 merged the runner should need no change: the zips are read, `1a read: salesforce` and `1a read: zoho-crm` appear by themselves, `unread` is empty. Where the reader's tables differ from the generator's (the order of the files, a name with its folder, an encoding), find out which side is wrong; never make the runner turn one into the other.
- The way out for unread files stays in the runner, but nothing may use it any more: `--gate` fails if one does.
- Then the whole: all profiles against all exports at once, with no system taking another's table.

## Done when

- `pnpm verify` exits 0 (TIMPP-DETAILS A; the report has `Verify: exit 0`)
- `crm-exports-run.test.ts` passes unchanged with, for each of the 13 exports, `1a read:`, `1a recognised:`, `1a rows:`, `1a columns:`, `1a plan:` and `left out:` (what each asserts: TIMPP-DETAILS G)
- `pnpm exec tsx autobuild/steps/timpp-noted.ts profiles` over all eight systems exits 0
- `pnpm exec tsx tools/kpi/crm-exports.ts --print --gate` exits 0 and its `READINGS` line stands in the report, copied exactly; the report has `KIMP1a:` per system, `Rows beside the figure:` (limits, missing required), `Repaired:` and `Fixture findings:` (or "none")
- at most three rounds of measuring and repairing, then `STATUS: BLOCKED` with the misses by cause

## Out of scope

- Writing the reading into the log (TIMPPS10); loading into a database (KIMP1b is TIMPS's).
