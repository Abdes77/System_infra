# Review of the merge of main 5067f0a71 into track TUI09 (58f82b9d2)

**The merge holds.** Nothing of main or of the track is lost, and no test was weakened. One behaviour was wrong and is
repaired. The browser suites and the full `pnpm verify` were not run here.

## Found and changed

1. **Medium: the timeline showed old amounts converted at today's rate.** `FieldValue` converts by default since main's
   TUI06S05, and `Entry.tsx` did not say otherwise. I found no written requirement for it: design part 14 (line 613) names
   only the money input and the detail block. `Entry.tsx` now passes `converted={false}`. The same function draws the title
   of a related record, so a money title is no longer converted either, as on a board card. Two tests, in
   `component.test.tsx` and `related.component.test.tsx`; both fail without the change.
2. **Low: comments that the merge made untrue.** `history.ts`, `timeline.ts` (runtime) and `RelatedChain.tsx` said that the
   loaded rows stay in the cache after a refusal. Main's `followRefusals` now takes them out. Only the words changed.
3. **Low: main's suite "after a refusal" did not know the track's new reader.** `useRecordHistory` is now one of the
   readers in `after-refusal.test.tsx`. This is more coverage, not a repair: it passed at once.

Also changed: one sentence in `docs/BLOCKS.md` (Timeline) and one `- TUI09 (merge):` line in `docs/DECISIONS.md`, in the
track's own section. No block setting, frozen contract file or copied file changed.

## The suspicious places

- **Refusals:** `readAfterRefusal` and `followRefusals` do not contradict each other. Main empties the data. The track
  keeps the code of the refusal, which the timeline needs to go on saying "not found" when the next read fails otherwise.
  A refusal thrown again does not start main's follow-up a second time.
- **`form/money.tsx`:** the point as fixed sign is right, as the text is written and read in that function only. The changed
  test is not weaker: main's input now reads a refused text again itself, so the amount is saved without a question.
- **List and `CreateButton`:** main's main button, its icon and `suggested` moved into `CreateButton`; `createLabel` and
  `convertMoney` are both there. Cells have the badge and `converted={false}`.
- **Tabs:** main's look with the track's scrolling. The code that scrolls the open tab into view still finds the row.
- **History:** its "Load more" goes through main's `nextPage`, with a test, like the lists and the comments.
- **Registry and `screen-refs.ts`:** 17 block types; every setting of both sides is classified. `showDelete` and
  `tabs[].feature` stay refused, `convertMoney` is a plain switch.

## Noted, not changed

- Two pieces now read an early amount again in the base currency: main's `MoneyControl` and the form's `readAgain`. They
  agree where both accept. From reading the code: "12.00" typed before the answer JPY is refused by the input, though
  `readAgain` would take it. Nothing wrong is saved. The form's part still holds a save back until the currency is known.
- `docs/ARCHITECTURE.md` ("Amounts", track TUI06) says that a save sent before the answer can still store `USD`, and that
  only list and board cells show no converted amount. For the form block and the timeline this is no longer so. It is
  another track's text.
- The S10 line in `docs/DECISIONS.md` "`useRecords` keeps the rows" was true before this merge only. The code is right either way.
- The first load of the client is 345.91 kB of at most 350 kB.

## Read

- The whole remerge diff; both sides' changes of `RuntimeDataProvider.tsx`, `keys.ts` and `timeline.ts`; `history.ts`,
  `cache.ts`, `errors.ts`.
- `FieldValue`, `MoneyValue`, `MoneyControl`, `DraftControl`, `format.ts`, `form/money.tsx`, the form, list and tabs blocks,
  `CreateButton`, `page-actions.tsx`, `Entry.tsx`, `RelatedChain.tsx`, `screen-refs.ts`, `standard.ts`.
- By script: every file only one side changed is the same in the merge, except the five changed on purpose. In the 23
  files both sides changed, no added line is missing apart from the settled ones.

## Ran

- `node autobuild/steps/tui09-checks.mjs static`, after the last code change: exit 0 (typecheck, lint, check).
- All of `packages/blocks/test`, the data, money, timeline and history tests of the runtime, `tools/ai`, `tools/bundle`,
  after the last code change: exit 0, 131 files, 2122 tests.
- Before the last edits (comments and documents only): `render` and `nav` of the runtime, `forms`, `puck` and
  `page-editor` of the builder, `packages/ui`, `screens.test.ts` of the server: exit 0.
- `pnpm ai:catalogue`: exit 0, no change. `node tools/bundle/report.mjs`: exit 0.
