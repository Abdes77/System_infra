STATUS: DONE

# TIMPU1S06 · Word

`packages/intake-docs/src/word.ts` reads a `.docx` in the reading process: headings, paragraphs, list items and tables with their merged cells; headers, footers, notes and text boxes as lines; deleted text left out; what nobody sees left out and counted. `src/word-file.ts` counts what the zip unpacks to, `src/word-xml.ts` goes through the XML and counts its elements, `src/word-look.ts` holds styles and the rules of hidden text, and `src/word-story.ts` writes what is seen again as a small Word body. `officeparser` reads only that.

## Done when

1. `test/word.test.ts` covers the listed cases. `pnpm test packages/intake-docs/test/word.test.ts`: `Tests 100 passed (100)`; 2.9, 3.2 and 3.9 s in three runs of the whole package (limit 4 s).
   - Structure: headings by style name, by a style they are based on and by outline level; lists directly and by style; spans both ways with places, a row that begins later, a cell under a merged one; a table in a table (three deep), a layout table, one column, one row, a table of 1,300 rows that goes to the parser in two pieces.
   - Tracked changes: deleted, inserted and moved text, a deleted row and cell, a property hidden only before a change.
   - Hidden: 39 files with one hidden word each (`HIDDEN`), among them a style two levels up, a circle of styles, the defaults, a table style, the paragraph mark, under 2 points, white, a comment, an `altChunk` with text; 28 files whose text must stay (`SHOWN`), among them `w:val="false"`; white text in a shaded header row kept.
   - A header, a footer, a footnote and an endnote as lines, each part once; hidden runs in a header and in a note are not in them.
   - 299,999 elements are read; 300,001 (in one part and over two) and 1,500,000 are `too_large`. 2,000 entries are read, 4,000 are `unpacked_too_large`.
   - Archives past the limit, each in a process of its own, all `unpacked_too_large`; peak `VmHWM`: past the limit 168 MB, one that says it unpacks to 1,000 bytes 198 MB, one with the bomb in a part nobody needs 198 MB (limit 300).
   - Zips cut at four places, two entries of one name, an entry that is not listed, wrong sizes, no main part, XML cut off: `corrupt`. A plain zip and a workbook: `unknown_format`. A file LibreOffice saved with a password: `encrypted`; the same compound file with that entry renamed: `unknown_format`.
2. Every made-up document of format `docx` (clean-07, clean-08, text-11 to text-15): no wrong cell; both `clean` ones equal the expected tables and places. `clean-07` saved again by LibreOffice is `test/fixtures/clean-07-saved-by-libreoffice.docx` (6 kB) and gives the same table and places.
3. The gate commands, each `exit 0`:
   - `node autobuild/steps/timpu1-checks.mjs guard TIMPU1S06`: `timpu1 guard: nothing out of bounds`
   - `node autobuild/steps/timpu1-checks.mjs tests TIMPU1S06`: `Speed start: 129 ms`, `Test time: 16.0 s of 100 s for 12 files`
   - `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: `verify: ok`
   - `pnpm verify`: `Test Files 1414 passed | 26 skipped (1440)`, `Tests 51444 passed | 46 skipped (51490)`, `exit 0`; its JSON is `.tmp/timpu1-verify-TIMPU1S06.json`. No process was left running.

Verify: exit 0 in 1346 s

Rule 14: no new package and no copied code, so no row in `THIRD_PARTY.md`. Used, all installed: `officeparser` (MIT) for the document, `fflate` (MIT) for the zip, `htmlparser2` (MIT) in XML mode for hidden runs and styles, `file-type` (MIT) for the kind. The compound file is searched for the one entry name in 10 lines; no package was looked for on the registry for it.

Deviations:
- The new archive holds content types, one relation and one main document, not copies of the headers, notes, styles and numbering. Headers, body, notes and footers stand in that one document in the asked order, with their styles already applied. Why: nothing of the file's own XML reaches the parser, and it knows a heading only by an English style id.
- `decompressionLimits.maxXmlElements` is twice `maxElements`: the file's own elements were counted before, and a list item in a cell can take more elements in the new document than in the file. `maxTableCells` has no counterpart in `DocLimits` and gets `maxElements`.
- `src/html-table.ts` changed beside `src/html.ts`: a cell may name its column, and the sign between the lines of a cell is given. The shared part taken out of `html.ts` is `src/give.ts`. The HTML and e-mail tests are unchanged and pass.
- `src/core.ts` has, beside its entry, the answer `encrypted` for a protected file (one line), so `src/kind.ts` stays as it is.
- White text in a table is kept only when its table style shades something. The brief says "no table style applies"; nearly every table has a style that shades nothing, and white text there is not seen.
- 12 choices are in `docs/DECISIONS.md` (`- TIMPU1S06:`).

Design gaps (nothing changed for them):
- The brief hides a run when only the mark of its paragraph is `w:vanish`. LibreOffice shows such text, and by the format the mark's properties are its own. It is counted in `hidden_text`, so it is not lost in silence.
- Not detected as hidden: what a table style says of its first row or column alone, letters scaled to 1 %, text moved off the page, a transparent fill of letters (`w14:textFill`), theme colours other than white and black (then the colour the file names beside it counts). White text on a dark page background or over a picture is taken as hidden, although it is seen.
- `Unzip` looks for the start of the next entry inside of packed data when the sizes stand behind an entry (Google Docs). By chance such a mark can stand in the data, about once in 1,400 MB; that file would be `corrupt`.
- `file-type` does not know a Word file whose entries carry zip64 sizes; it is `unknown_format`. Word does not write such files.
- The largest table within the limits tried (14,900 rows of 4 cells, 253,000 elements) took 3.6 s and 292 MB of the 5 s and 512 MB; a table of that size with merged cells in every row is not cut into pieces and needs more.

Skipped: none.
