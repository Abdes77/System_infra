# TUI02S07b · Role editor: which records a role reaches, in words

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

Track TUI02, plan `autobuild/plan.json`, spec `autobuild/SPEC.md`. First read `autobuild/steps/TUI02-DESIGN.md`, at least the sections named under "Read" (look, texts, rights, states, browser tests, how a step ends). Report: `autobuild/reports/TUI02S07b.md`, with the line `Verify: exit 0` after one full `pnpm verify` whose log the gate reads.

## Outcome

For each record type and action an admin picks what a role reaches from a list they understand, including their units, the units below and linked records, and builds a condition where that is not enough. A rule made elsewhere is shown in words and kept (QU02.2, QU02.3).

## Read

- autobuild/steps/TUI02-DESIGN.md, autobuild/steps/TUI02-CONDITION.md; docs/design/part-12.md 2.7, 2.9
- packages/builder/src/roles-editor/** and packages/builder/test/roles-editor/** (TUI02S07a: `reach.ts` and its tests), packages/builder/src/condition/index.ts, packages/builder/src/{Builder.tsx,source.ts}; apps/client/src/router.tsx, the route `/builder` (what the builder is given)
- e2e/builder-roles.spec.ts, e2e/access-rules.spec.ts; packages/builder/test/schema-editor/helpers.tsx

## Owns

- packages/builder/src/roles-editor/{ReachPicker.tsx (new),RolesEditor.tsx}; packages/builder/src/source.ts (`BuilderApi` gains optional `org` and `people`)
- packages/builder/test/roles-editor/reach-picker.test.tsx (new)
- e2e/access-rules.spec.ts, e2e/a11y/access.spec.ts (added cases); en.json (`builder:roles.reach.*`), ar-XB.json generated

## Interfaces

- Consumes `reach.ts` and the hold of TUI02S07a unchanged; their tests are protected in this step.
- The choices, in this order and in words: Not allowed; Every record; Own records; Records of my units; Records of my units and the units below; Records owned by colleagues ("people in my units and groups"); Records linked through a field; Records that match a condition. A choice that reaches people without a unit differently than they expect says so (`mayReachAll`).
  - Units: with one unit field it is chosen at once; with several a second select asks which; with none the choice is off and says "Companies has no unit field. Add one under Data." Under it: "New records start with the creator's unit" or, without that default, a hint that a new record needs a unit to be seen.
  - Linked: the reference fields of the type, 1 to 20, as checkboxes with the target's name: "The role sees a contact when it can see its company."
  - Without the key `access.rules` the unit, colleague and linked choices are absent and a rule that uses them is words only: the server refuses even its removal.
- **Kept**: words (`ConditionWords`), the links in words, and "Replace this rule", which opens the choices. Opening, switching the language, editing another action, a field, a grant or the name changes nothing of it.
- Names and lookups for `ConditionEditor` and `ConditionWords`: units from `api.org?.unitsList()`, people from `api.people?.list`, both once per open builder and absent for a template source. The API already gives them in `apps/client`; the staff app has none, takes an id as text and shows the neutral sentence instead of a name.

## Screens

- States: the builder's own loading, error and "Page not found" stay; new: no unit field, units not loaded, kept, key missing, refused (TUI02S08b gives refusals their place).
- The grid of four actions becomes one column at 390 px; each action is a group with a name "Read: Companies"; the selects keep their `aria-label` ("Read: Companies"), which `e2e/builder-roles.spec.ts` uses.
- Browser test (add to `e2e/access-rules.spec.ts`): set reading of companies to "my units and the units below", publish, read the stored rule back through `builder.draftGet`; choose "a condition", see Publish switched off and the draft unchanged, finish it, publish; open a role that holds a `kept` rule (written through the API), change its name, publish, and find the rule deep equal.
  a11y: the role with reach, an open condition and a kept one. Pictures `role-reach`, `role-condition`, `role-condition-kept`.

## Done when

- `pnpm test packages/builder` passes, the tests of TUI02S07a unchanged; every changed old test is named under `Changed tests:`
- cases: each choice written and read back, no unit field, one, several, units that do not load, the key missing with a governed rule, a kept rule replaced and left, 20 links and the 21st
- `pnpm test:e2e e2e/access-rules.spec.ts e2e/a11y/access.spec.ts e2e/builder-roles.spec.ts` passes with the pictures `role-reach`, `role-condition`, `role-condition-kept`
- `Verify: exit 0` from one full run

## Out of scope

- Tag rules and named actions (TUI02S08a), refusals (TUI02S08b); two unfinished editors in one action; deny rules; `packages/permissions`.

## Working

Run independent suites at the same time in one command where they share no port, database or build output. Keep any measuring script you write near one minute unless a longer run is needed for a reliable reading. Never drop, shorten or skip a test or a check to save time, and never raise a limit. A command over ten minutes runs detached (section 8).
Do not change: any frozen contract file (`packages/*/test/contract`, `docs/contracts`), `packages/ui`, migrations, `tools/checks`, the runners' configurations, the plan and the briefs. Today's shell has no registry yet (TUI01 builds it): each entry and route stays one line marked `TUI01:`.
No new dependency, workspace packages included: it changes the protected pnpm-lock.yaml and the whole attempt is lost.
The app's build finds Tailwind classes only in the `src` of packages/ui, blocks, runtime and apps/client, never in packages/builder: use there only classes those already use, and leave apps/client/tailwind.ts alone.
Reviewer: changed nothing, run only what a doubt needs; changed files, run the tests they touch and one full verify (section 8, "For the reviewer").
