STATUS: DONE

# TUI05: merge of main (495fd1887, with track TUI06) into the track (629a31b9e)

Verify: shared run, not run yet

The merge stands resolved and staged in the working tree, not committed. Merge base 0f415bde3; 33 files were conflicted, 63 were changed by both sides.

## The conflicted files

| File | How it was solved |
| --- | --- |
| `autobuild/kpi.json` | main's readings |
| `docs/ARCHITECTURE.md` | both sections kept (org units, then TUI06) |
| `docs/BLOCKS.md` | both sections kept; the sentence of the standard set names all 16 blocks; "Converted totals" says what the setting does with a saved view, and the table of screen blocks names it |
| `docs/DECISIONS.md` | both sides' lines kept; new lines of this merge at the end |
| `e2e/README.md` | both lines kept |
| `packages/blocks/src/blocks/board/Component.tsx` | the track's board (saved view, computed values, one sum hook per column head) inside main's `ConvertGate`; main's note above the columns; card values are not converted |
| `packages/blocks/src/blocks/board/settings.ts` | `convertMoney` and `viewId` |
| `packages/blocks/src/blocks/chart/Component.tsx` | the track's view, group names and "being calculated"; main's gate, converted totals and note; `fmt` is the one formatter |
| `packages/blocks/src/blocks/chart/query.ts` | needs read the view, and declare no totals with `convertMoney` |
| `packages/blocks/src/blocks/chart/settings.ts` | `convertMoney` and `viewId` |
| `packages/blocks/src/blocks/figure/Component.tsx` | as the chart; `figureText` is the one formatter |
| `packages/blocks/src/blocks/figure/query.ts` | as the chart's |
| `packages/blocks/src/blocks/figure/settings.ts` | `convertMoney` and `viewId` |
| `packages/blocks/src/blocks/list/Component.tsx` | main's gate only around the totals row, so that the rows do not wait; `show` is the one formatter |
| `packages/blocks/src/blocks/list/settings.ts` | `createLabel`, `convertMoney`, `viewId` |
| `packages/blocks/src/fields/FieldInput.tsx` | main's split into `DraftControl` and `MoneyControl`; the track's unit picker, `label`, `describedBy`, `onIssue`. The track's changes to the text control went into main's new `DraftControl.tsx` |
| `packages/blocks/src/fields/FieldValue.tsx` | main's `converted` and the track's `choiceAs` and unit value |
| `packages/blocks/src/fields/index.ts` | both sides' exports |
| `packages/blocks/src/index.ts` | both sides' exports |
| `packages/blocks/src/standard.ts` | `datasource.table` and `timeline` both registered |
| `packages/builder/package.json` | all three new entries |
| `packages/builder/src/forms/SettingsForm.tsx` | main's data source pickers, the track's formulas and views |
| `packages/builder/src/forms/context.tsx` | `PickerView` and `PickerDataSource` |
| `packages/builder/src/page-editor/lookups.ts` | views and data sources |
| `packages/builder/src/sections.ts` | both new sections |
| `packages/i18n/locales/en.json` | joined key by key: 3042 of the base, 431 of the track, 764 of main; no key was changed by both |
| `packages/i18n/locales/ar-XB.json` | made by `pnpm i18n:test-language` |
| `packages/runtime/src/data/RuntimeDataProvider.tsx` | both sides; the provider's own `rereadType` is gone for the one of `cache.ts` |
| `packages/runtime/src/data/cache.ts` | main's whole; `rereadType` keeps main's user check and calls the track's `readAfterWrite` |
| `packages/server/src/ai/block-catalogue.json` | made by `pnpm ai:catalogue`, 16 types |
| `packages/server/src/assistant/screen-refs.ts` | `convertMoney` plain, `viewId` refused, in the four blocks |
| `packages/server/test/assistant/fixtures/screens/every-block.json` | both sides' settings |
| `packages/server/test/assistant/screens.test.ts` | both sides' tests |

Joined by git without a conflict and corrected by hand:

- `packages/builder/src/context.tsx` and `Builder.tsx` had `previewApi` twice.
- `packages/runtime/src/data/history.ts`: "load more" goes through main's `nextPage`, as lists and timelines do. Before, a press while the history started over after `invalid_cursor` could cut the new start off.
- `packages/blocks/src/blocks/board/model.ts`: `formatSum` takes the conversion.

No conflict and nothing to do: `timeline.ts` (`readAfterRefusal` beside main's rules), `packages/server/test/isolation/world.ts` (equal to main's), `docs/acceptance/suites.json` (main's), `pnpm-lock.yaml` (unchanged by `pnpm install`), and `draftPolicy` (main has none; one function, in `packages/server/src/workflows/draft-policy.ts`).

## Block versions

Main raised none: `convertMoney` is optional on version 1 there. The brief expected a 2 of main; there is none, so nothing was renumbered. `list`, `board`, `chart` and `figure` stay at the track's 2, and `migrate` from 1 keeps `convertMoney`. Tested for all four blocks: 1 and 2, each with and without `convertMoney`, 2 with `viewId` only, 2 with both, and a version above the newest is refused.

## `convertMoney` with a saved view

The server converts every money measure of the query it gets, after the store has summed it, and knows nothing of views. So the switch is the block's, while measure, filter and grouping come from the view. Without the view, neither totals nor the money context is asked. A field still being calculated is not taken for a refused conversion.

## What of main was left out

- The chart's own group names in main: the track's `useGroupNames` does it.
- The board's one component that read every column's sum: the track reads each in its column head. Main's tests of the board pass on it.
- The provider's second copy of the reread: see above.

## Tests changed

- `packages/blocks/test/form/money.test.tsx` (the track's): "asks again for an amount refused in the guessed currency" contradicted main's money input, which reads the refused text again itself once the base currency is known, as `packages/blocks/test/fields/money.test.tsx` of main asks. The test now asks that the text stands, KWD is shown, nothing is saved without another press, and the press saves 12.505 KWD. A second test asks that a text the base currency refuses too stays and saves nothing.
- `packages/blocks/test/money/converted.test.tsx` (main's): version 1 became 2.
- `tools/ai/test/block-catalogue.test.ts`: 16 types in the title.
- `packages/runtime/test/data/stale-cursor.test.tsx` (main's): the history is a third case.
- `packages/server/test/assistant/screen-versions.test.ts` (the track's): the four fixtures `<type>-version-1.json` got `convertMoney`, copied from main's catalogue, because main gave it to version 1.
- `tools/bundle/test/blocks-side-effects.test.ts` (main's): its list of allowed module variables got one entry, `let loaded` in `blocks/form/live.tsx` (the track's; the formula code once a form has loaded it).
- New: `packages/blocks/test/view/converted.test.tsx`, `packages/runtime/test/data/reread-type.test.ts`.

## What the reviewer must look at

1. The form and the money input now both know of a guessed currency (`blocks/form/money.tsx`, `fields/MoneyControl.tsx`). The input reads the text again; the form's own reading stays as the second line. Is there an order in which an amount is saved in a currency nobody saw?
2. `rereadType` and `nextPage` in `packages/runtime/src/data`: main's per-person rule must hold for the computed values and the history too.
3. The board waits as a whole for the money context when it converts; the list only with its totals row.
4. The new entry in the list of `blocks-side-effects.test.ts` widens a check of main. The variable is set only after a load a form asked for, and holds code, no data of a person.
5. Refusals: a hidden or not ready field of a view beside a refused conversion (`packages/blocks/src/fields/convertedTotal.ts`).

## Commands

All through `heavy ... tui05-iso.sh`, on the joined tree.

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm install --prefer-offline` | 0 | lock file unchanged |
| `node tools/verify.mjs --only typecheck` | 0 | first run and again after the last change of code |
| `node tools/verify.mjs --only lint` | 0 | 59 warnings, no error |
| `node tools/verify.mjs --only check` | 0 | 41 checks with their self-test; `contract:record` was not asked for |
| `pnpm test packages/{blocks,runtime,builder,ui,i18n,config}` | 1 | 8968 passed, 5 failed, all in two files of `packages/blocks`, corrected (see "Tests changed") |
| `pnpm test packages/{blocks,runtime}`, after that | 0 | 4228 passed; the other four packages had no failure and were not changed since |
| `pnpm test packages/server/test/{assistant,ai,builder,workflows}` | 1 | 2120 passed, 2 skipped, 4 failed, all in `assistant/screen-versions.test.ts`, corrected |
| `pnpm test packages/server/test/assistant tools/bundle tools/ai`, after that | 0 | 552 passed |
| `pnpm test tools apps/client apps/admin` | 1 | 5094 passed, 2 failed: `blocks-side-effects` (corrected) and `apps/client/test/page-data-builder.test.tsx`, see below |
| the same, after that | 0 | 5096 passed |
| `pnpm test:e2e` with `a11y/{formulas,ai-builder,data-in}`, `blocks-list`, `blocks-form`, `builder-flow`, `builder-preview`, `money-settings`, `extras/csv`, `data-from-outside` | 0 | 22 passed |

`page-data-builder.test.tsx` ("keeps the previous page visible until the builder and its draft are ready") failed once: the draft was not asked within the one second it waits. It passed twice alone and once in the full run after, with nothing changed for it. The cause was not looked for; a slow load of the builder's code on a busy machine is a guess.

After the browser run only tests, fixtures and documents were changed.

## The shell (`pnpm bundle:report`)

| Tree | Shell, gzip |
| --- | --- |
| main alone (495fd1887, `git archive`) | 327.43 kB |
| joined | 332.94 kB |

The limit is 350 kB; the formula parser is not in the shell of either. `MERGED_KB` in `autobuild/steps/tui05-checks.mjs` was not touched.

## Deviations

- The brief names a version 2 of main for these blocks; main has none (see "Block versions").
## Skipped

None.

# Second merge, 55ff2d86d

Main with track TUI01 (the shared shell), TPO9, TWS9 and TWS18, into 7bd27f7ae. Resolved and staged, not committed. Merge base 495fd1887; 13 files were conflicted, 24 were changed by both sides.

Verify: shared run, not run yet

## The conflicted files

| File | How it was solved |
| --- | --- |
| `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, `e2e/README.md` | both sides kept |
| `packages/blocks/src/blocks/list/Component.tsx` | main's card, small head, button sizes and focus line; the track's computed values, refusals, "without this sort" and "without this filter", saved view |
| `packages/blocks/src/blocks/list/CsvTools.tsx` | main's button sizes |
| `packages/blocks/src/blocks/tabs/Component.tsx` | main's row; the track's filter by feature and the scroll to the open tab |
| `packages/blocks/test/list/component.test.tsx` | both sides' tests |
| `packages/builder/src/preview/Preview.tsx` | main's `InlineActions` around the track's start page |
| `packages/builder/src/schema-editor/SchemaEditor.tsx` | the track's table (formulas, status, field gone), which already had main's column spacing; main's breakpoint `lg` came in by itself |
| `packages/builder/test/puck/visual-mode.test.tsx` | both sides' imports |
| `e2e/org-units.spec.ts` | the track's workspace nordic; the pages open with main's `openSettings` |
| `packages/i18n/locales/en.json` | joined key by key, 4306 keys, none changed by both, none lost |
| `packages/i18n/locales/ar-XB.json` | made by `pnpm i18n:test-language` |

No line of main was left out, except the list's own "New record" button: it is main's `MainAction` now inside the track's `CreateButton`, with the text of the settings.

## Not in conflict, but changed

- `packages/builder/src/views-editor/ViewPreview.tsx`: the new card cuts what is wider than itself, so the preview of a view could not scroll to its last column any more. The card grows with its table there. Measured in Chromium on a copy of the layout, not on the page itself: last column out of reach before, reached after. No browser test holds this.
- `e2e/a11y/org-units.spec.ts`: `openSettings`, because Groups and Members left the user menu.
- `packages/i18n/src/language-switch.tsx`: below 381 px the new top bar was wider than the phone (`e2e/calendar-phone.spec.ts`, 61 px too wide at 320 px). The cause is the language switch, which stands there outside production only; it may now shrink. The shell is unchanged.
- `e2e/calendar-phone.spec.ts`: goes back to 390 px before it changes the language, because the switch has no room at 320 px. All that it measures stays.

## The shell

| Tree | Shell, gzip |
| --- | --- |
| main alone (55ff2d86d) | 344.16 kB |
| joined, before any cut | 349.69 kB |
| joined, after | 348.29 kB |

By the module list of the bundle the track adds 5.5 kB. Cut, 1.4 kB in all:

- `boardNeeds` has a file of its own (`blocks/board/needs.ts`). `board/model.ts` and `fields/convertedTotal.ts` (in the first load since the first merge, by `formatSum`) now load with the board.
- `searchUnits` has a file of its own (`fields/unit-search.ts`) and loads with the unit field.

Both are imported by the code of the block that draws them, so no page asks for anything later than before. S27's cut (`fields/computed.ts` to `modes.ts`) was not done here. It should bring about 0.7 kB more, which was not measured on this tree. When S27 comes, the import lines at the top of `board/model.ts` meet: keep this side's shorter list and take `modes.ts` for `queryable`.

What is left of the track in the first load is needed before a page is drawn: the settings of the blocks, the reads of the prefetch, the view helpers and the hooks of the provider. About 0.75 kB is the one style sheet.

## What the reviewer must look at

1. The list on a phone and on a desktop: `CreateButton` in the title row, in the bar, and in each toolbar with several lists.
2. The language switch: it is the shell's row but not the shell's file. TUI01 may prefer another place for it.
3. The view preview's card, for which there is no browser test.

## Commands

| Command | Exit | Result |
| --- | --- | --- |
| `node tools/verify.mjs --only typecheck`, `lint`, `check` | 0, 0, 0 | after the last change of code |
| `pnpm test packages/{blocks,builder,runtime,ui,i18n,config}` | 0 | 9145 passed |
| `pnpm test tools apps/client apps/admin packages/server/test/{assistant,ai,builder,workflows}` | 0 | 7921 passed, 2 skipped |
| `pnpm test packages/{i18n,ui,builder} apps/client`, after the language switch | 1, then 0 | first a class in `@erp/i18n`, which the style build does not read (`style-sources.test.ts`), now a style; then 4087 passed |
| `pnpm test:e2e`, 28 files | 1 | 72 passed, 1 failed: `calendar-phone`, see above |
| `pnpm test:e2e` `calendar-phone`, `navigation`, `a11y/shell`, `rtl`, after that | 0 | 10 passed |
| `pnpm bundle:report` | 0 | the numbers above |

The 28 files: those of the first merge; `org-units`, `a11y/org-units`; and `a11y/{access,shell,client}`, `blocks-board`, `blocks-actions`, `builder-{gates,roles,schema,permissions}`, `access-rules`, `calendar-phone`, `navigation`, `crm`, `home`, `members`, `two-users`. The 27 that passed were not run again after the change of the language switch, except `navigation` and `a11y/shell`.
