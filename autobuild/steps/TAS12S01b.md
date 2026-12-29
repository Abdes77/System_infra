# TAS12S01b · The same for OpenDocument spreadsheets (ODS)

## Outcome

`readShownSheets` (`@erp/intake-files`, built by TAS12S01a) also reads ODS: the same answer, the same meaning of hidden, of the rows kept and of the count of all, within the same limits. `readSource` keeps
answering `unknown_format` for ODS (the case `answers('ods', unknown, 'clients.ods')` of `test/cases/kind.ts`): the import of ODS is no part of this track.

## Read

- `packages/intake-files/src/`: `readShownSheets` and the files TAS12S01a added; `archive.ts` (the exported parts), `xml.ts`, `limits.ts` (`Budget`), `cells.ts` (`numberText`, `cutText`), `xlsx-formats.ts` (the form of days and
  times), `detect.ts` lines 60 to 110
- `packages/intake-files/test/`: `shown.test.ts`, `shown-count.test.ts`, `attack/shown.test.ts` (the form of the cases), `make/binary.ts` line 47

## Owns

- `packages/intake-files/src/**` and `packages/intake-files/test/**`. Test files that were in main keep every line

## Do not change

- `readSource`; what `readShownSheets` answers for XLSX; every other package.

## Design

On this package's own `openArchive`, `readXml` and `Budget`, never a tree of the whole file:

- The kind is the part `mimetype`, `application/vnd.oasis.opendocument.spreadsheet`. `META-INF/manifest.xml` with `encryption-data` is `encrypted`. A doctype is `corrupt`, as in XLSX.
- Rows, cells and styles are in `content.xml`, shared styles in `styles.xml`. `attribute(':name')` finds a name of any prefix. A default or a parent style counts too; a style that is its own parent ends.
- The text of a cell: `float`, `percentage` and `currency` as the plain number (`numberText`), `date` and `time` in the form XLSX gives here, `boolean` as `true` or `false`, else its paragraphs joined by a
  line end. The text of a formula, a note (`office:annotation`) and text in drawings are never read.
- `number-rows-repeated` and `number-columns-repeated` are numbers of the file: empty repeats cost nothing and give nothing; repeats with a value go through the budget **before** anything is built. A row
  repeated 1,000,000 times is kept as far as `keep` allows and counted 1,000,000 times without a loop.

**Hidden**, the counterpart of the list in the brief of TAS12S01a (`autobuild/steps/TAS12S01a.md`, "What is hidden"): the sheet's style with `table:display="false"`; `table:visibility` `collapse` or `filter` on a row,
a column or through a group of rows or columns with `table:display="false"`; a height or width of 0; a covered cell (`covered-table-cell`); a number style without any content; the text's `fo:color` the same
as the cell's `fo:background-color`, or white without one, within 15 in each channel; `fo:font-size` under 2 points; `text:display="none"`; and the last three also for a `text:span` alone. Colours by
`style:use-window-font-color` are black. Not covered, and said: styles of `style:map` (conditional ones).

**Time**: as in TAS12S01a, the slowest hostile file about 0.7 s alone, 128 MB. The planner measured 80 MB of honest ODS (57,000 rows of 10 columns, 1.2 million elements) counted without attributes in 0.77 s, with
one attribute a cell in 1.2 s: so ask for attributes in kept rows only (a row's own repeat and visibility always). A cell takes some 120 bytes here, so the count of a very large sheet ends as "at least".

Rule 14: the planner looked on 29 December 2026 at `hucre`, `@silurus/ooxml-opendocument`, `officeparser` and SheetJS: each builds the whole file in memory and obeys the repeats without a budget. Look once more
if you know another; say in the report what was looked at. Copy nothing from the projects `CLAUDE.md` names.

## Tests (new files; the gate asks for these names)

- `test/ods.test.ts`: `values of each type`; `XLSX and ODS of the same table give the same rows`; `repeated rows and cells`; `prefixes of another name`; `hidden sheets, rows, groups and columns are gone and counted`;
  `covered cells, notes and drawings are left out`; `text in the colour of its fill, also in a span`; `text:display none and a font under 2 points`; `500 rows kept, and the count of all`; `a password, an ODT, no value`
- `test/attack/ods.test.ts`: `every hostile ODS ends under 2 s`: repeat bombs (rows, cells, both, nested, 2^31), a doctype and an entity, a part that lies about its size, floods of elements and escapes, deep nesting,
  100,000 styles, a style that is its own parent. Each with its time
- One ODS written by LibreOffice (`soffice --headless --convert-to ods`) with a hidden sheet, row and column, as a fixture, in `ods.test.ts`

## Commands

```sh
node autobuild/checks/named-tests.mjs TAS12S01b
node autobuild/checks/old-tests.mjs
bash autobuild/checks/side-by-side.sh 'node tools/verify.mjs --only typecheck' 'node tools/verify.mjs --only lint' 'node tools/verify.mjs --only check'
```

**The full verify, last of all.** This replaces builder rule 7 ("run the verify command") and "keep `pnpm verify` passing": it takes 30 to 60 minutes here, and nobody waits for it inside an agent.
When the code is final and the commands above pass:

```sh
bash autobuild/checks/verify-apart.sh start TAS12S01b
```

It runs on a copy of the present content in a worktree of its own. Then write the report and end. Write no line that begins with `Verify:`; the orchestrator adds it. Change no code after the start; if
you must: `bash autobuild/checks/verify-apart.sh stop`, change, run the commands again, start again. When it says that a run is refused, report `STATUS: BLOCKED` with its words.

## Done when

- the commands above exit 0 and the full verify was started on the final content
- each point of "Hidden" has its test, in ODS
- the report gives the slowest hostile file alone, the memory, and what hides text and is not covered

## For the reviewer

You did not see the work. Try yourself: a repeat of 2^31 on a row with a value and on the header; a hidden text in a repeated cell; a column hidden by its default cell style; a style of the same name in
`styles.xml` and `content.xml`; a span inside a span; a sheet of only covered cells. Run no full verify (this replaces reviewer rule 4): when you changed code, run the commands above; the orchestrator then runs the full verify on your content.

## Out of scope

- Lines for the assistant (TAS12S01c); ODS for the import; ODT.
