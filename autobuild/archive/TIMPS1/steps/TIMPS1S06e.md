# TIMPS1S06e · Two tables of one name are not one table

> **Needs the packages** (S06b). Decided by the chain session on 23 December 2026: it corrects autobuild/SPEC.md Q40.106 and
> docs/design/part-40-core.md section 3 ("a table's key is its name"), and wins over both. Do not edit those two files.

## Outcome

Importing `companies.xlsx` after `contacts.xlsx`, both with a sheet `Sheet1`, keeps both tables whole. Where a table does replace an older one, the
person is told which one, why, and how many rows it had before and has now.

## Read

- autobuild/reports/TIMPS1S06d.md ("What the person sees when a table took another's key", "Seen, not changed") and TIMPS1S06d.review.md, if there; TIMPS1S06c.md
- packages/server/src/intake/{stage,collect,store}.ts (`placeOf`, `takenAt`, `replacedBy`, `beginObject`), packages/db/migrations/tenant/4001_intake_sources.sql
- docs/design/part-40-core.md section 3 "Keeping the same object across files", 4.3 (`projects.get`, `RunView`), 5.1

## Owns

- packages/server/src/intake/{stage,collect,store}.ts, packages/api-contract/src/contract/intake/{projects,collect,tables}.ts and the procedures of the same names
  (only what the report of a replacement needs), packages/server/test/intake/{stage,collect,collect-job}.test.ts, collect.slow.test.ts (only if an expectation of it
  names a replaced table), isolation-inputs/intake.ts, docs/ARCHITECTURE.md (the sentence on this, if there is one), docs/DECISIONS.md

## Do not change

- `packages/intake/**`, `packages/intake-files/**` (other tracks'); make nothing under
  `packages/server/src/intake/sources/` and no file `sources.ts` in `packages/server/src/intake/` (track TIMPV1).
- `procedures/files.ts`, `procedures/csv.ts`, `procedures/csv-import.ts`, `jobs/file-jobs.ts`, `jobs/records-import.ts`,
  `files/detect.ts`, `adapters/object-store.ts`, `adapters/scan.ts` of `packages/server/src`; `packages/records/src/store/history.ts`.
- `docs/contracts/**`, `**/test/contract/**` (no frozen clause changes; if one seems needed, report BLOCKED);
  `apps/**` and every other screen (builder rule 16).
- The other files of `packages/server/test/isolation/intake-cases/`.

## Interfaces

**Which table a new one is**, for the reader `tables` (every caller that names its key itself is as before):

1. A known name **and** the same columns (`signatureHash(tableSignature(…))`): the same table.
2. A known name and other columns: the same table only if the new one comes from a file of **the same file name** as the known table's source **and at least half of the
   known table's columns** are among the new one's by name (compared as the signature compares names). Exactly half counts. The file name is the one the person gave, compared as text; it is
   never a path, a key or a name in SQL.
3. An unknown name whose signature is that of exactly one table: that table, as today (`contacts-december.csv` after `contacts-november.csv`). None or two: a new table.
4. Otherwise a table of its own: `Sheet1_2`, the next number that no table of the project and no other table of this collect has. The person sees that name too, so that two tables can be told apart.
   Look for the same case first among the numbered ones: `companies.xlsx` read again must find its own `Sheet1_2` by rule 1 or 2, not make `Sheet1_3`.

A table whose source file was removed or is unknown has no file name: rule 2 then never holds. Which of several candidates wins must be fixed and written down: same columns before file name, then the
lowest `object_no`; a key this collect has taken is never a candidate. `placeOf` alone decides, for `beginObject` and for `replacedBy` (the limits) alike.

**Every replacement is said.** The result of the collect names each table it replaced: `{ table, by: 'signature' | 'file_name', rowsBefore, rowsAfter }`, `by: 'signature'` for the rules 1 and 3. The same
file collected again counts too. It is kept with the run in a place that exists (`progress` while it runs, `counts` at the end; correction 5 allows names of tables, numbers and codes) and `RunView` answers
it, as an additive member. A collect cut and gone on names each replacement once, with the rows of before the collect, although the old rows are gone by then. At most 200 are named, and the number of all of them always.

**If this needs a migration after all, write `STATUS: BLOCKED` with the reason**; the chain session wants to know first.

**Rule 14.** Names are compared with what `@erp/intake` exports; no second way to normalize a header.

## Done when

- `pnpm test packages/server/test/intake/stage.test.ts packages/server/test/intake/collect.test.ts packages/server/test/intake/collect-job.test.ts` passes, with: contacts and companies, both `Sheet1`, both
  kept and both whole; companies read again finds its own table; november and december, replaced by signature and said; the corrected `contacts.xlsx` with one more column, replaced by file name and said; two different
  `export.xlsx`, both kept; exactly half of the columns, and one fewer; a `Sheet1_2` that is already there; within one collect as before; a collect cut between the emptying and the end says the right row counts; a
  removed source; the limits (`replacedBy`) agree with what is written in each of these cases
- A run that was cancelled or failed after its first workbook: the next collect, with the second workbook of the same sheet name, keeps both (review of S06d); the row checks that review added
  (`object_stale` when a table holds another number of rows than the run wrote) still hold
- Every one of the first five cases fails when its rule is taken out (tried, and said in the report)
- `node autobuild/steps/timps1-gate.mjs cases 1 11` exits 0; `ERP_SLOW_TESTS=1 pnpm test packages/server/test/intake/collect.slow.test.ts` passes
- `pnpm test packages/server/test/isolation/procedures.test.ts packages/server/test/isolation/jobs.test.ts packages/api-contract` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- docs/DECISIONS.md has a line `- TIMPS1S06e:` that names Q40.106 and part-40-core section 3 as corrected, decided by the chain session
- The report holds `For the screens:` (the exact form of the answer) and the `Verify:` line

## Out of scope

- A person joining or parting tables by hand; screens; the limits of a file (TIMPS1-F1); documents (TIMPU) and connected sources (TIMPVW).

## Your full run and the gate

The gate does not run the whole `pnpm verify` (it takes 1,150 to 1,370 s here; `autobuild/CHAIN_C.md`
difference 8). It runs the checks named in "Done when" and typecheck, lint and check. You run the whole one
yourself, once, after your last change of code:

- `pg_ctlcluster 16 main start`, then `pnpm verify` in the background, to its end.
- At its end, before any `--only` run empties the folder:
  `cp .tmp/verify/vitest.json .tmp/timps1-verify-TIMPS1S06e.json`.
- One line of your report: `Verify: exit 0 in <s> s`, with the seconds measured. No other form is accepted and no failing
  file is excused. A test outside this track that fails only under load: run it alone, then the whole run once more, report both.
- `node autobuild/steps/timps1-gate.mjs added TIMPS1S06e` reads from that copy what your new test files cost. Write its line into the
  report: `Added to verify: <s> s`. Keep it small: set up once per file, few rows, long measures in `*.slow.test.ts`.
- `node autobuild/steps/timps1-gate.mjs verify TIMPS1S06e` tells whether the gate will accept it: the line, the copy with
  `success: true`, and no code changed after the run.
- **A reviewer who changes no code** does not run the whole `pnpm verify`: the tests of "Done when" and the three `--only` phases
  are enough. **A reviewer who changes code** runs it again to its end, refreshes the copy and the two lines above.
