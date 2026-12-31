# Review of TIMPVAS03b · The list of files

No fault found in the code: `airtable.ts` and `airtable-cells.ts` are as the builder left them. Two tests were
missing for rules of the brief, and one thing a caller must know was not written down.

## Found and changed

1. **Low, missing test.** Nothing went red when `tries` was not set back to 0 after a halving. With offsets bound to
   their size, a table that needs three smaller sizes would then be left out though it can be read. Test added in
   `sizes`: "counts the starts of a table anew for each size ...". The helper `heavy` of the test file now makes only
   answers with status 200 too large; it also blew up refusals, which hid the refused offset.
2. **Low, missing test.** Nothing went red when a table whose `fields` are no list was dropped without a notice while
   its base is listed. Test added in `gone`.
3. **Low, missing test.** The brief names a base or table that is always slow; only 5xx was tried for the tables of a
   base. Test added in `gone`: the tables of a base never come in time, at stage 1 and at stage 2.
4. **Low, a line for TIMPVW.** A table that is started again counts `file_broken` and `files_left_out` of the pages
   read before a second time, so these counts can be too high (never too low). Line `- TIMPVAS03b (review):` in
   docs/DECISIONS.md. Not repaired: the cursor would have to carry the counts.

Files changed: `packages/server/test/intake/sources/airtable-files.test.ts`, `docs/DECISIONS.md`. No frozen contract
file, no copied file, no dependency.

## Tried

- **A model with an oracle** (outside the repository): 6,000 random vendors, 801,853 pages, `files` called directly
  with a made-up `ctx`. Bases and tables that are refused, 5xx, slow, too large, odd, without a body, with 1,001 tables,
  gone or lost only at the second look; pages too large or slow over a random size; offsets that die once or always, or
  are bound to a size; records with up to 1,300 files; broken attachments; codes of the whole connection in between, the
  same cursor asked again. Every file was listed or its table, base or number was in a notice; no table was counted
  twice; at most 2 calls and 1,000 files a page; every list ended. 0 wrong. It does not go through `askSource`.
- **41 planted faults** against `airtable-files.test.ts`: 39 were red with the tests as they were, the two of points 1
  and 2 were green and are red with the new tests. Among them: timeouts not halved, 5xx halved, two or four starts, 400
  not restarted, restart at the full size, no body taken as the end, a lost table that ends its base or is not counted,
  `last` dropped, the next page of bases dropped, only `fld` ids, lookups listed, no page count, size or fields carried
  to the next table, a record without an id skipped, codes of the connection swallowed.
  The first five were planted in the working tree, the rest by a transform when the module is loaded; the source is
  equal to HEAD again (`git status` shows neither file).

## Run, one after the other, after the last edit

- The gate's test command (sources and connectors): exit 0; 1,846 tests in 36 files, all passed, none skipped or todo.
  `airtable-files.test.ts` 56, `airtable.test.ts` 143, `airtable-cells.test.ts` 119, `airtable-connector.test.ts` 86,
  `airtable-fake.test.ts` 46.
- Figures of the sign-in: rows 485, missing 0, repeated 0, pages 8, stops 16, requests 581, badRequests 0, badBuilds 0,
  planted 3, found 0. The describe `token entry` passes again by itself (42 tests), with its own check of the figures.
- The gate's text checks, its `tsc` line and its check of files outside the track: exit 0.
- `node tools/verify.mjs --only typecheck`, `lint`, `check`: exit 0 each (one by one, not two at once, for memory).
- No full `pnpm verify`: the run at the end of TIMPVAS04 covers this step (order 159).

## Read

The brief and the "Interfaces" of TIMPVAS03; the builder's report; the whole diff; airtable.ts and the connector whole;
`attachmentsOf`, `airtableRow`, `airtableFields`; run.ts (calls, codes, judges, `askSource`); answer.ts; the answering
part of the fake; airtable-files.test.ts whole; where the kit goes through `LISTS`. Not read: the report of TIMPVAS03 (its
review was not there yet).

## For the orchestrator

`files` asks the member `objects` for the next base and reads its cursor (`at`, `left`, `last`). If the review of
TIMPVAS03 changes `objects` or that cursor, run `airtable-files.test.ts` again on both together.
