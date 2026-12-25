# TIMPU1S06 · Word: review

Five problems found and fixed, each with a case in `test/word.test.ts`. Changed: `packages/intake-docs/src/word-story.ts`, `src/word.ts`, `test/word.test.ts`, two lines `- TIMPU1S06 (review):` in `docs/DECISIONS.md`.

## Found and fixed

1. **Medium: a visible header could be left out as hidden.** The type of a header was kept once per relation. A part that one section names for all pages and a later one for its first page counted as "first page" only, so without `w:titlePg` its text was left out and counted in `hidden_text`. Each part now keeps all the pages it stands on.
2. **Medium: a header nobody sees was given as a line (D8).** One section with `w:titlePg` made the first-page headers and footers of all sections count as seen. Now a first-page part is seen only when a section with `w:titlePg` has it, its own or the one of a section before.
3. **Medium: a hard space at the end of a `w:t` was lost.** Without `xml:space="preserve"` the text was cut with `trim()`, which takes hard spaces too: `5`, hard space, `kg` over two runs came as `5kg`. Only the white space of XML is cut now.
4. **Low: text boxes in a hidden VML group were given as lines.** `visibility:hidden` was looked for on a shape, not on the `v:group` around it.
5. **Low: a wrong sign for the font Symbol.** Its characters at `"`, `$` and `'` are mathematical signs, but were given as those letters, so one could come out as a dollar. They leave a space now, as other signs without a counterpart do.

Problems 1 to 5 were each seen with the code as it was before the change.

## Seen and left

- A field that begins and never ends (a damaged file, or one whose end alone is marked as deleted) hides what follows it in the same part. It is counted in `hidden_text`, so it is not silent.
- A table with merged cells in every pair of rows is not cut into pieces: 13,500 rows of 4 cells took 3.7 s and 488 MB in the reading process, of 5 s and 512 MB. It is read whole here; on a slower machine it can end as `time`. Smaller ones are far from the limits (6,000 rows: 1.5 s, 311 MB). For TIMPU1S11.
- 1,900 headers in one file take 2 s, because the list of the zip is gone through for each part.
- `w:vanish` in both a paragraph and a character style: by the format the two cancel out; the brief says the nearest one decides, and the code follows the brief.
- The design gaps and deviations in the builder's report are right as described. The parser getting only a body this package wrote is stricter than the brief, and no part of the file reaches it.

## Checked without a finding

- The zip: counting while unpacking, the list at the end against the entries as they stand, sizes that lie, two entries of one name; the bombs stay under 300 MB in their test.
- Elements counted over all read parts before anything is kept; depth; `<!DOCTYPE`; XML cut off; errors hold no text of the document.
- Styles: order, circles, defaults; shading from the run to the table; tracked changes; fields; comments and `altChunk`.
- Tables: columns after spans both ways against the parser's own rule, a merge that a wider cell ends, rows and cells in content controls, a table cut exactly at its last row, also with text or another table behind it.
- `src/give.ts` and the changed `src/html.ts` do for HTML what the code did before; the HTML and e-mail tests are unchanged.
- No made-up document and no expected file changed. No file was copied. No frozen contract file changed.

## Commands, after the changes

- `node autobuild/steps/timpu1-checks.mjs guard TIMPU1S06`: exit 0, `nothing out of bounds`
- `node autobuild/steps/timpu1-checks.mjs tests TIMPU1S06`: exit 0, `Test time: 19.0 s of 100 s for 12 files`
- `pnpm test packages/intake-docs`: 707 tests in 12 files passed; `word.test.ts` alone: 104 tests, 3.0 and 3.4 s in all (limit 4 s)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- `node autobuild/steps/timpu1-checks.mjs report TIMPU1S06`: exit 0 (run before this file was written)
- Full `pnpm verify`: not run by this review. The gate note asks for it only when a review changes a file outside `packages/intake-docs`, `docs/` and `THIRD_PARTY.md`; none was.
