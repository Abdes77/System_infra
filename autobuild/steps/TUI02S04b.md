# TUI02S04b · The unit field in the app: choose a unit, show its name, filter by it

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

Track TUI02, plan `autobuild/plan.json`, spec `autobuild/SPEC.md`. First read `autobuild/steps/TUI02-DESIGN.md`, at least the sections named under "Read" (look, texts, rights, states, browser tests, how a step ends). Report: `autobuild/reports/TUI02S04b.md`, with the line `Verify: exit 0` after one full `pnpm verify` whose log the gate reads.

## Outcome

Wherever a record holds a unit a person reads its name, and chooses it from the tree of units instead of typing an id: in forms, details, lists and the filter of a list (QU02.1).

## Read

- autobuild/steps/TUI02-DESIGN.md; docs/design/part-12.md 2.6 and the second bullet of 4.5
- packages/blocks/src/hooks.ts (`useUnits`, `hasUnits`, TUI02S04aa), packages/blocks/src/fields/{units.ts,UserPicker.tsx,FieldInput.tsx,FieldValue.tsx,format.ts}
- packages/blocks/src/blocks/list/{FilterEditor.tsx,filter.ts,Component.tsx}
- packages/blocks/test/user-picker.test.tsx (the exemplar of the tests)

## Owns

- packages/blocks/src/fields/UnitPicker.tsx (new), FieldInput.tsx, FieldValue.tsx, index.ts
- packages/blocks/src/blocks/list/FilterEditor.tsx (the value control of a unit field)
- packages/blocks/test/{unit-picker.test.tsx,list/unit-filter.test.tsx} (new); existing tests that asserted the id as text, changed as strictly
- e2e/access-rules.spec.ts, e2e/a11y/access.spec.ts (new); en.json (`records:unit.*`), ar-XB.json generated

## Interfaces

- Consumes `useUnits()`, `hasUnits()` and `units.ts` of TUI02S04aa. `org.units` can be switched off or on while a page is open, and `useUnits()` keeps the lookup its component was first drawn with: the parent asks `hasUnits()` and draws a component of its own for each case (with units, without), never one component that branches around the hook. A test switches the feature both ways on an open field.
- The picker is a combobox like `UserPicker` (arrow keys, Enter, Escape, clear), options indented by depth, the path as second line for equal names, at most 50 options drawn with a line "Type to find more". Archived units are not offered; one that is stored is shown with "(archived)" and can be kept or replaced.
- The value: the name; an unknown id "A unit that no longer exists"; without the lookup "A unit (units are switched off)", and the input is read-only with the same words. Never the raw id. The filter's operators and expression stay as they are; only the value is chosen instead of typed.
- The builder's own editors do not use these hooks; TUI02S07b passes lookups to `ConditionEditor`.

## Screens

- Mock-ups: form (25), list (13). States: loading ("Loading units…"), no units yet ("There are no units yet."), error (the value stays, "Units could not be loaded", try again), unknown, archived, switched off. No permission: any member may read units; a field hidden from the member is not in the configuration and therefore not on screen.
- Server refusals `unknown_org_unit` and `archived_org_unit` on saving show their sentence at the field (`records:issue.*`; the words exist under `list.csv.issue`).
- Browser test `e2e/access-rules.spec.ts` on `nordic`: publish a unit field on deals through the API, make three units, then on screen: choose the lower one in the form by keyboard, read its name in the detail and in the list, filter the list by it, archive it and still read its name. a11y: the form with the open picker and the list with the filter, `scanBoth`. Pictures `unit-field`, `unit-filter`.

## Done when

- `pnpm test packages/blocks` passes, with cases for every state above, equal names, 1,000 units, right-to-left; no rendered text holds the unit's id
- `pnpm test:e2e e2e/access-rules.spec.ts e2e/a11y/access.spec.ts e2e/blocks-form.spec.ts e2e/blocks-list.spec.ts` passes; `node autobuild/steps/tui02-checks.mjs pictures unit-field unit-filter` passes
- a test counts one `org.unitsList` call for a list of 25 rows with two unit columns, and none for a page without a unit field
- `pnpm bundle:report` and `node autobuild/steps/tui02-checks.mjs shell 1` pass
- `Verify: exit 0` from one full run

## Out of scope

- Printed pages and CSV (server side), charts and boards grouped by a unit, "in this unit or below" as a filter, the field editor (TUI02S06), the look of form and detail (TUI09).

## Working

Run independent suites at the same time in one command where they share no port, database or build output. Keep any measuring script you write near one minute unless a longer run is needed for a reliable reading. Never drop, shorten or skip a test or a check to save time, and never raise a limit. A command over ten minutes runs detached (section 8).
Do not change: any frozen contract file (`packages/*/test/contract`, `docs/contracts`), `packages/ui`, migrations, `tools/checks`, the runners' configurations, the plan and the briefs. Today's shell has no registry yet (TUI01 builds it): each entry and route stays one line marked `TUI01:`.
Reviewer: changed nothing, run only what a doubt needs; changed files, run the tests they touch and one full verify (section 8, "For the reviewer").
