STATUS: DONE

Verify: exit 0 in 3384 s

*Orchestrator:* this is the shared full verify of S12b, S11 and S11b (board order 159), on the reviewed step and main 60cd040ec: 97,189 tests passed. Every other run named in this report is the builder's own, before the review and that merge.

## Built

- `board`, `chart` and `figure`, version 2: `viewId` last in the settings, `migrate` unchanged. Each asks `useView` first (`figure/ViewGate.tsx`, new, shared by the three): no view, a view of another type or two filters too large together give a text and mount nothing that asks. Prefetch follows the same rule (`viewedSettings` in `figure/query.ts`).
- Board: the view's filter and sort (through `knownSort`); column, card and sum stay the block's.
- Chart: `groupBy` optional, `measure` defaults to a count, both `x-from-view`; a chart with neither a grouping nor a view is refused by the schema, one whose view has no grouping and which has none of its own is "not available". Group field from `fieldOf`, so system fields are drawn. Names of groups in `chart/names.ts` (new): people, records (`records.labels` in batches of 200), options, yes/no, numbers, dates, months, years; never a bare id.
- Figure: `figureText` is its one function for a total.
- Chart and figure show "being calculated" and ask again every 5 seconds.
- One new text: `records:chart.unnamed`.

## Done when

All heavy commands ran through `tui05-checks.mjs heavy bash autobuild/steps/tui05-iso.sh S12b`.

- **QU05.40 to QU05.46 for the three blocks, in test titles:** `test/view/blocks.test.tsx`, and QU05.46 again in `runtime/test/nav/views-prefetch.test.tsx` (real runtime, same keys). The brief's test command: `Test Files 18 passed (18)`, `Tests 284 passed (284)`, exit 0. `titles` for `view/blocks.test.tsx` (40, 41, 42, 44) and `figures/groups.test.tsx` (15, 41): exit 0. `asserts TUI05S12b`: exit 0.
- **Without the view: the text and no call, prefetching included:** QU05.42 and QU05.46 in the two files above.
- **Chart by `createdAt` per month and by `ownerId` with names:** `test/figures/groups.test.tsx`.
- **Waiting for a field being calculated (fake timers):** same file, QU05.15.
- **`pnpm ai:catalogue` again changes nothing** (no further change in `git status`); contract tests untouched and green.
- **`pnpm test:e2e e2e/blocks-board.spec.ts e2e/home.spec.ts`**, unchanged: 6 passed, exit 0.
- **`verify.mjs --only typecheck`, `--only lint`, `--only check`:** exit 0 each.
- **Wider:** blocks, runtime, server `assistant`, `isolation`, `ai`, `ai-eval`, builder, i18n, client, admin, config, blocks-staff, `tools/ai`: 384 files, 9,553 tests passed, exit 0. After it only two test files changed (types); the brief's command and the three `verify.mjs` parts ran again.
- **Guards taken out one at a time (throw-away copy):** 14 of 14 turn tests red (1 to 9 each): page and prefetch without the view, the board's sort (not asked, unknown field kept), reference and member shown as id, a label batch missing, "being calculated" in chart and figure, custom fields only, the screen's required grouping and measure (check and `get_blocks`), `viewId` allowed in a chart, figure version 1 not read.
- **Bundle (`pnpm bundle:report`, exit 0):** client shell 321.49 kB. The brief's numbers: baseline 321.27 kB, 322.85 kB after S07; S12 reported 320.68 kB. They come from other trees, so this step's own share is **not measured**: building the tree without this step's product code, in the throw-away copy, did not finish once within the time limit of a background command and was then refused by the permission system (it overwrites files from `git show`); not tried another way.

## packages/server (chain A's files)

- `screen-versions.ts`: three entries `board`, `chart`, `figure: [1]`; **and** `FROM_VIEW`, `lackedSettings` (new), `askColumns` extended.
- `screen-refs.ts`: `viewId: refused` for the three.
- `screens.ts`: the import and one added line calling `lackedSettings`.
- `src/ai/block-catalogue.json`: generated.
- Tests: `screen-versions.test.ts` (S12's cases for a stored version 1 and for `viewId`, now for all four blocks; a chart or figure without grouping or measure is refused and cut as before), `screens.test.ts`, `screens-review.test.ts`, `screens-procedure.test.ts`, `screens-gen.ts`; fixtures `{board,chart,figure}-version-1.json` (the catalogue entries from before), `every-block.json` to version 2. In `screens.test.ts` the two version tests use a text block now, and the "wrong version" of a figure is 3.

## Deviations

1. **More in the assistant than the entries the note names.** Since the chart's grouping and both measures may be left to a view, the catalogue's schema no longer asks for them: with the entries alone a screen with a chart without grouping would have been accepted and drawn as "not available". The brief also says that no existing refusal changes, so the refusal is kept by the lines above. The reviewer should look at them.
2. `figureText` takes a fourth argument `t` (SPEC names three): the capped count is a catalog text.
3. `viewedSettings` and `ApplyView` stand in `figure/query.ts` and the gate in `figure/ViewGate.tsx`, since `blocks/view.ts` is not under "Owns".
4. A period of a date is named (month or year; else the day it starts on), for custom date fields too, which showed `2030-01-01` before.
5. Defaults are in `docs/DECISIONS.md` (`- TUI05S12b:`); `docs/BLOCKS.md` got the three blocks in two places.

## Open

- Units and companies have no name on screen (as in the cells): a chart by one shows "Unnamed (1)", "Unnamed (2)".
- A chart or figure on a field computed on read is refused by the store and says "could not be loaded", as before.
- Builder help (`server/src/ai`) checks a page's chart and figure against the catalogue, so it no longer reports a missing grouping there (the block says "not available"); the same as the list's columns after S12.
- The prefetch does not know the modes of calculated fields (as noted by S07): a board with a view sorted by a field computed on read reads ahead with it.
- `pnpm test:a11y` not run (S19). Until S15 the settings form shows "Saved view" as a plain text box.
- No package was searched for (rule 14): nothing generic.

## Skipped

None.
