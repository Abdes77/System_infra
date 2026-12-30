# TUI05: independent review of the join with main (7bd27f7ae, 105f3f54a) and of S26, S27, S19 laid on it

Verdict: the two merges stand; no file of the merges themselves needed a repair. Four faults were found in what S27 and S19 do together with the merge, all repaired, each with a test that is red without the repair.

Verify: shared run, not run yet

## Findings

| # | Severity | Finding | Repair |
| --- | --- | --- | --- |
| 1 | high | `builder/src/store.ts`: a change that waited behind a proposal went out under a colleague's revision. `loadAgain` took in the colleague's draft and nothing told the waiting `applyOps`; it overwrote the colleague's page. | `loadAgain` raises `refusals` when the draft is another one; the waiting change is not sent, and that is said |
| 2 | medium | `store.ts`, `afterRefusal(e, say)`: when the caller says the refusal itself, unsent page edits dropped by the load went without a word (the answer of `takeIn` was not used). | `error` then says `draftMoved` |
| 3 | medium | `store.ts`, `applyOps`: a change that waited behind a refusal said by another caller answered false and `error` was empty: no word anywhere. | the skipped change says `draftMoved`, unless a word stands already |
| 4 | medium | `ViewPreview.tsx`: the suspected fault is real. With S19's `contain-inline-size` the list card stays at the width of the preview: card ends at 624 px, last column at 772 px, cut off. | inside the preview the table's box has `contain: none`; one assertion in `e2e/a11y/views.spec.ts` on the preview that is open already |

No finding: no line of main was lost without a reason. Compared by a script, for every file both sides changed, code and documents: the lines each side added against the joined file. What is missing is rewritten in place, as the merge report says. en.json: no key lost or changed in either merge.

## The open questions of the merge report

First merge:

1. Money, guessed currency: no such order found. The input reads its text again before the form's own reading takes effect; both give the same amount, and the form's is only a second line. Read, and tried with a throw-away test: 400 random orders of typing, answer (EUR, JPY, KWD, USD; one or several currencies), failure and press, create and edit; 105 saves, every one in the base currency after it was known, with an amount that had been typed. The throw-away test is not kept.
2. `rereadType`, `nextPage`: the per-person rule holds. Everything but `me` leaves the client when another user is named, so computed values and history go too; `rereadType` keeps `cache.mine()`; a refused history shows no entries. Taking out `mine()`, the reread of computed values, or `nextPage` for the history each turns a test red.
3. The board waits as a whole, the list only with its totals row: right. The board asks for the money context only with a sum field.
4. `let loaded` in `blocks-side-effects.test.ts`: honest. It holds a code module, no data of a person, is set only after a load a form asked for, and is one exact line in one file by the check's own mechanism. The code could avoid it only by hiding the same state in a constant object, which the check would not see: worse. Kept.
5. A field not ready beside a refused conversion: `refused` is said only beside amounts that are shown; "being calculated" wins otherwise. Right in all four blocks.

`screen-refs.ts` (order 483): `viewId` refused and `convertMoney` plain in figure, chart, list and board; every other entry equals its parent. Making `viewId` plain, or taking `convertMoney` out, turns tests red. `pnpm ai:catalogue` changes nothing. One comment there ("No block has such a setting yet", at `view`) is out of date; left.

Second merge:

1. `CreateButton` is main's `MainAction` with the text of the settings; toolbar empty when the button stands in the title row. Right; blocks-list passes.
2. The language switch may shrink; outside production only. calendar-phone passes.
3. The preview's card now has its browser assertion (finding 4).

## Tests the merges changed: corrected or weakened?

- `form/money.test.tsx`: corrected. It still asks that nothing is saved without another press, and a second test was added for a text the base currency refuses too.
- `money/converted.test.tsx` (version 2), `block-catalogue.test.ts` (title), `i18n.test.ts` (both lists): corrected.
- `stale-cursor.test.tsx`: stronger, a third reader.
- `screen-versions.test.ts` and its four fixtures: corrected; main gave `convertMoney` to version 1.
- `blocks-side-effects.test.ts`: widened by one exact line, see 4 above.
- `calendar-phone.spec.ts`: language is chosen at 390 px; all it measures at 320 px stays.
- `org-units.spec.ts` (both): same steps, other way to the page.

## onRefused in the data source editor

When an earlier write was refused, `onRefused` is not called. The form then says "The change could not be saved. Try again.", the builder's bar says the reason of the earlier refusal, and what was typed stays. Right.

## Tenant isolation, sign-in, permissions

No hand-joined line changes such a check. Two hand-joined places stand beside one and keep it as each side had it:

- `packages/server/src/assistant/screen-refs.ts`, the entries `convertMoney` and `viewId` of the four blocks: the table by which the server decides what a made screen may hold. The join is as strict as either parent. This was the review order 483 asks for.
- `packages/runtime/src/data/cache.ts`, `rereadType`: main's check of who is signed in is kept.

`screen-refs.ts` is the only server source file both sides changed.

## Changed files

Belonging to the merge itself: none.

Belonging to S27: `packages/builder/src/store.ts`, `packages/builder/test/store/refused-and-loaded.test.tsx` (5 new tests: `onRefused` beside an earlier refusal, its own refusal, and one for each of findings 1 to 3).

Belonging to S19: `packages/builder/src/views-editor/ViewPreview.tsx`, `e2e/a11y/views.spec.ts` (assertion only, no new test or page load).

Belonging to S26: none. S26 was not reviewed beyond its file list; the order did not ask for it.

## Open

- A refusal the data source editor says itself is lost when the person has left the section before it comes. So it is on main; not changed.
- `publish` asked while such a change is refused answers false without a word. Not reachable from the screen: the button is off while saving.
- `e2e/README.md` still says the org-units specs move globex; they run on nordic.

## Commands (all through `heavy ... tui05-iso.sh`)

| Command | Exit | Result |
| --- | --- | --- |
| `verify.mjs --only typecheck`, `lint`, `check` | 0, 0, 0 | after the last repair; lint 59 warnings |
| `vitest run packages/builder packages/blocks` | 0 | 4543 passed, after the last repair |
| `test:e2e`: views, a11y/org-units, org-units, blocks-list, blocks-board, blocks-form, money-settings, data-from-outside, builder-flow, builder-preview, calendar-phone | 0 | 22 passed; after it only a comment in store.ts was reflowed |
| `test:e2e` a11y/views with the old ViewPreview | 1 | red at the new assertion, as it must be |
| `test/store` with the old store.ts | 1 | 3 of 31 red, as they must be |
| 9 guards taken out one at a time (screen-refs 2, cache 2, history 1, store 2, money 2) | 1 each | every one turns a test red |
| random money test (throw-away) | 1 | 105 saves, none wrong; the failure is the assertion put in to print the count |
| `pnpm ai:catalogue` | 0 | no difference |
| `pnpm bundle:report` | 0 | shell 347.66 kB with the repairs (347.63 kB before them, run of wt-J); limit 350 kB |
| run of wt-J at the start commit (not mine; read) | 0 | 12115 tests passed; typecheck, lint, check 0 |

## Files read

Whole: `builder/src/store.ts`, `datasource-editor/DataSourceEditor.tsx`, `views-editor/ViewPreview.tsx`, `e2e/a11y/views.spec.ts`, `runtime/src/data/keys.ts`, `history.ts`, `blocks/form/money.tsx`, `live.tsx`, `fields/MoneyControl.tsx`, `convertedTotal.ts`, `ConvertedNote.tsx`, `ConvertGate.tsx`, `useConvertedTotals.ts`, `blocks/figure/{Component,query}`, `chart/query.ts`, `list/Component.tsx`, `list/CreateButton.tsx`, `board/needs.ts`, `i18n/src/language-switch.tsx`.
In part: `runtime/src/data/cache.ts`, `timeline.ts`, `blocks/chart/Component.tsx`, `blocks/board/{Component.tsx,model.ts}`, `fields/{ComputedValue.tsx,computed.ts}`, `server/src/assistant/screen-refs.ts`, `blocks/test/form/money.test.tsx`, `builder/test/store/refused-and-loaded.test.tsx`, `test/puck/session.tsx`.
As the diff of the merge only: `RuntimeDataProvider.tsx`, `DraftControl.tsx`, `FieldInput.tsx`, `FieldValue.tsx`, `Builder.tsx`, `builder/src/context.tsx`, `Preview.tsx`, `SchemaEditor.tsx`, `tabs/Component.tsx`, `hooks.ts`, the changed tests and browser specs. The other joined files were judged by the script, not read.
