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
