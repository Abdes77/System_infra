# TUI02S07b · Role editor: which records a role reaches, in words

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens. Rule 17, "Blocks first", holds too (section 9 of the design file).

Track TUI02, plan `autobuild/plan.json`, spec `autobuild/SPEC.md`. First read `autobuild/steps/TUI02-DESIGN.md`, at least the sections named under "Read" (look, texts, rights, states, browser tests, how a step ends). Report: `autobuild/reports/TUI02S07b.md`, with the line `Verify: GitHub` (section 8, "The full verify runs on GitHub").

## Outcome

For each record type and action an admin picks what a role reaches from a list they understand, including their units, the units below and linked records, and builds a condition where that is not enough. A rule made elsewhere is shown in words and kept (QU02.2, QU02.3).

## Read

- autobuild/steps/TUI02-DESIGN.md, autobuild/steps/TUI02-CONDITION.md; docs/design/part-12.md 2.7, 2.9
- packages/builder/src/roles-editor/** and packages/builder/test/roles-editor/** (TUI02S07a: `reach.ts` and its tests), packages/builder/src/condition/index.ts, packages/builder/src/{Builder.tsx,source.ts}; apps/client/src/views/builder.tsx (`BuilderPage`: what the builder is given; the route in router.tsx only names it)
- e2e/builder-roles.spec.ts, e2e/access-rules.spec.ts; packages/builder/test/schema-editor/helpers.tsx

## Owns

- packages/builder/src/roles-editor/{ReachPicker.tsx (new),RolesEditor.tsx}; packages/builder/src/source.ts (`BuilderApi` gains optional `org` and `people`)
- packages/builder/test/roles-editor/reach-picker.test.tsx (new)
- e2e/access-rules.spec.ts, e2e/a11y/access.spec.ts (added cases); en.json (`builder:roles.reach.*`), ar-XB.json generated

## Interfaces

- Consumes `reach.ts` and the hold of TUI02S07a unchanged; their tests are protected in this step.
- The choices, in this order and in words: Not allowed; Every record; Own records; Records of my units; Records of my units and the units below; Records owned by colleagues ("people in my units and groups"); Records linked through a field; Records that match a condition. A choice that reaches people without a unit differently than they expect says so (`mayReachAll`).
  - Units: with one unit field it is chosen at once; with several a second select asks which; with none the choice is off and says "Companies has no unit field. Add one under Data." Under it: "New records start with the creator's unit" or, without that default, a hint that a new record needs a unit to be seen.
  - Linked: the reference fields of the type, 1 to 20, as checkboxes with the target's name: "The role sees a contact when it can see its company." The picker writes `{ field }` alone. A stored rule whose link has an `action` is `kept` (TUI02S07a), and its words say the action: for `update` "linked through Company, when the role may change that company"; for `read` the words of a link without one. It is not offered as a choice.
  - Without the key `access.rules` the unit, colleague and linked choices are absent and a rule that uses them is words only: the server refuses even its removal.
- **Kept**: words (`ConditionWords`), the links in words, and "Replace this rule", which opens the choices. Opening, switching the language, editing another action, a field, a grant or the name changes nothing of it.
- `ConditionEditor` and `ConditionWords` take the reader's language by themselves; a call of `sentenceOf`, `toLines` or `fromLines` of your own gives it as the last argument (default `en`).
- Names and lookups for `ConditionEditor` and `ConditionWords`: units from `api.org?.unitsList()`, people from `api.people?.list`, both once per open builder and absent for a template source. The API already gives them in `apps/client`; the staff app has none, takes an id as text and shows the neutral sentence instead of a name.

## The portal record and portal roles (review of the join with main b069e2035, `autobuild/reports/TUI02-merge-b069e2035.review.md`)

The condition editor now knows `user.portalRecord` ("the portal user's own record"; null for every member and for a portal user without a record, permissions.md §1.5). `roleVariables` gives it for every role and the editor cannot know the audience: the role editor decides.

- **Offer it in a portal role only.** A role is a portal role when its body has `audience: 'portal'` (`isPortalRole` of `@erp/config`). For any other role leave `user.portalRecord` out of the `variables` given to `ConditionEditor`: in a member's role "is" matches nothing. Keep its words in `names.variables` for every role, so a stored one is kept and reads "the portal user's own record", never "a value this page does not know", with the note of `reachAllBy` where it applies.
- **In a portal role the member variables are empty for every holder** (a portal user has no unit, group or colleague: `packages/permissions/src/delegation.ts`, `strict`; `packages/config/src/server/portal.ts` builds the policy with the id and the record alone). So there the choices "Records of my units", "Records of my units and the units below" and "Records owned by colleagues" are absent, and `user.orgUnits`, `user.orgUnitsBelow`, `user.primaryOrgUnit` and `user.colleagues` are given to `ConditionEditor` and to `WordsVariables` with `mayBeEmpty: true` and `fits: () => false`: not offered, a stored one kept in words, and a negated one says that it reaches every record. `user.colleagues` is among them: a member is always their own colleague, a portal user has none, so `not (ownerId in [user.colleagues])` is true for every record for every portal user.
- **The picker's own choice** "The portal user's own record" writes `id eq user.portalRecord` and never a negated form. Nobody knows at design time which record type a portal user stands for (it is on each portal user's row, `tenant.portal_users.record_type_id`), so the variable is offered on a link to any type: "is" on a link to another type matches nothing.
- **Under "Not"** the note of the condition editor names the people without a record. A portal user with a record then reaches every record except those of their own record, and every record when the link leads to another type than their record's. Where a portal role holds a negated condition over the variable (`reachAllBy(...).portal`), the role editor says that too, in a text of `builder:roles.reach.*` beside the note.
- Cases for "Done when": a member's role does not offer the variable, and a stored `id eq user.portalRecord` and a stored `not (id eq user.portalRecord)` are kept deep equal and read in words, the second with its note; a portal role offers it on `id` and on a reference field with "is" and "is one of" and never with "is not"; a portal role with a stored `not (ownerId in [user.colleagues])` shows the note; a portal role offers no unit and no colleague choice.

## Screens

- States: the builder's own loading, error and "Page not found" stay; new: no unit field, units not loaded, kept, key missing, refused (TUI02S08b gives refusals their place).
- The grid of four actions becomes one column at 390 px; each action is a group with a name "Read: Companies"; the selects keep their `aria-label` ("Read: Companies"), which `e2e/builder-roles.spec.ts` uses.
- Browser test (add to `e2e/access-rules.spec.ts`): set reading of companies to "my units and the units below", publish, read the stored rule back through `builder.draftGet`; choose "a condition", see Publish switched off and the draft unchanged, finish it, publish; open a role that holds a `kept` rule (written through the API), change its name, publish, and find the rule deep equal.
  a11y: the role with reach, an open condition and a kept one. Pictures `role-reach`, `role-condition`, `role-condition-kept`.

## Blocks first

A coded screen, kept as it is planned: the editors of roles and their conditions are on the list of what may stay code (`docs/design/part-60.md`, section 2, "May stay hand-coded", and the row of TUI02 in section 11), because they edit the configuration itself. No new block. The report has the line `NOT FROM BLOCKS: role editor: it edits roles and their conditions, which part 60 keeps as code`.

## Done when

- `pnpm test packages/builder` passes, the tests of TUI02S07a unchanged; every changed old test is named under `Changed tests:`
- cases: a kept rule with a link that asks for `update`, in words and left as it is; each choice written and read back, no unit field, one, several, units that do not load, the key missing with a governed rule, a kept rule replaced and left, 20 links and the 21st
- `pnpm test:e2e e2e/access-rules.spec.ts e2e/a11y/access.spec.ts e2e/builder-roles.spec.ts` passes with the pictures `role-reach`, `role-condition`, `role-condition-kept`
- `pnpm bundle:report` and `node autobuild/steps/tui02-checks.mjs shell 1.5` pass: the builder is loaded on demand and stays so, only its classes are in the first load's stylesheet
- `Verify: GitHub` stands alone on a line of the report (section 8)

## Out of scope

- Tag rules and named actions (TUI02S08a), refusals (TUI02S08b); two unfinished editors in one action; deny rules; `packages/permissions`.

## Working

Run independent suites at the same time in one command where they share no port, database or build output. Keep any measuring script you write near one minute unless a longer run is needed for a reliable reading. Never drop, shorten or skip a test or a check to save time, and never raise a limit. A command over ten minutes runs detached (section 8).
Do not change: any frozen contract file (`packages/*/test/contract`, `docs/contracts`), `packages/ui`, migrations, `tools/checks`, the runners' configurations, the plan and the briefs. The shell's registry is in main: how a page gets its address and its entry stands in section 3 of the design file, and no route is written.
No new dependency, workspace packages included: it changes the protected pnpm-lock.yaml and the whole attempt is lost.
Tailwind classes used in packages/builder are built like those of every package the app draws with (`packages/ui/tailwind.ts`), and the stylesheet is part of the first load: use classes that exist where one does the job, and leave both `tailwind.ts` files alone.
Reviewer: changed nothing, run only what a doubt needs; changed files, run the tests they touch and write `Verify: GitHub` (section 8, "For the reviewer").
