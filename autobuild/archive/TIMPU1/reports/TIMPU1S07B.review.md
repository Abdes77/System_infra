# Review of TIMPU1S07B

Found and repaired, all in `packages/intake-docs/src/pdf/columns.ts` (and an import in `lines.ts`), each reproduced first and given a test in `test/pdf-lines.test.ts`:

1. **Medium: the headings of two columns became one line.** A page printed by Chromium with "Delivery" and "Returns" as `h2` over two columns gave the line "Delivery Returns" and then both columns: a gap of more than 2.5 text heights under a row made it a line of the page. Large rows whose parts begin where the columns do, or stand in their middle, now go into the columns. A large title with a part at each side of the page stays one line.
2. **Medium: numbered lists from right to left in two columns were read across** when the number is a run of its own, and the second number stayed as `.7` in the line. The marks `.1` and `(1` were not known as marks, so their strip counted as a column that is no prose. The same list from left to right was right already.
3. **Medium: scripts written without spaces.** Each Chinese or Japanese sign counted as a word, so a table with cells of 3 signs was "prose" and its rows were torn into columns. A whole Thai phrase counted as one word, so columns of Thai prose were read across. Now up to 2 signs, or up to 6 of Thai, Lao, Khmer and Burmese, are a word (`LINE_RULES.shortWord`, `longWord`).

`docs/DECISIONS.md` has three lines `- TIMPU1S07B (review):`.

Left as they are:

- **Medium, for TIMPU1S08:** a table of 5 rows or more whose every column is text of 3 words or more that fills most of its width ("Long garden hose 1 | kept in the shed") is read column by column. The rule of design 10.1 cannot tell it from prose, and this is short of the brief's "every table's rows are lines". TIMPU1S08 must take such a table out before `pageLines`; the rows of an uncertain one must not go through the split.
- Low: short lines beside each other (two address blocks, a narrow side column of short lines beside prose) are read across, as the builder's deviation says.
- Low: a large first letter over several lines comes as a line of its own at its baseline, between the lines beside it.
- Low: with calls of 1 page, a document whose first page cannot be read is `corrupt`, while a call of 25 pages reads the rest. This is the brief's rule to the letter.
- Low: a made-up page of 1,000 runs, each on a line of its own and moving sideways, takes 1 s, and one of 5,000 takes 8 s. `maxPageMs` ends it as `page_unread`.

Checked without a finding:

- `read-pdf.ts` and `resume.ts` against `parent.ts`, `entry.ts`, `protocol.ts` and `collect.ts`: the state after each page, the last page without `rest`, a killed page before and after the first finished one, a cut document in later calls, a state that was changed, `corrupt` of the first call.
- The tests assert what they claim. The held page and `maxMs` run in real processes, with only the caller's clock moved. No test was weakened.
- 20,000 made-up pages of random runs: every run is given exactly once, no empty line, nothing thrown.
- 14 pages printed by Chromium, read by eye: two and three columns, justified text, lists, Arabic, Thai, Chinese, German, raised text, tables. In the Thai page some letters came as U+FFFD: that is the text the print's font gives (TIMPU1S07), not the lines.
- No frozen contract file, made-up document or expected file changed, no file was copied, no dependency was added.

Commands after the last change to code, all exit 0: `timpu1-checks.mjs guard`, `tests` (28.9 s of 100 s for 14 files, `Speed lines: 1.91 ms a page` with all files at once) and `report`; `tools/verify.mjs --only` `typecheck`, `lint`, `check`. `pdf-lines.test.ts` has 37 tests and took 3.3 s alone.

No full `pnpm verify`: this review changed only files of `packages/intake-docs`, `docs/DECISIONS.md` and this report.
