STATUS: DONE

Verify: exit 0 in 1557.3 s

The run began 2026-12-22T21:21:52Z, after the last change to any file of the step. All 1,505 test files passed; 56,243 of 56,291 tests passed, 0 failed, 48 were skipped,
none of them in this package. The result is copied to `.tmp/timpr-verify-TIMPRS04.json`. It was the only full run of this step. It took longer than the 1,150 to 1,370 s
the brief names, as in the steps before; no limit was touched.

## Done when

1. The checks exit 0, run again after the full run.
   - `node autobuild/steps/timpr-checks.mjs tests 4`: `timpr tests: 659 tests pass`; `test/xlsx.test.ts` calls `describeCases('xlsx')`
   - `... frozen`: `timpr frozen: ok`; `... surface`: `timpr surface: ok`; `... shared`: `timpr shared: ok`
   - `... bundle`: `timpr bundle: 11 packages load and run bundled`
   - `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `pnpm check:licences`: `licences ok: 827 packages`.
2. Own tests, `test/xlsx.test.ts`, 181 with the cases.
   - Tricks of 3: repeated and falling rows and columns, cells and rows without a number, numbers behind a character reference or a prefix, empty rows between and above,
     empty trailing cells, padding by a late column, each limit at and one over it, and a scan that stops before the broken rest of the sheet.
   - Tricks of 4: `<!DOCTYPE` in UTF-8, in UTF-16 both ways without a mark, across two pieces, in a part that is not read; a long shared text counted for every cell and cut once.
   - The rebuilt archive holds exactly three parts, stored; a sheet with a formula, styles, an error and merges reaches it without them. 300 random sheets come back as the same grid.
   - Dates: 21 serials in both systems (0, 1, 59, 60, 61, the last day of each and one after); 7 of elapsed time; 12 ISO dates; built-in formats and 33 codes, by kind.
   - Memory, in a process of its own; the test allows less than 200 MB:

     | Workbook | Ends as | Peak raised by |
     |---|---|---|
     | row 4,900,000 in one column, 180 bytes of XML | read, 1 row | 2 MB |
     | row 3,000,000 in three columns | `too_many_cells` | 1 MB |
     | one text of 100 MB | `corrupt` | 31 MB |
     | one tag of 6,000,000 attributes | `corrupt` | under 1 MB |
     | the same with `<` in some values | `corrupt` | 113 MB |
     | 100,000,000 shared texts without a letter | `too_many_cells` | 108 MB |
3. No code evaluates or parses a formula. The scan notes only that a cell has an `<f>`; its text reaches no variable. A test looks for it in the whole result.
4. Time and peak of valid workbooks of 20 columns, each in a process of its own, once more after the full run. "Before" is the peak after loading the file, about 105 MB for 100,000 rows and 125 for 250,000.
   "Mixed" is a quarter each of numbers, dates, 500,000 or 1,000,000 different shared texts, and 50 repeated ones.

   | Workbook | This reader | `read-excel-file` alone |
   |---|---|---|
   | 100,000 rows, numbers (72 MB of XML) | 4.8 s, 288 MB | 2.4 s, 265 MB |
   | 100,000 rows, mixed | 5.8 s, 279 MB | 3.1 s, 365 MB |
   | 250,000 rows, numbers (186 MB of XML) | 12.4 s, 481 MB | 5.6 s, 714 MB |
   | 250,000 rows, mixed | 14.6 s, 565 MB | 8.0 s, 744 MB |

   Less memory at the limit, but **about twice the time**: the XML is parsed twice, once by the scan and once by the library.

Also tried once, not in the repository: 20,000 damaged workbooks (bytes of the archive, or text of a part packed again) gave only codes or well-formed tables, the slowest in 23 ms.
Files of `openpyxl` and of LibreOffice, with formulas, times, 27.5 hours, a chart sheet, a hidden sheet, a comment, merges and the 1904 system, were read right.

## For the next steps

- **Slow, not large:** a 3 MB file of 49 million cells with a style and no value takes 17 s, 80 million `<row/>` in 700 kB take 13 s, both within 30 MB. They hold no data, so no limit refuses
  them; `maxUnpackedBytes` alone bounds them. TIMPRS07 measures hostile files against 5 s and should know. A limit on empty cells would be a decision for the plan.
- Since the scan has to understand every cell, `read-excel-file` now only builds the grid and undoes escapes. Without it a full workbook should be read in roughly two thirds of the time (estimated from a profile). The brief asks for it, so it stays.
- `readWorkbook(archive, budget, notices)` gives the tables with the names of their sheets, cut to `maxCellChars`. TIMPRS06 needs `<path>/<sheet>`, which must be put before the name is cut. An unreadable workbook
  throws `EntryFault`, a broken limit `ReadStop`. It gives `[]` when no sheet has a value.
- `Archive.pieces(entry)` gives the content of an entry while it unpacks; its faults come only with the last piece.

Search (rule 14): installed packages first, then the npm registry. Used: `saxen`, `read-excel-file`, `fflate`, `yauzl`, and new `numfmt` 4.1.5 (MIT, 20 November 2026, no dependencies), which tells the kind of
a number format. Seen and not taken: `excel-number-format` (first published in September 2026). Nothing was copied, `THIRD_PARTY.md` has no new row.

Settled details: D3 leaves a time that rounds up to midnight open (0.999999); it is `23:59:59`. A8 is not kept for a single text of more than 16,777,216 characters: the workbook is `corrupt`.

Deviations (reasons in `docs/DECISIONS.md`):

- The library does not get the original XML of a sheet, but rows the scan wrote down again, in blocks of about 250,000 characters. So it runs on one block before the scan has seen the next; every limit is still checked before the memory it protects.
- The text forms are made in the scan, not after the library, and shared texts are looked up by us, so that each is cut and held once.
- Parts are read through the new `pieces` of `src/archive.ts` instead of `unpack`, which would hold a sheet twice while joining it. `src/saxen.d.ts` declares one more event.
- Valid XML with white space around the `=` of an attribute is `corrupt`: `saxen` would drop the attribute silently, and cells would move.
- The East Asian and Thai built-in date formats are read as dates too; the brief names 14 to 22 and 45 to 47 only.
- Changed outside the package for `numfmt`: added lines in `pnpm-workspace.yaml`, `tools/checks/pins.mjs` and `pnpm-lock.yaml`; its trial is in `test/packages.ts`. `test/read-peak.ts` is the script of the child process.

Skipped: none. The step has no live check.
