# TPREP1S13 · Screen: the checklists of a record

## Outcome

The page of a customer or a person has the tab "Checklists": what there is, how far it is, start, go on, look at, report. Whoever lacks the right or the feature sees no trace of it.

**Made of**: one new general block, `checklist_list`, offered in the builder for any record type, and the same component registered as a panel, which the existing block `module_panels` already shows on the CRM pages. No page is coded. A setting on an existing block does not do it: `list` and `detail` read record types, and a checklist is none (`docs/design/part-50.md` 5.1, "Why a checklist is no record type"). Say that in the report.

## Read

- `autobuild/steps/TPREP1-common.md`; `docs/design/part-50.md` 8.1 (table, first row), **8.2 screen 2**; `autobuild/SPEC.md` Q50.108, Q50.114, Q50.116, Q50.121 (last sentences)
- HOWTO "Add a block", "After adding or changing a block type", "Add a panel to a record's page"; `packages/blocks/src/{panels.ts,standard.ts,contract.ts}`, `blocks/module_panels/`, `blocks/meetings/` (a small block with `ahead`); `packages/blocks/test/{panels,standard,module-panels}.test.*`

## Owns

- `packages/blocks/src/blocks/checklist_list/{definition.ts,settings.ts,Component.tsx}` (new) and its line in `standard.ts`; `packages/blocks/src/panels/checklists/index.ts` (new) with five panels and one registration line in `standard.ts`; `packages/blocks/src/checklists/ChecklistView.tsx`
- `builder.pages.block.checklist_list` and the texts; `packages/server/src/ai/block-catalogue.json` through `pnpm ai:catalogue`
- tests: `packages/blocks/test/checklists/{list.test.tsx,view.test.tsx,panel.test.tsx}`; a case in `e2e/a11y/checklists.spec.ts`

## Do not change

- `module_panels`, `panels.ts` (a panel's `Component` there is a **loader**, `() => import(…)`, not a component as the specification writes it); `templates/crm` (its pages carry `module_panels` already: check that `on` is `customer` and `person` there, and if a page lacks it, say so and change nothing).

## Interfaces

- Settings of the block: `typeId`, `recordId`, `title` (language map, optional), `show: 'all' | 'open'`, `templateIds` (which may be started; empty: every offered one), `mayStart` (default true). Feature `checklists.core`. `ahead` names its read.
- `registerRecordPanel({ on, key: 'checklists', feature: 'checklists.core', labelKey: 'checklists:panel', order: 30, Component })` for `unit`, `customer`, `person`, `purchase`, `work_order`.
- `ChecklistView` (`{ checklistId }`, read only): answers and photos by section, *Set aside …* with a reason, "Two answers" shown as such, earlier answers; exported for parts 54 and 55. Photo addresses live 60 seconds: ask for them when seen, at most 60 at once, again when one has ended.
- Per row what `can` allows: *Go on* (opens `checklist=<id>`), *Look at*, *Report (PDF)* (waits for `making`, says why it failed), under *More* *Open again …*, *Remove draft …*, *Erase …*. *Erase …* needs the reason and, for a locked one, says before the yes how many records refer to it and that a signed document or a rental may name it.
- *Start a checklist*: several templates as a list, one alone starts at once; the id is made in the browser, so a double click starts one.
- States: loading, empty with and without the right, no template (with the way to the settings for an admin), error with *Try again*, more than 20 rows (*Show more*), a phone (rows as cards).

## Done when

- `pnpm test packages/blocks/test/checklists packages/blocks/test/panels.test.ts packages/blocks/test/standard.test.ts packages/blocks/test/module-panels.test.tsx packages/builder/test packages/config/test/templates` passes
- without the feature, or without read on the record: no tab, no heading, no text, no request; with the feature and read only: no *Start*
- start with one template, with several, and twice at once; each state of the list above has a test
- the block can be added and set in the builder; its catalogue entry is up to date (`node tools/checks/run.mjs`)
- `pnpm test:e2e e2e/a11y/checklists.spec.ts` has no serious finding on the tab and on *Look at*, in both directions
- the first load before and after in the report; the panel's code loads when its tab is opened
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Verify: exit 0`

## Out of scope

- Pages of units, purchases and work orders (parts 48, 49, 54 bring them), a list over all records, the assistant's screens (`SCREEN_BLOCKS`).

## Added on 31 December 2026

- S06 keeps the reason of every reopening: `.get` answers `reopenings`. `ChecklistView` shows them (reason, who, when) below the state.
- S09 takes the reason of *Erase …* as a choice of four codes with catalog texts, never as typed text: the screen shows a choice, no text field.
- From S06's report: texts for the refusals `no_second_answer`, `not_only_yours`, `belongs_to_step` and `draft`, where S12b has not made them; the reason of *Open again …* takes 500 characters, that of *Set aside …* 2,000.

## Corrections after the second merge of main (76bcacd23a)

Read in the code on 31 December 2026. Where a line here differs from what stands above, this section wins.

- **Made of: as briefed** (rule R-B). `blockPanel` and `list` over a module's view do not exist yet, so the block and the panels stay a component. `module_panels` shows the panels without a change.
- **The block's name.** `checklist_list` will be a finding of `blocks-first`: "is named after the module "checklists"" (`tools/checks/blocks-first.mjs:832`; the module is the first word of the feature key `checklists.core`, singular and plural count as one). Keep the name (SPEC Q50.114, `docs/design/part-50.md:571`, `tprep1-checks.mjs docs`) and give it a line. Do not rename it to one word to get past the check. Do not call it "general" in the report: it lists checklists only.
- **The panels.** Each `registerRecordPanel` whose `Component` is not `blockPanel(…)` is a finding of its own: five panels, five lines.
- Owns, add `tools/checks/blocks-first-allow.json`. `ceiling`: **block 3 to 4, panel 0 to 5**; route and table unchanged. Every new line has `"track": "TBLK12", "added": "TPREP1"` (the only exception allowed, `:982-983`), not `"stays"`. Lines are sorted by kind, then name:

  ```json
  { "kind": "block", "name": "checklist_list", "reason": "The checklists of one record, for any record type: they are no record type, and `list` cannot read a module's data yet; becomes `list` over a view.", "track": "TBLK12", "added": "TPREP1" }
  { "kind": "panel", "name": "customer checklists", "reason": "The checklists of the record as a panel, drawn by the component of `checklist_list`; becomes `blockPanel` with a general list.", "track": "TBLK12", "added": "TPREP1" }
  ```

  then the same panel line for `person checklists`, `purchase checklists`, `unit checklists`, `work_order checklists`. The block line stands before `datasource.table`; the panel lines after the last `block` line. Write them in the file's own layout, one member a line.
- **How to register**, so that the check can read it (`:703-711`): five calls of `registerRecordPanel`, each with `on` and `key` written out: `{ ...shared, on: 'unit', key: 'checklists' }` with a `const shared` object is fine. **No loop, no `map`, no helper that makes the panel**: "its place and its key are not written out" or "handed on instead of called". They may stand in one function in `panels/checklists/index.ts`, called by one line in `standard.ts`; never at the top level of a file (HOWTO, "Add a panel to a record's page", 2).
- `standard.ts` imports the block from `./blocks/checklist_list/definition.ts`; run `pnpm ai:catalogue` **before** `blocks-first`, which counts block types from that file.
- Leave `audiences` out (members only) and `packages/blocks/src/portal.ts` alone; `packages/blocks/test/portal-registry.test.ts` compares the two.
- **The report now needs**: `NOT FROM BLOCKS: the checklists of a record: a checklist is no record type, and a list over a module's data and blockPanel come with part 60 (rule R-B); TBLK12 converts the block and its five panels`.
- Done when, add: `node tools/checks/blocks-first.mjs` exits 0; `packages/blocks/test/portal-registry.test.ts` passes. The new a11y case shares the 60 s named in S12b.
- Decided by the track session: the six lines with `track: TBLK12, added: TPREP1` and the two ceilings are taken, as rule R-B of part 60 and the exception of its line 225 foresee. Not `stays`, and no other line of the file is touched.
