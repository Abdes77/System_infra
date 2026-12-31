# Spec of track TBLK5: lists of anything, with actions, and the block that arranges a page

Part 60, order 935. Design: `docs/design/part-60.md` (2 D6, D7, D8; 4.5, 4.6 `f.pick`, 4.8, 4.9; 5; 9). Steps `TBLK5S01` to `TBLK5S16`. No migration, no online step. Branch `claude/final-build-tblk5`. Needs: `TBLK2`, `TBLK3`, `TIP14`.

Words: a *source* is a record type or a module view. *Row actions* stand on a row, *bulk actions* on the ticked rows, *head actions* above the list.

## Where the track starts

- `list` (`packages/blocks/src/blocks/list/`): settings `typeId`, `columns`, `filter`, `sort`, `pageSize`, `userFilter`, `convertMoney`; events `rowClick`, `create`; CSV tools. `datasource.table` has a table of its own (347 lines). `text` is the only container without its own meaning.
- `TBLK2`: `useRows(source)` with one shape for records and views. `TBLK3`: `BlockAction`, `ActionBar`, `eventsOf`, `can`, `runOperation`, `OperationForm`.
- `TIP14`: `registerRecordPanel`, `panelsFor`, block `module_panels` in `packages/blocks/src/panels.ts`.
- Settings of a block are drawn from its schema by `packages/builder/src/forms/SettingsForm.tsx`. The assistant's table `SCREEN_REFS` must name every setting.
- Installed and used: `@tanstack/react-table`, `@dnd-kit/core`, `cmdk`. No package is added.

## Requirements

- **Q60.80 One table.** `packages/blocks/src/table/` as design 4.8, used by `list` and `datasource.table`; the pages, tests and pictures of both stay as they are.
- **Q60.81 `list` over a view.** Setting `source { view, params }`; exactly one of `source` and `typeId`; stored settings of today load unchanged and mean the same; version stays 1. Columns, sort, the person's filter and the filter editor work on a view's marked columns; a hidden column is absent; CSV tools show only for records.
- **Q60.82 More of a list.** `search`, `indentBy`, `appearance: 'cards'`, `empty`, `rowAction`, each with a default that keeps today's look.
- **Q60.83 Row and head actions.** `rowActions`, `headerActions`; the event carries `id`, `version` and the row's values; a button follows `can` and `when`; for records an action may be any of the eight.
- **Q60.84 Bulk actions.** Ticks with "all on this page", at most 200; one call with `batchArg`, else one after the other with *Stop* and "18 done, 2 refused" with a reason per row; ticks survive sorting and are cleared by a new filter.
- **Q60.85 `layout`.** As design 4.8, 4.9. Slots from its settings; a slot whose blocks are all absent closes up.
- **Q60.86 `f.pick`.** In `packages/settings-registry` with its description, `checkPick` on the server for registry modules, and the control in `@erp/ui/setting-field`: a search field over the view, several with chips, title and description and, where the view has a column `swatches`, colours. A value whose row one may not see shows "not visible to you" and stays. The args for roles of `members.invite` and `members.setRoles` become picks over `roles.all`.
- **Q60.87 A panel from a block.** `blockPanel(type, settings)` in `packages/blocks/src/panels.ts`; the check `blocks-first` does not count it.
- **Q60.88 In the builder.** Pickers for source, params, columns of a view and for actions; a page made with them round-trips through the JSON panel.
- **Q60.89 Everywhere else.** `SCREEN_REFS` has every new setting (`refused` for source and actions); `print` of `list` prints a view's rows as it prints records'; `pnpm ai:catalogue`.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| Nothing changed for today's lists | `e2e/blocks-list.spec.ts`, `e2e/data-from-outside.spec.ts`, `e2e/crm.spec.ts` pass unedited | `pnpm test:e2e` with those files |
| K3 | not worse | `pnpm kpi:k3 --gate` |
| Drawing 200 rows of 12 columns with actions | at most 100 ms in the component test | `pnpm test packages/blocks/test/table/speed.test.tsx` |
| KB3, KB4 | 0 leaks, 100 %; shell at most 2 kB larger | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k6 --gate` |
| Browser time | the new suites at most 50 s together | `pnpm test:e2e e2e/blocks-list-views.spec.ts e2e/blocks-layout.spec.ts` |

## What changes for people using the app

Pages of today stay as they are. With `blocks.general` on, whoever builds pages can list a module's data, give rows and lists buttons, and arrange blocks in columns and sections.

## Frozen clauses changed

None. The settings of a block are no contract; `eventsOf` came with `TBLK3`.

## Out of scope

Editing in the table (`lines`, `TBLK6`); `board` and `calendar` over a view (the first track that needs it adds the setting `source`: design 11, TPO4); converting pages.

## Decisions taken by default

- Two row actions are shown, the rest are in the menu; a `danger` one is always in the menu.
- A click on a row that has no `rowAction` does what it does today.
- `layout` nests at most three deep in the builder.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TBLK5S01 | The table, taken out of `list` | build | `packages/blocks/src/table/`, `list` on it. `pnpm test packages/blocks`, `pnpm test:e2e e2e/blocks-list.spec.ts` unedited | opus, high | opus, high | Q60.80 |
| TBLK5S02 | `datasource.table` on it | build | its component. `pnpm test packages/blocks/test/datasource`, `pnpm test:e2e e2e/data-from-outside.spec.ts` | sonnet, medium | opus, high | Q60.80 |
| TBLK5S03 | A list over a view | build | setting, columns, filter, sort, states. `pnpm test packages/blocks/test/list` | opus, high | opus, high | Q60.81 |
| TBLK5S04 | Search, tree, cards, empty | build | the four settings. The same tests | sonnet, medium | opus, high | Q60.82 |
| TBLK5S05 | Row and head actions | build | the two settings, events, `rowAction`. The same tests | opus, high | opus, high | Q60.83 |
| TBLK5S06 | Bulk actions | build | ticks and the runner. `pnpm test packages/blocks/test/list/bulk.test.tsx` | opus, high | opus, high | Q60.84 |
| TBLK5S07 | `layout` | build | the block, gallery `layout.json`. `pnpm test packages/blocks/test/layout-block` | sonnet, medium | opus, high | Q60.85 |
| TBLK5S08 | `f.pick` | build | description, control. `pnpm test packages/settings-registry packages/ui` | opus, high | opus, high | Q60.86 |
| TBLK5S09 | `checkPick` | build | the store's check as the caller, attack cases (another tenant's id, an id one may not see). `pnpm test packages/server/test/settings-module`, `pnpm kpi:k1 --gate` | opus, high | opus, high | Q60.86 |
| TBLK5S10 | A panel from a block | build | `blockPanel`. `pnpm test packages/blocks/test/panels` | sonnet, medium | opus, high | Q60.87 |
| TBLK5S11 | In the builder | build | pickers, round trip, `featureIssue` for `layout` and `source`. `pnpm test packages/builder packages/server/test/procedures` | opus, high | opus, high | Q60.88 |
| TBLK5S12 | Assistant, print, catalogue | build | `SCREEN_REFS`, `print`, `block-catalogue.json`. `pnpm test packages/server/test/assistant packages/blocks/test/screen-settings.test.ts` | sonnet, medium | opus, high | Q60.89 |
| TBLK5S13 | Break it | harden | an agent that did not see the work: rows that vanish while ticked, a column hidden meanwhile, 200 refusals, long words, `ar-XB`, 360 points, keyboard alone. The suites above | opus, high | opus, high | all |
| TBLK5S14 | Integration | integrate | gallery `list-view.json`, `e2e/blocks-list-views.spec.ts`, `e2e/blocks-layout.spec.ts`, a11y entries. `pnpm verify`, `pnpm test:a11y` | opus, medium | opus, high | all |
| TBLK5S15 | Acceptance | accept | `pnpm accept:run --only verify,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k3,kpi:k6 --strict` | sonnet, medium | none | all |
| TBLK5S16 | Documents | docs | `docs/HOWTO.md` "A list page without code", "A record panel without code"; `docs/BLOCKS.md`; `docs/ARCHITECTURE.md`; `docs/BUILD_REPORT.md` | sonnet, medium | sonnet, medium | all |

Order: S01; S02 beside S03; S04, S05, S06 in order; S07, S08 to S10 beside them; S11, S12; S13 to S16.
