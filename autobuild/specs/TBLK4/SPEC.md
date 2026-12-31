# Spec of track TBLK4: the block that draws a module's settings, and pages that ship with the app

Part 60, order 935. Design: `docs/design/part-60.md` (2 D9, D10, D12; 4.6, 4.7, 4.8 `settings`, 4.9; 5; 9). Steps `TBLK4S01` to `TBLK4S14`. No migration, no online step: no stored value moves. Branch `claude/final-build-tblk4`. Needs: `TBLK1`; `TUI08`.

Words: a *registry module* keeps its values in `tenant.module_settings`. A *bound module* declares its settings in the registry but keeps the values in its own table, read and written by its own two procedures. A *standard page* is a configured page that ships with the app.

## Where the track starts

- `packages/settings-registry` (`defineSetting`, `defineModule`, `f.*`, `FieldDescription`), `packages/server/src/settings-module/` (`MODULE_SETTINGS`, one module `shell` with 3 settings), procedures `settings.module.get`, `.set`, `.reset`, check `settings-docs` for `docs/SETTINGS.md`.
- `TUI08`: `@erp/ui/setting-field`; procedure `settings.module.list`; client pages `/settings/modules` and `/settings/modules/$module` in `apps/client/src/views/settings/module-settings/` (`form`, `list`, `locked`, `source`).
- `TBLK1`: `ModulesAccess.settings` and `.settingsHref` as shapes, the key `blocks.general`.
- `PageView` (`packages/runtime/src/render/PageView.tsx`) draws a page of the resolved configuration by id; `RuntimeShared` in `render/context.tsx`; drawers are found by `openablePage`.
- Settings with their own table and procedures: `device.settingsGet/Set`, `emailSettings.get/.set`, `schedule.settings.get/.set`.

## Requirements

- **Q60.60 Bound modules.** `defineBoundModule` as design 4.6, with optional `params`; scope `tenant` only; refused at declaration: a preset, a sensitive field, a procedure that is not in the catalogue. `moduleSettingsFor(ctx)` throws for a bound module. `docs/SETTINGS.md` has a section "Kept by the module itself".
- **Q60.61 Reading and writing.** `ModulesAccess.settings(module)` gives one shape for both sorts: descriptions, values, version, `canEdit`, `saveOne` (registry) or `saveAll` (bound), `reset`, problems by path. A bound write is one call of the module's procedure with the version read; `CONFLICT` keeps what was typed and shows both values.
- **Q60.62 The block `settings`.** Settings and states of design 4.8 and 4.9. TUI08's form becomes the block's component; nothing of it is written twice. Registry modules keep: one setting at a time, where the value comes from, reset. `keys` choose and order; an unknown key is left out.
- **Q60.63 First bound modules.** `device`, `email`, `schedule` (eight rules and the weekly hours as an object of seven lists of open and close). The values shown and written are those of the procedures, tested with 500 random documents each.
- **Q60.64 Standard pages.** `StandardPage` as design 4.7: a chunk per page, texts from the catalog, `pageSchema`, drawers of the same file, state of error with *Try again*. A test over all files: ids unique and permanent (list `apps/client/src/pages/ids.json`, only added to), every text key exists, every block type, view, operation and setting exists, no tenant id.
- **Q60.65 A company's own version.** `x_std_<name>` before `std_<name>` before the shipped page; `?standard=1` shows the shipped one; the route's access rule decides in all three cases. In the builder *Make it ours* copies the page and its drawers into the draft with new ids and the texts in the company's languages, and *Back to the standard page* removes it. Above a company's own version the route draws, outside the page, the line "Changed by your company. Show the original" for people who may change settings; it opens `?standard=1` and no configuration removes it. A shipped page sets `RuntimeShared.ours`; a company's own version does not (Q60.43 of `TBLK3` reads it).
- **Q60.66 The page of a module's settings.** `/settings/modules/$module` is the first standard page (`module_settings`, param `module`); `settingsHref` gives its address, or a module's own page where one is named in the registry.
- **Q60.67 Builder.** The block is offered with a picker of modules and of their settings.
- **Q60.68 The key.** `blocks.general` guards the block in a tenant's configuration, not in a shipped page.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| Values unchanged | 500 random documents per bound module: read, shown, saved without a change gives the same document | `pnpm test packages/settings-registry/test/bound.test.ts` |
| KB1 | one address less to convert (`/settings/modules/$module`), or none added | `node tools/checks/blocks-first.mjs --count` |
| KB4 | shell not more than 2 kB larger; a standard page is one request for its chunk | `pnpm kpi:k6 --gate` |
| KB3 | 0 leaks, 100 % | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

The page of a module's settings looks as TUI08 made it. A company with the builder and `blocks.general` can put settings on its own pages and replace that page by its own version.

## Frozen clauses changed

None. `x_std_…` and `std_…` are ordinary keys of configuration.md 1.4.

## Out of scope

Converting `/settings/device`, `/settings/email`, `/settings/scheduling` (`TBLK8`, `TBLK9`); the field `pick` (`TBLK5`); staff presets of TUI08; standard pages in the staff app (`TBLK11`).

## Decisions taken by default

- A file name of a page has at most 34 characters, so that `x_std_<name>` fits in 40.
- A replaced page that no longer parses shows the shipped page and a line for the admin.
- Bound values are not offered to workflows or the assistant here.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TBLK4S01 | Bound modules in the registry | build | `defineBoundModule`, refusals, `docs/SETTINGS.md`, its check. `pnpm test packages/settings-registry`, `pnpm settings:docs` | opus, high | opus, high | Q60.60 |
| TBLK4S02 | One way to read and write | build | `packages/runtime/src/data/module-settings.ts`. `pnpm test packages/runtime/test/modules/settings.test.ts` | opus, high | opus, high | Q60.61 |
| TBLK4S03 | The block | build | `packages/blocks/src/blocks/settings/`, line in `standard.ts`, catalogue for the AI, TUI08's page on it. `pnpm test packages/blocks/test/settings apps/client`, `pnpm ai:catalogue` | opus, high | opus, high | Q60.62 |
| TBLK4S04 | `device` and `email` | build | declarations beside their procedures' contracts, tests. `pnpm test packages/settings-registry/test/bound.test.ts` | sonnet, medium | opus, high | Q60.63 |
| TBLK4S05 | `schedule` | build | the rules and the hours. The same test | sonnet, medium | opus, high | Q60.63 |
| TBLK4S06 | Standard pages | build | `packages/runtime/src/standard/`, `apps/client/src/pages/index.ts`, the test over all files. `pnpm test packages/runtime/test/standard apps/client/test/pages.test.ts` | opus, high | opus, high | Q60.64 |
| TBLK4S07 | A company's own version | build | lookup, `?standard=1`, the error line. `pnpm test packages/runtime/test/standard` | opus, high | opus, high (who sees what) | Q60.65 |
| TBLK4S08 | *Make it ours* | build | builder command and its way back. `pnpm test packages/builder` | opus, high | opus, high | Q60.65 |
| TBLK4S09 | The first page | build | `apps/client/src/pages/module_settings.json`, the route, `settingsHref`, TUI08's view removed, its browser cases unchanged. `pnpm test:e2e` on TUI08's suite | sonnet, medium | opus, high | Q60.66 |
| TBLK4S10 | In the builder and the gallery | build | pickers, `featureIssue` for the block, gallery `settings.json`, `e2e/blocks-settings.spec.ts`. Those files | sonnet, medium | opus, high | Q60.67, Q60.68 |
| TBLK4S11 | Break it | harden | an agent that did not see the work: two admins, an older client, a retired key, a page that does not parse, a right taken away, `ar-XB`, 360 points, keyboard alone. The suites above | opus, high | opus, high | all |
| TBLK4S12 | Integration | integrate | `pnpm verify`, `pnpm test:e2e e2e/blocks-settings.spec.ts`, `pnpm test:a11y` | opus, medium | opus, high | all |
| TBLK4S13 | Acceptance | accept | `pnpm accept:run --only verify,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k6 --strict` | sonnet, medium | none | all |
| TBLK4S14 | Documents | docs | `docs/HOWTO.md` "Settings that already have a table" and "Add a standard page", `docs/BLOCKS.md`, `docs/RUNBOOK.md` (a wrong page: correct it for one customer or all; the key `settings.module` belongs in the plans), `docs/BUILD_REPORT.md` | sonnet, medium | sonnet, medium | all |

Order: S01, S02, S03; S04, S05 beside S06; S07, S08, S09; S10 to S14.
