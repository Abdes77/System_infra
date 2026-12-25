# Review of TIMPPS02b

Six problems found, all in `packages/intake/src/profile-plan.ts`, all repaired. Each has a new `plan:` test in `packages/intake/test/profile-plan.test.ts` that fails with the code as built and passes now. Three lines were added to `docs/DECISIONS.md`.

1. **High, rule 6: the type was lost, and with it the customer's own columns.** Filler columns were put beside the unknown ones to keep the type clear. Their keys (`profile_anchor_1`) normalise to the same text as the labels of the columns that hold the profile's fields (`~profile anchor 1`), so the names tied and the rules gave the table no type. It happened when a table had few profile fields beside its unknown columns: a sales table with two filled fields and one unknown column was enough. Every unknown column then ended in `open`, although the rules alone map it. The existing tests used tables with enough profile fields.
   The rules now get the type through `types` of `proposePlan`, and the filler columns are gone.
2. **High, rule 4: wrong amounts.** `detectColumns` reports whole numbers as `decimal: '.'`, and that replaced the signs of a profile with `,` and `.`. A later `1.200`, outside the sample of 1,000 cells, was read as 1.20 instead of 1200. The other decimal sign now wins only when it reads more cells of the whole column than the profile's.
3. **Medium, rules 2 and 7: a link into half a parent.** When the second part of a split parent was cut off at 50 objects, the parent counted as recognised once and the reference was made to the first part. All recognised parts are counted now.
4. **Medium, rule 6: the workspace's currency on an unknown amount.** When no known amount used the file's currency column, the rules did not see that column. They do now.
5. **Low, rule 8: a plan `planSchema` refuses.** A profile's map may have a blank word (the schema allows it). With its option missing in the workspace it became `{ newOption: '' }`. Such an entry is left out now.
6. **Low, rule 5: the wrong kind of question.** The columns of a reference whose field is missing, read-only or not allowed were `reference_unresolved`; the brief says `column_unmatched`.

## The surface test

Confirmed from the diff of `packages/intake/test/surface.test.ts`: three names added to `FUNCTIONS` (`matchProfile`, `planFromProfile`, `profileSchema`), three to `TYPES` (`Profile`, `ProfileMatch`, `ProfileTable`), and the one condition the brief decides. No other assertion was touched, and the lists still name every export (the test compares them with the module and passes). I did not change the file.

## What was checked

- The step's own change, `git diff c1c5c97ca a58bf07cb -- packages/intake docs/DECISIONS.md`, against the brief, TIMPP-DETAILS and the functions it calls. The merge in the range was not reviewed: it is the work of TIMPK, TIMPR and main.
- A temporary fuzz test (removed): up to 6,000 changed exports, profiles and workspaces, before and after the repairs. No breach of `planSchema` or `planIssues`, no column or table lost, `open` in the right order, no input changed, no exception. Its inputs did not reach problems 1 to 6; those came from reading and from single cases.
- Overrides: keys, collisions, the 500 bound and `other: 'error'` follow the brief.
- No frozen contract file changed, nothing copied, no file outside "Owns" changed.

## Left as it is

- With an override, a row whose own cell is empty and whose deciding cells match no word shows `unknown_option`. The plan format cannot say otherwise (the builder's report names it too).
- An overriding option the workspace lacks gives the row a new option with its own word, also when that word names an existing option. The brief says so.

## Commands after the change

- The eight checks of the step from `autobuild/plan.json`, run before this file existed: each exit 0 (`2154 tests, every label counted`; `profile-plan.test.ts`: 42 passed).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0. `tsc --noEmit` in `packages/intake`: exit 0.
- The full `pnpm verify` was not run, as TIMPP-DETAILS A says for reviewers. The `Verify: exit 0` in the builder's report is from before these repairs; the next full run covers them.
