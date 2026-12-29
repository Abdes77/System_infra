# TAS12S01a · Reading what a person sees of a workbook, XLSX and ODS (`@erp/intake-files`)

## Outcome

`@erp/intake-files` has a second function beside `readSource`: `readShownSheets`. It reads XLSX **and ODS**, and gives only cells a person can see. Track TAS12 (files for the
assistant) needs it: `readSource` answers `unknown_format` for ODS, and it reads hidden sheets, rows and columns, because an import wants them. Text nobody sees may never reach a model
(Q46.213): it is where the author of a file speaks to the model.

`readSource`, `SourceBundle`, `ReadResult`, `ReadNoticeCode` and every existing case stay as they are (the case `answers('ods', unknown, 'clients.ods')` of `test/cases/kind.ts` too).

## Read

- `packages/intake-files/src/`: `read.ts`, `detect.ts` (lines 60 to 110), `archive.ts` (the exported parts), `xml.ts` (`XmlEvents`, `readXml`), `xlsx.ts`, `xlsx-sheet.ts`,
  `xlsx-formats.ts`, `limits.ts`, `names.ts`, `cells.ts` (`numberText`, `cutText`), `notices.ts`
- `packages/intake-files/test/`: `attack/workbook.test.ts`, `costs.test.ts`, `make/workbook.ts`, `make/binary.ts` (line 47, the ODS), `cases/xlsx.ts` lines 295 to 320, `read-peak.ts`,
  `imports.test.ts`

## Owns

- `packages/intake-files/src/**` and `packages/intake-files/test/**` (no existing case changed, only added); one line in `THIRD_PARTY.md` or `package.json` only if a package is taken

## Do not change

- Results, codes and times of `readSource`; every other package.

## Interfaces

```ts
export type ShownSheets =
  | {
      ok: true;
      kind: 'xlsx' | 'ods';
      /** The shown sheets with a value, in their order; none when everything is hidden. */
      tables: SourceTable[];
      /** What was left out because no person sees it; counts only what holds a value. */
      hidden: { sheets: number; rows: number; columns: number; cells: number };
      notices: ReadNotice[];
    }
  | { ok: false; code: ReadErrorCode; detail?: string };
export function readShownSheets(input: { bytes: Uint8Array; limits?: Partial<ReadLimits> }): Promise<ShownSheets>;
```

Any other kind of file (CSV, ZIP, Word, ODT) is `unknown_format`; a workbook with a password `encrypted`, in both formats; a workbook without any value `empty`.

**Hidden, in both formats**: a hidden or "very hidden" sheet; a hidden row or column, also by a filter, a height or a width of 0; a cell whose number format shows nothing (`;;;`); a cell
whose font is explicitly white on no fill or on a white fill. A hidden row or column is gone, not empty: what is left keeps its order, and the first shown row with a value is the header. In
ODS: the sheet's style with `table:display="false"`, `table:visibility` `collapse` or `filter`, `fo:color` white, a covered cell (`covered-table-cell`), notes (`office:annotation`) and text
in drawings. A default or parent style counts too. Not covered, and said in the report: conditional formats, tiny letters, a picture laid over cells.

**ODS**, on this package's own `openArchive`, `readXml` and `Budget`, never a tree of the whole file:

- The kind is the part `mimetype`, `application/vnd.oasis.opendocument.spreadsheet`. `META-INF/manifest.xml` with `encryption-data` is `encrypted`. A doctype is `corrupt`, as in XLSX.
- Rows, cells and styles are in `content.xml`, shared styles in `styles.xml`. `attribute(':name')` finds a name of any prefix.
- The text of a cell: `float`, `percentage` and `currency` as the plain number (`numberText`), `date` and `time` in the form XLSX gives here, `boolean` as `true` or `false`, else its
  paragraphs joined by a line end. The text of a formula is never read.
- `number-rows-repeated` and `number-columns-repeated` are numbers of the file: empty repeats cost nothing and give nothing, repeats with a value go through the budget **before** anything
  is built. A value repeated 1,000,000 times is `too_many_rows` or `too_many_columns`, at once.

## Rule 14 (existing code)

The planner looked on 29 December 2026. Installed: `read-excel-file` (XLSX only), `officeparser` (whole tree, no limits). On npm: `hucre` (MIT, reads ODS), `@silurus/ooxml-opendocument`
(MIT), SheetJS (`xlsx` on npm is old). All of them build the file as a tree in memory and obey the repeat counts without a budget; here a stranger's file is read in the server's own process.
So the parts of this package are the existing code to use. Look once more if you know another; say in the report what was looked at. Copy nothing from Dub, Teable, Baserow or the others of
`CLAUDE.md`.

## What must hold

- With `limits` of 32,000,000 unpacked bytes, 500,000 cells, 1,000 entries and 100 tables, every hostile file ends under 2 s and 128 MB. Measured by the planner for XLSX with
  `readSource`: 1.1 to 1.5 s at 40,000,000 for floods of `<c/>`, `<row/>`, `<x/>` and `&lt;`, and never more than 40 ms without giving way to other work. ODS gives way as often.
- Nothing of a hidden place is in `tables`, `notices` or `hidden` but its count: no name of a hidden sheet, no text.
- No new dependency on another `@erp` package; `src` stays erasable TypeScript.

## Tests to write (names as given)

- `test/shown.test.ts`: `hidden sheets, rows and columns are gone and counted, in XLSX and ODS`; `white text and an empty format are gone and counted`; `readSource reads the same workbook as
  before, hidden parts included`; `everything hidden gives no table and the counts`; `a password, another kind of file, a workbook without a value`
- `test/ods.test.ts`: values of each type, dates, repeated rows and cells, covered cells, prefixes of another name, several sheets, a name of a sheet given twice, notes left out
- `test/attack/ods.test.ts`: repeat bombs (rows, cells, both, nested), a doctype and an entity, a part that lies about its size, floods of elements and escapes, deep nesting, 100,000
  styles, a style that is its own parent. Each with its time, as `attack/workbook.test.ts`
- The real thing once: if LibreOffice is on the machine (`command -v soffice`), one ODS it wrote with a hidden sheet, row and column as a fixture; else say so in the report.

## Commands

```sh
pnpm test packages/intake-files packages/server/test/intake
bash autobuild/checks/side-by-side.sh 'node tools/verify.mjs --only typecheck' 'node tools/verify.mjs --only lint' 'node tools/verify.mjs --only check'
```

**The full verify, last of all.** When the code is final and the commands above pass, start it and do not wait for it. It runs on a copy of the present content in a worktree of its own:

```sh
bash autobuild/checks/verify-apart.sh start TAS12S01a
```

Then write the report and end. Write no line that begins with `Verify:`: the orchestrator adds it when the run has ended. Change no code after the start; if you must, start it again.

## Done when

- the commands above exit 0 and the full verify was started on the final content
- `readShownSheets` and `ShownSheets` are exported from `src/index.ts`, with the tests above
- `git diff` shows no changed line in an existing case or test, and `kimp10.test.ts` and `costs.test.ts` pass unchanged
- the report gives the slowest hostile file and the memory for each format, and what hides text and is not covered

## For the reviewer

You did not see the work. Try yourself: a repeat of 2^31, a repeat in a header, text in a hidden column that is merged into a shown one, a filter that hides rows, a hidden sheet whose name
is an order to the model, a workbook where every style is white. Compare `readSource` on every fixture with the old source (`git show HEAD:<file>` into a folder of your own). Run no full
verify; after a repair run the commands above.

## Out of scope

- Lines, pages and notices for the assistant (TAS12S01b); ODS for the import; `.xls`; ODT.
