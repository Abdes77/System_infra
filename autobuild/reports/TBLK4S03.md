STATUS: DONE

The general block `settings` draws the settings of any module from `useModuleSettings`: a card per setting for a module of the settings registry, one form with *Save* and *Undo* for a module that keeps its settings itself. No page uses it yet; `form.tsx` and `source.tsx` are untouched.

## Done when

1. **settings.test.tsx and bound.test.tsx.** In the last run on the final files (with standard.test.ts, runtime `modules` and `nav`, the builder's settings form, `packages/i18n`, `tools/ai`, module-registry, the page's own module-settings and personal-settings tests): `Test Files 31 passed (31)`, `Tests 805 passed (805)`. They hold TUI08's cases by the same name over a stand-in `ModulesAccess`, `keys`, each state, the bound form, the keyboard and `accessProblems`.
2. **The file of the page keeps all its cases:** `apps/client/test/module-settings.test.tsx` is unchanged and passes in that run.
3. **standard.test.ts** passes in that run. `pnpm ai:catalogue` and `pnpm i18n:test-language`, run again, changed nothing (`cmp`). `SCREEN_BLOCKS` is as it was (`git diff` of `packages/api-contract` is empty).
4. **`node tools/checks/blocks-first.mjs`**: `blocks-first ok`, exit 0; `blocks-first-allow.json` unchanged.
5. **Shell:** line below; `tblk4.sh shell` exit 0.
6. **`bash autobuild/steps/tblk4.sh static`**: `typecheck, lint and check: green on this very code and main`.

Cases: 49 of the 57 cases from "every kind of setting" to "the form of a module" are proven by the block too, by the same name. The other 8 need the page, its router or the query cache: `me` read again after a save, a read asked before a save, the three that lead back to the list from an unknown module or name, a module gone at a save leading to the list, a feature switched off taking the page away, a page with a query client of its own. The block has a case of its own for the module that goes at a save.
Shell: before 343.17 kB, after 343.5 kB (main 342.26; 1.24 over it, at most 2.0). "Before" is the figure in the report of TBLK4S02b, not measured again.
Rule 14: nothing searched, the step is platform-specific. Reused: `SettingField` of `@erp/ui`, `operandValue` and `paramOperand` of `datasource.table`, `minorDigits` of `fields/format.ts`, `inAppHref`, the action editor's rows of operands.
NOT FROM BLOCKS: none

## What ran and what did not

- Passed earlier, before the last two test files were corrected and with the same source: all of `packages/blocks`, `packages/builder`, `packages/runtime/test/render`, `packages/i18n`, `tools/ai`, `tools/seed`: 5815 passed, 2 failed. The two were a wrong call in the new address-opener.test.tsx and the list of namespaces in i18n.test.ts; both pass now.
- Passed on the final code: `packages/runtime/test/data`, `packages/config/test/templates`, `packages/server/test/assistant/screen-versions.test.ts` (566 tests).
- **Did not finish:** all of `apps/client` with `apps/workspace` was stopped by a time limit of 215 s, and a larger run with all of `packages/runtime` and `packages/config` by one of 560 s. Neither printed a result, so neither counts as green or red. The whole run after the review covers them.
- A throw-away test drew the block over the real runtime (`RuntimeDataProvider`, registry and bound: conflict, "Use mine", refusals, read-only, a module that goes). It passed and was removed; TBLK4S04 adds the lasting one for bound modules.
- No browser was opened: phone width and touch height are proven by class names only, and nobody has looked at the block by eye.

Deviations:
- **Outside "Owns", a link in the app:** the shell follows `/p/` links alone and a block had no way to another address. `BlockRuntime` has a new optional member `useAddressOpener` (packages/blocks/src/hooks.ts), which `AppRuntime` fills with its `navigate` (also RuntimeDataProvider.tsx, a file on the track's ACCESS list). New test: packages/runtime/test/render/address-opener.test.tsx.
- **Outside "Owns", the builder:** `params` is a map from name to operand, which the settings form could only draw as JSON with "no editor yet"; settings-form.test.tsx refuses that. `OperandMap` of the action editor is exported and a widget `operandMap` draws it. The form is tested with a `params` row drawn; adding, renaming and removing a row there has no test of its own.
- **Lists that name every block or namespace** got their line: settings-form.test.tsx, block-catalogue.test.ts, i18n.test.ts; `modules` is in `NAMESPACES`. docs/BLOCKS.md has a section on the block.
- **Money digits** come from `minorDigits`, so only `@erp/ui/setting-field` needed an entry in `ALLOWED_IN`.
- **Read-only workspace:** the block shows no standing sentence, because TUI08's case says the banner gives the reason once; its text comes when a save is refused.
- **Refusals about something other than the value** (the key) say "Not saved. Try again.", as TUI08 does. The block tells them by `error.issues`, since `problems` puts both at the setting.
- **Ids:** a block that comes beside another one with the same keys gets longer ids than `module-setting-<key>`, so that no id is there twice.
- Smaller choices are in docs/DECISIONS.md.

Skipped: none that needs an account or a key.
