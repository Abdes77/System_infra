# TAS12S01a · Reading what a person sees of an Excel workbook (`@erp/intake-files`)

## Outcome

`@erp/intake-files` has a second function beside `readSource`: `readShownSheets`. It gives only cells a person can see, and of a large sheet the first rows and the count of all. Track TAS12 (files for the
assistant) needs it: `readSource` reads hidden sheets, rows and columns, because an import wants them. Text nobody sees may never reach a model (Q46.213): it is where the author of a file speaks to it.
This step reads XLSX; ODS comes behind the same function in TAS12S01b.

`readSource`, `SourceBundle`, `ReadResult`, `ReadNoticeCode`, `DEFAULT_READ_LIMITS` and every existing case stay as they are.

## Read

- `packages/intake-files/src/`: `read.ts`, `archive.ts` (the exported parts), `xml.ts` (`XmlEvents`, `readXml`), `xlsx.ts`, `xlsx-sheet.ts`, `xlsx-formats.ts`, `limits.ts` (`COUNTED`, `Budget`), `names.ts`, `cells.ts`
- `packages/intake-files/test/`: `attack/workbook.test.ts`, `costs.test.ts`, `make/workbook.ts`, `read-peak.ts`, `imports.test.ts`; `packages/intake-docs/src/html-values.ts` lines 11 to 24 (the numbers, not the code)

## Owns

- `packages/intake-files/src/**` and `packages/intake-files/test/**`. Existing test files keep every line; new cases go into the new files below

## Do not change

- Results, codes and times of `readSource`; every other package.

## Interface

```ts
export interface ShownTable extends SourceTable {
  /** Data rows of the sheet that are shown and hold a value, also those not kept in `rows`. */
  count: number;
  /** False when a limit ended the count: there are at least `count`. */
  isCounted: boolean;
}
export type ShownSheets =
  | {
      ok: true;
      kind: 'xlsx' | 'ods';
      /** The shown sheets with a value, in their order; none when everything is hidden. */
      tables: ShownTable[];
      /** Shown sheets with a value beyond `keep.tables`, and sheets no one looked at because a limit came first. */
      more: number;
      unread: number;
      /** What was left out because no person sees it, as far as rows were kept; only what holds a value counts. */
      hidden: { sheets: number; rows: number; columns: number; cells: number };
      notices: ReadNotice[];
    }
  | { ok: false; code: ReadErrorCode; detail?: string };
/** Without `keep` every row and table is kept. `limits` may only lower the limits of this function. */
export function readShownSheets(input: {
  bytes: Uint8Array;
  limits?: Partial<ReadLimits>;
  keep?: { rows: number; tables: number };
}): Promise<ShownSheets>;
```

Any other kind of file is `unknown_format`, a workbook with a password `encrypted`, one without any value `empty`.

## What is hidden

A hidden sheet, row or column is gone, not empty: what is left keeps its order, and the first shown row with a value is the header. Each point has a test.

1. **Sheet**: `state` `hidden` or `veryHidden`. **Row**: `hidden`, also by a filter or an outline; a height of 0. **Column**: `hidden` or a width of 0 in `<col>`; without a `<col>` of its own when
   `sheetFormatPr` has `defaultColWidth="0"`. `zeroHeight="1"` hides the rows that are not written; a row that is written says itself whether it is hidden (ECMA-376, 18.3.1.81), so it is shown.
2. **Merged cells**: a value in a cell that a merged range covers (all but its first). `<mergeCells>` stands after the rows, so it is applied to the kept rows at the end; a range costs what it covers.
3. **Format**: the part of the number format that holds for the value gives no text (`;;;`, `0;;`).
4. **Colour**: the text has the colour of its fill, or one that differs by at most 15 in each channel. Colours are `rgb`, `theme` with `tint` (from the theme part, else Excel's own twelve; 0 is white),
   `indexed` (the usual palette) and `auto` (black). No fill is white; a pattern other than `solid` is not judged. So "White, Background 1", index 9, and black on black are all hidden.
5. **Size**: a font under 2 points.
6. **Runs** inside a cell (`<r><rPr>`, in shared and in inline texts): 4 and 5 for each run, against the fill of the cell that shows it. The hidden run goes, the rest of the text stays.

Not covered, and listed in the report: conditional formats, a picture or a shape laid over cells, text cut off by a narrow column. Comments, notes, headers of the page and names are never read.

## Rows kept, all rows counted

- With `keep`, rows after `keep.rows` are only counted: a row counts when it is not hidden and has a cell with a value. Nothing of them is built, padded or charged as a cell, and no attribute of
  their cells is asked for (that is most of the time). Tables after `keep.tables` are looked at in the same way until they show a value.
- **The count may end early, the kept rows may not.** So read the texts of the shared table after the sheets, only the ones kept rows name, and stop after the last of them; and let the count have a
  share of its own, so that it cannot use up what those texts need. 60,000 rows of 10 columns with 600,000 different shared texts give 500 rows and `count` 59,999.
- A limit that ends the count gives the kept rows, `isCounted: false`, and `unread` for the sheets behind. A limit before anything was kept is the code of that limit.
- **A trap**: when the count ends early, `<mergeCells>` was not read. Then search the rest of the part as text for `mergeCell` and take every range found, also one in a comment: too much left
  out is right, too little is not. When the bytes end before the part does, the kept rows cannot be judged: `unpacked_too_large`.

## Limits

The slowest hostile file takes **about 0.7 s alone** on this machine, so that it stays under the 2 s of wall clock also beside a busy verify; never more than 40 ms without giving way; 128 MB. Limits of this
function, as constants with their reason: 80,000,000 unpacked bytes, 100,000 kept cells, 1,000 entries, 100 tables, 2,000 characters a cell, and lower fixed counts in `Budget` than those of `readSource`:
1,500,000 elements and 4,000,000 steps. The planner measured with `readXml` alone: 25 to 40 ns a byte for floods of `<c/>`, `<c s="1"/>`, `<row/>`, `&lt;`; about 150 ns an element, 90 ns a step; 3 ns a
byte of plain text; 100,000 cells built 0.2 to 0.35 s; 60,000 rows of 10 columns (24 to 28 MB) counted without attributes 0.33 s. Lower a constant when a file takes longer; raise none above these.

Rule 14: the parts of this package are the existing code to use. The planner looked on 29 December 2026: `read-excel-file` and `hucre` give no hidden parts or build the whole file as a tree without a budget.

## Tests (new files; the gate asks for these names)

- `test/shown.test.ts`: `hidden sheets, rows and columns are gone and counted`; `a width of 0 by default hides a column, a written row under zeroHeight is shown`; `the covered cells of a merged range`;
  `a format that shows nothing`; `white by rgb, by theme and by index, and near white`; `text in the colour of its fill`; `a hidden run inside a cell`; `a font under 2 points`; `everything hidden gives no
  table and the counts`; `readSource reads the same workbook as before, hidden parts included`; `a password, another kind of file, a workbook without a value`
- `test/shown-count.test.ts`: `500 rows kept of 60,000, and the count of all`; `600,000 different shared texts`; `a limit that ends the count says at least`; `a merged range behind an unfinished count`;
  `three tables kept of five`
- `test/attack/shown.test.ts`: floods of each kind with their times (`every hostile workbook ends under 2 s`), 1,000,000 merged ranges, 100,000 styles, a style that names none
- One workbook written by LibreOffice (`soffice --headless --convert-to xlsx`) with a hidden sheet, row and column, as a fixture, in `shown.test.ts`

## Commands

```sh
node autobuild/checks/named-tests.mjs TAS12S01a
node autobuild/checks/old-tests.mjs
bash autobuild/checks/side-by-side.sh 'node tools/verify.mjs --only typecheck' 'node tools/verify.mjs --only lint' 'node tools/verify.mjs --only check'
```

**No full verify here.** This replaces builder rule 7 ("run the verify command") and "keep `pnpm verify` passing": a whole run takes 60 to 90 minutes. The step gets exactly one, on the reviewed code: the
orchestrator starts it after the review, and the step closes only when it has ended with exit 0. Write no line that begins with `Verify:`. When you run tests of a folder by hand, name no vitest project
(`--project node` alone leaves out the isolation and permission tests).

**Second attempt.** The first one is in the working tree, complete; its whole run was red only for two causes outside this step (`autobuild/HANDOVER.md`, "Runs"): change nothing for `revenue/deletion.test.ts` and
`fx-fetch-hardening.test.ts`. Read `git diff` and the new files, check them against this brief, bring the slowest hostile file alone (0.89 s) nearer to 0.7 s if a lower constant or cheaper work does it, run
the commands above and write the report anew.

## Done when

- the commands above exit 0
- `readShownSheets`, `ShownSheets` and `ShownTable` are exported from `src/index.ts`; the six points and the count each have their test
- the report gives the slowest hostile file alone (about 0.7 s), the memory, the constants, and what hides text and is not covered

## For the reviewer

You did not see the work. Try yourself: a text hidden in a covered cell with 70,000 rows behind it; a filter that hides rows; a hidden sheet whose name is an order to the model; a workbook where every
style is white; a tint that makes white grey; a merged range over the header. Compare `readSource` on every fixture with the old source (`git show HEAD~1:<file>` into a folder of your own). Run no full verify (this replaces reviewer rule 4): when you changed code, run the commands above; the orchestrator then runs the full verify on your content.

## Out of scope

- ODS (TAS12S01b); lines, pages and notices for the assistant (TAS12S01c); the import; `.xls`.
