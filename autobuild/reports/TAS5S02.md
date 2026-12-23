STATUS: DONE

`buildPrint` with root `report` now takes a page that is given (`page`) instead of an id, and such a page can print a single
number (`screen.figure`) and a text (`screen.text`). Every call with `pageId` behaves as before.

This is attempt 2. The first attempt put the Markdown reader into `@erp/print`, which the import list of
`packages/blocks/test/standard.test.ts` refuses. The reader is now in `packages/config/src/markdown.ts`, byte for byte the old
file, and the text block re-exports the same names from `@erp/config`. `packages/print/package.json`,
`packages/blocks/package.json` and `pnpm-lock.yaml` are back to what is committed. The rest of the first attempt was kept.

## Done when

1. `pnpm test packages/print/test/report/screen.test.ts`: passes, 21 tests. `screen.figure` has 10 and `screen.text` has 10; each
   case the brief lists is among them. One more test proves that neither block is in `reportDefs` or `reportBlockSettings`.
2. `pnpm test packages/server/test/print/given-page.test.ts`: passes, 10 tests in `a given page` on a real workspace, each case
   the brief lists among them. Both files run together: `Tests  31 passed (31)`.
3. `pnpm test packages/print/test packages/server/test/print packages/server/test/reports packages/server/test/procedures/print.test.ts packages/server/test/procedures/reports.test.ts packages/blocks/test`:
   exit 0, `Test Files  104 passed | 2 skipped (106)`, `Tests  1565 passed | 2 skipped (1567)`. The two skipped are the existing
   measurements that run only with `KA1_RUN` and `KB2_RUN`. No existing test was edited.
   `pnpm ai:catalogue`: `git diff` and `git status` are the same before and after it.
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. Then the full `pnpm verify`:
   `Test Files  1578 passed | 26 skipped (1604)`, `Tests  62315 passed | 48 skipped (62363)`, `verify: ok in 1773.2 s`.

Verify: exit 0 in 1774 s

## Size of the client's build

`vite build` with source maps, once from a copy of the last commit and once from the same copy with this step's files laid over it:

| | before | after |
|---|---|---|
| start (every script `index.html` names) | 977,591 bytes | 977,591 bytes |
| start, each file gzipped, added up | 305,134 bytes | 305,135 bytes |
| chunk of the text block (`Component-ISelIMEn.js`, reader included) | 2,456 bytes | 2,456 bytes |
| all scripts | 4,178,494 bytes in 71 files | 4,178,494 bytes in 71 files |
| modules of `packages/print` in the source maps | 0 | 0 |

The reader stays in the text block's own chunk, so the start does not grow.

## Notes

- Rule 14: no search was made, as the brief says no package is needed; no package was added and no file copied from outside.
- Reuse: the Markdown reader of the text block (moved, still one reader); `totalsBase`, `frame`, `measureColumn`,
  `measureHeading` and `measureText` of the report blocks; the settings of `report.compare` through `pick`; `buildReport` with
  its loader, scope, deadline and notices.
- UI deferred: none. The two blocks are not offered in the builder, and this step has no screen.
- The caller of `page` must have checked the right to export: with `page`, the features `reports.pages` and `reports.export`
  count as on. Data is still read as the person, so hidden fields stay hidden (tested). TAS5S03 makes that check.
- The choices the brief left open are the five `TAS5S02` lines in `docs/DECISIONS.md`.

Deviations:

- The short compact formatting of a number is written a second time in `screen.ts`, because `compare.ts`, which holds it
  privately, was not to be changed.
- `packages/blocks/src/blocks/text/markdown.ts` is one `export { ... } from '@erp/config'` statement that names the five names,
  over several lines as the formatter wants it. `export *` would have passed on all of `@erp/config`.

Skipped: none.
