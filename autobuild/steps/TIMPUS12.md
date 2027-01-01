# TIMPUS12 · The whole path, to records

> **NEEDS TIMPS IN MAIN** (as TIMPUS11; `node autobuild/steps/timpu-gate.mjs timps`).

## Outcome

A document becomes records, once, and a second document of the same shape makes new ones.

## Read

- autobuild/steps/TIMPU-common.md; autobuild/SPEC.md Q40.480; docs/design/part-40-documents.md sections 3 (why `read_id` stays null) and 5, case 13; docs/design/part-40-core.md C12
- TIMPS's whole-path test (`packages/server/test/intake/load-path.test.ts`, `path-support.ts`) and its `load.start` (TIMPUS11, "The contract of TIMPS"); packages/server/test/intake/document-path.test.ts; the reports of TIMPUS09 and TIMPUS11

## Owns

- packages/server/test/intake/{document-path.test.ts,document-records.test.ts (new)}, packages/server/test/isolation/intake-documents.test.ts (case 13); repairs in this track's files, each with a test

## Do not change

- TIMPS's code. A defect there: a finding with its test case, and BLOCKED only when a requirement cannot be met without it

## Interfaces

- From the upload to records read back through the record store, after the pattern of `document-path.test.ts`, with the stand-in's real reading, the scripted model and T06C's real job: a PDF, a Word file, an e-mail with a CSV, pasted text; with `intake.ai` off (the found tables alone); with `none`; if the picture pages are joined, also a scan (say which under `Pictures:`).
- `TIMPU case 13:` two documents of one shape, one loaded after the other: new records, none of the first changed; the same document twice: `already_read`, no record twice; a reading stopped after half, loaded, gone on and loaded again: each row once.
- The cases 1 to 9 that touch the preview and the load once more, now that both exist: a run of `extract` refuses preview and load (`run_active`) and the reverse; a preview made before a reading counts no more. TIMPS names the kinds of run that touch staged rows
  as `collect`, `preview`, `load` in two places (`ownTables` in intake/report.ts, `known.ts`), without `extract`: a case each, what they answer after a reading that came behind a load.
- The numbers of the report of TIMPS agree with the rows of the document.

## Done when

- `timpu-gate.mjs tests packages/server/test/intake/document-path.test.ts packages/server/test/intake/document-records.test.ts` passes
- `node autobuild/steps/timpu-gate.mjs cases 1 2 3 4 5 6 7 8 9 12 13 14 15 16 17` exits 0
- `node autobuild/steps/timpu-gate.mjs timps`, `outside`, `fences` and `phases` exit 0
- The report holds `Pictures:`, `Defects:`

## Out of scope

- A screen; joining tables of several documents; attaching the document to its records (TIMPF).
