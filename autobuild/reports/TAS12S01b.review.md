# Review: TAS12S01b, what a person sees of an OpenDocument spreadsheet

Seventeen problems found: fifteen corrected, two left (16 and 17). No frozen contract file and no protected path was changed by the step or by this review.

How it was tried: some 140 small ODS files, one trick each, were converted to XLSX with the local LibreOffice 24.2; what `readShownSheets` gives for the ODS was compared with what it gives for LibreOffice's own XLSX. A few that XLSX cannot carry were rendered to PDF. "Shown" below means: given to the reader although LibreOffice does not show it.

## Found and corrected

| # | How serious | Problem | What was done |
| --- | --- | --- | --- |
| 1 | high: hidden text shown | Names counted by their last word, as the brief asks (`attribute(':name')`). `zz:color="#000000"` made white text black, `zz:visibility="visible"` beside `table:visibility="collapse"` showed a hidden row, and `<zz:table-row>`, `<zz:table-cell>`, `<zz:p>` were read | Names count by their name space (`saxen` has this built in; only ODS asks for it). A look-alike name space, or a default one mixed with attributes that are asked for, is `corrupt` |
| 2 | high: hidden text shown | A table in a drawing of the sheet (`table:shapes`), in another table or in any other element was read as rows of the sheet | Only rows, columns and their groups are followed; all else in a sheet is skipped |
| 3 | high: hidden text shown | A repeated cell without a style had the default style of its first column only: `x` over three columns, the second white, was given three times | All columns it stands in are judged; when one hides it, it is left out of all of them |
| 4 | high: hidden text shown | A white span "on black" (`fo:background-color` of a span or in the text properties of a cell), the default style of cells, and a paragraph style could make a text seen. LibreOffice applies none of them | They can hide only |
| 5 | high: hidden text shown | Paragraphs were given although `office:string-value` said something else, which is what LibreOffice shows. Also the text of fields (`text:title`, `text:date`) and of a cell with an unknown value type | The value is given; fields and unknown types give nothing |
| 6 | medium: hidden text shown | A cell style with no parent, or an unknown one, did not build on `Default`; an automatic style was accepted as a parent | As LibreOffice does |
| 7 | medium: hidden text shown | Two styles of one name: the last one held, LibreOffice takes the first automatic one | `corrupt`; of two number styles the first holds |
| 8 | medium: hidden text shown | The number style of a common style was looked for in `content.xml` first, so another one of that name showed the value | A common style uses common ones; one that does not exist leaves the parent's |
| 9 | medium: hidden text shown | `<office:styles>` in `content.xml` replaced the styles of `styles.xml` | Ignored there |
| 10 | medium: hidden text shown | `fo:font-size` of `1`, `1.pt`, `1PT`, `0.01inch`, `-5pt` was not read, a share of 900% made a tiny text large, and `#ff000000` counted as black | Read as LibreOffice reads them |
| 11 | medium: hidden text shown | Content hidden by a protected sheet (`hidden-and-protected`, "Hide all" in LibreOffice) was given and not named in the report | Hidden and counted |
| 12 | low: row default style | A row's default style replaced the column's; LibreOffice does not do so | Hidden when either hides |
| 13 | low: not the same as XLSX | A formula with an error gave `#DIV/0!` where XLSX gives nothing; `=""` was counted as a formula without a value | Same as XLSX, tried with a file LibreOffice wrote |
| 14 | low: count | A counted row whose only value is a `string-value` without a paragraph was not counted where typed ones are | It is, under the same condition |
| 15 | low: time and memory | 750,000 empty cells that span others took 1.1 s and 83 MB; 430,000 counted rows 0.97 s | Such a cell costs 3 steps more, a counted row 6: 0.73 s and 57 MB, 0.84 s. The count of a sheet of one short column now ends at some 300,000 rows; 60,000 rows of 10 columns are still counted |

Tests: seven new ones in `test/ods.test.ts` (items 1 to 11 and 12, 13; item 14 has none of its own) and two hostile files in `test/attack/ods.test.ts`.

Changed in the step's own tests, none loosened: the maker wrote wrong name spaces for `fo`, `number` and `draw`; the test of other prefixes also renamed the name spaces themselves; the hostile files with 100,000 parents and styles, and the style that is its own parent, now stand in `styles.xml`, since only common styles can be parents.

## Found and left

- **16. The time.** The slowest hostile file of the tests takes 0.8 to 0.95 s alone, still above the "about 0.7 s" of the brief; the builder's idea of a file that uses several budgets at once takes 1.5 s (1.6 s before) and 76 MB. Most of it is the XML parser. Judging name spaces costs some 12%.
- **17. The limit of 2 s in `attack/ods.test.ts` can fail on a busy machine.** My first run of the named tests failed on two cases (`counted rows of 10 cells` 2.04 s, `sheets unread behind a count that ends` 3.77 s) while I ran typecheck, lint and check beside it. Run with nothing beside it, it passed; the slowest was 1.45 s. I did not change the limit or the way it is measured. If the full verify is red on this file only, look at the load first.

## Not covered, besides the builder's own list

- A span inside a span: LibreOffice 24.2 drops the inner text, the standard shows it. It is given.
- A formula with a paragraph and no `string-value`: the paragraph is given, LibreOffice works the formula out anew. The same holds for the stored values of XLSX.
- `style:text-position="0% 1%"` makes a text too small to see. `text-scale` of 1% does not in LibreOffice.
- LibreOffice applied a white default style of one row to rows above it in one trial (three columns without a default style); this looks like its fault and is not followed.
- Left out though LibreOffice shows it, on purpose: a value in a cell written as covered, `text:display="none"`, sizes in percent, the default style of cells, a column in a hidden group (all but the last are asked for by the brief in some form; the group too), and foreign elements around text.
- A zip that is both a workbook and an ODS is read as a workbook, as before this step.

## Tried, as the brief asks

A repeat of 2^31 on a row with a value and on the header: 500 rows kept, all counted, 17 ms. A hidden text in a repeated cell: hidden. A column hidden by its default cell style: hidden, and see item 3. A style of one name in both parts: the automatic one, and see item 8. A sheet of only covered cells: no table, counted as hidden.

## Commands, on the corrected code

- `node autobuild/checks/named-tests.mjs TAS12S01b`: 8,582 tests passed, exit 0 (the second run; the first is item 17).
- `node autobuild/checks/old-tests.mjs`: exit 0.
- `bash autobuild/checks/side-by-side.sh` with typecheck, lint and check: exit 0.
- No full verify was run (the brief: the orchestrator runs it after the review).

Four lines were added to `docs/DECISIONS.md`. Rule 14: no file was copied and no dependency added; `THIRD_PARTY.md` needs no row.
