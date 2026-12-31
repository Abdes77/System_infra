# TUI02S08a · Role editor: tag rules and named actions, the export switch first

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

Track TUI02, plan `autobuild/plan.json`, spec `autobuild/SPEC.md`. First read `autobuild/steps/TUI02-DESIGN.md`, at least the sections named under "Read" (look, texts, rights, states, browser tests, how a step ends). Report: `autobuild/reports/TUI02S08a.md`, with the line `Verify: exit 0` after one full `pnpm verify` whose log the gate reads.

## Outcome

A role hides or locks whole kinds of fields by their tag, exporting is a right of its own per record type, and the list of fields says what holds in the end and why (QU02.5 second part, QU02.6 first part).

## Read

- autobuild/steps/TUI02-DESIGN.md; docs/design/part-12.md 2.12, 2.14; docs/HOWTO.md, "Add a named action"
- packages/builder/src/roles-editor/** and its tests (TUI02S07a, S07b), packages/builder/src/schema-editor/TagsEditor.tsx (the tag names, TUI02S06)
- packages/permissions/src/tags.ts (`expandTagRules`, to compare with); packages/config/src/format/stack.ts lines 175 to 250 (`toSchemaView` with `withComputedTags`, `rolesOf`); packages/records/src/model (`effectivePolicy`: a computed field over a hidden input is hidden); packages/config/src/contract.ts (`TAG_RULES_MAX`)

## Owns

- packages/builder/src/roles-editor/{TagRules.tsx,NamedActions.tsx,effective.ts (new),RolesEditor.tsx,CopyRole.tsx}
- packages/builder/test/roles-editor/{tag-rules.test.tsx,named-actions.test.tsx,effective.test.ts} (new), roles-editor.test.tsx (the copy); packages/config/src/index.ts (re-export of `expandTagRules` for the comparison)
- e2e/access-rules.spec.ts, e2e/a11y/access.spec.ts (added cases); en.json (`builder:roles.*`), ar-XB.json generated

## Interfaces

- **Tag rules.** For the whole role ("Fields by tag, in every record type") and per record type inside its fields: one row per tag that is built in, used on a field or named by a rule, with "No rule", "Read-only", "Hidden". Editable with `access.tags`, words otherwise. The list of fields says for each field what holds in the end and why:
  "Hidden by the tag Personal data", the stricter of the entry and the tag (`expandTagRules` in `packages/permissions/src/tags.ts` is the rule; test the display against it). The words come from `effective.ts`. Removing a rule first names the fields the role will see again.
- **Named actions.** Per record type "Export (CSV and PDF)": "As reading" (no entry), "Not allowed" (`{ allow: false }`), or a reach of its own through `ReachPicker` with `absentMeans: 'read'`. Every other key that a live role of the draft has for the type gets a row too, with its catalog name (`builder:roles.action.<key>`) or its key; absent means not allowed. "Not allowed" for `export` is written, never dropped: dropping it widens the role.
- `effective.ts` (pure) says for a role and a type what each field is in the end and why: `rolesOf(effectiveConfig({ layers, doc }), [roleId], () => toSchemaView(effective))` of `@erp/config` for entries and tags (the tags of a computed field are those of its inputs), then `effectivePolicy` of `@erp/records/model` for a computed field whose input is hidden by its **own** entry: "Hidden, because it is calculated from
  Salary". No own reading of formulas.
- **Copying.** Without `access.tags` the server refuses the copy of a role that has tag rules, and without `access.rules` one with unit, colleague or linked rules. "Copy this role's app" says so before the copy, with the button off; nothing is ever stripped from the copy.

## Screens

- Look: section 1 of the design file. States: key missing, no fields with a tag, saving. At 390 px rows stack: name above, select below.
- Browser test (added): tag rule hides a tagged phone for a role; a member with it gets no phone in `records.list` and none in the list on screen; `access.explain` says that `export` is not allowed for a role with "Not allowed" (what the buttons then do is TUI02S08b). a11y: one role with tag rules and named actions open, one scan. Pictures `role-tags`, `role-export`.

## Done when

- `pnpm test packages/builder` passes; `test/roles-editor/model.test.ts` and the tests of TUI02S07a stay as they are
- every combination of explicit entry, role tag rule and type tag rule, on a plain and on a computed field, is compared with `expandTagRules` and `effectivePolicy` (at least 36 cases)
- opening and saving a role with unknown named actions, unknown tags and 20 tag rules leaves them deep equal; the 21st tag rule is refused in words; "Not allowed" for `export` is written as `{ allow: false }` and survives every other edit
- the copy with and without each key
- `pnpm test:e2e e2e/access-rules.spec.ts e2e/a11y/access.spec.ts e2e/builder-many-roles.spec.ts` passes with the pictures `role-tags`, `role-export`
- `Verify: exit 0` from one full run

## Out of scope

- Refusals and the Export and PDF buttons (TUI02S08b); modules' own action keys.

## Working

Run independent suites at the same time in one command where they share no port, database or build output. Keep any measuring script you write near one minute unless a longer run is needed for a reliable reading. Never drop, shorten or skip a test or a check to save time, and never raise a limit. A command over ten minutes runs detached (section 8).
Do not change: any frozen contract file (`packages/*/test/contract`, `docs/contracts`), `packages/ui`, migrations, `tools/checks`, the runners' configurations, the plan and the briefs. Today's shell has no registry yet (TUI01 builds it): each entry and route stays one line marked `TUI01:`.
No new dependency, workspace packages included: it changes the protected pnpm-lock.yaml and the whole attempt is lost.
The app's build finds Tailwind classes only in the `src` of packages/ui, blocks, runtime and apps/client, never in packages/builder: use there only classes those already use, and leave apps/client/tailwind.ts alone.
Reviewer: changed nothing, run only what a doubt needs; changed files, run the tests they touch and one full verify (section 8, "For the reviewer").
