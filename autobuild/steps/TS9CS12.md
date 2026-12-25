# TS9CS12 · Documents

## Outcome

Somebody who runs or changes this later finds in the shared documents how report pages and exports use stored totals and the reporting copy, what the two times in a file mean, and how staff see
whether the copy is used.

## Read

- autobuild/steps/TS9C-common.md; autobuild/steps/TS9CS05b.md and TS9CS05c.md with their reports; autobuild/reports/TS9CS08.md to TS9CS11.md
- the code: packages/server/src/totals/shapes.ts (the report extractors), packages/server/src/reports/export.ts, packages/server/src/print/access.ts (`exportAccess`), packages/server-admin/src/procedures/reporting.ts. Write what the code does, not what the design said
- with `grep -n` and `sed` only the sections "Stored totals in the record store (track TS9B)" and "Reporting copy (track TS9A)" of docs/ARCHITECTURE.md, and "Reporting copy" of docs/RUNBOOK.md
- docs/BUILD_REPORT.md, the section "Final build, track TS9B" (the form); the head of tools/checks/report.mjs. It reads the **first** table row of each suite and KPI and compares it with docs/acceptance/suites.json and autobuild/kpi.json

## Owns (added lines only; nothing existing is changed or removed)

- docs/ARCHITECTURE.md, docs/RUNBOOK.md, docs/BUILD_REPORT.md, docs/HUMAN_TODO.md, docs/DECISIONS.md

## Do not change

- code, tests, tools, docs/contracts, docs/design, docs/plan, docs/acceptance

## What to write

- **ARCHITECTURE**, section `## Report pages and exports on stored totals (track TS9C)`: the four extractors and `defineTotalsShapes`; two group keys (`thenBy`) from stored totals and when they are live; the store an export builds on the reporting handle (a report export with `exportAccess` and, under `totals.rollups`, its option `rollups`; the CSV export with the request's `storeDeps` and `action: 'export'`, without totals); the two builds of a report export side by side (which one gives the file, when there is only one), `REPORT_COPY_SHARE`, what a read of the copy that was given up may still cost, and the accepted case (an export that needs more than two thirds of its time on the database itself while a copy that counts as usable hangs ends as `report_too_large`); which sentences of the two older sections it replaces, each quoted, because those sections stay as they are (in TS9B's: "`thenBy` is computed live", that jobs and printed files count live, that a store on a reporting handle does, that `totals.plan` reads the `figure` and `chart` blocks); what stays on the database itself; the meaning and the rule of "Figures as of" and "Data as of"; `reporting.status`.
- **RUNBOOK**, section `## Is the reporting copy used?`: how staff read `reporting.status` (`configured`, `usable`, `lagSeconds`, `asOf`, `reason`) and what to do for each reason; that report exports read the copy too (the older section "Reporting copy" names the CSV export only); that `totals.plan` plans for the four report blocks too (the older section "Stored totals: switching on, reading, repairing (track TS9B)" says "only for figure and chart blocks"; quote both sentences, they stay as they are); `pnpm db:reporting status`; the staff process tells what it sees itself, so it needs `REPORTING_TENANT_DATABASE_URL` and `CLIENT_TENANT_DATABASE_URL`, and for a further tenant database both with `_<ID>`; and the client's `REPORTING_MAX_LAG_SECONDS` where that one is set, or `usable` can be wrong (review of TS9CS06). Under reason `error` say this cause: without the client URL of that database the staff process compares the copy with its own admin URL, and a healthy copy reads `error`.
- **HUMAN_TODO**: `**TS9C-1**`, beside TS9A's item on the read replica: when a copy is made, also set those variables (each database its own pair, and `REPORTING_MAX_LAG_SECONDS` if the client has it) in the admin project if staff should see its state. Plain words; it is optional, nothing waits for it.
- **BUILD_REPORT**, section `## Final build, track TS9C`: what it adds; what people notice (in a workspace with `totals.rollups`, report files over large record types are made faster and say "Figures as of"; with a copy they say "Data as of"; without either nothing changes; the report screens and the staff section come with part 59, the screens put off); each requirement Q32.50 to Q32.57 with where it is proven; each KPI with target, reading and verdict; any suite over its own limit; what is not verified. Where the present result of a suite or a KPI (`docs/acceptance/suites.json`, `autobuild/kpi.json`) differs from the first row of that id, whoever recorded it, insert a new row with the present result **above** the first row of that id, as earlier tracks did; no existing row is changed.

Short sentences, exact names, no marketing.

## Done when

- only lines were added in docs/, and no other file changed
- the sections above are there and name `thenBy`, `storeDeps`, `reporting.status`, `Figures as of`, `Data as of`
- `node tools/checks/report.mjs` prints nothing that it does not print for the tree before this track's first later step (`git log -1 --format=%H --grep='^TS9CS02: '`; `git fetch --unshallow origin` when that commit is missing). What it printed there already is another track's (a line that came with main, as `kpi:k1` since 362b85f53, is repaired by such an inserted row too) and only named in the report; `node tools/checks/findings.mjs --schema`, `node tools/checks/runbook.mjs` and `node tools/verify.mjs --only check` pass
- the report has `Shared documents:` (file and heading of each addition) and `For the chain session:`

## Out of scope

- Screens, the pull request text.
