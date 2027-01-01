# Review of TIMPUS03a · Exact reading, in slices

Two problems found and repaired, one point left open for the session. No frozen contract file changed, no path the builder was not allowed to change was touched, no file was copied.

## Repaired

1. **MUST: a reader could be asked for the same for ever.** A slice that finds a `position` asks for the same answer again. When that answer now held nothing more to write
   (example: the first answer had 100,001 lines and a `resume`, the slice ended behind the first part, the second answer has 100,000 lines), `position` was never cleared
   and `resume` never moved on: every slice ended `again` after 0 s, without end. Reproduced with the scripted reader: the run was still `running` after five more slices.
   - Now `corrupt`: `writeAnswer` in `packages/server/src/intake/document-collect.ts` ends the source when nothing is left to write and `position` still stands.
   - Same cause, less serious: a repeated answer was compared by pages and heads of tables only. One with other lines in a part that is already written, or without the row that is
     next, was taken: the document ended `staged` with lines or rows missing. `follows` now compares the number of lines and the last line of each written part, and the next row has to be there.
2. **SHOULD: no limit over all calls for what has no characters.** The limits of the port hold for one answer. Over up to 500 calls only the characters of lines and the rows were added up.
   Lines without a word, notices, and names of tables and columns counted against nothing, not even the project's bytes: 500,000 empty lines a call would come to gigabytes in `intake_document_parts`.
   - Now `corrupt` above 1,000,000 lines, tables, columns and notices together, or 10,000,000 characters of names, over all calls. That is twice what one answer may hold, so a true document should not meet it.
   - `documentSoFar` in `packages/server/src/intake/document-store.ts` answers the number of lines of a part for this.

Tests: six new cases in `packages/server/test/intake/document-collect.test.ts` ("cut and asked for the same again…", "over all its calls…"). All six fail on the code as it was handed over and pass now.
Two lines in `docs/DECISIONS.md`.

## Open, not changed

- **`bodies_differ`.** `TIMPU-common.md` says no table is made from text marked so; this step's brief speaks of marked lines only. The reader marks no line for it, it gives one notice for the message.
  So a table of an e-mail whose two bodies say different things is staged, and the notice `bodies_differ` stands at the source. I left it, because the design says the notice does not tell which body is true,
  and that which one is read stays as it is. Whoever builds the pages (TIMPUS11 shows the notice) should know that such a table can be loaded.
- That a call ends after 14 s is kept by nobody here: one that hangs is let go when the run is cut off at 20 s, which counts as a failed attempt of the job. TIMPUS10 has to end the call itself.
- Names of tables and columns from a line that is perhaps hidden: the server cannot see it in the answer, as the builder says. By reading, the parsers for PDF and HTML keep marked lines out of tables, header included; I did not try it with a real file.

## Checked and found right

- By reading: `later`, `away`, `short` and their counts; the first-work rule; 18 s before the bytes are fetched; `deadline`; the comparison of the document in every commit; `beginDocument` only for an `uploaded` source;
  `taken` and tables found again; `stale` tables; limits; the end of a source; tenant and project in every new statement; audit entries, `cursor` and `progress` without text or names.
- By attack: a `resume` nested 8,000 deep is taken by the database, so it does not end the run.
- The tests of the step assert what they claim. The changed expectation in `document-reader.test.ts` is the rounding the brief asks for.

## Run after the repairs

- `timpu-gate.mjs tests` with `document-collect`, `document-reader` and `document-store`: 3 files, 179 tests passed.
- `timpu-gate.mjs tests` with the second list of "Done when": 33 files passed, 1 skipped; 575 tests passed, 3 skipped (as in the builder's report).
- `timpu-gate.mjs outside`, `fences`, `phases`: ok.
- Not run: the whole `pnpm verify`. The builder's run was green, but on the code before these repairs; by `TIMPU-common.md` the session makes it again (`timpu-gate.mjs wait TIMPUS03a`).

## Added by the track session (1 January 2027)

The repairs were applied from the hand-over patch on main 2efc83bb8f, merged inside the open step. Whole verify, first run (31 December, 21:46 to 23:08 UTC): exit 1, 175,856 passed,
3 failed, all in `packages/server-admin/test/lifecycle/archive.test.ts`, which is red on plain main from 22:00 to 24:00 UTC on the last day of a month (order 1297), not changed by this track.
After 00:00 UTC that file alone is green, and so is the second whole run on the same code (exit 0).
