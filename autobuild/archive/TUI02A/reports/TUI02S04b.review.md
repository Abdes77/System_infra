# TUI02S04b · review

Verify: exit 0
Verify seconds: 2184

Reviewed: the range `34cdcef1b..bb608ad6e` and the commit `c60056b79` of the review that was stopped. Four files changed by this review: `packages/blocks/src/fields/UnitPicker.tsx`, `packages/blocks/test/unit-picker.test.tsx`, `e2e/access-rules.spec.ts`, one line of `docs/DECISIONS.md`.

## The commit of the stopped review (c60056b79)

- Kept: the open list starts on the stored unit, or on no option when that unit is not in the list. In the step as built, focus and Enter on a stored unit replaced it with the first unit of the tree (medium: a wrong value stored without notice).
- Kept: the line with the name stays while the list is open. It used to come back when the focus left, which moved the Save button away from the press (low).
- Corrected, "Clear unit" puts the focus on the input (medium): the focus also opened the list with its first option active, so Enter right after a clear stored the first unit. The list now stays closed. Unit test, and the browser test clears by keyboard.
- Corrected, arrow keys with no option on screen (low): the commit had dropped the guard. An arrow pressed while units were loading marked the first option, and Enter then replaced the stored unit. The guard is back, with a test.
- The line in `docs/DECISIONS.md` now says that the list stays closed after a clear.

## Problems in the step itself

None beyond the ones the stopped review had found, above.

## Checked

- **`sideEffects: false`** in `packages/blocks/package.json`: safe. Searched: no CSS file in the package; no import without a binding inside it; no such import of `@erp/blocks` in `apps`, `packages`, `tools` or `e2e`. The only top-level statements with an effect are `BlockRuntimeContext.displayName` (`hooks.ts`) and the `attach` of the board's keyboard sensor (`keyboard.ts`); each changes an export of its own module, so it stays whenever that export is used. The standard blocks are registered by a call, `registerStandardBlocks(registry)`.
- **Hooks**: the parent asks `hasUnits()` and draws one component for each case; the test switches both ways on an open field.
- **Refusals**: the server's issue path for a record field is the field's id, which is the key the form uses. Both sentences exist under `records:issue`.
- **Filter**: operators and expression are unchanged; a cleared unit leaves the rule incomplete, so it is dropped as before.
- **No raw id**: form, detail, list and board draw through `FieldInput` and `FieldValue`. `printValue.ts` (printed pages) is out of scope.
- **Scope**: no frozen contract file, isolation test, migration or `packages/ui` file changed; no copied file, so no row in `THIRD_PARTY.md` is due. The changed `org-unit.test.tsx` is as strict as before.

## Run by the reviewer

- `pnpm test` on the unit picker, unit filter, field widgets and `org-units-list` tests: 6 files, 81 tests passed.
- `pnpm test:e2e e2e/access-rules.spec.ts e2e/a11y/access.spec.ts e2e/blocks-form.spec.ts e2e/blocks-list.spec.ts`: 6 passed (55.7 s).
- `pnpm bundle:report`: exit 0. `node autobuild/steps/tui02-checks.mjs shell 1`: 319.43 kB, at most 322.27.
- `pnpm verify`, first run, 22:25 to 23:03 UTC: **exit 1** in 2233 s. 74,070 tests passed, one failed: `packages/ads-wire-tiktok/test/harden/files.test.ts:162`, "a file of 8 MB of leads is read in less than a second", 1,063 ms against a limit of 1,000 ms. The step does not touch that package. The file alone passed three times (that test took 830, 657 and 642 ms in total). Log: `.tmp/TUI02S04b-review-verify-1.log`.
- `pnpm verify`, second run, 23:03 to 23:40 UTC, no code changed in between: exit 0 in 2184 s, 74,071 tests passed, 50 skipped. Log: `.tmp/TUI02S04b-verify.log`.
- Neither run met the known reds of `access-scopes.test.ts` or `kpi.test.ts`.
- Not run: `tui02-checks.mjs pictures`. The committed pictures are the builder's; I looked at three of the four.

## Notes, nothing changed

- The speed limit in `packages/ads-wire-tiktok/test/harden/files.test.ts` can turn a full verify red on a loaded machine; it belongs to the owner of that package.
- When the units cannot be loaded, every unit cell of a list shows its own alert and "Try again" (up to 50 for 25 rows with two unit columns), which is much for a screen reader (low). The brief asks for the words and the button at the value.
- The filter editor has no styling of its own; so it was before this step.
