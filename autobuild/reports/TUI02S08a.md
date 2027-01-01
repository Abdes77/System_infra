STATUS: DONE

# TUI02S08a: Role editor: tag rules and named actions, the export switch first

Verify: GitHub

Drafted in a separate worktree, reviewed early, then joined with TUI02S08b and main c504fa1d67 (`TUI02-merge-c504fa1d6.md`) in the main tree, where everything below was run on the joined code. The session starts the whole verify.

## Done when

- **`pnpm test packages/builder` passes; `model.test.ts` and the tests of TUI02S07a stay as they are.** Run with blocks/test/list, runtime, i18n, config and the client tests of TUI02S08b: `342 passed (342)` files, `8442 passed (8442)`; builder, i18n and tools/bundle once more at the end: `3445 passed (3445)`. `model.test.ts`, `reach.test.ts`, `kept-rules.test.tsx`, `unfinished.test.tsx` and `reach-picker.test.tsx` are unchanged.
- **Every combination of entry, role tag rule and type tag rule against `expandTagRules` and `effectivePolicy`.** `effective.test.ts`: 81 cases (27 each on a plain field, on a computed field and on the input of a computed field), every field of the type compared in each, and the reason checked; plus chains, starting values, a field of another type, a type the role may not read, a formula nobody can read, and a portal role.
- **Unknown named actions, unknown tags and 20 tag rules stay deep equal; the 21st is refused in words; "Not allowed" for `export` is written and survives every other edit.** `tag-rules.test.tsx` and `named-actions.test.tsx`.
- **The copy with and without each key.** `roles-editor.test.tsx`, "of a role whose rules need a key" (six cases added).
- **`pnpm test:e2e e2e/access-rules.spec.ts e2e/a11y/access.spec.ts e2e/builder-many-roles.spec.ts` with the pictures `role-tags`, `role-export`.** Passed at the first run (together with the specs of TUI02S08b: `21 passed`). Both pictures looked at in both widths: cards, 36 px controls, rows stacked with the select below the name at 390 px.
- **`pnpm bundle:report` and `tui02-checks.mjs shell 1.5`.** `shell 340.82 kB, at most 342.25 (main 340.75 + 1.5)`, with TUI02S08b and main c504fa1d67.
- **Typecheck, lint, check.** `node tools/verify.mjs --only typecheck`, `lint`, `check`: exit 0. `pnpm i18n:test-language` changes nothing.

Browser seconds: access-rules.spec.ts 34 s (5 tests, one of them TUI02S08b's), a11y/access.spec.ts 48 s (5 tests, one of them TUI02S08b's), builder-many-roles.spec.ts 37 s (1 test)

First load: 340.47 kB before this step (d3c64d0596), 340.48 kB with it (2b1bdfb15e), three builds each. One class is new in the builder, `sm:items-center`.

Changed tests: `e2e/a11y/role-apps.spec.ts` (T04S19), "roles editor with order, home page, the seven grants and the copy dialog", red in the whole run of 982a4d0f1d: it opened the copy dialog at globex's role `sales`, whose button this step switches off, because the server refuses that copy without `access.rules` (the lines of a quote follow the quote). Every scan stays; the dialog is scanned at `viewer`, and the button of `sales` has to be off with its reason. `packages/server/test/procedures/builder-access-rules.test.ts` got a case that proves the refusal with the real role; the same file passes on main c504fa1d67 (`52 passed`), so main refused it too. `roles-editor.test.tsx` and `helpers.tsx` only got additions.

NOT FROM BLOCKS: role editor: it edits roles and their conditions, which part 60 keeps as code

## Added in the main tree

Beside the button of the named actions stands "Exporting is not allowed." or "Exporting has a rule of its own.", also while it is closed, and the button is described by it (a low of the early review). Two cases of `named-actions.test.tsx` hold it.

## Choices (in `docs/DECISIONS.md`)

Seven lines beginning TUI02S08a. The ones a reviewer should look at: the named actions of a type open with a button; "Copy this role's app" itself is off when a key is missing; a looser tag rule that opens fields is asked first, read-only instead of hidden included.

Deviations:
- Outside "Owns", because the brief's interface needs it: `ReachPicker.tsx` got `absentMeans`, `actionName` and the choice "As reading" (S07b had built it for the four actions only); `model.ts` got `rulesKeyOn` and `featureRefusal`; `store.ts`: the caller of `onRefused` may answer `false` for a refusal it has no words for; `e2e/unit-field.ts` got `tagField`; `test/roles-editor/helpers.tsx` got three helpers; `docs/DECISIONS.md`.
- The builder may not import `@erp/permissions`, so `effective.ts` makes the small policy `effectivePolicy` reads (reading, hidden, read-only) from the expanded role itself; the tests compare it with one made independently.
- The state "saving" is the builder's own bar ("Saving…"), which every change of the role already shows; nothing was added.
- Rule 14: no search outside; platform code only, no dependency added.

Review items:
- `kept-rules.test.tsx`, "condition: 100 lines in one group", took 4.5 to 4.7 s of its 5 s here (beside the running verify, at low priority) with this step, and 4.7 to 4.8 s with the files of d3c64d0596. It is near its limit without this step. Alone in the main tree: 3.6 s. A profile of the case shows the time in the simulated DOM and React (100 rows drawn four times); of the product's own code reading and checking the condition is the largest part with about 0.2 s, so no cheap gain was found and nothing was changed. The condition editor is memoised already.
- A role with 20 named actions on one type cannot take another; the draft refuses it with the store's general words (refusals are TUI02S08b).

Skipped: none.

## Checked again on 81db1c8f51

The step's code is already in the branch (2b1bdfb15e, parts of 982a4d0f1d and 52325dd14d). Nothing outside `autobuild/` was changed now; `git diff 81db1c8f51 HEAD` lists only files under `autobuild/`.

- GitHub: run 52748507493 (`ci`, run number 1516), head 81db1c8f51e5caed3f0b8d60512c2ff2a6bffadf, completed, `success` (read with `gh api`).
- `pnpm test packages/builder/test/roles-editor`: 14 files passed, 480 tests passed.
- Done when, builder tests: `git diff 2b1bdfb15e^ 81db1c8f51` shows no change to `model.test.ts` or the other tests of TUI02S07a named above. The whole `packages/builder` run rests on the GitHub run.
- Done when, combinations: read `effective.test.ts`: 3 entries x 3 role tag rules x 3 type tag rules on a plain field, a computed field and the input of a computed field (81 cases), each compared with `expandTagRules` and `effectivePolicy`.
- Done when, unknown keys and limit: read `tag-rules.test.tsx` and `named-actions.test.tsx`: deep equal with unknown actions, unknown tags and 20 rules; the 21st refused in words for role and type; `{ allow: false }` for `export` written and kept through every other edit.
- Done when, copy: read the cases "of a role whose rules need a key" in `roles-editor.test.tsx` and `CopyRole.tsx`: both keys, each missing, tag rules of the whole role, named action by unit, portal role, key gone off meanwhile.
- Done when, browser: read the added cases in `e2e/access-rules.spec.ts` (no phone in `records.list` nor in the list, `access.explain` says `export` not allowed, pictures `role-tags`, `role-export`) and `e2e/a11y/access.spec.ts`; the four pictures are in `autobuild/reports/TUI02-screens/`. Not run here (no browser runs); they rest on the GitHub run.
- Done when, bundle: `bundle-report.json` does not exist in this tree, so `tui02-checks.mjs shell 1.5` was not run now; the figure above (340.82 kB, at most 342.25) is from the build of the step.
- Done when, `Verify: GitHub` stands alone on its line above.
- Interfaces: read `effective.ts`, `TagRules.tsx`, `NamedActions.tsx`, `CopyRole.tsx`; they do what the brief says.
