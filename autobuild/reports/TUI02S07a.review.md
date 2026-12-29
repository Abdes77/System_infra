# TUI02S07a: review

Two problems found and repaired, both in the role editor. No frozen contract file and no protected path was changed, by the step or by this review.

Verify: exit 0
Verify seconds: 8736

(The orchestrator ran this full verify on the repaired code and added these lines.)

Changed files:
- `packages/builder/src/roles-editor/RolesEditor.tsx`
- `packages/builder/test/roles-editor/roles-editor.test.tsx` (two tests and one import added; no test changed)

## Problems repaired

1. **Medium. Half-typed lines could stand on screen without holding publishing.** When another person's change of the draft arrived (it comes in when one's own change is refused as stale) and only the links (`via`) of the rule differed, `ActionRule` released its hold and its note, but the condition editor kept the unfinished lines, because its own value (`when`) was the same. Publish was then on over an unfinished condition, against "an unfinished condition holds publishing". Now the condition editor is made anew whenever the action goes back to what is stored.
   Test: "goes when only the links of the rule are others: never on screen without its hold".
2. **Low. The same rule with its members in another order threw the half-typed lines away and left the hold.** `ActionRule` compares rules by meaning, the condition editor by text. The draft is `jsonb`, which orders members its own way, so a condition typed as text in another order can come back like that. The screen then showed a finished condition with "Not stored yet" and Publish off, until the action was changed or the role left. Now a rule that is deep equal stays the same value for the editor.
   Test: "stays, with its hold, when the rule is the same in another order of members".

Both situations were reproduced as failing tests before the repair.

## Commands

- `pnpm test packages/builder/test/roles-editor packages/builder/test/condition`: 17 files, 1867 tests passed (after the repair)
- `pnpm test:e2e e2e/builder-roles.spec.ts e2e/builder-many-roles.spec.ts`: 2 passed (after the repair)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- Before the repair, `packages/builder/test/store` and `incomplete.test.tsx` with the role tests: 368 passed. The repair does not touch the store.

## Checked and found right

- `reach.ts`: every shape of `via` with an `action` is `kept`; an unknown shape is never "every record"; `export` writes `{ allow: false }`; `withRule` leaves the other members alone. The tests compare whole rules with `toStrictEqual`.
- `store.ts`: `discards` counts only a discard that worked; the hold is set again after a refused page save and released on leaving; `publish` answers false after a page save refused on the way. A refused role change needs no such guard: Publish is off while a save is under way.
- The builder's changes to old tests: the assertion that changed had asserted the defect itself; the typing helpers moved to `kit.tsx` with the one difference the report names.
- Nothing staged; `S07a.patch` and `S07a.md` are gone; the log of the builder's full verify ends with `exit 0 in 8302 s`.

## Seen, not changed

- `useRoleBody` changes the body of the last render. If a language change finished half-typed amounts of two actions at the same moment, the second would overwrite the first. By reading only, not reproduced: it needs a currency with three decimals and a second language with a decimal comma, and the product offers only `en` and the test language. Worth a look when a real second language comes.
- When a discard fails, `reload()` clears the error at once, so the person sees none. Older than this step; the builder's report names it too.
