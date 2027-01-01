# TIMPSS13a · Figures and documents, everything that does not need undo

## Outcome

Every figure the track promises without undo is measured on the reviewed code, and the documents say what was built, so that only undo is missing.

## Read

- autobuild/steps/_common.md; autobuild/SPEC.md, "KPIs of this track" and "Decisions"; the design sections 8 and 9; every report of the track; docs/ARCHITECTURE.md, HOWTO.md, HUMAN_TODO.md, DECISIONS.md, BUILD_REPORT.md (the parts of TIMPS1)

## Owns

- docs/ARCHITECTURE.md ("Import: preview, load and report (track TIMPS)" and the table of section 10), docs/HOWTO.md ("Load many records from the server"), docs/HUMAN_TODO.md ("Loading imports (track TIMPS)"), docs/DECISIONS.md, docs/BUILD_REPORT.md, docs/KPI_LOG.md and autobuild/kpi.json (by the tools), autobuild/FINDINGS.md
- tools/test/count-baseline.json, by its command (`preview-procedures.test.ts` has 14 tests since S05's review, the baseline must not say 13; `load-start.test.ts` 13, not 12), only if `count.mjs --compare` asks for it

## Do not change

- Code. A fault goes back as `STATUS: BLOCKED` with its cause. No line of another track is removed from a document.

## Interfaces

- **Nothing is measured twice on the same code.** `node autobuild/steps/timps-gate.mjs measured TIMPSS13a KIMP4 KIMP5` says whether S10's figures are of the code as it is now. If S12a changed the load: report first, then `… run TIMPSS13a KIMP4 KIMP5 --detach`, and end. A figure that missed is said on a line `KIMP5 missed: <figure, what takes the time>`; that is a pass of this step, not of the KPI.
- **HUMAN_TODO** (design section 8): roles that see "own records only" see none of the imported records until they are handed over; switch `intake.core` and `records.csv` on for tenant number one, import a real file, then undo it; the privacy text (30 days, what `ai.sends` sends).
- **DECISIONS**: first the change to C4 of the design, which itself stays as it is: new rows are handed over as `create` with the id column, updates as `upsert`, batches split by action, because `upsert` refuses every row to a role that may create but not read; what `id_taken` means; which tests prove exactly once. Then what of SPEC, "Decisions", turned into code: `confirm_columns` with unused tables, `linked_other_type`, `clears`, a preview used once, the hash (over the row as a create, both passes and the dropped columns, and why), the right to create lost in a load ends it `plan_refused`, `records.csv` switched off ends it `imports_off`, a row over 5 MB is skipped as `row_too_large`, no `meta.quota`, no load in a support session, TIMPS1-F3 as repaired, webhooks quiet by default, how the full runs were shared.
- **FINDINGS**: TIMPS1-F2, F3, F5, F7 closed with their commits; F5 with the limit that stays (S07, `F5:`): an import that a restore takes away with its ledger rows, as a line of its own. New and open, from S09's review: `neutralise` does not cover leading blanks and full-width signs (every CSV export; for a step that owns `procedures/csv-import.ts`); a record handed to somebody else still counts in the stored sum of a report (low); a plan's map of choices drops a cell whose text is `__proto__`, so the person's choice for it is lost (low, read and not run, S09b's review; for a step that owns `packages/intake`). From S10b's review: a reference of a table to itself whose field has a default still loses it when the load ended without a hash and the same file comes again (low, reproduced; needs a mark on the link across known.ts, settle.ts and rows.ts); `records.csv` switched off and on again while an import waits leaves the load standing 7 to 8 days unless the person cancels (low, measured; for a step that owns `jobs/records-import*.ts`).
- **Undo is not part of what lands** (chain session, 1 January 2027). FINDINGS and docs/RUNBOOK.md (a short section on the key `intake.core`) carry the condition of `autobuild/handoff/TIMPS2/S11-undo-over-a-real-load.md`: TIMPS2's undo gets a feature key of its own, off, and that key goes on only after S11 has run with both in `main`. Say what is true today: no `intake.undo` procedure exists, so nobody can reach it, and a test guards that. What HUMAN_TODO says of "then undo it" waits for that key. From S12a and after: what a load does when the workspace's record limit is reached (`quota_exceeded`, the waiting), when a link has no hash, `field_not_writable` in the report.
- **HOWTO**: how another part of the server loads many records through a plan, and what it gets for free.
- **Screens owed**, in the report and for the board, no row in UI_DEFERRED.md: the page of TIMPSB (preview, confirm, progress, report), and "start a new import", Files, Mapping (with the sentences on a column that waits for the person, `column_not_used`, on `replaced`, in both locales), "What the AI may see", Undo, which no track owns.

## Done when

- The gate's `measured TIMPSS13a KIMP4 KIMP5` passes
- KIMP1b, KIMP7 and KIMP17 pass (`report.test.ts`, `load-path.test.ts`); `pnpm kpi:k3 --gate` passes
- The five documents have their sections, and `pnpm check` passes
- The report has `KPIs:`, `Before:`, `Screens owed:`, `Findings closed:`, `Not verified:`, `Still open until undo:`
- The reviewer checks each claim of the documents against the code. A reviewer never runs the full verify

## Out of scope

- The full verify, the browser suite, the ready message (S13); undo; K6 (TIMPSB: this half touches no client code).
