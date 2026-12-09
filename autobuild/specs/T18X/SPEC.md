# Spec of track T18X: ledger reports exported

Part 18 of `docs/plan/BUILD_ORDER.md`, work group M5 of `docs/plan/ROADMAP.md`: the ledger report
blocks export to PDF and spreadsheet through report exports (`docs/REQUIREMENTS.md` section 7: reports
"can be exported as PDF"). The design is `docs/design/part-18.md` (section 4.8, 9); it holds the exact
names and this spec points at them. Step ids are `T18XS01` to `T18XS06`. No migration, no online step.
Branch `claude/final-build-t18x`. Needs: T18R and T18V (the five report blocks and their server
functions), T10B (report exports).

## Where the track starts

- From T18R and T18V: the blocks `ledger.trialBalance`, `ledger.balanceSheet`, `ledger.incomeStatement`,
  `ledger.accountStatement`, `ledger.vatReport` and the server functions behind their procedures.
- From T10A and T10B (`docs/design/part-10.md` sections 4 and 10): `definePrint` in
  `packages/print/src/blocks/`, the screen side in `packages/blocks/src/blocks/print/`, `reports.export`,
  `exportReport` in T10B's `export.ts`, `printAccess`, `buildXlsx`, the stand-in renderer.
- The planner compares every name above with the merged code; where one differs, the merged name is
  used and the behaviour of the design stays.

## Requirements

- **Q18.140 How data reaches the print walk.** The first step reads T10B's `export.ts` and print walk and
  writes, in its report, how a block loads its own data there. If there is no way, it adds one generic
  hook `definePrintData(blockType, loader)` in T10B's export path (the loader runs with the output's user
  through `printAccess`), with a test, and one paragraph in `docs/ARCHITECTURE.md`.
- **Q18.141 Print definitions.** Print definitions for the five blocks: a table per section with
  caption and header cells, amounts with the currency's digits, the entity, the period and the engine's
  figures exactly as on screen; one sheet per block in a spreadsheet.
- **Q18.142 Same figures as the screen.** The loaders call the same server functions as the procedures,
  as the output's user: a restricted user's export equals their screen; a full reader's equals theirs.
- **Q18.143 Proof.** `packages/server/test/reports/ledger-export.test.ts`: each block in a PDF (stand-in
  renderer, the HTML checked) and a spreadsheet (unzipped and read); a restricted user; an export after
  the user lost read of the lines is refused as T10B refuses.
- **Q18.144 Documents.** `docs/ARCHITECTURE.md` (one line, plus the hook if added), `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0 (no new procedure or job; T10B's export jobs keep their cases) | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K6 bundle | not worse than at the start | `pnpm kpi:k6 --gate` |

## What changes for people using the app

On a ledger report page with an export block: "Export as PDF" and "Export as spreadsheet" include the
ledger reports, ready under "My files".

## Frozen clauses changed

None expected. If the hook of Q18.140 touches a frozen file, the step records it with a `- CONTRACT`
line and its review report names the file.

## Out of scope

- Scheduled report e-mails (a workflow can call the export). Exports of the journal report.

## Decisions taken by default

- Exports reuse T10B's path; no ledger-specific export procedure.

## Step outline

Tier and effort are suggestions. No step changes isolation, sign-in or permissions. Each step leaves
`pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T18XS01 | Data path | build | The reading of T10B's export path written into the report; the generic hook and its test if needed. Proven by `pnpm test packages/server/test/reports` | opus, high | opus, high | Q18.140 |
| T18XS02 | Statements | build | Print definitions and loaders of trial balance, balance sheet, income statement. Proven by `pnpm test packages/server/test/reports/ledger-export.test.ts` | opus, high | opus, medium | Q18.141, Q18.142 |
| T18XS03 | Account statement and VAT | build | The same for `ledger.accountStatement` and `ledger.vatReport`. Proven by the same test | sonnet, high | opus, medium | Q18.141, Q18.142 |
| T18XS04 | Proof | test | The tests of Q18.143. Proven by `pnpm test packages/server/test/reports/ledger-export.test.ts`, `pnpm kpi:k2 --gate` | opus, high | opus, high | Q18.143 |
| T18XS05 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k6 --strict` | sonnet, medium | none | all |
| T18XS06 | Documents | docs | The lines of Q18.144. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q18.144 |

Order: T18XS01 first; T18XS02 and T18XS03 after it; T18XS04 after both; then T18XS05 and T18XS06.
