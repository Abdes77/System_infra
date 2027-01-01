# TPREP1S14 · Screen: settings, checklists

## Outcome

An admin finds "Checklists" in the settings with the two ready ones, writes a new one or copies one, sees it as on a phone while writing, and publishes it. Checklists under way keep their version.

**Made of**: a settings page from the shell's entry and the shared parts (`PageFrame`, `FormDrawer`), the preview from the item parts of `ChecklistFill` (S12b), and one hand-coded editor. The report carries `NOT FROM BLOCKS: settings, checklists: the template editor is planned as code (part 60, row TPREP1: R-B, TBLK12); a template is a versioned document, not values the settings registry can hold`. Plain values would go to the registry (R-C): this track has none, so it only declares the module.

## Read

- `autobuild/steps/TPREP1-common.md`; **`docs/design/part-50.md` 8.2 screen 3**; `autobuild/SPEC.md` Q50.103, Q50.114, Q50.115, Q50.119
- HOWTO "Add a settings page with a form drawer", "Add a screen to the shell", "Declare a module setting"; `apps/client/src/screens/settings.connections.tsx` with its view, `views/settings/parts/`, `views/settings/data-in-access.ts`, `apps/client/src/own-api.ts` (`ownWork()`) and its use in `views/builder.tsx`
- how the builder drags with keys (`grep -rln "@dnd-kit" packages/blocks/src packages/builder/src`)

## Owns

- `apps/client/src/screens/settings.checklists.tsx`, `apps/client/src/views/settings/checklists/` (new), the line in `data-in-access.ts`; `registerShellEntries` in `packages/server/src/procedures/checklists.ts` with an icon that exists already (a new one costs first load)
- `packages/server/src/checklists/settings.ts`: `defineModule('preparation', [])` and its line in `MODULE_SETTINGS`; `docs/SETTINGS.md` through `pnpm settings:docs` (an empty module writes no line there)
- tests: `apps/client/test/settings-checklists.test.tsx`, `e2e/checklists-settings.spec.ts`, a case in `e2e/a11y/checklists.spec.ts`, the lines in `packages/server/test/shell/entries.test.ts` and `registration.test.ts`

## Do not change

- The shared parts of the settings; the shell; the procedures of S03 (repair a fault, name it).

## Interfaces

- The list: name, where it is offered, version, *From your industry* or *Changed*, *Draft*; *New*, *Copy*, *Archive …*. "Your industry has a newer version": *Take it as a draft*.
- The editor: sections and items moved by drag **and** by keys and buttons, kind, required, options, limits of a number, photos (least, most, when not fine), note when not fine, *May not apply*, `reading: 'usage'` with the sentence of Q50.119; keys are made by the editor and never shown. Beside it the preview. From 768 points on; below it one item at a time without the preview.
- It saves with *Save draft* and `expectedVersion`. Somebody else saved meanwhile: *Load theirs*, *Keep mine as a copy*; what was typed is never lost. Leaving with unsaved work asks. All calls through `ownWork()`.
- *Publish …* says how many checklists are under way and that they keep their version; `keys_changed` in words at the item (a published option that is reworded: "add it as a new option"); at the limit of 200 the sentence says so.
- Where class keys are offered nobody can choose one in this track (no class reader): the editor does not show the choice.
- Without `customize` the page and its `loadData` answer as `pageAllowed` says, and the entry is absent.

## Done when

- `pnpm test apps/client/test/settings-checklists.test.tsx apps/client/test/settings-parts.test.tsx packages/server/test/shell packages/server/test/settings-module packages/settings-registry packages/i18n/test/i18n.test.ts` passes
- `pnpm test:e2e e2e/checklists-settings.spec.ts e2e/a11y/checklists.spec.ts e2e/signin.spec.ts` passes (the last names every entry of the settings for a member of the gallery: it stays as it is, because ours needs `customize`): make one, preview, publish, start it on a record, publish a new version while that one is in use, two editors at once. At most 25 seconds; with S12b the track stays under 60
- each state has a component test: loading, only the two ready ones, error at a field, `keys_changed`, conflict, limit, no right, a phone
- keyboard alone: an item is moved, changed and removed; no serious finding in both directions
- the first load before and after in the report: at most 1 kB more than at the start of the track, and under 350 kB
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Verify: exit 0` and the `NOT FROM BLOCKS` line

## Out of scope

- Processes (TPREP2), the values `cardFields`, `idleDays`, `closeReadyDays` (TPREP2), a page for the registry's values (TUI08).

## Corrections after the second merge of main (76bcacd23a)

Read in the code on 31 December 2026. Where a line here differs from what stands above, this section wins.

- **Made of: as briefed** (rule R-B, row TPREP1: "template editor as planned", TBLK12). There is no `StandardPage` and no block that could draw the list of templates, so the whole page stays coded with the brief's `NOT FROM BLOCKS` line. Declare no view or operation.
- **`tools/checks/blocks-first-allow.json` has the line already** (`:382-387`, `client /settings/checklists`, track TBLK12, `"expected": "TPREP1"`). Owns, add that file: take `"expected"` away and correct the reason to what was built (HOWTO: "A screen that was only `expected`"). Keep `"track": "TBLK12"`, add no `"added"`, and **leave the ceiling of route at 72**: the line is counted already. The screen file must be `settings.checklists.tsx`, one address; a second address would be a new finding.
- Paths that moved: `parts/problem.ts` is gone, use `problemOf(error, <map of the page>)` of `@erp/ui/problem`; `useReturnFocus`, `usePhone` and `SELECT_CLASS` are in `@erp/ui/page-parts`. `parts/PageFrame.tsx` and `parts/FormDrawer.tsx` stay the ones to import in the client: they add the texts. "Do not change: the shared parts" now also means `packages/ui/src/components/page-parts/` and `packages/ui/src/problem.ts`. Import neither entry through `@erp/ui`: it would cost first load.
- `defineModule('preparation', [])` in `MODULE_SETTINGS` needs the texts `shell:moduleSettings.modules.preparation.title` and `.about` in both language files, else `packages/server/test/settings-module/catalog.test.ts` is red (it is in your Done-when). The module is then listed on `/settings/modules` and says that it has no settings yet (`apps/client/src/views/settings/module-settings/form.tsx:533`). Do not hide it with `own-pages.ts`: `/settings/checklists` is not the page of its values.
- `packages/server/test/shell/entries.test.ts` has three more entries (`portal portal-links portal-domain`) in every row: add `checklists.core` to `KEYS`, `checklists` at the place of its `order` in all rows, and its own "only" and "all but" rows. Add the entry to `apps/client/test/shell-of.ts` too: the client's tests take the menu from there.
- One more spec file: the title in `tools/test/e2e-shards.test.ts` moves by one more (1/105 to 1/106 when S08's file stands); `--moves` as in S12b.
- First load: old "at most 1 kB more than at the start of the track". New: at most 1 kB more than **`C base`** (76bcacd23a), as KPREP11 judges it, and under 350 kB. Main changed by itself since the track began.
- Done when, add: `node tools/checks/blocks-first.mjs` exits 0. The new a11y case shares the 60 s named in S12b.
