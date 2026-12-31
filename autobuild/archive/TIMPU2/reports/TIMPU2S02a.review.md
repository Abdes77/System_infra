# Review of TIMPU2S02a · Pieces and the request

One problem fixed, one missing test added. No frozen contract file was changed and no file was copied from elsewhere.

## Fixed

1. **Minor, correctness: one long found table could hide all others from the opening turn.**
   A document read in several calls gives a long table as several `FoundTable` entries of the same `number` (`continues`), and TIMPU2S05 treats those as one table. `buildOpeningRequest` counted entries, so one table in ten parts filled the "first 10 found tables". The model would then not see the columns of the next table, and entries of that kind would not be joined to it.
   Now each `number` counts once (`packages/server/src/intake/documents/request.ts`), with a test in `request.test.ts` and a line in `docs/DECISIONS.md`.
2. **Test only:** the decision that a nearest heading over 300 characters is left out, and not replaced by an earlier one, had no test. Added to `request.test.ts`; the code was right.

## Seen and left as it is

- `halve` gives `null` when one half would hold only white space (the builder's recorded deviation). Such a piece cannot be split and could end as `unread`. The Word, HTML and plain-text readers of `@erp/intake-docs` give no blank lines; I did not follow the PDF reader to its end.
- A run of white-space lines that would be a piece alone is in neither `pieces` nor `over`. The brief asks for two things that cannot both hold; the choice is recorded and loses no text.
- A header line is found by the names standing anywhere in the line, also inside longer words, as the brief's wording allows. With short column names (`st`, `kr`) an ordinary row can be taken for the header line. It costs only a less useful context line.

For TIMPU2S04:
- `buildOpeningRequest` cannot tell which pages were agreed to from its input: pass only found tables of the chosen pages.
- The names of found columns go into the opening uncut. `@erp/intake-docs` allows 500 columns in a table and sets no length for a name, so the opening can be much larger than its 6,000 characters of lines.
- When no header line is found, `buildExtractRequest` searches all earlier lines for each of 5 tables. Measured at the end of a document: about 10 ms a request at 4,000 lines, 33 ms at 20,000 and 280 ms at 200,000 lines of one character.

## Checked

- The brief against both source files: limits, page and text cut-off, heading rule, ids, halving, opening, the three parts of the user text, order and marking of `shown`, context, one-for-one replacement of characters.
- Both system texts: the SHA-256 computed from the brief equals the two hashes in `request.test.ts`.
- Injection: tags, line breaks, control characters and lone surrogate halves in lines, table names and column names. No file name, page number, box or found cell is sent.
- The tests assert real results; none is weakened.

## Commands

All of this step's checks from `autobuild/plan.json` exit 0 after the code change: 79 tests passed; typecheck, lint and check ok. `check` was run again after the `docs/DECISIONS.md` line and is ok. The last check, on the full verify, passes because the step's commit exists. The full `pnpm verify` was not run, as the brief tells the reviewer.
