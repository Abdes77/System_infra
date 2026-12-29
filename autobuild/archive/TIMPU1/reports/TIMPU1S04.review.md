# Review of TIMPU1S04

## Found and changed

1. **Medium: wrong cells from prices with a decimal comma** (`src/text.ts`). The rule against the comma of a price only saw one to three digits after a space or a currency sign. Under a header such as "Fika,pris" these became tables with the price cut in two (seen by running the reader): "Soffa 1234,50", "Bulle 2,-" (also without a header), "Bulle kr2,50", "2,50 Bulle". They stay lines now; "2,50" alone in a line is still two cells. Seven cases in `text.test.ts`, a line in `docs/DECISIONS.md`.
2. **Medium: a table inside every limit was cut** (`src/text.ts`). The guard on the length of a block counted separators and allowed one for each cell; a two-column table in a frame of `|` has three for two. 205,000 rows with 4,920,000 characters lost their last 1,296 lines, with `text_cut`. The guard now allows for them. Test with 190,000 rows and a smaller `maxChars`.
3. **Low: text over `maxChars` in a later call** (`src/collect.ts`). With a smaller `maxChars` than the calls before had used, the room was negative, and a long line was given up to that many characters before its end instead of not at all. It matters first for the PDF reader. Test added.
4. **Low: a one-column list over a Markdown rule** ("bread|", "-|-", "milk|") became a table with an empty second column, because the rule counted as something in it. Test added.

## Seen and left

- After a blank line, or a line of only tabs (an empty row copied from a spreadsheet), a new block begins. When the same list goes on there without a header, its first row becomes the names of the columns of a second table. This follows from the block as `docs/DECISIONS.md` defines it and from the reported gap "a text table without a header". A rule that is right for one list in groups loses real second tables, so it is a decision for the chain. Until then the caller must show the names to the person, as the report says.
- A PDF that begins with a UTF-8 byte order mark is not recognised as a PDF: it answers `unknown_format`, or is read as text when nothing in it is binary. From reading the code, not run.

## Checked without a finding

- The first checks of `readDocument`, their order, and that no process is started for them; closing the process on every path; `resume` of a wrong shape and for a text.
- `core.ts` is not exported; `shapes.test.ts` has only the new name; `detail` holds only the name of an encoding.
- `kind.ts` against the brief's list; header lines, tags, marks and NUL bytes; column names; `continues`, items and cells of the collector against what the parent counts.
- No expected file of the made-up documents, no frozen contract file and no file outside the step was changed by the step or by this review. Nothing was copied, so `THIRD_PARTY.md` needs no row.

## Commands, after the changes

- `timpu1-checks.mjs guard`, `tests` (10.1 s of 100 s for 9 files; `kind.test.ts` and `text.test.ts` 3.0 s together) and `report`: exit 0.
- `tools/verify.mjs --only typecheck`, `lint`, `check`: exit 0.
- The full `pnpm verify` was not run: the review changed only `packages/intake-docs` and `docs/`, and the gate note asks for it only beyond those.
