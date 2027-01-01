# TUP1S04 · Generated proofs: never wider, and it follows the admin

## Outcome

10,000 generated apps, roles and layers show that a layer never brings something in and never breaks a block; 5,000 generated changes by an admin show that everything new appears, nothing hidden comes back, and the user's order holds. What the two find is repaired here.

## Gate and speed

- The gate runs the checks of this step in autobuild/plan.json. **You do not start `pnpm verify` and wait for none**: GitHub runs everything once for TUP1S04 and TUP1S05, on the commit that closes TUP1S05, and the last gate of TUP1S06 asks for it. `whole` in your gate is about TUP1S03; what it says is red is repaired by the reviewer of this step, with a case and an `Also changed:` line. **This line wins** over "run `pnpm verify`" in CLAUDE.md, over builder rule 7 and reviewer rule 4 of autobuild/RULES.md, and over the line on `pnpm verify` in your prompt: that whole run stands in their place.
- Start `pg_ctlcluster 16 main start` before anything that uses the database. Name the test files, never a whole package, and put files of several packages into **one** `pnpm test` command. Beside it at most `pnpm typecheck` or `pnpm lint`. Never two at the same moment of these, for each prepares the databases: `pnpm test`, `tup1-checks.mjs cases`, `tools/kpi/personal.mjs`, `tools/verify.mjs --only ..`, `pnpm db:setup`.
- A script you write to measure or try something ends in about a minute, unless its reading needs longer. Tests measure work (calls, statements, passes), not time, wherever they can. No test is skipped, loosened, retried or run less often than this page says, and no limit is raised.
- Labels of the report (`Rule 14:` and the others) stand at the start of a line, no bullet, no bold, their content on the same line. A path outside "Owns" that the work needs: a line `Also changed: <path>: <why, a full sentence>`. An open point: a line `- TUP1S04: ..` at the end of docs/DECISIONS.md. Every process you started is ended. Files under autobuild/ other than your report and those under "Owns" are not yours.

## Read

- autobuild/SPEC.md: Q47.102 to Q47.106, Q47.111, the KPI table (KUP1, KUP9); docs/design/part-47.md sections 5 and 12
- packages/config/src/personal/ (all files)
- packages/config/test/gen.ts (`Rng`, `copy`, `deepFreeze`) and packages/config/test/merge-laws.test.ts (seeded generation as it is done here, with the seed in the failure's text)
- packages/config/test/templates/templates.test.ts (how a test of this package uses the block registry: by relative path `../../blocks/src/..`)
- packages/config/src/resolve.ts line 901 on (`resolveConfig`; how roles hide a node, a field, an item)

## Owns

- packages/config/test/personal-never-widens.test.ts, personal-follows.test.ts, personal-gen.ts (new), personal-support.ts, and for the fixed cases personal-lists.test.ts, personal-apply.test.ts, personal-ops.test.ts there
- packages/config/src/personal/ (repairs of what the proofs find, each with a fixed case in the test file of its step); docs/DECISIONS.md (`- TUP1S04:` lines)

## Do not change

The `protect` list of this step in autobuild/plan.json. What else a step before this one made stays as it is; a mistake in it is a repair of at most a few lines, named in the report, or `STATUS: BLOCKED`. The numbers 10,000 and 5,000 are fixed by the spec.

## Interfaces

- **Generation** with `Rng` and a fixed seed, no new package (`fast-check` is no dependency of this one). A case is found again from its number alone: the failure's text holds the seed, the case number and the smallest inputs. Each generated app has a menu of up to three levels, one to four pages with nested blocks, slots, tabs (some with a `feature`), `list`, `detail`, `form` and `board` with valid settings, two record types, two or more roles that hide different things, `keepVisible`, and own fields and pages. **At least 2,000 of the 10,000 cases and 1,000 of the 5,000 pairs go through the real `resolveConfig`** with their roles, and the test asserts these numbers; for the rest a smaller generator of resolved apps is enough.
- **Layers** of three kinds, each at least a quarter of the cases: made by `applyPersonalOps` from random operations (a list that `placesBehindLater` names is not sent, since the contract refuses it: count them); made for another role or an older app; hostile (random keys and ids, ids twice, ids of other containers, `__proto__`, everything hidden).
- **The oracle does not use the code it judges.** It collects ids with a walk of its own, and the rules are written as properties, never as a second copy of the algorithm.

**KUP1** (personal-never-widens.test.ts, titles `never wider 1: ..` to `never wider 6: ..`, over the same 10,000 cases): (1) every id of the result (items, blocks, fields, tabs) was in the role's app or is the user's own, stands in the container it was in, and stands there once; pages, types and settings besides the lists are equal to the input's; (2) every block of the result passes the settings schema of its own block (`registry`); (3) nothing throws, hostile layers included, and no input was changed; (4) after `reconcileLayout` with `mustStay`, everything kept is in the result, with all that holds it, and no form lacks a required field without a default; (5) an own field is only in lists of its record type, an own page only at the top; (6) no list is above its largest number, and what `applyPersonalOps` answers is never above its limits; an `issue` leaves nothing changed; the same operations twice give an equal layout, or an issue that changes nothing.

**KUP9** (personal-follows.test.ts, titles `follows 1: ..` to `follows 5: ..`, over 5,000 pairs of an app before and after an admin's change: items, blocks, columns, fields and tabs added, removed, moved; sections added, removed, and emptied by a role): (1) every new thing of the role is visible, and stands directly behind its nearest placed predecessor (or behind other new things there), else first; (2) nothing the user hid is back on screen, unless it is the last one or must stay now; (3) the things the user placed that are still there keep their relative order (fields: within each section); (4) nothing is lost: what is in the role's app and not in the result is hidden by the user, or stands in something hidden or an emptied group; (5) the cut layout draws the same as the uncut one.

- Each file ends within about a minute; a slower one generates more cheaply, not less. The cases are generated in one `beforeAll`, which may be given a time limit of its own as its second argument (the default of 10 s is no limit of this proof); vitest.config.ts stays as it is, and no `it` gets one. Count what was reached: at least 1,000 cases with an own field drawn, 1,000 with a hidden group, 500 with an emptied section; a proof over cases that never meet the rule proves nothing. The counts are asserted.
- `Seeds:` in the report names the seeds and the counts; `Oracle:` says how the oracle reads ids without the code under test. Rule 14: `Rng` and the registry are reused.
- Before you report, run both files once with three other seeds each (by an edit you take back): a proof tuned to one seed is none. What such a run finds is repaired and gets a fixed case.

## Done when

- `node autobuild/steps/tup1-checks.mjs cases packages/config/test/personal-never-widens.test.ts 'never wider=6'` passes
- `node autobuild/steps/tup1-checks.mjs cases packages/config/test/personal-follows.test.ts 'follows=5'` passes
- `pnpm test packages/config/test/personal-lists.test.ts packages/config/test/personal-apply.test.ts packages/config/test/personal-ops.test.ts packages/blocks/test/personal-lists.test.ts` passes
- typecheck, lint and check pass (`node tools/verify.mjs --only ..`, one after the other)
- `node autobuild/steps/tup1-checks.mjs surface TUP1S04` passes
- The report has `Rule 14:`, `Interfaces kept:`, `Seeds:` and `Oracle:`

## For the reviewer

You did not see the work. **Reading is not enough**: a review that ran nothing is done again. (1) Run the commands under "Done when". (2) Plant each fault below, and one of your own, and see a test go red for each; one that stays green is a finding: add the missing case. Restore the code after each; at the end `git diff --stat` is what it was. (3) Follow each new or changed exported function to **all** its callers (`grep -rn`). (4) Repair what is wrong; a protected file only with the reason. (5) Write into your report, each at the start of a line with its content on that line: `Ran:` (commands and results), `Planted:` (each fault and the case that went red), `Callers:`, `Read:` (files read whole). `node autobuild/steps/tup1-checks.mjs reviewed TUP1S04` checks these lines. The speed rules above are yours too; you start no whole run.

Faults: one in ten thousand wrong is enough, so plant small ones: an own field of the other type accepted in `columns`; a new thing put last; a section emptied by a role that takes the order of the next one with it; the last tab left out; a hidden mark lost when its container is renamed by the cut; the largest number off by one. Each must be found by a generated case, not only by a fixed one.

Ask: could the generator never make the case a property is about? Does the oracle call apply, places or lists anywhere? Is a condition so wide ("unless ..") that the property is always true?

## Out of scope

- Time measurements (KUP5 is TUP1S08's). New rules: what the spec leaves open is a DECISIONS line, not a feature.
