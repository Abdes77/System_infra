# Spec of track TBLK6: lines edited in place, summaries, and figures of a module

Part 60, order 935. Design: `docs/design/part-60.md` (4.8 `lines`, `summary`, `figure`, `chart`, `form`; 4.9; 5; 9). Steps `TBLK6S01` to `TBLK6S14`. No migration, no online step. Branch `claude/final-build-tblk6`. Needs: `TBLK2`, `TBLK3`. It runs beside `TBLK5` and shares with it only the builder's lists and `standard.ts`.

Words: the *parent* is what lines belong to (an invoice, an order). A *set* is all lines of one parent. A *check* is a view of kind `rows` that is given the lines while typing and answers them calculated; *totals* is one of kind `one` that is given the same lines.

## Where the track starts

- `TBLK2`: `useModuleRow` (kind `one`), `useRows(source)`. `TBLK3`: `ActionBar`, `BlockAction`, `run`, `OperationForm`, `eventsOf`, `can`.
- Records are written by `useAction()` with their version; conditions are `Expr`; field inputs and `FieldValue` are in `packages/blocks`.
- `figure` and `chart` need `typeId`; `form` needs `typeId`. Drag and keyboard code for moving things: `@dnd-kit/core`, blocks `board` and `calendar`.
- Consumers that wait for this: the invoice, stock, purchasing and ledger pages (`TUI12` to `TUI15`), offers (`TSAL2`), work orders (`TWRK1`). Their documents are saved by one procedure that takes the whole set.

## Requirements

- **Q60.100 `summary`.** As design 4.8, 4.9: over a record or a view of kind `one`; items as row, total, figure, badge, progress; actions; read again after an operation that names it; may poll every 5 seconds while an item `when` says "under way" (setting `refreshWhile: Expr`).
- **Q60.101 The model of lines.** `packages/blocks/src/blocks/lines/model.ts`, pure: add, change, remove, move, undo, which cells are changed, what is sent; 10,000 random edits against a plain list give the same set.
- **Q60.102 The grid.** Keyboard, screen reader and phone as design 4.9; every key also as a button; focus never falls to the top of the page.
- **Q60.103 Lines that are records.** One save per line with its version; saved and refused shown per line; hidden and read-only fields as the record store says.
- **Q60.104 Lines of a module.** `source { view, params, save, arg }`: the operation gets the whole set and the parent's version in one call; `CONFLICT` keeps what was typed, shows the other's change and never merges by itself.
- **Q60.105 Calculated while typing.** `check` and `totals` are asked 300 ms after the last key, the newest answer wins, a slow or refused one leaves the last figures marked "being calculated"; the browser calculates no money.
- **Q60.106 Adding.** `add.from` over a type or a view with search and code scanner input (keys ending in `Enter`), `fill` maps the chosen row to the line; `order`; `min`, `max` 200; `readOnly`.
- **Q60.107 `figure` and `chart` over a view.** `source` instead of `typeId`, exactly one; at most 100 grouped rows; pages of today unchanged.
- **Q60.108 A form of an operation.** `form` with `operation` instead of `typeId`, on a page or in a drawer; args bound from page variables; `saved` with the answer's row.
- **Q60.109 Builder, gallery, assistant.** Settings with pickers, the four gallery pages, `SCREEN_REFS`, `print` of `lines` and `summary`, `pnpm ai:catalogue`, `featureIssue`.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KB6 typing | at most 50 ms per key at p95 with 200 lines and 12 columns | `pnpm test packages/blocks/test/lines/speed.test.tsx` |
| Nothing lost | 1,000 random runs with lost answers, conflicts and refusals: what was typed is on screen or stored, never neither; never stored twice | `pnpm test packages/blocks/test/lines/save.test.tsx` |
| Pages of today | `e2e/blocks-form.spec.ts`, `e2e/live-data.spec.ts` unedited | `pnpm test:e2e` with those files |
| KB3, KB4 | 0 leaks, 100 %; shell at most 2 kB larger | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k6 --gate` |
| Browser time | the new suites at most 40 s together | `pnpm test:e2e e2e/blocks-lines.spec.ts e2e/blocks-summary.spec.ts` |

## What changes for people using the app

Nothing on pages of today. With `blocks.general` on, whoever builds pages has blocks for lines, summaries, a module's figures and an operation's form.

## Frozen clauses changed

None.

## Out of scope

The pages of invoices, stock, purchasing and accounting (their own tracks); pasting from a spreadsheet (`TFIG6` adds the setting `paste`); formulas in cells.

## Decisions taken by default

- Lines of a module are saved together with *Save*; lines that are records are saved when the row is left.
- Leaving the page with unsaved lines asks once.
- A total that the server did not give is not shown.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TBLK6S01 | `summary` | build | the block over a record and a view, gallery `summary.json`. `pnpm test packages/blocks/test/summary` | opus, high | opus, high | Q60.100 |
| TBLK6S02 | The model of lines | build | `lines/model.ts`, random tests. `pnpm test packages/blocks/test/lines/model.test.ts` | opus, high | opus, high | Q60.101 |
| TBLK6S03 | The grid | build | drawing, editing cells, keyboard, screen reader. `pnpm test packages/blocks/test/lines/grid.test.tsx` | opus, high | opus, high | Q60.102 |
| TBLK6S04 | Lines that are records | build | saving per line. `pnpm test packages/blocks/test/lines/save.test.tsx` | opus, high | opus, high | Q60.103 |
| TBLK6S05 | Lines of a module | build | saving the set, conflict. The same test | opus, high | opus, high | Q60.104 |
| TBLK6S06 | Calculated while typing | build | `check`. `pnpm test packages/blocks/test/lines/check.test.tsx` | opus, high | opus, high | Q60.105 |
| TBLK6S07 | Adding, order, phone | build | `add.from`, moving, cards with a sheet. `pnpm test packages/blocks/test/lines` | sonnet, medium | opus, high | Q60.106 |
| TBLK6S08 | Figures and charts over a view | build | the setting in both blocks. `pnpm test packages/blocks/test/figure packages/blocks/test/chart` | sonnet, medium | opus, high | Q60.107 |
| TBLK6S09 | A form of an operation | build | the setting in `form`. `pnpm test packages/blocks/test/form`, `pnpm test:e2e e2e/blocks-form.spec.ts` | sonnet, medium | opus, high | Q60.108 |
| TBLK6S10 | Builder, assistant, print | build | the rest of Q60.109. `pnpm test packages/builder packages/server/test/assistant` | opus, high | opus, high | Q60.109 |
| TBLK6S11 | Break it, and speed | harden | an agent that did not see the work: two people on one document, a slow check, a lost answer, 200 lines on a phone, `ar-XB`, keyboard alone; KB6. The suites above | opus, high | opus, high | all |
| TBLK6S12 | Integration | integrate | a test module with a document of its own in the gallery, `e2e/blocks-lines.spec.ts`, `e2e/blocks-summary.spec.ts`, a11y entries. `pnpm verify`, `pnpm test:a11y` | opus, medium | opus, high | all |
| TBLK6S13 | Acceptance | accept | `pnpm accept:run --only verify,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k6 --strict` | sonnet, medium | none | all |
| TBLK6S14 | Documents | docs | `docs/HOWTO.md` "A document page: head, lines, totals", `docs/BLOCKS.md`, `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md` | sonnet, medium | sonnet, medium | all |

Order: S01 and S08 beside S02, S03; S04 to S07 in order; S09, S10; S11 to S14.
