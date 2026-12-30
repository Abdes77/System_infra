STATUS: DONE

# TAS12S01a: what a person sees of an Excel workbook, and the count of all rows

`@erp/intake-files` has `readShownSheets` beside `readSource`. It reads XLSX; `kind` allows `ods` for TAS12S01b. Second attempt: the first one's code was checked against the brief and kept; two gaps in it were closed (below). Nothing was changed for `revenue/deletion.test.ts` or `fx-fetch-hardening.test.ts`. The full verify was not run (brief: it comes after the review).

## Done when

1. The commands exit 0 (run on the final code):
   - `node autobuild/checks/named-tests.mjs TAS12S01a`: `Test Files 137 passed (137)`, `Tests 7194 passed (7194)`, exit 0.
   - `node autobuild/checks/old-tests.mjs`: exit 0.
   - `bash autobuild/checks/side-by-side.sh '... --only typecheck' '... --only lint' '... --only check'`: exit 0.
2. `readShownSheets`, `ShownSheets` and `ShownTable` are exported from `packages/intake-files/src/index.ts`. Tests: the six points in `test/shown.test.ts` (names as in the brief), the count in `test/shown-count.test.ts`, hostile files in `test/attack/shown.test.ts`; the LibreOffice workbook is `test/fixtures-shown/libreoffice-hidden.xlsx`. `npx vitest run packages/intake-files`: 28 files, 1211 tests passed.
3. Times, memory, constants and what is not covered: below.

## The slowest hostile file, alone on this machine (4 cores, load near 0)

- Of the floods in the test: `100,000 styles`, 0.68 to 0.73 s; all others at most 0.46 s.
- A file built to use several budgets at once (95,000 kept cells, 60,000 styles, 290,000 shared texts, then the count used up): **1.07 s**, above the "about 0.7 s", below the 2 s of the tests. It is not in the test files. Without the styles: 0.70 s. No constant was lowered for it: the cost is mostly the XML parser over the count (which must hold 60,000 rows of 10 columns) and the 100,000 kept cells the brief names; a lower count of elements alone did not shorten it (measured at 800,000: 1.06 s).
- Longest time without giving way: 41 ms in a cold process (300 new number formats in the first piece), else at most 34 ms.
- Memory raised: at most 99 MB (`100,000 styles`), limit 128 MB.

## Constants

- `shown.ts`: 80,000,000 unpacked bytes, 1,000 entries, 100 tables, 100,000 kept cells, 2,000 characters a cell; 1,200,000 elements and 3,000,000 steps for all but the count; 1,300,000 elements and 2,700,000 steps for the count and the sheets only looked at; a text or comment of XML of 524,288 characters.
- `shown-styles.ts`: 2 points; 15 per channel; 100,000 fonts, fills and styles; 300 format codes judged.

## What hides text and is not covered

Conditional formats; a picture or a shape laid over cells; text cut off by a narrow column; a row height or column width above 0 but too small to read, and a font of 2 points or a little more; a pattern or gradient fill (not judged); the looks of a table style; `[Red]` of a built-in number format on a red fill; `defaultRowHeight="0"` without `zeroHeight`. Comments, notes, page headers and names are never read. In rows that are only counted, hidden columns are not looked at: a row whose only values are in hidden columns still counts (as the brief defines the count).

## Deviations

- The brief's "1,500,000 elements and 4,000,000 steps": each share is below these, but the two together are 2,500,000 and 5,700,000. The count of 60,000 rows of 10 columns needs 1,260,000 elements by itself, which would leave 240,000 of a total of 1,500,000 for the kept cells and their shared texts.
- Added to point 4: a number format that colours its value like the fill (`[White]`, `[Color 2]`) hides the cell.
- Added to point 3: a format whose text section shows other words than the text (`;;;"ok"`) hides the text.
- Added: at most 300 format codes are judged (Excel allows some 250); cells of further codes, and of a code over 255 characters, are hidden. Without this, 30,000 codes took 1.2 s, 190 MB and up to 124 ms without giving way.
- From the first attempt: a text or comment over 524,288 characters is `corrupt`; unread parts are not searched for a document type; a row whose shared texts all have a hidden cell style does not count against `keep.rows`. So a very large workbook with every shared text white ends as `too_many_cells`, not as an empty list with counts.
- All of these have a line in `docs/DECISIONS.md`.
- Outside "Owns": only `docs/DECISIONS.md`. The changes under `autobuild/` in the working tree are not this step's.

## Existing code (rule 14)

Used the parts of this package and `numfmt` (installed, MIT), now also its `formatColor`. No new dependency, no copied file. The planner's look on 29 December 2026 stands (`read-excel-file` and `hucre` do not fit).

## Skipped

None.
