# TUI06: the size of the first load

Result: **325.56 kB, before 326.87 (-1.31). The limit of 324.35 is not reached; 1.21 kB are missing.** The hard limit of 350 holds.

Measured as in `TUI06MERGE.review.md`: `vite build` with its manifest, summed with `buildReport` of `tools/bundle/report.mjs` (`shellKb`). Main 8a8fd3a7b built the same way: 323.38 (recorded: 323.35).

## Changed

| Change | Saved |
| --- | --- |
| `views/settings/data-in-pages.tsx` split. It now holds only the three routes, and no page imports it, so it joins the main chunk; before it was a chunk of its own (1.72 kB) because the router and the pages shared it. Who may open a page (`pageAllowed`, feature, grant, menu label key) stands in the new `data-in-access.ts`, which only the pages' chunks import. The three equal route objects are made by one function. | 1.16 kB |
| "Try it" of the builder draws its cells with `cellText` of the block `datasource.table` instead of `printValue`. That was the only lazy use of `printValue`, and it moved it out of the main chunk. | 0.07 kB |
| Classes only this track used, replaced by ones that are in the stylesheet anyway | 0.08 kB |

Seen by a user, all small:

- "Try it": a value that does not fit its column's type shows as its own text, as on the page.
- The errors of an import run scroll from 18 rem, before 16. The country pack dialog is at most the window less 2 rem high, before 90 %.
- The file and mode fields of the import dialog are at 50 % instead of 60 % while they are off, as elsewhere.

The other class changes compute to the same style (drawer width, lines between currencies, scroll regions, one-column grid, cursor); this was read, not compared in pictures.

Not touched: `packages/runtime`, so no sign-out or isolation guard moved; the shell, navigation, tokens; every limit and check. `router.tsx` changed only in this track's lines. `docs/ARCHITECTURE.md` and `docs/HOWTO.md` name the two files.

## What the rest is

2.18 kB over main built the same way. Taken out one at a time (shares overlap):

- the running imports in the runtime (`use-import-jobs.ts` and its use): 0.50
- the three routes: 0.43
- the block `datasource.table` (definition and settings schema, needed at once by the registry): 0.38
- the stylesheet: 0.28
- the rest, each under 0.15: `cache`, `hooks`, `Boundary`, the "convert" setting of four blocks, exports of the vendor chunk, names of new lazy chunks

Measured and not kept, because the limit stays out of reach with all of them (325.38):

- the three pages behind one more lazy file: 0.12, for one more request in a row when such a page opens
- more of `use-import-jobs.ts` loaded later: 0.08, for a change in code that guards the sign-out

**One way that does reach it, not taken because it repacks main's content too:** a third chunk group in `apps/client/vite.config.ts` for the first-load modules of blocks, config, records, money, db, i18n and formula. This tree: 320.97 kB. Main with the same group: 318.93, so the distance to main stays about 2 kB. A changed module of those packages would then replace the whole group; `docs/DECISIONS.md` (order 185) turned down a wider group for that reason.

## Run

- `pnpm test apps/client packages/blocks packages/builder tools/bundle`: 172 files, 2,571 tests passed (before the new test below).
- New test in `packages/builder/test/datasource-editor/try.test.tsx` for the cells of "Try it"; with the builder's other data source tests and the three import job and owner tests of the runtime: 7 files, 161 tests passed.
- `pnpm test:e2e e2e/money-settings.spec.ts e2e/data-from-outside.spec.ts`: 2 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.

## Not checked

- Full `pnpm verify`, the other browser specs (also `e2e/a11y`), `kpi:k1`, `kpi:k2`, `kpi:k6`: the navigation time was not measured.
- No pictures of the changed classes. The chunk group was only built, not tested.
