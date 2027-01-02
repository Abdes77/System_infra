# TUI02S07a · Role editor: a rule goes in and out unchanged, and an unfinished condition holds publishing

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens. Rule 17, "Blocks first", holds too (section 9 of the design file).

Track TUI02, plan `autobuild/plan.json`, spec `autobuild/SPEC.md`. First read `autobuild/steps/TUI02-DESIGN.md`, at least the sections named under "Read" (look, texts, rights, states, browser tests, how a step ends). Report: `autobuild/reports/TUI02S07a.md`, with the line `Verify: exit 0` after one full `pnpm verify` whose log the gate reads.

## Outcome

What the role editor reads and writes is exact: every stored rule comes back as it was, "not allowed" included, and a condition that is not finished is never stored and holds publishing back; today it is stored as "every record" (QU02.2, QU02.3; KU2a, KU2b). The choices on screen stay those of today until TUI02S07b.

## Work already done

The code and tests of this step were written on 25 December 2026 against an older main and wait as a patch; `autobuild/handoff/TUI02/S07a.md` says what was built, why, and what is owed. Do not write them anew.

1. `git apply --3way autobuild/handoff/TUI02/S07a.patch`. It reports conflicts in two files and applies the other 13 cleanly:
   - `docs/DECISIONS.md`: keep both sides, main's lines first, then the six lines of TUI02S07a at the very end.
   - `packages/builder/src/roles-editor/RolesEditor.tsx`: take the patch's side (it drops `FormLookupsProvider`), with main's `lg:grid-cols-[14rem_1fr]` where the patch has `md:grid-cols-[14rem_1fr]`.
2. `git reset -q` (the patch stages what it applies; nothing stays staged, nothing is committed), then `grep -rn '<<<<<<<\|>>>>>>>' docs/DECISIONS.md packages/builder` finds nothing.
3. Read `S07a.md`, then `git diff`. The patch was never type-checked or run on this main: do that first, and regenerate `ar-XB.json` (`pnpm i18n:test-language`).
4. Add what the merge of main 5067f0a71 made necessary: "Links with an action" below.
5. Run every item of "Done when" anew. A result in `S07a.md` is no proof for this code. Its seven planted faults need no second round, except one for the new case.
6. The report takes over from `S07a.md` the `Changed tests:`, the choices and the files outside "Owns", corrected to what is true now.
7. Last of all, after the full verify: delete `autobuild/handoff/TUI02/S07a.patch` and `autobuild/handoff/TUI02/S07a.md`. This is the one place under `autobuild/`, besides your report, where you change something; the other files of that folder stay.

## Read

- autobuild/handoff/TUI02/S07a.md (whole); docs/contracts/permissions.md 1.3 (`via`)
- autobuild/steps/TUI02-DESIGN.md (sections 4, 7, 8), autobuild/steps/TUI02-CONDITION.md; autobuild/SPEC.md, "The rule format" and "Corrections"
- packages/builder/src/roles-editor/{model.ts,RolesEditor.tsx}; packages/builder/test/roles-editor/**; packages/builder/test/condition/cases.ts; packages/builder/src/condition/**
- packages/builder/src/store.ts (whole: `setInvalid`, `dropEdits`, `flush`, `applyOps`, `publish`, `discard`), packages/builder/src/Builder.tsx, packages/builder/test/store/edit-after-save.test.tsx, packages/builder/test/schema-editor/helpers.tsx (`memorySource`)

## Owns

- packages/builder/src/roles-editor/{reach.ts (new),model.ts,RolesEditor.tsx}, packages/builder/src/store.ts
- packages/builder/test/roles-editor/{reach.test.ts,unfinished.test.tsx,kept-rules.test.tsx,link-rules.ts} (new) and changed cases of roles-editor.test.tsx
- what the patch changes beside these (named in `S07a.md`): packages/builder/src/condition/model.ts (`same` is exported, nothing else), packages/builder/test/condition/{kit.tsx,incomplete.test.tsx}, packages/builder/test/roles-editor/helpers.tsx, en.json (`builder:roles.notStored`), ar-XB.json generated
- autobuild/handoff/TUI02/{S07a.patch,S07a.md}: deleted at the end

## Interfaces

```ts
export type Reach =
  | { kind: 'none'; stored?: unknown }                 // the stored rule that allows nothing, kept as it is
  | { kind: 'all' } | { kind: 'own' } | { kind: 'colleagues' }
  | { kind: 'units'; fieldId: string; below: boolean }
  | { kind: 'linked'; fieldIds: string[] }              // every entry is `{ field }` alone
  | { kind: 'condition'; when: Expr }
  | { kind: 'kept'; rule: unknown }                    // `when` with `via`, a link with an `action`, or what the lines cannot show
  | { kind: 'asRead' };                                // named action `export` only: no entry
export type RuleChange = { set: unknown } | { remove: true };
export function reachOf(rule: unknown, fields: readonly ConditionField[], absentMeans: 'none' | 'read'): Reach;
export function ruleOf(reach: Reach, absentMeans: 'none' | 'read'): RuleChange;
export function withRule(rules: RoleRules, typeId: string, action: string, change: RuleChange): RoleRules;   // `actions.<key>` for a named action
```

- `ruleOf(reachOf(rule))` is deep equal to the rule for every entry of `KEPT_RULES` and every `KEPT_CASES` condition in a rule. `none` for `export` writes `{ allow: false }`, never nothing: an absent `export` means as reading, which is wider. For the four actions a new `none` removes the entry; a stored `{ allow: false }` stays as stored.
- `withRule` changes the one action and leaves every other member of the type rule as it is; `tidy()` is no longer on the way of the screen. `actionMode`, `setActionMode` and `setActionWhen` stay exported as they are for their tests.
- **Links with an action.** Since main 5067f0a71 a `via` entry may be `{ field, action }` with `action` `'read'` or `'update'` (permissions.md 1.3): `update` lets the link count only when the role's holder may change the linked record. `linked` has no place for it, so a rule with an `action` in any entry, `'read'` included, is `kept`, never `linked`: shown as `linked` it would be written back without the action, which is a wider rule.
  `linkedFields` in the patch refuses an entry with a second member already; what is missing is the proof. `cases.ts` is protected, so the new cases stand in `test/roles-editor/link-rules.ts` as `KEPT_LINK_RULES: { name; rule }[]`, at least 7: every entry `update`, every entry `read`, entries with and without one, the same field once with each, `when` beside it, `{ allow: false }` beside it, 20 entries.
  `reach.test.ts` (each is `kept`; the one that allows nothing is `none` with `stored`) and `kept-rules.test.tsx` run over `KEPT_RULES` and these together.
- **The language.** `fromLines`, `toLines` and `sentenceOf` take the reader's language as their last argument (default `en`): it decides the decimal sign of amounts. `ConditionEditor` and `ConditionWords` pass it themselves. `reachOf` needs none: whether the lines can show a condition does not depend on it, and its lines are thrown away.
- **Unfinished**: the editor uses `ConditionEditor` in place of `ExprEditor`. While it says `incomplete` or `empty`, nothing of that action is sent, `store.setInvalid('role:<id>:<type>:<action>', true)` holds publishing, and the action says "Not stored yet: finish the condition." Choosing "a condition" sends nothing. Leaving the role clears the hold and shows
  the stored rule on return. Other changes of the same role are sent meanwhile.
- **The hold survives.** `dropEdits` empties `invalidRef` after a refused page save and after a discard, while the half-typed lines are still on screen. After a refused page save the editor sets its cause again. After a discard the lines go and the stored rule is shown (`DraftStore` gains `discards: number`, counted up by a discard, for the editor to follow).

## Blocks first

A coded screen, kept as it is planned: the editors of roles and their conditions are on the list of what may stay code (`docs/design/part-60.md`, section 2, "May stay hand-coded", and the row of TUI02 in section 11), because they edit the configuration itself. No new block. The report has the line `NOT FROM BLOCKS: role editor: it edits roles and their conditions, which part 60 keeps as code`.

## Done when

- `pnpm test packages/builder` passes; every changed old test is named under `Changed tests:` with the reason
- every `KEPT_CASES`, `KEPT_RULES` and `KEPT_LINK_RULES` entry, as one of the four actions and as a named action, sits in a role that is opened and saved after another edit, a language change and a new render: deep equal afterwards (KU2a)
- every `OPEN_CASES` entry is typed into the role editor against the memory source: no operation holds a rule for that action, and Publish is off (KU2b); it is off again after a refused page save, and the stored rule stands there after a discard
- `pnpm test:e2e e2e/builder-roles.spec.ts e2e/builder-many-roles.spec.ts` passes unchanged
- `git diff --cached --quiet` (nothing staged), and `S07a.patch` and `S07a.md` are gone from `autobuild/handoff/TUI02/`
- `Verify: exit 0` from one full run

## Out of scope

- New choices, words, layout (TUI02S07b); tag rules and named actions on screen (TUI02S08a).

## Working

Run independent suites at the same time in one command where they share no port, database or build output. Keep any measuring script you write near one minute unless a longer run is needed for a reliable reading. Never drop, shorten or skip a test or a check to save time, and never raise a limit. A command over ten minutes runs detached (section 8).
Do not change: any frozen contract file (`packages/*/test/contract`, `docs/contracts`), `packages/ui`, migrations, `tools/checks`, the runners' configurations, the plan and the briefs. The shell's registry is in main: how a page gets its address and its entry stands in section 3 of the design file, and no route is written.
No new dependency, workspace packages included: it changes the protected pnpm-lock.yaml and the whole attempt is lost.
Tailwind classes used in packages/builder are built like those of every package the app draws with (`packages/ui/tailwind.ts`), and the stylesheet is part of the first load: use classes that exist where one does the job, and leave both `tailwind.ts` files alone.
Reviewer: changed nothing, run only what a doubt needs; changed files, run the tests they touch and one full verify (section 8, "For the reviewer").
