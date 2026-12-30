STATUS: DONE

# TAS12S01b: the same for OpenDocument spreadsheets

`readShownSheets` (`@erp/intake-files`) now reads ODS as well: the same answer, `kind: 'ods'`. `readSource` still answers `unknown_format` for ODS. The full verify was not run (brief: it comes after the review).

## Done when

1. The commands exit 0, on the final code:
   - `node autobuild/checks/named-tests.mjs TAS12S01b`: `Test Files 139 passed (139)`, `Tests 7244 passed (7244)`, exit 0.
   - `node autobuild/checks/old-tests.mjs`: exit 0.
   - `bash autobuild/checks/side-by-side.sh '... --only typecheck' '... --only lint' '... --only check'`: exit 0.
2. Each point of "Hidden" has its test in ODS (`packages/intake-files/test/ods.test.ts`): hidden sheet (also through a parent style), row and column visibility, row and column groups, height and width of 0, default cell style of a column, covered cells, number style without content, text in the colour of its fill (also a span and a paragraph style), font under 2 points, `text:display="none"`, `use-window-font-color`. `XLSX and ODS of the same table give the same rows` compares two pairs of files LibreOffice 24.2 wrote (`test/fixtures-shown/libreoffice-{types,hidden}.{xlsx,ods}`). Hostile files: `test/attack/ods.test.ts`.
3. Times, memory and what is not covered: below.

## The slowest hostile file, alone on this machine (4 cores)

- **Above the brief's "about 0.7 s".** Of the test files: `counted rows` (500,000 rows of one cell, count ended at 433,679) 0.94 to 1.05 s; `sheets unread behind a count that ends` 0.99 s; all others at most 0.82 s.
- A file built to use several budgets at once (60,000 styles, 95,000 kept cells, then the count used up): **1.6 s**, once 2.3 s. It is not in the test files.
- The time is mostly the XML parser: an ODS row takes about four times the bytes of an XLSX row (the same count of XLSX rows took 0.43 s). No constant was lowered: the count must hold 60,000 rows of 10 columns.
- One full parallel run of an earlier version had `counted rows` at 2.17 s, over the 2 s of the test. It is about 0.2 s cheaper alone now and the last run passed; a very busy full verify could still come near.
- An honest file of 38,000 rows of 10 columns (some 76 MB), 500 kept: 0.78 s.
- Memory raised: at most 71 MB (limit 128 MB). Longest time without giving way in the final runs: 14 ms.

## What hides text and is not covered

- Conditional cell styles (`style:map` of a cell style).
- A picture or shape over cells; text cut off by a narrow column; a row height or column width above 0 but too small to read; a font of 2 points or a little more.
- `style:font-size-asian` and `-complex` (only `fo:font-size`); see-through text (`loext:opacity`); the background of a row, column or sheet style (only of cells and spans).
- A paragraph hidden by a condition (`text:hidden-paragraph`): only the element itself is left out.
- A span that starts in a hidden row covers cells below only where they are written as `covered-table-cell`.
- In rows only counted, hidden columns are not looked at (as for XLSX). Comments, notes, drawings, page headers and formulas are never read.

## Deviations

- Each has a line in `docs/DECISIONS.md`:
  - A counted row's cells are asked for their value type only when a kept row of the sheet had a typed value without a paragraph (and in sheets only looked at).
  - Number styles are judged with their `value()` sections (`style:map` of a number style), because LibreOffice writes `;;;` and `0;;` that way.
  - A cell that spans others also covers them when they are not written as covered.
  - In a paragraph only spans, links and text fields are read; a chain of more than 100 parent styles is `too_many_cells`.
  - `unread` behind an ended count is found by searching the text for sheet tags.
- XLSX code moved without a change of answer: `cover` to `shown-merges.ts`, the building of the answer to `shown-tables.ts`, `CountStop` to `shown-sheet.ts`. `xml.ts` lists the attribute names of a tag once instead of at each lookup (speed only). The XLSX tests pass unchanged.
- Outside "Owns": only `docs/DECISIONS.md`. `autobuild/state.json` was already changed when the step began.

## Existing code (rule 14)

Used this package's `openArchive`, `readXml`, `Budget`, `Parts`, `isoText`, `serialText` and `numberText`. The planner's look on 29 December 2026 stands (`hucre`, `@silurus/ooxml-opendocument`, `officeparser`, SheetJS build the whole file and obey repeats without a budget); I know no other and searched no further. No new dependency, no copied file. The fixtures are our own workbooks, converted with the local LibreOffice.

## Skipped

None.

Verify: exit 1 in 5732 s (verify-TAS12S01b-20261230T052643131)

Verify: exit 1 in 4426 s (verify-TAS12S01b-20261230T070428066)

Verify: exit 1 in 4982 s (verify-TAS12S01b-20261230T082118727)

Verify: exit 0 in 4716 s (verify-TAS12S01b-20261230T094618963)
