STATUS: DONE

`buildPrint` with root `report` now takes a page that is given (`page`) instead of an id, and such a page can print a single
number (`screen.figure`) and a text (`screen.text`). Every call with `pageId` takes the same path as before.

The code is that of TAS5S02, applied from `autobuild/failed/TAS5S02.patch` and compared with this brief. Nothing had to be
repaired; the only new line is the one in `docs/DECISIONS.md`. Every check below was run again for this step.

## Done when

1. `pnpm test packages/print/test/report/screen.test.ts` passes with 21 tests: `screen.figure` 10, `screen.text` 10, and one that
   proves neither block is in `reportDefs` or `reportBlockSettings`. Each case the brief lists is among them.
2. `pnpm test packages/server/test/print/given-page.test.ts` passes with 10 tests in `a given page` on a real workspace; each case
   the brief lists is among them. Items 1 and 2 were run in one command: `Test Files  2 passed (2)`, `Tests  31 passed (31)`.
3. `pnpm test packages/print/test packages/server/test/print packages/server/test/reports packages/server/test/procedures/print.test.ts packages/server/test/procedures/reports.test.ts packages/blocks/test`:
   exit 0, `Test Files  104 passed | 2 skipped (106)`, `Tests  1565 passed | 2 skipped (1567)`. No existing test was edited. The
   run does not name the two skipped files; the two in these folders that run only with a variable are the existing measurements
   `packages/server/test/print/kpi.test.ts` and `packages/server/test/reports/kpi.test.ts`.
   `pnpm ai:catalogue`: exit 0, and the working tree is the same before and after it.
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. Then the full `pnpm verify`:
   `Test Files  1580 passed | 26 skipped (1606)`, `Tests  62372 passed | 48 skipped (62420)`, `verify: ok in 1788.0 s`.

Verify: exit 0 in 1789 s

## Size of the client's build

`vite build --sourcemap` twice in one copy of the repository: with the last commit's files, then with this step's files. Sizes
are of the written files, their source map comment included.

| | before | after |
|---|---|---|
| start (the 26 scripts `index.html` names) | 978,648 bytes | 978,648 bytes |
| start, each file gzipped, added up | 306,021 bytes | 306,024 bytes |
| chunk of the text block (`Component-ISelIMEn.js`, reader included) | 2,503 bytes | 2,503 bytes |
| all scripts | 4,181,740 bytes in 71 files | 4,181,740 bytes in 71 files |
| modules of `packages/print` in the source maps | 0 | 0 |

The reader stays in the text block's own chunk, so the start does not grow.

## Notes

- Rule 14: no search was made, as the brief says no package is needed; no package was added and no file copied from outside.
- Reuse: the Markdown reader of the text block (moved to `packages/config/src/markdown.ts`, byte for byte, still one reader);
  `totalsBase`, `frame`, `measureColumn`, `measureHeading` and `measureText` of the report blocks; the settings of
  `report.compare` through `pick`; `buildReport` with its loader, scope, deadline and notices.
- UI deferred: none. The two blocks are not offered in the builder, and this step has no screen.
- For TAS5S03r: the caller of `page` must have checked the right to export, because with `page` the features `reports.pages` and
  `reports.export` count as on. Data is still read as the person, so hidden fields stay hidden (tested).
- For TAS5S03r: an empty `screen.text` prints nothing but counts as the notice `empty`, as every print block with nothing to print.
- For TAS5S03r: the two blocks have no spreadsheet form; with `format: 'xlsx'` they are left out and counted.
- In the style `markdown`, marks inside `{= ... }` are read like any others, so `{= a*b*c }` loses its stars, as it does on the
  screen. A formula without such marks stands as typed (tested), and nothing is ever calculated.
- The choices the brief left open are the five `TAS5S02` lines in `docs/DECISIONS.md`; the `TAS5S02r` line says they still hold.

Deviations:

- The short compact formatting of a number is written a second time in `screen.ts`, because `compare.ts`, which holds it
  privately, was not to be changed.
- A figure prints a muted "as of" line under its row when its total was computed earlier, as every report block does; the brief
  names only the row.
- `packages/blocks/src/blocks/text/markdown.ts` is one `export { ... } from '@erp/config'` statement over several lines, as the
  formatter wants it. `export *` would have passed on all of `@erp/config`.

Skipped: none.
