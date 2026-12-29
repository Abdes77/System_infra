STATUS: DONE

Merge of main 5067f0a71 into `claude/final-build-tui02-e-a`, 29 December 2026. Merge commit bf88ec572 (parents 167e9f1dd and 5067f0a71), then one commit for two test fixtures (983db7f26) and the commit of this report. 28 files conflicted.

## Permission code: the hunks that were decided

Main's code is the base everywhere. The track adds the key `access.tags` and nothing else.

1. `packages/server/src/config-edit-rules.ts`. One rule. Added to main's: the constant `ACCESS_TAGS_FEATURE`; `accessTagsOff` in `accessKeysOf`; the key in `differs`, in `takesAway` and in `ACCESS_FEATURES`. Two decisions:
   - Main's rule names the key it refuses for. With both keys off and parts of both moved, it names `access.rules` first and gives one issue. The refusal is the same either way.
   - The sentence "the units of a member role stay with its id, whatever audience comes" holds for `access.rules` only, as in the track before. Tags do not look at the audience.
2. `packages/server/src/procedures/builder.ts`. Main's file (publish and rollback live in `publishing.ts` now). Added: the export of `ACCESS_TAGS_FEATURE` and its name in the head comment.
3. `packages/config/src/server/contract.ts` and `tenant-store.ts`. Main's files without a change. The track had nothing of its own there.
4. What follows from 1 and is new for this track: platform staff are asked for `access.tags` at a rollback too, as TUI02-F3 rules for `access.rules`. The track's old test that said the opposite is gone; main's test for F3 now runs for both keys in both storages.

**A review is owed.** The join of these four files was not judged by an agent that did not see the work. The parts were (TUI02S05, TUI02F1, F2 and F3).

## The other conflicts

- `docs/contracts/configuration.md`: main's text; the track's sentences on `access.tags` in 2.3 and 2.8 added; 7.15 names both keys. Manifest recorded anew, with one `merge of` line in `docs/DECISIONS.md`.
- `docs/DECISIONS.md`, `docs/ARCHITECTURE.md`, `e2e/README.md`: both sides kept, main's first. `e2e/README.md` now says that the organisation pages are tested on `basic`.
- `packages/api-contract/src/contract/builder.ts` and `test/contract.test.ts`, `packages/config/src/{features,feature-keys}.ts`: main's keys in main's order, then `access.tags` as the last one. `finance.tax` stands where main has it.
- Condition editor. The track's `packages/builder/src/condition/` stays; `ExprEditor` draws its lines with it. Carried over from main: amounts are read and written with the decimal sign of the language (`lang` as last argument of `fromLines`, `toLines`, `sentenceOf`; default `en`); an amount with two readings is said under the lines, in both editors; the selects take their name from `named` of `@erp/blocks`, and the track's own copy for selects is gone; value controls have a title as main's had. New: `packages/builder/test/condition/amounts.test.tsx` (4 tests).
- `FilterEditor.tsx`, `FieldInput.tsx`, `FieldValue.tsx`: main's files (money, draft control, names on every control) plus the unit picker, the unit's name and the unit filter of the track.
- `SchemaEditor.tsx`: the track's (the form below a table that scrolls) with main's spacing and break point.
- `RuntimeDataProvider.tsx`, `packages/builder/package.json`: both sides joined.
- `e2e/org-units.spec.ts`, `e2e/a11y/org-units.spec.ts`: main's. They run on `basic`, go through Settings and open `/settings/groups` by its address with `org.units` on. This answers that point of "To report at the closing" in the hand-over.
- Tests of the server: main's versions with the `access.tags` cases of the track added back.
- Migrations: the track has none, so there was no number to change.
- `pnpm install`: the lockfile is main's; nothing was added.

`Changed tests:`
- `packages/builder/test/forms/expr-editor.test.tsx` (main's): the lines have one control more, the box "Not", whose words are visible. Every control must still have a name.
- `packages/server/test/procedures/publish-hidden-back.test.ts` and `publish-hidden-new.test.ts` (main's): the workspace of the test gets `access.tags`, because it changes tags through a draft.
- `packages/server-admin/test/overrides/publish-check.test.ts`: main's cases run for both keys.
- `e2e/access-rules.spec.ts` (the track's): "New record" stands in the title row of the page since TUI01.

## Checks

| Check | Result |
| --- | --- |
| `verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each, before the push of the merge and again on the last code |
| `frozen.mjs --reviewed` after the merge commit | ok, 54 files. It asks no review for a `merge of` line |
| packages builder, blocks, runtime, config, i18n, api-contract, permissions, and tools/seed | 433 files, 28,080 tests, all passed |
| 180 files of server, server-admin, client, checks and accept: everything named builder, access, publish, overrides, billing, assistant, shell and more | 5,915 of 5,931 passed; the 16 red ones were the two fixtures above |
| `publish-hidden*` after the repair, with the other tests that use tags | 29 files, 580 tests, all passed |
| `e2e/org-units`, `e2e/a11y/org-units`, `e2e/builder-roles`, `e2e/builder-many-roles`, `e2e/a11y/access` | passed |
| `e2e/access-rules` | one of two red at first (the button above), both passed after the repair |
| `tui02-checks.mjs moved` | passed |

## Sizes

- Main 5067f0a71 in a clean worktree, five builds: 344.23, 344.23, 344.24, 344.25, 344.25 kB. Its `kpi.json` says 325.57. So 344.24 is in `MEASURED`, with a line in `docs/DECISIONS.md`.
- The track after the merge: 345.20 kB in one build, 0.96 kB over main. `shell 3` allows 347.24 kB.
- **The limit of K6 is 350 kB. Main has used all but 5.8 kB of it.** Another merge of main can pass the limit without any change here.

## Not proven

- The full `pnpm verify` and the whole browser suite did not run on the merged code.
- `packages/server` and `packages/server-admin` were tested in the parts above, not whole.
- The first load of the track was built once, not five times.
- The eight pictures (four subjects) stored before the merge show the old shell.

## The patch of TUI02S07a

`git apply --3way --check autobuild/handoff/TUI02/S07a.patch` exits 0 and reports conflicts in two files: `docs/DECISIONS.md` (keep both sides) and `packages/builder/src/roles-editor/RolesEditor.tsx` (the patch takes the lookups provider away; main changed `md:grid-cols` to `lg:grid-cols` on the line inside it: take the patch's side with `lg:`). All other files apply cleanly. The patch was not type-checked or tested on this code.

## Plan changes needed:

For every open brief:
- The sentence "Today's shell has no registry yet: each entry and route stays one line marked `TUI01:`" is wrong. The registry is there. An entry is a call of `registerShellEntries` in `packages/server/src/procedures/<module>.ts`; a page is one file in `apps/client/src/screens/`, and no route is written (`docs/HOWTO.md`, "Add a screen to the shell"). Settings pages are links on `/settings`; the user menu no longer lists them. Browser tests use `openSettings` and `settingsNames` of `e2e/helpers.ts`.
- The sentence "the app's build finds Tailwind classes never in packages/builder" is wrong. `packages/ui/tailwind.ts` reads every package an app draws with.
- Rule 17, "Blocks first", is new. The row of TUI02 in part 60, section 11: editors stay code; network and audit log are built as planned. Each hand-coded page needs its line `NOT FROM BLOCKS: <screen>: <reason>`.
- The buttons of a list or a detail can stand in the title row of the page, not inside the block.

Brief by brief:
- **S07a**: a `via` entry may be `{ field, action }` with `read` or `update` (permissions.md 1.3). `linked: { fieldIds }` cannot hold the action. A rule with an `action` has to be `kept`, and `KEPT_RULES` needs such rules. `fromLines` and `toLines` want the language as last argument.
- **S07b**: the same for "Records linked through a field". `ConditionEditor` takes the language by itself. The route `/builder` stands in `apps/client/src/views/builder.tsx`, not in `router.tsx`.
- **S08a**: without `access.tags` the refusal names the key in `message`; the text can use it.
- **S08b**: the line numbers of `procedures/builder.ts` are wrong; the check of publish and rollback is `packages/server/src/procedures/publishing.ts`. It gives more codes than the brief lists: `exceeds_own_rights` with the messages `field_shown`, `field_returning` and `field_hidden` at a field, `type_changed`, `invalid_formula`, and `feature_off` with the key. The export already says its own refusal (`records:list.csv.exportForbidden`), so only "do not offer the button" is left there. The import is a dialog of its own (`ImportDialog.tsx`). `roles.perUser` may be 0.
- **S09**: the moved specs run on `basic`. The entry of a page is on `/settings`. `shell 2` counts from 344.24 kB.
- **S10**: `access.viewers` needs its row in `packages/server/src/assistant/rules/access.ts` and its title in both catalogs (`docs/HOWTO.md`, "Tell the assistant about a new procedure"). The check `assistant-actions` asks for it; `packages/server/test/assistant/rules.test.ts` lists the procedures. The owned files must grow by these. `access.explain` now judges link rules with `action: 'update'`; the viewers must too. The line number in `matrix.test.ts` is 164.
- **S11**: no route in `router.tsx`. The page file `settings.access-explain.tsx` needs `export const entry = 'members'`, or it opens for nobody. Needs a `NOT FROM BLOCKS` line.
- **S12a**: needs a `NOT FROM BLOCKS` line for the list of people.
- **S12b**: the line numbers of `views/shell.tsx` are wrong. Look where the buttons of a detail stand now before the place of the new button is chosen.
- **S13**: the entry goes into `procedures/signin-network.ts` or `signin.ts`, not into `views/shell.tsx`; no route. The server changed: `networkGet` answers `editable` beside `active`, and `active` now means that a list is stored. A stored list holds whatever the plan says. Without the key it can only be read and emptied (`editing_locked`). A support session may empty a list and must give a `reason`. So "Switched off by support. The list is kept and not applied." is false now, and "a kept list can be repaired without the key" too.
- **S14**: the entry goes into `procedures/audit.ts`; no route. More rows have an empty detail than before (payments, stored document files). `audit.entries`, the view of TBLK2, is not in main, so `audit.list` stays the source.
- **S15**: `DEFAULTS` of `plan.tsx` is built from `CONFIG_LIMIT_KEYS`; `roles.perUser` is added beside it. 0 is a valid value ("no role at all") and does not count as unset; the case "override 0" must expect 0.
- **S15a**: case A holds. With entries made in S13 and S14 and page files in S11 to S14, little is left: the test on the real router and the gate of the network page for a kept list without the key. Case B and the file of moves can go. `apps/client/src/screens.ts` is `screens.tsx`.
- **S16**: pages are found on `/settings`, so "the menu names none of them" is asked with `settingsNames`. The brief's budget counts the moved specs, which are main's now.
- **S17**: question 8 can call F1, F2 and F3 repaired in main and has to judge the join of this merge. Read `publishing.ts` too.
- **S18**: K6 is near its limit; see "Sizes".
- **S19**: write that the entries are in the registry, not where they will go. The hand-over's trap about the feature list is settled.
