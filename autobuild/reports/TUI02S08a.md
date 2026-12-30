STATUS: DRAFT

# TUI02S08a: Role editor: tag rules and named actions, the export switch first

Verify: GitHub

Drafted in a separate worktree at d3c64d0596 beside a running verify: single test files, biome and the type check of two packages were run, nothing else. What is open stands under "To run in the main tree". Nothing was committed or pushed.

## Done when

- **`pnpm test packages/builder` passes; `model.test.ts` and the tests of TUI02S07a stay as they are.** Open as a whole. Run: `vitest run packages/builder/test/roles-editor`: `13 passed (13)`, `454 passed (454)`; after one last change (the question about a looser rule is an alert) `tag-rules`, `named-actions` and `packages/i18n/test/i18n.test.ts`: `33 passed`. `packages/builder/test/store`: `36 passed`; `test/datasource-editor/*.test.tsx`: `92 passed`. `model.test.ts`, `reach.test.ts`, `kept-rules.test.tsx`, `unfinished.test.tsx` and `reach-picker.test.tsx` are unchanged.
- **Every combination of entry, role tag rule and type tag rule against `expandTagRules` and `effectivePolicy`.** `effective.test.ts`: 81 cases (27 each on a plain field, on a computed field and on the input of a computed field), every field of the type compared in each, and the reason checked; plus chains, starting values, a field of another type, a type the role may not read, a formula nobody can read, and a portal role.
- **Unknown named actions, unknown tags and 20 tag rules stay deep equal; the 21st is refused in words; "Not allowed" for `export` is written and survives every other edit.** `tag-rules.test.tsx` and `named-actions.test.tsx`.
- **The copy with and without each key.** `roles-editor.test.tsx`, "of a role whose rules need a key" (six cases added).
- **`pnpm test:e2e e2e/access-rules.spec.ts e2e/a11y/access.spec.ts e2e/builder-many-roles.spec.ts` with the pictures `role-tags`, `role-export`.** Open: the cases are written and were never run.
- **`pnpm bundle:report` and `tui02-checks.mjs shell 1.5`.** Open.
- **Typecheck, lint, check.** `tsc --noEmit` in `packages/builder` (its tests included) and `packages/config`: ok. Biome on the changed files: ok. `pnpm check`: open.

Browser seconds: open, not measured yet

First load: open, not measured yet (before: 340.49 kB by the design file, not read again here). One class is new in the builder, `sm:items-center`; every other one was in use.

Changed tests: none. `roles-editor.test.tsx` and `helpers.tsx` only got additions.

NOT FROM BLOCKS: role editor: it edits roles and their conditions, which part 60 keeps as code

## To run in the main tree

1. `pnpm test packages/builder packages/i18n packages/config`
2. `PICTURES_DIR=autobuild/reports/TUI02-screens PLAYWRIGHT_JSON_OUTPUT_NAME=.tmp/e2e.json pnpm test:e2e --reporter=list,json e2e/access-rules.spec.ts e2e/a11y/access.spec.ts e2e/builder-many-roles.spec.ts`; look at `role-tags` and `role-export` at both widths, put the pictures of earlier steps back to their committed content, fill in `Browser seconds:`
3. `pnpm bundle:report`, then `node autobuild/steps/tui02-checks.mjs shell 1.5`; fill in `First load:`
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
5. Then set line 1 to `STATUS: DONE`

## Choices (in `docs/DECISIONS.md`)

Seven lines beginning TUI02S08a. The ones a reviewer should look at: the named actions of a type open with a button; "Copy this role's app" itself is off when a key is missing; a looser tag rule that opens fields is asked first, read-only instead of hidden included.

Deviations:
- Outside "Owns", because the brief's interface needs it: `ReachPicker.tsx` got `absentMeans`, `actionName` and the choice "As reading" (S07b had built it for the four actions only); `model.ts` got `rulesKeyOn` and `featureRefusal`; `store.ts`: the caller of `onRefused` may answer `false` for a refusal it has no words for; `e2e/unit-field.ts` got `tagField`; `test/roles-editor/helpers.tsx` got three helpers; `docs/DECISIONS.md`.
- The builder may not import `@erp/permissions`, so `effective.ts` makes the small policy `effectivePolicy` reads (reading, hidden, read-only) from the expanded role itself; the tests compare it with one made independently.
- The state "saving" is the builder's own bar ("Saving…"), which every change of the role already shows; nothing was added.
- Rule 14: no search outside; platform code only, no dependency added.

Review items:
- `kept-rules.test.tsx`, "condition: 100 lines in one group", took 4.5 to 4.7 s of its 5 s here (beside the running verify, at low priority) with this step, and 4.7 to 4.8 s with the files of d3c64d0596. It is near its limit without this step.
- A role with 20 named actions on one type cannot take another; the draft refuses it with the store's general words (refusals are TUI02S08b).

Skipped: none.
