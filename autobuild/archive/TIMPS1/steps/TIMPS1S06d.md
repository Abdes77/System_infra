# TIMPS1S06d · Collecting files, and looking at a table

> **Needs the packages.** This step (with `@erp/intake-files`) imports `@erp/intake` and `@erp/intake-files`, so it runs after
> TIMPS1S06b has wired them in. Never write a stand-in of either package.

## Outcome

The files of a project become staged tables, whatever happens to the process on the way, and nothing of a file is
read before the scanner called it clean. The owner can look at each table's columns and first rows.

## Read

- **autobuild/CORRECTIONS.md lines 7 and 9**; autobuild/SPEC.md Q40.105, KPI "Staging"; docs/design/part-40-core.md 4.3
  (`tables.get`), 4.5, 5.1 whole, section 6 case 11; docs/design/part-40.md 14.2
- autobuild/reports/TIMPS1S06c.md, "For S06d", and TIMPS1S06c.review.md, "Seen, not changed"
- autobuild/reports/TIMPS1S06b.md, `Contract differences:`; the newest report of track TIMPR on time and memory
  (`git grep -n 'MB' -- autobuild/reports autobuild/archive/TIMPR docs/DECISIONS.md`, the lines on `@erp/intake-files`)
- packages/server/src/intake/{collect,stage,uploads,store}.ts, packages/server/src/procedures/csv-import.ts (`restore`)

## Owns

- packages/server/src/intake/{collect,store}.ts (and stage.ts with its stage.test.ts: the argument named below, or where a defect shows)
- packages/api-contract/src/contract/intake/{tables,index}.ts, packages/server/src/procedures/intake/{tables,index}.ts
- packages/server/test/intake/{collect.test.ts,collect.slow.test.ts}, isolation-inputs/intake.ts,
  packages/server/test/isolation/intake-cases/staging.ts (new) and intake.test.ts (mount it),
  packages/server/test/billing-stage/matrix.test.ts, docs/ARCHITECTURE.md section 10 (row), docs/KPI_LOG.md (one row),
  autobuild/FINDINGS.md (one entry)

## Do not change

- `packages/intake/**`, `packages/intake-files/**` (other tracks'); make nothing under
  `packages/server/src/intake/sources/` and no file `sources.ts` in `packages/server/src/intake/` (track TIMPV1).
- `procedures/files.ts`, `procedures/csv.ts`, `procedures/csv-import.ts`, `jobs/file-jobs.ts`, `jobs/records-import.ts`,
  `files/detect.ts`, `adapters/object-store.ts`, `adapters/scan.ts` of `packages/server/src`; `packages/records/src/store/history.ts`.
- `docs/contracts/**`, `**/test/contract/**` (no frozen clause changes; if one seems needed, report BLOCKED);
  `apps/**` and every other screen (builder rule 16).
- The other files of `packages/server/test/isolation/intake-cases/`.

## Interfaces

**First case 11**, in `staging.ts`, before the collector: an infected file (`EICAR_TEST_STRING`), one whose bytes are not
the announced ones, one never completed, one a scanner has not judged yet: no staged row, object or notice holds
anything of it; and `tables.get` of a colleague, also with a table that exists (case 1).

**The collector for `files`**, 5.1 steps 1 to 6: each `uploaded` source, oldest first; `scanSource`; then the reader that
`SOURCE_TYPES` names, from a small registry `registerReader(name, reader)` in which this step registers `tables` (TIMPU adds
`documents`; a name without a reader ends the source `failed`, `reader_missing`). `tables`: `objectStore().read`
(null: `file_gone`), `readSource({ bytes, fileName, limits })` with `maxRows` and `maxUnpackedBytes` **lowered only** to the
project's limits; its code becomes `error_code`; notices at most 100, and they may name tables and entries
of a zip, never a cell (`detail` too: check what the package puts there, and drop it when in doubt). All tables of a source plus what stays staged must fit
both limits before its first row is written, else `too_many_rows` or `too_many_bytes` and nothing of it is staged. Per table
`beginObject` with `bySignature: true`, pages of 5,000 rows (1,000 a statement), `endObject`; the source `staged`. A second
table in one collect never takes a key another table of the same collect took: `beginObject` cannot know that, so it gets one more argument, the
keys this collect has taken, kept in the run's `progress` so that going on after a cut knows them too. `object_stale` of `stagePage` or `stale` of
`endObject`: begin that table again from its first row. A page is cut by bytes as well as by rows, because 5,000 rows of very long cells may not
fit the 5 s of a transaction. A table that took another's key is found by its columns only, not by its new name: say in the report what the person sees then. The column `erp_import_problem` is dropped and
every cell of such a table goes through `restore`. One bad file does not stop the others; all bad: `failed`, `no_source_read`.

**Time and memory: a choice.** The design counts on 5 s to read a file again in every slice. TIMPR measured about 7 s
and over 600 MB for the largest workbook its limits allow. So:

- The 12 s of a slice are counted from its start, reading included; after reading, at least one page is written, so
  every slice moves on. A slice must stay under 18 s on this machine for the largest fixture you can make; say the figure.
- The collector takes `{ clock?, sliceMs? }` from `runIntakeCollect` (S06a); `collect.test.ts` cuts slices with them, never by waiting or by large files.
- At most one file is read at a time in one process: a second collect in it answers `again` after 5 s. No child
  process, no cache of a file between slices (it would hold a customer's rows in memory).
- **Lower limits, decided by the chain session on 23 December 2026.** TIMPR measured a valid workbook at the default limits (250,000 rows x 20
  columns) at 12 to 15 s and 481 to 565 MB. So the server passes `readSource` lower limits, one constant each with its reason: one read
  stays inside a slice of 20 s, with the page that is written after it, and inside the memory of the job's machine with room to spare. Measure on several shapes
  (wide, long, shared strings, zip), write the figures under `Memory:`, and take the limits from them. A file over a limit is refused before or while it is
  read, with a code that names the limit, so that the person can split it. The gap to the design's limits goes into autobuild/FINDINGS.md,
  for the owner. The KPI below (250,000 rows of 10 columns) may be reached with more than one file; say so when you do.
- From the review of S06b: a `limits` value that is no whole number of at least 0 silently becomes the package's default. So check the values before
  the call. A lowered `maxUnpackedBytes` also bounds the cells of a JSON file outside a zip. NUL characters stay in JSON and workbook cells; `stagePage` removes them: test a file with one.
- TIMPR's hardening added fixed limits with existing error codes (docs/DECISIONS.md, the TIMPR lines).
- The readers also refuse, on their own: over 5,000,000 cell or row elements in a workbook, over 200,000 different JSON keys, over 20,000 entries
  in a zip with its workbooks. These codes reach the person as they come; test one of them.
- Write the peak memory you saw under `Memory:` in the report, and `- TIMPS1S06d:` lines in docs/DECISIONS.md.

**Going on** at `{ sourceId, table, rowNo }` in `cursor`, saved in the commit that writes the rows.

**`intake.tables.get`** as 4.3: `ownProject` first, only a `ready` object, 0 to 20 rows padded to the columns; an unknown
object is `NOT_FOUND`. `ColumnProfile` in the contract as a type import plus an outer zod form.

**KPI "Staging"**, `collect.slow.test.ts`: 250,000 rows of 10 columns through upload, scan and the job: at most 600 s of
job time; the same collect stopped at 20 seeded points (between any two commits) ends with exactly the same rows (count and
one hash); prints job seconds, size of `intake_rows` with its indexes, peak memory. One row in docs/KPI_LOG.md with today's date.

**Rule 14.** Reading is `@erp/intake-files`'s alone: parse nothing here.

## Done when

- `pnpm test packages/server/test/intake/collect.test.ts` passes with TIMPR's own fixtures where they fit: every format; each
  refusal code; mixed good and bad files; both limits; the same file again under its name and under a new one; two tables of the same columns in one collect, also with a cut between them; a page of very long cells; the
  problem column; a file whose bytes are gone beside one that is there; a member who leaves midway; an export queued during a collect of a large file ends first
- `ERP_SLOW_TESTS=1 pnpm test packages/server/test/intake/collect.slow.test.ts` passes at target
- `node autobuild/steps/timps1-gate.mjs cases 1 11` exits 0
- `pnpm test packages/server/test/isolation/procedures.test.ts packages/server/test/isolation/jobs.test.ts
  packages/api-contract packages/server/test/billing-stage` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- The report holds `Staging:`, `Memory:` and the `Verify:` line

## Out of scope

- Documents (TIMPU), a connected source (TIMPVW), the plan (S07), the skipped-rows file itself (TIMPS).

## Your full run and the gate

The gate does not run the whole `pnpm verify` (it takes 1,150 to 1,370 s here; `autobuild/CHAIN_C.md`
difference 8). It runs the checks named in "Done when" and typecheck, lint and check. You run the whole one
yourself, once, after your last change of code:

- `pg_ctlcluster 16 main start`, then `pnpm verify` in the background, to its end.
- At its end, before any `--only` run empties the folder:
  `cp .tmp/verify/vitest.json .tmp/timps1-verify-TIMPS1S06d.json`.
- One line of your report: `Verify: exit 0 in <s> s`, with the seconds measured. No other form is accepted and no failing
  file is excused. A test outside this track that fails only under load: run it alone, then the whole run once more, report both.
- `node autobuild/steps/timps1-gate.mjs added TIMPS1S06d` reads from that copy what your new test files cost. Write its line into the
  report: `Added to verify: <s> s`. Keep it small: set up once per file, few rows, long measures in `*.slow.test.ts`.
- `node autobuild/steps/timps1-gate.mjs verify TIMPS1S06d` tells whether the gate will accept it: the line, the copy with
  `success: true`, and no code changed after the run.
- **A reviewer who changes no code** does not run the whole `pnpm verify`: the tests of "Done when" and the three `--only` phases
  are enough. **A reviewer who changes code** runs it again to its end, refreshes the copy and the two lines above.
