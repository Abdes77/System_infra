# TIMPVAS03b · The list of files

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named under "Done when", every case of the kit with the whole fake, none failed, skipped or todo, the figures of KIMP20 to KIMP22, all tests of sources and connectors, a type check of the test files, and the three phases. Run them as the gate does, two at once:
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then `node tools/verify.mjs --only check`. Run the gate's `tsc` line too.
No full `pnpm verify` here: the run at the end of TIMPVAS04 covers this step's files on one commit with those of TIMPVAS03a, TIMPVAS03 and TIMPVAS04a (order 159). Say so in the report. What may run beside this step stands in the gate note of TIMPVAS03.

**Reviewer.** You did not see the work; try to lose a file, or a whole table or base, without a word: a page over the answer limit, sizes that are lowered and refused, a table that goes between two stages, a stop after every page. Run the step's tests even if you change nothing, plant faults of your own and see red, and list in the review what you ran and what you read.

## From TIMPVAS01 and its review (this wins where the text below differs)

- A world with `perSecond` or `offsetDies` gets `clock: clockOfWaits(() => s)` from the fake, never `s.clock`: its 200 ms for each request hide a loop that never waits.
- The fake answers a lost base or table with 403 only; Airtable's page of errors also allows 404. Put the 404 in by a fault of your own.

## Outcome

Every attachment of every table can be listed, stopped after any page and gone on with, and nothing that is left out goes uncounted. The kit passes with the whole fake, for the sign-in **and** for the token.

## Read

- autobuild/SPEC.md Q40.267, Q40.270, Q40.271; autobuild/steps/TIMPVAS03.md "Interfaces" (what 403 means, our own cursors, the pace, what lists cost); the report and review of TIMPVAS03
- packages/server/src/intake/sources/airtable.ts, whole; airtable-cells.ts `attachmentsOf`; define.ts (`files`, `SourceFile`, `SOURCE_LIMITS`); run.ts lines 565 to 600 and `askSource`
- packages/server/test/intake/sources/airtable.test.ts, fakes/airtable.ts; kit.ts, the cases that go through `LISTS`

## Owns

- packages/server/test/intake/sources/airtable-files.test.ts (new); the member `files` in packages/server/src/intake/sources/airtable.ts
- in packages/server/test/intake/sources/airtable.test.ts: the kit gets `airtableFake` itself, for both entries, in place of `{ ...airtableFake, files: undefined }`
- repairs of airtable-cells.ts, the fake and their tests, each named in the report; `- TIMPVAS03b:` lines in docs/DECISIONS.md (at least: what `files` costs, that it has no pace, and that a file may be listed twice under one id)

## Do not change

define.ts, run.ts, cells.ts, wait.ts, kit.ts, cases.ts, other sources, types/airtable.ts, `connectors/call.ts`, `registry.ts`, `oauth/`; what `objects`, `fields` and `read` do.

## Interfaces

Every attachment of every table, at most 2 calls a page. Cursor, strict JSON, ids and offsets only: `{ n, at, left, base, tables, table, fields, row, size }`; a stage with nothing to give answers an empty page with the next place. Stage 1: `import_bases`, then `import_tables` of the first base left: its tables with attachment fields. Stage 2, a new table: `import_tables` for the ids of its attachment fields (lookups of attachments are not
listed: they are files of another record), then its first `import_page`. Stage 3: `import_page` with `row`. `id` `<base>:<table>:<record>:<attachment>` (links end after 2 hours, so TIMPF asks the record again), `object` the object key. More than 1,000 files on one page: no items, the same place, half the `size`; one record with more: the first 1,000 and the notice `files_left_out`.
`import_page` answers `too_large` (100 records over 4 MiB: long text is enough): no items, the same place, half the `size`, since only `readSlice` lowers a size by itself; at size 1 the table is left out and counted (`table_too_large`) and the next one follows. The next table begins at 100 again. A 422 or 400 on an offset while `size` is under 100: the **same table** from its first page with half that size (its files may come twice, under the same ids: say so for TIMPVW); at size 1 `cursor_expired`.
Bases are left out and counted as in `objects`; a table that is gone or refused: `table_not_readable`, counted, then the next table. Any other 422 or 400 with an offset: `cursor_expired`, as in `read` and `objects`.
**Its place** uses the helper of TIMPVAS03 with the limit 200,000 for `n`; its text is measured after it is written, over 65,536 characters it is `bad_answer`.
**No pace.** `askSource` does not wait, so two pages of `files` may follow at once and pass Airtable's five calls a second for one base. `run.ts` is closed: the head of the file says so, and TIMPVW waits `maxCalls × minIntervalMs` (1 s) between two pages.

## Done when

- `sourceCases(airtable, airtableFake)` passes, every standard and attack case, and every case of `SOURCE_CASES` and `EXTRA_CASES` through `runCase` with the whole fake, its `entries` reversed and `Figures` of its own; `missing`, `repeated`, `badRequests`, `badBuilds`, `found` 0 in both, and in `.tmp/intake-sources/airtable.json` `stops` at least `pages`
- describes of airtable-files.test.ts: `files` (all of them, stopped after every page; more than 1,000 on a page; one record with more), `sizes` (a page over the answer limit in the middle; at size 1 the table is counted and the next follows; the refused smaller size with `offsetPerSize`), `offsets` (422 and 400 with an offset, at each stage), `gone` (a base or table lost at each stage: 403 and 404, the others go on), `cursors` (`n` over its limit; two offsets that take turns; the longest cursor one under and one over 65,536; no name of the customer in any),
  `pace` with the test `known gap: files without a wait passes five a second` (`perSecond: 5`: a loop without a pause is refused, the same loop with the wait TIMPVW must add is not)
- the report has the figures, of both entries; the three phases pass

## Out of scope

The bytes of files (TIMPF); a change of what TIMPVAS03 built, but for a repair with a test.
