STATUS: DONE

`PERSONAL_LISTS` stands in `packages/config/src/personal/lists.ts` and is exported from `@erp/config`. It has the five entries of the brief. A test in `packages/blocks` holds all 17 standard blocks to an entry or a sentence why not.

## Done when

- `node autobuild/steps/tup1-checks.mjs cases packages/config/test/personal-lists.test.ts 'lists=9'`: `tup1 cases: 9 cases of packages/config/test/personal-lists.test.ts passed; lists=9`
- `node autobuild/steps/tup1-checks.mjs cases packages/blocks/test/personal-lists.test.ts 'registry=4'`: `tup1 cases: 4 cases of packages/blocks/test/personal-lists.test.ts passed; registry=4`
- `node tools/verify.mjs --only typecheck`: `verify: pnpm typecheck ok in 95.2 s` (63 of 63 tasks)
- `node tools/verify.mjs --only lint`: `verify: pnpm lint ok in 24.2 s`
- `node tools/verify.mjs --only check`: `verify: pnpm check ok in 130.3 s`
- `node autobuild/steps/tup1-checks.mjs surface TUP1S01`: `tup1 surface: 6 path(s) changed by TUP1S01, none it must not touch; no test loosened, no new environment read` (run before this report was written)
- `pnpm verify` was not run, as the brief says.

Rule 14: nothing generic is implemented, so no package was searched for. Looked in the repository for existing code: `packages/config/src/personal/`, the `isObject` helpers of `packages/config/src` (each is private to its file, so this file has its own, as they do), and `deepFreeze` of `packages/config/test/gen.ts`, `settingsJsonSchema` and `registerStandardBlocks` of `@erp/blocks`, which the tests reuse. No type of `contract.ts` is imported: the interface takes settings as `unknown`, and no type there describes the inside of settings.

Interfaces kept: `PersonalList` (`list`, `min`, `max`, `groupMax`, `own`, `read`, `put`) and `PERSONAL_LISTS` as the brief has them, names, types and numbers. Nothing differs.

## What the brief left open

Each has its `- TUP1S01:` line in `docs/DECISIONS.md`.

- An empty section beside full ones makes `read` give null. The block's schema refuses such settings, and otherwise `put(s, read(s))` could not equal `s` while emptied sections go.
- `put` gives the settings back unchanged where there is no list, or where the number of groups is not that of `read`.
- `put` passes over an id the settings do not hold where `own` is false (`form`, `board`, `tabs`).
- `put` does not check that each id is given once, nor `min`, `max` and `groupMax`. That is for TUP1S02 and TUP1S03. `read` does not refuse a list longer than `max` either.
- Lists of `templates/crm` counted again: 16 `list` blocks, none with a `viewId`, none without columns.

## Faults planted by the builder

Each was planted alone in the code or in the test's table, both test files were run, and the file was restored.

| Fault | Cases that went red |
| --- | --- |
| a column's `total` lost by `put` | lists 3, 4, 5 |
| max of `columns` 31 | registry 2, 3 |
| `groupMax` of a section 61 | registry 2, 3 |
| max of `fields` 1140 | registry 2 |
| min of `cardFieldIds` 1 | registry 2 |
| a block taken out of both tables | registry 1 |
| an id twice accepted | lists 8 |
| `put` writes into its input | lists 3, 4, 5, 9 |
| the empty list read as an empty group | lists 7, 8; registry 3 |
| a list with a `viewId` read by its columns | lists 7 |
| own fields let into a `form` | lists 1, 5 |
| members of the prototype read | lists 8 |
| an emptied section kept | lists 6; registry 3 |
| a section's title lost | lists 3, 4, 5, 6 |
| an array not named in its `WITHOUT` sentence | registry 4 |

For the reviewer's question on a sixth block: `module_panels` has `order` and `hidden`, which a user could want to arrange. They hold keys of panels, not of fields or tabs, and may leave out panels that are drawn, so they are not the full list. `datasource.table` has `columns`, which are keys of an outside source. Both stand in `WITHOUT` with that reason, as the brief's closed table asks.

Deviations: none.

Skipped: none.
