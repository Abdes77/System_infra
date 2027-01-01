# Review of TUP1S01 · The lists of blocks

The table, `read` and `put` are right. Two small things were found and repaired. No protected path was changed, and no frozen contract file.

## Found

1. **Low, a missing case (repaired).** The brief says an id is any text. A planted fault that refuses the empty text stayed green in both test files. Case `lists 8` of `packages/config/test/personal-lists.test.ts` now reads and puts back an empty text and a space as ids. With the same fault planted again it goes red.
2. **Low, an inexact reason (repaired in words, behaviour unchanged).** The comment in `packages/config/src/personal/lists.ts` and the first `- TUP1S01:` line of `docs/DECISIONS.md` say that a view's columns always replace those of the `list`. `listWithView` does so only where the view names columns; otherwise the block's own are drawn. Such a list cannot be arranged either. The brief decides this on purpose, since these functions are not given the views, so it stays. The comment is corrected and a line is added at the end of `docs/DECISIONS.md`.

## For the next steps (nothing to repair here)

- `put` of `list` and `detail` makes an item of any id the settings do not hold. It cannot know which ids are own fields. TUP1S02 must hand it only ids that `read` gave, or that are in `PersonalOwn.fields` for the block's record type, each once and within `min`, `max` and `groupMax`.

## The questions of the brief

- Each number stands in the block's schema: `columns` max 30 and at least one without a view; `fields` 1 to 60 in 1 to 20 sections, so 1200; `BOARD_MAX_CARD_FIELDS` 3 and no minimum; `tabs` 1 to 20.
- A sixth block: `datasource.table` (`columns`) and `module_panels` (`order`, `hidden`) hold lists a user could want to order. They are keys of an outside source and keys of panels, not ids of fields or tabs, so the closed table of the design leaves them out. This is no fault of the step.
- The sentences in `WITHOUT` were compared with the settings schema of each of the 12 blocks; all are true.
- The count for `templates/crm` was made again with a script of my own: 16 `list` blocks, none with a `viewId`, none without columns.
- The `DECISIONS` line on `prune` of `packages/config/src/resolve.ts` is true: an emptied array inside another array goes with its element.
- `THIRD_PARTY.md`: the step copied no file, so no row is owed.

## Evidence

Ran: `tup1-checks.mjs cases` for both test files, before and after my changes (lists=9 passed, registry=4 passed); after them `node tools/verify.mjs --only typecheck` (ok, 70 s), `--only lint` (ok, 27 s), `--only check` (ok, 131 s) and `tup1-checks.mjs surface TUP1S01` (ok, 4 paths). `pnpm verify` was not run, as the brief says.
Planted: 15 faults, each alone, with both test files run and the file restored; the seven of the brief and eight more, in the table below. 14 went red at once; the one that stayed green went red after the added case.
Callers: `grep -rn` for `PERSONAL_LISTS` and `PersonalList` finds only `packages/config/src/personal/lists.ts`, the export line in `packages/config/src/index.ts` and the two test files; no product code calls them yet.
Read: whole: `packages/config/src/personal/lists.ts`, both `personal-lists.test.ts`, `packages/config/src/personal/ids.ts`, `packages/blocks/src/standard.ts`, `packages/blocks/src/blocks/view.ts`, `settings.ts` of `list`, `detail`, `form`, `board` and `tabs`. In part: `settings.ts` of the 12 other blocks (all but their import lines), `prune` and `trimBlocks` of `packages/config/src/resolve.ts`, `docs/design/part-47.md` section 5.

| Fault | Cases that went red |
| --- | --- |
| a column's `total` lost by `put` | lists 3, 4, 5 |
| the max of `columns` 31 | registry 2, 3 |
| a block taken out of both tables (`text`) | registry 1 |
| an id twice accepted | lists 8 |
| an id twice accepted across sections (own) | lists 8 |
| `put` writes into its input: one array | lists 3, 4, 5, 9 |
| `put` writes into its input: sections (own) | lists 3, 4, 5, 6, 9; registry 3 |
| the empty list read as one empty group | lists 7, 8; registry 3 |
| a list with a `viewId` read by its columns | lists 7 |
| a `viewId` counts only without columns (own) | lists 7 |
| `put` takes another number of groups, sections (own) | lists 8 |
| `put` takes another number of groups, one array (own) | lists 8 |
| an id that is a number accepted (own) | lists 8 |
| an unknown id makes a tab (own) | lists 1, 5; registry 3 |
| an empty text refused as an id (own) | none at first; lists 8 after the added case |
