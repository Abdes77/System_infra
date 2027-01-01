# Spec of track TBLK1: the check that counts hand-coded screens, shared small parts, and the package where modules name their data and operations

Part 60, order 935 of the board, `docs/REQUIREMENTS.md` section 4.2. The design is `docs/design/part-60.md` (2 D4, D5, D12, D15; 4.1, 4.3, 4.10; 6; 9); it holds exact names and wins where this spec is shorter. Steps `TBLK1S01` to `TBLK1S10`. No migration, no online step. Branch `claude/final-build-tblk1`. Needs: nothing.

Words: a *view* here is a module view (a named read a module registers), never the saved view of the configuration. An *operation* is a named act a module registers. The *allow file* is `tools/checks/blocks-first-allow.json`.

## Where the track starts

- Checks are files `tools/checks/<name>.mjs` listed in `tools/checks/index.json`, with helpers in `tools/checks/lib.mjs` (`finish`, `rootFromArgs`, `read`, `lineOf`), fixtures in `tools/checks/fixtures/<name>` and `selftest.mjs`. An allow file with reasons exists for `design-colors`.
- Routes: `apps/client/src/router.tsx` (one of its addresses, `/p/$pageId`, draws a configured page) and `apps/admin/src/router.tsx`, made with `createRoute`. Other tracks may put routes in files of their own under `apps/*/src`.
- Block types: `packages/blocks/src/standard.ts` (15) and `packages/blocks-staff/src/index.ts` (none).
- `problemOf` is written seven times in `apps/client/src/views/settings/` (`organisation`, `members`, `domain`, `groups`, `member-org`, `email/common`, `connections`). Shared parts: `settings/parts/{PageFrame,FormDrawer,return-focus,controls,countries,problem}`.
- `@erp/settings-registry` is the example of a pure package: `define.ts`, `fields.ts` (`f.*`, `FieldDescription`), its line in `.dependency-cruiser.cjs`.
- `BlockRuntime` (`packages/blocks/src/hooks.ts`) has optional members; `RuntimeApi` (`packages/runtime/src/data/RuntimeDataProvider.tsx`) lists optional clients. `contractToJson` gives every procedure with its `meta`.
- `autobuild/coord.mjs` prints the progress in `progressText`.

## Requirements

- **Q60.1 The check.** `blocks-first` finds what design 4.10 names, in the four kinds `route`, `block`, `panel`, `table`, and needs one line in the allow file for each: a reason of at least 20 characters and `track` or `stays`. A finding without a line, a line without a finding (unless `expected`), a `ceiling` that is not, per kind, the number of lines that name a track, an `expected` whose track is archived without the screen: each fails with a sentence that says what to do. A line with `stays` is outside the ceiling and may be added with its reason (design 4.10): rung 4 of the ladder must stay possible.
- **Q60.2 Only down.** When `origin/main` is known, a `ceiling` above that of `origin/main` fails; without it the check says "not compared with main". The first merge, when `origin/main` has no allow file, passes. While `TBLK12` is not in `autobuild/archive/`, a new line that names `TBLK12` as its track and carries `"added": "<track id>"` may raise the ceiling (rule R-B of design section 11); after that nothing may.
- **Q60.3 The first list.** Every screen of today has its line: the ones that stay with the reasons of design section 2, the others with their track of design section 10. Screens already planned by tracks that are being built or are marked R-B in design section 11 get an `expected` line with the address their spec names.
- **Q60.4 The figure.** `--count` prints per kind how many are to convert and how many stay, and with `--blocks` on how many pages each general block is used (templates, standard pages). `node autobuild/coord.mjs progress` has one line with the figure and still works when the file is missing.
- **Q60.5 One `problemOf`.** `@erp/ui/problem`: `problemOf(error, map, fallback = 'generic') → { key, values?, path? }`. `map` keys are looked up in the order `CODE:reason`, `CODE:issue code` (the first issue that has a line), `CODE`; `values` are the numbers and strings of the error's data. `errorCode`, `issuesOf` and `conflictReason` live there too. The seven copies are gone; the texts people see are the same.
- **Q60.6 Shared page parts.** `PageFrame`, `FormDrawer`, `return-focus` and `controls` are `@erp/ui/page-parts`; their texts come as props. The client uses them from there.
- **Q60.7 Names.** `packages/module-registry` with `defineView`, `defineOperation`, `defineModuleParts`, `PART_NAME_PATTERN` and the errors for a bad declaration, as design 4.1. Pure; no import of server, React or contract. `packages/api-contract-admin/src/modules/index.ts` is the empty staff list.
- **Q60.8 The catalogue.** `pnpm modules:catalogue` writes the two files of design 4.1 with feature, scope, grant and effect read from `meta`; the check `module-catalogue` refuses the cases listed there. With no module registered both files are empty lists and the check passes.
- **Q60.9 The seam.** `BlockRuntime.modules?: ModulesAccess` (all members of design 4.3), the hooks `useModuleRows`, `useModuleRow`, `useOperation`, `useModuleSettings` answering `unavailable` without it, `RuntimeApi.call?`, and in each app the function that walks its client and refuses a path outside its catalogue.
- **Q60.10 The key.** `blocks.general` in `packages/config/src/features.ts`, off, with its label in both apps.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KB1 hand-coded screens | every screen of `main` has a line; the figure is printed | `node tools/checks/blocks-first.mjs --count` |
| The check finds what it is for | every fixture (a new address, a block without settings, `inboxLeads`-like and `x.lines`-like names, a panel, a `…_settings` table, a dead line, a raised ceiling, a new line to convert that does not name `TBLK12` with `added`) is found; `calendar`, a redirect, a new `stays` line with its reason, and a new line for `TBLK12` with `added` are not | `pnpm check:selftest` |
| KB4 cost | shell at most 2 kB larger, no request more | `pnpm kpi:k6 --gate`, `pnpm test packages/runtime/test/modules/cost.test.tsx` |

## What changes for people using the app

Nothing. Error texts stay word for word.

## Frozen clauses changed

`packages/blocks/test/contract/hooks.test.tsx`: cases for the optional member `modules` (absent means as today). Additive; record line, `pnpm contract:record` and review as `docs/HOWTO.md` says. No document of `docs/contracts/` changes.

## Out of scope

Any module view or operation (`TBLK2`, `TBLK3`), any converted screen, page parts of the staff app (`apps/admin/src/views/page-parts.tsx` of TUI08 is folded in by `TBLK11`).

## Decisions taken by default

- Redirects are not counted; the picker of workspaces, sign-in, signup and `/billing` stay (design, section 2).
- `meetings` is not found by name and gets its line by hand under a list `alsoCounted` in the allow file, with `TBLK10`.
- A test file, a story or the gallery is never scanned.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TBLK1S01 | The check | build | `tools/checks/blocks-first.mjs`, fixtures, line in `index.json`, the allow file with every screen of today and the expected ones. `node tools/checks/blocks-first.mjs`, `pnpm check:selftest` | opus, high | opus, high | Q60.1, Q60.3 |
| TBLK1S02 | Only down, and the figure | build | comparison with `origin/main`, `--count`, `--blocks`, the line in `progressText` with its test. `pnpm check:selftest`, `node autobuild/coord.mjs progress` | sonnet, medium | opus, high | Q60.2, Q60.4 |
| TBLK1S03 | One `problemOf` | build | `packages/ui/src/problem.ts`, tests with every code of the seven copies, the copies removed. `pnpm test packages/ui apps/client`, `pnpm test:e2e e2e/members.spec.ts e2e/org-units.spec.ts` | opus, high | opus, high | Q60.5 |
| TBLK1S04 | Shared page parts | build | `packages/ui/src/components/page-parts/`, export, client on it. `pnpm test packages/ui apps/client`, `pnpm test:e2e e2e/email-settings.spec.ts` | opus, high | opus, high | Q60.6 |
| TBLK1S05 | The package of names | build | `packages/module-registry/`, its line in `.dependency-cruiser.cjs`, tests of each refused declaration. `pnpm test packages/module-registry`, `pnpm check:imports` | opus, high | opus, high | Q60.7 |
| TBLK1S06 | The catalogue and its check | build | `modules:catalogue`, both files, check `module-catalogue` with fixtures. `pnpm modules:catalogue`, `pnpm check:selftest` | opus, high | opus, high | Q60.8 |
| TBLK1S07 | The seam and the key | build | `ModulesAccess`, hooks, `RuntimeApi.call`, the walker in both apps, `blocks.general`, frozen cases. `pnpm test packages/blocks packages/runtime apps/client apps/admin`, `node tools/checks/frozen.mjs` | opus, high | opus, high | Q60.9, Q60.10 |
| TBLK1S08 | Integration | integrate | everything together; a trial branch that adds a hand-coded address and is refused. `pnpm verify` | opus, high | opus, high | all |
| TBLK1S09 | Acceptance | accept | one full `pnpm verify`; `pnpm accept:run` with `test:e2e`, `test:a11y`, `check:selftest`, `frozen:reviewed`, `e2e-gate:reviewed`, `kpi:k1`, `kpi:k2`, `kpi:k3`, `kpi:k4`, `kpi:k6`, `kpi:k7` | sonnet, medium | none | all |
| TBLK1S10 | Documents | docs | `docs/HOWTO.md` ("Hand-coded screens: the list and its check", "Name a module's view or operation"), `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md` | sonnet, medium | opus, high | all |

Order: S01, S02; beside them S03, S04; S05, S06, S07 in order; S08 to S10.
