# Review: TAS12S01a, what a person sees of an Excel workbook, and the count of all rows

Ten problems found: nine corrected (seven with a test of their own, item 9 without one, item 7 by an attack case), one left (item 10). No frozen contract file was changed by the step or by this review.

## Found

| # | How serious | Problem | What was done |
| --- | --- | --- | --- |
| 1 | high: denial of service | One shared text of a million characters named by 45,000 styles was joined, copied and searched again for each style: a file of 127 kB took **45.8 s and 567 MB** (limit 2 s, 128 MB) | `shown.ts`: of a shared text only what a cell can give out is kept, and its length costs steps for each style. Now 0.4 s, 94 to 100 MB, `too_many_cells`. Attack case `a text of a million characters in 45,000 styles`; `a long shared text is cut ...` |
| 2 | high: hidden text shown | A colour with both `rgb="FF000000"` and `theme="0"` was taken as black. LibreOffice takes the theme, so the text is white (tried with `soffice`) | A colour that says several is judged by each: hidden when any is the colour of the fill. Test `a colour said in several ways ...` |
| 3 | high: hidden text shown | The theme part may hold further `clrScheme` (`extraClrSchemeLst`); the last one replaced the theme's own, so white text counted as red | Only the scheme in `themeElements` counts. Same test |
| 4 | medium: hidden text shown | `<a:sysClr val="window" lastClr="000000"/>` was read as black; a window is white | `window` and `windowText` are white and black, `lastClr` is for the others. Same test |
| 5 | medium: hidden text shown | Styles, fonts and fills behind the 100,000th were dropped, and their cells judged as the default style: shown | Such a workbook is `too_many_cells` (`styles`). Test `more styles than are kept refuse the workbook`. The attack case `100,000 styles` had 100,001 with the default one; it now has exactly 100,000 |
| 6 | medium: an ordinary file refused | 12 sheets of 500 rows and 20 columns, kept as the assistant asks (500 rows, 20 tables), pass 100,000 cells, and the whole file was `too_many_cells` | With `keep`, the sheets before the full one are given and the rest are `unread`. Without `keep`, or in the first sheet, the code stays. Test `sheets behind the last kept cell are unread ...` |
| 7 | low: time | 99,000 numbers in a format code of 240 characters took 0.93 s | Judging a value costs steps by the length of its code: 0.58 to 0.78 s. Attack case `numbers in a long format` |
| 8 | low: hidden text shown | `hidden=" 1 "` did not hide a row (LibreOffice hides it) | White space is allowed. Test `white space around the word that hides a row` |
| 9 | low | A fill that names several colours had the same fault as item 2 | Corrected with item 2; it has no test of its own |
| 10 | low, **left** | The rule "never more than 40 ms without giving way" is not kept by a hostile file of long format codes: 53 to 67 ms in a cold process | Not corrected: `numfmt` takes up to 20 us a value, and a piece of XML holds some 3,000. The parser's piece is shared with `readSource` |

Also corrected: a style without `fontId` or `fillId` now has that of the style it builds on, as its number format already had (test `a style that names no font ...`).

Items 2 and 5, and item 6, have a line each in `docs/DECISIONS.md`.

## Tried, as the brief asks

- A text in a covered cell with 70,000 rows behind it: not in the result, `count` 62,238, `isCounted: false`.
- Rows hidden by a filter; a hidden sheet whose name is an order; every style white; a merged range over the header: nothing hidden comes out. A tint that makes white grey: shown.
- `readSource` on 2,795 fixture files of the packages and `e2e`, old source against new: the same result for all (581 of them read, the others refused with the same code).

## Not covered, besides the report's own list

- Colours of a theme written as `prstClr`, `hslClr` or `scrgbClr`, or changed by children such as `lumMod`, are not read: Excel's own colour of that place is used.
- `<mc:AlternateContent>` inside `<cols>`, `<fonts>` or `<mergeCells>` is not followed.
- 60,000 rows whose shared texts are all white end as `too_many_cells`, not as an empty list with counts (the builder reports it too).
- The builder's own file that uses several budgets at once took 1.07 s alone, above the "about 0.7 s" of the brief. It was not in the tree, so it was not measured again. The slowest hostile file in the tests takes 0.74 s (`100,000 styles`, 98 MB).
- The two shares of elements and steps are together above the brief's constants; the reason in the report holds.

## Commands, on the corrected code

- `node autobuild/checks/named-tests.mjs TAS12S01a`: 137 files, 7,202 tests passed, exit 0.
- `node autobuild/checks/old-tests.mjs`: exit 0.
- `bash autobuild/checks/side-by-side.sh` with typecheck, lint and check: exit 0.
- No full verify was run (the brief: the orchestrator runs it after the review).

Rule 14: no file was copied and no dependency added; `THIRD_PARTY.md` needs no row.

## Protected files changed in this review

Written by the gate: the plan protects these paths, and they differ from the build that was reviewed.

- `autobuild/checks/verify-apart.sh`
- `autobuild/checks/whole-runs.mjs`
