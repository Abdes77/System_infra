# TIMPVAS03b · The list of files

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named under "Done when", every case of the kit with the whole fake, none failed, skipped or todo, the figures of KIMP20 to KIMP22, all tests of sources and connectors, a type check of the test files, and the three phases. Run them as the gate does, two at once:
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then `node tools/verify.mjs --only check`. Run the gate's `tsc` line too.
No full `pnpm verify` here: the run at the end of TIMPVAS04 covers this step's files on one commit with those of TIMPVAS03a, TIMPVAS03 and TIMPVAS04a (order 159). Say so in the report. What may run beside this step stands in the gate note of TIMPVAS03.

**Reviewer.** You did not see the work; try to lose a file, or a whole table or base, without a word: a page over the answer limit, sizes that are lowered and refused, a table that goes between two stages, a table or base that is always slow or odd, a stop after every page. Run the step's tests even if you change nothing, plant faults of your own and see red, and list in the review what you ran and what you read.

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
- in packages/server/test/intake/sources/airtable.test.ts only what says that there are no files yet: the line `const { files: _files, ...fake } = airtableFake` with its comment (the kit is `sourceCases(airtable, airtableFake)`, and the token entry and the small helpers take the whole fake too), and in the describe `registered` the title and the list of the test that wants `files` to be undefined
- repairs of airtable-cells.ts, the fake and their tests, each named in the report; `- TIMPVAS03b:` lines in docs/DECISIONS.md (at least: what `files` costs, that it has no pace, that a file may be listed twice under one id, and the notices a caller must show)

## Do not change

define.ts, run.ts, cells.ts, wait.ts, kit.ts, cases.ts, other sources, types/airtable.ts, `connectors/call.ts`, `registry.ts`, `oauth/`; what `objects`, `fields` and `read` do.

## Interfaces

Every attachment of every table, at most 2 calls a page. Cursor, strict JSON, ids and offsets only: `{ n, at, left, last?, base, tables, table, fields, row, size, tries }`; a stage with nothing to give answers an empty page with the next place.
- **Stage 1**, a base: `import_bases`, then `import_tables` of the first base left: its tables with attachment fields. `last` as in `objects`: if the page of bases now ends elsewhere, `cursor_expired`, else the files of a base would be missing without a word.
- **Stage 2**, a new table: `import_tables` for the ids of its attachment fields (lookups of attachments are not listed: they are files of another record), then its first `import_page`, at size 100 and `tries` 0.
- **Stage 3**: `import_page` with `row`, the vendor's offset.
- **An item**: `id` `<base>:<table>:<record>:<attachment>` (links end after 2 hours, so TIMPF asks the record again), `object` the object key.
- `fields` in the cursor takes every id `airtableFields` takes (up to 200 characters, no `:`), not only `fld…`: a narrower pattern would refuse our own cursor each time.

**One base or table never hides those after it.** Only a refusal of `import_bases` and the codes of the whole connection (`signed_out`, `connection_off`, `rate_limited`, `quota_spent`) end the question. Everything else is left out, counted, and the next one comes; what was given before stays.

| What goes wrong | What `files` does |
| --- | --- |
| the tables of a base | as `objects` counts it: `base_not_readable`, `base_too_large`, `base_unavailable`, `base_gone` |
| a table is 403, 404 or not in its base; `import_page` is refused, odd, or has no body (never the end of a table) | `table_not_readable` |
| `import_page` is `too_large` (100 records over 4 MiB: long text is enough), or `unavailable` **without** a status (over 6 s; only `readSlice` lowers a size by itself) | no items, the same place, half the `size`, `tries` 0; at size 1 `table_too_large` or `table_unavailable` |
| `import_page` is 5xx | `table_unavailable`: worth asking again |
| 422 or 400 with `row` | `tries` + 1, the **same table** from its first page with the same `size` (after a lowered size that is all it needs); at the third time `table_not_readable`. Its files may come twice, under the same ids: a line for TIMPVW |
| more than 1,000 files on a page | no items, the same place, half the `size`; when the page has **one record**, the first 1,000 and `files_left_out` with the count |
| an attachment without an id, or a value that is there and no list | `file_broken`; `attachmentsOf` gives none and says nothing today, so it answers `{ files, broken }` |
| 422 or 400 of `import_bases` with an offset; a cursor that is not ours | `cursor_expired` |
| `import_bases` without a body after the first page | `bad_answer` |

**Its place** uses the helper of TIMPVAS03 with the limit 200,000 for `n`; its text is measured after it is written, over 65,536 characters it is `bad_answer`. Known limit, in the head: `n` counts all tables together, so a table read one record a page can use it up.
**No pace.** `askSource` does not wait, so two pages of `files` may follow at once and pass Airtable's five calls a second for one base. `run.ts` is closed; the head of the file says this already, and what it lacks is the cost: `files` makes as many calls as reading all tables once more.

## Done when

- `sourceCases(airtable, airtableFake)` passes, every standard and attack case, and every case of `SOURCE_CASES` and `EXTRA_CASES` through `runCase` with the whole fake, its `entries` reversed and `Figures` of its own; `missing`, `repeated`, `badRequests`, `badBuilds`, `found` 0 in both, and in `.tmp/intake-sources/airtable.json` `stops` at least `pages`
- describes of airtable-files.test.ts: `files` (all of them, stopped after every page; more than 1,000 on a page; one record with more, also as the last page of a table; an attachment without an id and one that is no list are counted), `sizes` (a page over the answer limit, and one that never comes in time, in the middle; at size 1 the table is counted and the next follows; the refused smaller size with `offsetPerSize`: whole), `offsets` (422 and 400 with an offset at stages 1 and 3; a table whose offset always dies is started three times, counted, and the next tables come: the calls are counted too), `gone` (one line for each row of the table above, at each stage it can happen: the others still come; a base that leaves a page of bases with a next one is `cursor_expired`), `cursors` (`n` over its limit; two offsets that take turns; the longest cursor one under and one over 65,536; no name of the customer in any),
  `pace` with the test `known gap: files without a wait passes five a second (turn round when repaired)`, its comment naming TIMPVW and what is right then (`perSecond: 5`: a loop without a pause is refused, the same loop with the wait TIMPVW must add is not)
- airtable.test.ts has no fake without files any more; the report has the figures, of both entries; the three phases pass

## Out of scope

The bytes of files (TIMPF); a change of what TIMPVAS03 built, but for a repair with a test.
