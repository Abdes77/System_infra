# TIMPUS13 · Acceptance and documents

> **NEEDS TIMPS AND TIMPUR IN MAIN** (`node autobuild/steps/timpu-gate.mjs timps`, `timpur`).

## Outcome

The track is shown to do what its spec asks, on a branch that holds main, with its documents true and its closing report ready for the
chain session.

## Read

- autobuild/steps/TIMPU-common.md; autobuild/SPEC.md (requirements, KPIs); autobuild/CORRECTIONS.md; the reports of all steps
- autobuild/CHAIN_C.md difference 9; docs/design/part-40-documents.md section 8; autobuild/archive/TIMPU2 (the shape of a closing report)

## Owns

- docs/{ARCHITECTURE,BUILD_REPORT,RUNBOOK,HOWTO,HUMAN_TODO,DECISIONS,KPI_LOG,SETTINGS}.md (this track's sections and rows only), autobuild/FABLE_OWED.md (this track's lines)

## Do not change

- Product code and tests. The gate reads K1, K2 and the whole run after your report: `KPIs:` gives the readings of TIMPUS07 and TIMPUS09 and says that the last ones stand in the gate's log. Something wrong that needs code makes this step BLOCKED

## Interfaces

- What changed since TIMPUS09b in the documents: the outside reader joined, the preview's field, the path to records; nothing written twice.
- One table in the report: each requirement Q40.470 to Q40.482, the test or reading that proves it, or where it went (Q40.482: fell away, TIMPUR Q40.709) and what is not shown (no live model, no live machine).
- `Screens owed:` one line each: the paste box; the estimate with its confirmation and choice of pages; progress and stopping; "not readable now"; the place of a value beside the preview; the marks for picture and unsure values; unread pages, unused lines, text left out as perhaps hidden; the import's limits in the staff plan tab.

## Done when

- The whole `pnpm verify` on the merged branch, started by you as TIMPU-common.md says, exits 0 (`timpu-gate.mjs verify TIMPUS13`)
- `node autobuild/steps/timpu-gate.mjs prune`, then `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` and `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` exit 0, in this order; no test of yours beside them
- `timpu-gate.mjs tests packages/server-admin/test/restore/intake.test.ts packages/server-admin/test/restore/swap.test.ts` and all of the track's `cases` pass
- `node autobuild/steps/timpu-gate.mjs timps`, `timpur`, `outside`, `fences`, `deleted`, `owed TIMPUS08 TIMPUS10 TIMPUS11` and `phases` exit 0
- The report holds `KPIs:`, `Screens owed:`, `For the chain session:`, `Before:`, `Deploy:`, `Deleted files:`, `Frozen:`, `Not verified:`

## Out of scope

- Switching anything on; the closing merge itself (the chain session's).
