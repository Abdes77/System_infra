STATUS: DONE

# TUI02S07b: Role editor: which records a role reaches, in words

Verify: GitHub

The full verify runs on GitHub (order 1031); no full `pnpm verify` was started and nothing was committed or pushed.

## Done when

- **`pnpm test packages/builder` passes, the tests of TUI02S07a unchanged.** `Test Files 66 passed (66)`, `Tests 2523 passed (2523)`. `reach.test.ts`, `unfinished.test.tsx`, `kept-rules.test.tsx` and `link-rules.ts` are unchanged. After a last three-line simplification in `ReachPicker.tsx`, `pnpm test packages/builder/test/roles-editor`: `8 passed (8)`, `326 passed (326)`. `pnpm test packages/i18n`: `12 passed`.
- **Cases.** `test/roles-editor/reach-picker.test.tsx` (new): a kept link asking for `update`, in words and left as it is; each choice written and read back; no, one and several unit fields; units that do not load, with another try; the key missing with governed rules; a kept rule replaced and left; 20 links and the 21st; the portal-record cases of the brief.
- **`pnpm test:e2e e2e/access-rules.spec.ts e2e/a11y/access.spec.ts e2e/builder-roles.spec.ts`.** `7 passed (1.7m)`, exit 0. Pictures `role-reach`, `role-condition`, `role-condition-kept` (desktop and phone) in `autobuild/reports/TUI02-screens/`; `tui02-checks.mjs pictures ... --stored`: `6 pictures, 259 kB`.
- **`pnpm bundle:report` and `tui02-checks.mjs shell 1.5`.** `shell 345.65 kB, at most 346.35 (main 344.85 + 1.5)`.
- **Typecheck, lint, check.** `pnpm lint` ok and `pnpm check` ok; `verify.mjs --only typecheck` ok, and `pnpm --filter @erp/builder typecheck` again after the last edit.

Browser seconds: access-rules.spec.ts 19 s (3 tests), a11y/access.spec.ts 30 s (3 tests), builder-roles.spec.ts 42 s (1 test)

Changed tests: `packages/builder/test/roles-editor/roles-editor.test.tsx`, three tests that asserted the list of four choices:
- "a finished condition keeps the links of its rule" is now "a finished condition chosen over links replaces them, and only once it is finished": links are a choice of their own, so choosing a condition writes the condition alone.
- "that is "own records" stays on screen as a condition while it is made": same title and point; the condition is now made in the lines (the value changed to "me"), because a rule the choices do not stand for no longer opens the condition editor's text view.
- "goes when only the links of the rule are others": the changed rule (condition and links) is now kept in words; the test asserts no lines, the words, no hold.

NOT FROM BLOCKS: role editor: it edits roles and their conditions, which part 60 keeps as code

## Choices (in `docs/DECISIONS.md`)

Seven lines beginning TUI02S07b; the main one: a choice replaces the whole rule, links included.

Deviations:
- TUI02S07a's "a finished condition and own records keep the links" no longer holds (see above).
- In a portal role of a workspace with `portal` on, the link, portal-record and variable choices are offered without `access.rules`, because the server takes them there; the brief says they are absent without the key.
- The condition editor now offers the system fields too (needed for the portal record on the record itself).
- The text of "Own records only" is now "Own records", as the brief words the list.
- Outside "Owns": `e2e/unit-field.ts` gained `reachSetup`, shared by the two specs; `roles-editor.test.tsx`; `docs/DECISIONS.md`.
- Rule 14: no search outside; platform code only, no dependency added.

Review items:
- The pictures of earlier steps are rewritten by any run of these two specs with `PICTURES_DIR` on the stored folder; they were put back to their committed content.
- Phone picture `role-condition`: the remove button of a condition line stands alone at the end of the group (layout of the condition editor, not changed here).

Skipped: none.
