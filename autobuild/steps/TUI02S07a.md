# TUI02S07a · Role editor: a rule goes in and out unchanged, and an unfinished condition holds publishing

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

Track TUI02, plan `autobuild/plan.json`, spec `autobuild/SPEC.md`. First read `autobuild/steps/TUI02-DESIGN.md`, at least the sections named under "Read" (look, texts, rights, states, browser tests, how a step ends). Report: `autobuild/reports/TUI02S07a.md`, with the line `Verify: exit 0` after one full `pnpm verify` whose log the gate reads.

## Outcome

What the role editor reads and writes is exact: every stored rule comes back as it was, "not allowed" included, and a condition that is not finished is never stored and holds publishing back; today it is stored as "every record" (QU02.2, QU02.3; KU2a, KU2b). The choices on screen stay those of today until TUI02S07b.

## Read

- autobuild/steps/TUI02-DESIGN.md (sections 4, 7, 8), autobuild/steps/TUI02-CONDITION.md; autobuild/SPEC.md, "The rule format" and "Corrections"
- packages/builder/src/roles-editor/{model.ts,RolesEditor.tsx}; packages/builder/test/roles-editor/**; packages/builder/test/condition/cases.ts; packages/builder/src/condition/**
- packages/builder/src/store.ts (whole: `setInvalid`, `dropEdits`, `flush`, `applyOps`, `publish`, `discard`), packages/builder/src/Builder.tsx, packages/builder/test/store/edit-after-save.test.tsx, packages/builder/test/schema-editor/helpers.tsx (`memorySource`)

## Owns

- packages/builder/src/roles-editor/{reach.ts (new),model.ts,RolesEditor.tsx}, packages/builder/src/store.ts
- packages/builder/test/roles-editor/{reach.test.ts,unfinished.test.tsx,kept-rules.test.tsx} (new) and changed cases of roles-editor.test.tsx

## Interfaces

```ts
export type Reach =
  | { kind: 'none'; stored?: unknown }                 // the stored rule that allows nothing, kept as it is
  | { kind: 'all' } | { kind: 'own' } | { kind: 'colleagues' }
  | { kind: 'units'; fieldId: string; below: boolean }
  | { kind: 'linked'; fieldIds: string[] }
  | { kind: 'condition'; when: Expr }
  | { kind: 'kept'; rule: unknown }                    // `when` with `via`, or what the lines cannot show
  | { kind: 'asRead' };                                // named action `export` only: no entry
export type RuleChange = { set: unknown } | { remove: true };
export function reachOf(rule: unknown, fields: readonly ConditionField[], absentMeans: 'none' | 'read'): Reach;
export function ruleOf(reach: Reach, absentMeans: 'none' | 'read'): RuleChange;
export function withRule(rules: RoleRules, typeId: string, action: string, change: RuleChange): RoleRules;   // `actions.<key>` for a named action
```

- `ruleOf(reachOf(rule))` is deep equal to the rule for every entry of `KEPT_RULES` and every `KEPT_CASES` condition in a rule. `none` for `export` writes `{ allow: false }`, never nothing: an absent `export` means as reading, which is wider. For the four actions a new `none` removes the entry; a stored `{ allow: false }` stays as stored.
- `withRule` changes the one action and leaves every other member of the type rule as it is; `tidy()` is no longer on the way of the screen. `actionMode`, `setActionMode` and `setActionWhen` stay exported as they are for their tests.
- **Unfinished**: the editor uses `ConditionEditor` in place of `ExprEditor`. While it says `incomplete` or `empty`, nothing of that action is sent, `store.setInvalid('role:<id>:<type>:<action>', true)` holds publishing, and the action says "Not stored yet: finish the condition." Choosing "a condition" sends nothing. Leaving the role clears the hold and shows
  the stored rule on return. Other changes of the same role are sent meanwhile.
- **The hold survives.** `dropEdits` empties `invalidRef` after a refused page save and after a discard, while the half-typed lines are still on screen. After a refused page save the editor sets its cause again. After a discard the lines go and the stored rule is shown (`DraftStore` gains `discards: number`, counted up by a discard, for the editor to follow).

## Done when

- `pnpm test packages/builder` passes; every changed old test is named under `Changed tests:` with the reason
- every `KEPT_CASES` and `KEPT_RULES` entry, as one of the four actions and as a named action, sits in a role that is opened and saved after another edit, a language change and a new render: deep equal afterwards (KU2a)
- every `OPEN_CASES` entry is typed into the role editor against the memory source: no operation holds a rule for that action, and Publish is off (KU2b); it is off again after a refused page save, and the stored rule stands there after a discard
- `pnpm test:e2e e2e/builder-roles.spec.ts e2e/builder-many-roles.spec.ts` passes unchanged
- `Verify: exit 0` from one full run

## Out of scope

- New choices, words, layout (TUI02S07b); tag rules and named actions on screen (TUI02S08a).

## Working

Run independent suites at the same time in one command where they share no port, database or build output. Keep any measuring script you write near one minute unless a longer run is needed for a reliable reading. Never drop, shorten or skip a test or a check to save time, and never raise a limit. A command over ten minutes runs detached (section 8).
Do not change: any frozen contract file (`packages/*/test/contract`, `docs/contracts`), `packages/ui`, migrations, `tools/checks`, the runners' configurations, the plan and the briefs. Today's shell has no registry yet (TUI01 builds it): each entry and route stays one line marked `TUI01:`.
No new dependency, workspace packages included: it changes the protected pnpm-lock.yaml and the whole attempt is lost.
The app's build finds Tailwind classes only in the `src` of packages/ui, blocks, runtime and apps/client, never in packages/builder: use there only classes those already use, and leave apps/client/tailwind.ts alone.
Reviewer: changed nothing, run only what a doubt needs; changed files, run the tests they touch and one full verify (section 8, "For the reviewer").
