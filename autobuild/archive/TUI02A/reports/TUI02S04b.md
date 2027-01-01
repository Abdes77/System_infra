STATUS: DONE

# TUI02S04b · The unit field in the app: choose a unit, show its name, filter by it

Verify: exit 0
Verify seconds: 2238

A unit is chosen from the tree and read by its name in forms, details, lists and the list's filter. New: `packages/blocks/src/fields/UnitPicker.tsx` (picker, name, switched-off input).

## Done when

1. Holds. `pnpm test packages/blocks` passes, again inside the full verify. Last run of `packages/blocks` with the runtime's unit tests: `Test Files 46 passed (46)`, `Tests 544 passed (544)`.
   `unit-picker.test.tsx`: loading, no units, no match, error with "Try again", unknown, archived, switched off, switching both ways on an open field, equal names, 1,000 units (50 drawn), right to left, the two server refusals at the field. Every state also checks that no text, value, placeholder or attribute holds a unit's id. `list/unit-filter.test.tsx`: eq, ne, empty, not empty, switched off.
2. Holds. `pnpm test:e2e e2e/access-rules.spec.ts e2e/a11y/access.spec.ts e2e/blocks-form.spec.ts e2e/blocks-list.spec.ts e2e/builder-schema.spec.ts e2e/crm.spec.ts`: `10 passed (1.2m)` (the last two added because they use the list's filter and unit-free forms). `node autobuild/steps/tui02-checks.mjs pictures unit-field unit-filter`: `4 pictures, 140 kB`. For that check `.tmp/gate-pictures` was filled with copies of the same run's pictures; the gate takes its own.
3. Holds. `packages/runtime/test/data/org-units-list.test.tsx`: the real list block on the real lookup, 25 rows with two unit columns, `unitsList` called once; no unit column, not called.
4. Holds. `pnpm bundle:report`: exit 0. `node autobuild/steps/tui02-checks.mjs shell 1`: `shell 319.43 kB, at most 322.27 (main 321.27 + 1)`, measured again after the full verify.
5. Holds. `.tmp/TUI02S04b-verify.log` ends `exit 0 in 2238 s`; `Test Files 1810 passed | 27 skipped (1837)`, `Tests 74066 passed | 50 skipped (74116)`. No code changed after it.

Browser seconds: access-rules 8.0, a11y/access 13.2, blocks-form 7.3, blocks-list 3.0 (builder-schema 9.9, crm 20.3)

Changed tests: `packages/blocks/test/fields/org-unit.test.tsx`, its two widget tests asserted the id as text; they now assert the switched-off words, the read-only input, and that the id is nowhere.

## Deviations

- `packages/blocks/package.json` (outside "Owns") has `"sideEffects": false`. Without it the picker took the first load to 323.15 kB, over the limit of 322.27; with it, 319.43 kB. The package has no import made for an effect alone. A reviewer should know that this changes what every bundle keeps of `@erp/blocks`.
- `form/Component.tsx` (outside "Owns"): shows `unknown_org_unit` and `archived_org_unit` of a save at the field, with `aria-describedby`. The general "could not be saved" line stays.
- `FilterEditor.tsx`: beyond the value control, the three selects of a rule got a hidden label. The a11y scan refused `title` as their only name (`label-title-only`, serious).
- `FieldInputProps` has two new optional members, `label` and `describedBy`.
- `e2e/unit-field.ts` (new, not listed): the setup both new specs share (publish the field, make three units, roll back).
- `org-units-list.test.tsx` is in `packages/runtime/test` (not listed): only there is the real request to count.
- One `biome-ignore` (`noLabelWithoutControl`) in `FilterEditor.tsx`: the control is inside `ValueSelector`, which the rule cannot see.
- The unit field stays out of the builder's field editor and the server's printed output, as the brief says.

The choices the brief left open are the lines "TUI02S04b:" in `docs/DECISIONS.md`. `docs/ARCHITECTURE.md` got two lines under "Org units in blocks".

Existing code: no search outside (platform code). Reused: `searchUnits`, `useUnits`, the pattern of `UserPicker`, `ValueEditor` and `ValueSelector` of `react-querybuilder`.

Skipped: none.

Review items:
- `UserPicker` in a drawer: Escape on its open list is likely to close the drawer too, since the drawer sees the key first. Read from the code, not tried. The unit picker handles this.
- The list's filter editor has no styling of its own (see `unit-filter-desktop.jpg`); it was so before this step.
