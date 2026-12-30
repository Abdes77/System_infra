# Review of two merges into TUI05 (25 December 2026)

Independent review; the reviewer did not see the work. Tree: 4a213aa62.

| Merge | Verdict |
| --- | --- |
| f77cb9a3d, origin/main 9d38f8b31 | sound |
| 4a213aa62, TUI02 162a21b79 | sound; may be pushed |

No fault in either join, so no source file was changed. Two test files are new.
Verify: shared run, not run yet.

## Question 1: lost, doubled, changed

- Every file both sides changed was compared line by line with base and both parents (expected count of a line = base + both changes), git's own merge was compared with the committed one (`--remerge-diff`), and JSON files were compared key by key with a duplicate-key scan.
- f77cb9a3d: only intended differences. The list of blocks in docs/BLOCKS.md and the title in tools/ai/test/block-catalogue.test.ts say 15 types (12 + 3 of main); K6 in autobuild/kpi.json is ours, as the hand-over asks. The FINDINGS lines of both sides are there.
- 4a213aa62: `ExprEditor.tsx` is TUI02's with `omit`; what this track had there (named controls, cross buttons) is TUI02's own `ConditionLines` now. `e2e/pictures.ts` is main's, unchanged (used by a11y/inbox.spec.ts); `e2e/flow-picture.ts` is TUI02's helper unchanged, its one importer (access-rules.spec.ts) and e2e/README.md name it. state, plan, SPEC and PLAN_REVIEW of autobuild are ours.
- en.json and ar-XB.json: 3,383 values after the first merge, 3,469 after the second, no duplicate key, no difference from the expected join. `contract-frozen.json` and the package.json files: the same. No file deleted by a side came back.

## Question 2: the joined behaviour

- Form. A unit alone: sentence at the field and the general line above the form. A rule alone: as before, focus at the rule's field. Both in one answer: each at its field, the unit's control described by both, no general line, focus at the first field with a rule message. The mark goes when that field is edited, on cancel and on reload; an edit of another field keeps it. Typed values, an amount included, stay and the second save sends the same. An untouched save sends nothing.
- When "both" happens: the store of today refuses units (`checkOrgUnitValues`) before it checks rules, so one answer holds one kind. On screen both stand together when a rule is broken after a unit was refused. Both cases are tested.
- `omit`. Its callers are `ExprWithFormula` (lines and formula tab) and tests. An omitted field is in no line and no line of a group, and a new line does not start with it. A stored condition that names one (alone, beside another, deep in groups, under "empty") is shown as JSON, unchanged, and nothing is sent.
- Runtime. `orgUnits`, `useRecordHistory`, `inbox` and `meetings` are all offered and all in the memo's dependencies. `prefetch.ts` starts the `ahead` reads and passes the views; it is the only caller of both.
- Seed. nordic (six keys), basic, acme's inbox demo, globex' three features: all there; the browser runs seeded with it.

## Form questions of the board

1. Create saved untouched: not run by this review; the two merges do not change what is sent (`valuesToCreate`).
2. Edit saved untouched: sends nothing (run).
3. A missing member read as "none": no procedure is changed by the join.
Client state across users: `orgUnitsKey` is per tenant, not per user, and holds the unit tree every member may read; the device copy never stores it (persist.test.ts). B after A in one browser was not run anew.

## Faults planted (in a throw-away copy)

| Fault | Red tests |
| --- | --- |
| unit refusal dropped when a rule is refused too | 3, all new: no older test saw it |
| `describedBy` names the rule only | 8 |
| `describedBy` names the unit only | 4, all new |
| edit keeps the mark | 3 |
| cancel keeps the mark | 1, new |
| `omit` ignored | 12, 5 of them new |
| `inbox`, `meetings` out of the memo's dependencies | 2 |
| `hasOrgUnits` out of them | 0: `features` is in the list too and changes with it |
| prefetch without views | 5 |
| prefetch without `ahead` | 20 |

## Findings (none stops the push)

- M1, low, packages/blocks/src/blocks/form/Component.tsx (the join, only with a store that answers both): a refused unit whose field is not on the form, together with a failed rule, is not said until the rule holds; the next save then shows the general line. Not reachable today. Read, not run.
- M2, low, TUI02's: a save refused for a unit alone does not move the focus to the field; a refused rule does. The sentence is `role="alert"`, so it is read out. Same file, the `catch` of `save`.

## Run

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm test` on the two new files, unit-picker, builder/test/condition, queryable-pickers, runtime nav, org-units, persist | 0 | 21 files, 1,724 tests |
| the planted faults above, `vitest run` per fault | - | table above |
| `biome check` on the two new files | 0 | |
| `node tools/verify.mjs --only typecheck`, `lint`, `check` | 0, 0, 0 | with the new tests |
| `pnpm test:e2e e2e/a11y/access.spec.ts e2e/a11y/org-units.spec.ts` | 0 | 2 passed |
| the coordinator's wide run (t2pre.out, read; its output does not name the two new test files) | 0 | 461 files, 10,704 tests |
| the coordinator's browser run (t2pre.out, read) | 0 | 16 passed |

The first run of the new form test was red for its own data (a record without a quantity breaks its rule; a wrong stand-in for the money context); the data were mended, no source.
`hasOrgUnits` and `omit` were planted in that first run, on the same source.

## Read

CLAUDE.md, ahead-rules.md, HANDOVER.md; all conflict hunks of both merges outside docs/KPI_LOG.md; form/Component.tsx, form/live.tsx, ExprEditor.tsx, ExprWithFormula.tsx, expr-rules.ts, ConditionLines.tsx, UnitPicker.tsx, FilterEditor.tsx (diff), FieldInput.tsx and FieldValue.tsx (diff), hooks.ts (diff), org-units.ts (runtime and store), RuntimeDataProvider.tsx (diff and the memo), prefetch.ts, ahead.ts (its first half), cache.ts and keys.ts (diff), seed/index.mjs (diff and the overrides).

## Not done

No full verify, no KPI or bundle size; server code that came with main was not reviewed, only that it arrived whole where both sides touched a file.
