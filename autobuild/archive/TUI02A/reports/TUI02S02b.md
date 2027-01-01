STATUS: DONE

# TUI02S02b · Conditions: lines, words and the safety rule, as pure functions

Attempt 2.

Verify: exit 0
Verify seconds: 2252

## Built

- `packages/builder/src/condition/model.ts`: `toLines`, `fromLines`, `roleVariables`.
- `packages/builder/src/condition/words.ts`: `treeOf`, `treeOfLines`, `idsIn`, `mayReachAll`, `sentenceOf`.
- `packages/builder/src/condition/index.ts` (new), the entries `./condition` and `./condition/words` in `packages/builder/package.json`, one export line in `packages/builder/src/index.tsx`.
- `packages/builder/src/forms/expr-rules.ts`: `rawOf` and `idsOf` are now exported; behaviour unchanged.
- `builder:condition.*` in `en.json`; `ar-XB.json` generated (running `pnpm i18n:test-language` again changed nothing).

## The failure of attempt 1

Attempt 1 added `@erp/money` to `packages/builder/package.json` and ran `pnpm install`, which wrote into `pnpm-lock.yaml`. The dependency and the import are gone, as is the left-over `node_modules/@erp/money` link of `packages/builder`. `words.ts` now uses the existing `minorToMajor` of `@erp/blocks`, and its own copy of that routine (`amountOf`) is removed.

`currencyDigits` of `@erp/records/formula` was checked and not taken: it asks `Intl` and not the table of `@erp/money`, so digits can differ, and `.dependency-cruiser.cjs` lets `packages/builder` import only `expr` and `model` of records.

- `pnpm install --frozen-lockfile`: "Lockfile is up to date, resolution step is skipped", "Done in 2s".
- `git diff --stat pnpm-lock.yaml`: empty.

## Done when

1. `pnpm test packages/builder/test/condition packages/builder/test/forms packages/builder/test/roles-editor` passes, every test of TUI02S02a unchanged.
   - `Test Files 14 passed (14)`, `Tests 1272 passed (1272)`.
   - `git status --short` shows no file under `packages/builder/test`.
2. No function throws "built by TUI02S02b"; every key the words use has a text in `en.json`.
   - `grep -rn "built by TUI02S02b" packages/builder/src`: 0 lines.
   - `test/condition/words.test.ts`, "uses only texts of the catalog, by keys with their namespace", passes in the run above.
3. `Verify: exit 0` from one full run.
   - `pnpm verify`, detached, log `.tmp/TUI02S02b-verify.log`, last line `exit 0 in 2252 s`; `Test Files 1800 passed | 27 skipped`, `Tests 73797 passed | 50 skipped`; typecheck, lint and check ok. No file under `packages/` or `docs/DECISIONS.md` is newer than the log.

## Existing code (rule 14)

No outside search: the step is product code and small glue. Used: `react-querybuilder`'s rule shape, `literalOf`, `rawOf` and `idsOf` of `forms/expr-rules.ts`, `parseRoleCondition`, `parseExpr`, `FIELD_TYPES`, `minorToMajor` of `@erp/blocks`, and i18next's `datetime` format.

## Screens

None: components are out of scope here, so there is no browser test or route.

Deviations:
- `words.ts` imports `minorToMajor` from the index of `@erp/blocks`, so the entry `./condition/words` loads that index (and with it React), although `words.ts` itself has no React and no I/O. It still never reaches `react-querybuilder`, Puck, the store or an API client (`test/condition/entries.test.ts` passes). A narrower entry of `@erp/blocks` would need a change in a package protected for this step.
- "is one of" is the builder's own key `builder:condition.op.in`: `records:list.op` has no `in`.
- Decisions are the two `TUI02S02b` lines in `docs/DECISIONS.md`.

Skipped:
- None.

Review items:
- None against `types.ts` or the tests.
