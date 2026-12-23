# TIMPPS02b · From a recognised export to an import plan

This step waits for nothing: `proposePlan`, `applyPlan` and the transforms are in the tree.

**Started before.** `packages/intake/src/profile-plan.ts` and `packages/intake/test/profile-plan.test.ts` may already hold unfinished work of this step, written before the merge named at the end of TIMPP-DETAILS.md (read that section). Read it, keep what is right, check it against the finished `@erp/intake`, and finish it.

**The surface test, decided by the chain session on 23 December 2026.** Beside our added names, exactly one condition of `packages/intake/test/surface.test.ts` changes: the expected kind is `'object'` for `planSchema` and `profileSchema`, `'function'` for every other name (`name === 'planSchema' || name === 'profileSchema' ? 'object' : 'function'`). Nothing else in that file changes. One line in `docs/DECISIONS.md` gives the reason: `profileSchema` is a zod object like `planSchema`. The step's check accepts that condition and no other. **The reviewer confirms in the review report, from the diff, that no other assertion of the file was touched and that its lists still name every export.**

**State on 23 December, 16:25 UTC.** The first build finished the code and its tests; it stopped only at that check. Its report is `autobuild/reports/TIMPPS02b.first-build.md`: a full `pnpm verify` over this code ended with exit 0 in 1739 s. Left to do: the DECISIONS line, the step's checks, the report. If you change nothing under `packages/`, that verify stands: write `Verify: exit 0`, its time, and that it is the first build's run. If you change anything there, run it again. A red on the memory case of `packages/intake-files/test/xlsx.test.ts` alone is known and is TIMPR's: note it, run that file alone, go on.

**For the reviewer.** The merge lies inside the range of your diff. This step's own change is `git diff c1c5c97ca <the second commit named to you> -- packages/intake docs/DECISIONS.md`.

## Outcome

`planFromProfile` turns a profile and a recognised export into a plan that can be applied as it is, and a list of what a person still has to settle. No column and no table disappears unseen. (Q40.41, second half)

## Read

- `autobuild/SPEC.md` Q40.41, "Decisions taken by default"; `autobuild/steps/TIMPP-DETAILS.md` A, B, C
- `packages/intake/src/profile.ts`, `profile-match.ts` (`groupHeaders`: group id -> the header as written; every column that is no value of it is an unknown one), `propose.ts`, `types.ts` (`OpenItem`, `ProposeHints`), `plan.ts` (`planIssues`, `LIMITS`, `contradicts`), `transforms.ts` (`findOption`), `apply.ts`; `packages/intake/test/profile-samples.ts`
- `docs/design/part-40.md` 14.3 "The proposal by rules", "Applying it"

## Owns

- packages/intake/src/profile-plan.ts, packages/intake/test/profile-plan.test.ts (new); added samples in test/profile-samples.ts; one export line in src/index.ts; packages/intake/test/surface.test.ts only as TIMPP-DETAILS A allows; docs/DECISIONS.md (added lines)

## Do not change

- Every other file of `packages/intake`; `tools/**`, `templates/**`.

## Interfaces

`planFromProfile(profile, match, tables: { table: SourceTable; profiles: ColumnProfile[] }[], targets: TargetType[], options: { dictionary: Dictionary; hints?: ProposeHints }): { plan: IntakePlan; open: OpenItem[] }`. The fifth argument is an addition to the spec: `proposePlan` needs both (record it). Rules:

1. **Names.** For each recognised table with an object: `source` = the table's name, group ids replaced by the real headers (C3), `reference.object` by the table's name. A left-out table (B5): no object, `type_unknown`, never through the rules.
2. **Usable.** A field is usable when its column is there (of a join at least one), a table it refers to is recognised **exactly once** and has the column needed (`by: 'sourceId'`: its object has a `sourceId` and the file that column; the schema lets a profile without one pass), a `user` by e-mail has a column of kind `email`, and rule 4 finds its values. Of several fields with one `to` the first usable one is used (B6). A field that is not usable: its columns, if they are there and nothing else uses them, are open
   (`reference_unresolved` for a reference, else `column_unmatched`); a column that is not in the file is no item. An absent currency column becomes the workspace's currency.
3. **Override (B7).** With at least one of its columns in the file, the field becomes one `choice` over `{ columns: [own, …by], join: ' | ' }`. Its map has one entry for each distinct combination in the table, keyed by the text `applyPlan` will make of it (A1 of TIMPKS08: trimmed, empty cells left out): the overriding option, else what the field's own `choice` gives for its own word alone (`findOption`), else
   `{ newOption: <own word> }`: a new option never carries the other column's word. `other` is `error`, so nothing unforeseen is taken for an option. Two combinations with one key and different answers: no entry (those rows show `unknown_option`). A word of `by` is looked up as `findOption` does; two words of one override map that are equal after `normalizeHeader` and mean different options decide nothing. More than 500 combinations, or a plan over its size: the field is left out and its columns are `column_unmatched`. No such column in the file: the field alone.
4. **Open values (B3).** Date format and signs: the profile's, unless `detectColumns` found another for this column without alternatives. With `dateAlternatives`: the profile's format if it is one of them, and `date_order` in `open`. No valid `hints.zone` or currency where one is needed: not usable.
5. **Targets.** A type missing in `targets`: no object, `type_unknown`. A field missing or not writable: left out, `column_unmatched`; an option missing: `newOption` with the source's word (of an override: its own word). A `newField` only with `hints.allowNewFields`, else `column_unmatched`; if its key is taken in `targets` by a field of the same type, that field is filled; of another type, the key gets `_2`.
   **A `newField` whose columns are all of kind `empty` is left out without an item**: an address book has a hundred columns, and nobody wants sixty empty fields. A field of the template is filled whether its column is empty or not.
6. **Columns nobody mapped.** A group known without a field: `column_unmatched` (B4); it never goes to the rules. A header no group knows goes through `proposePlan`: hand it this table and only this type; it must neither lose the type nor take a field the profile fills. One way: a copy of the type whose profile-filled fields, new ones included, carry the file's header as an extra label, so that the type is clear and no new key of the rules meets one of the profile (`duplicate_target`, also between two tables of one type). Its `hints.zone` is the zone the profile's object names, if it
   names one (an export in UTC is so in every column), else the workspace's. From its answer only the fields of unknown headers are taken, and its open items for them. Columns of kind `empty` are never listed. The rules find less than half of what a person would; what they do not settle is in `open`, never lost.
7. **Tables no profile table recognised** go through `proposePlan` together, their objects appended after the profile's. The plan stays within 50 objects; each table cut off is `type_unknown`, and a reference to it is dropped as in rule 2.
8. **Always valid:** the answer passes `planSchema` and `planIssues` finds no error, whatever the targets. `open` in table order, then column order, each column once.

No input is changed. The function names no record type.

**Decisions to write:** the fifth argument; 2, 3 (join, bound, `other: 'error'`), 4, 5 and the zone of 6 in one line each; that only the existing kinds of `OpenItem` are used.

## Done when

- `pnpm verify` exits 0 (TIMPP-DETAILS A; the report has `Verify: exit 0`; it also covers TIMPPS04a1)
- `profile-plan.test.ts` passes: 26 titles `plan: …` (each rule above, with and without new fields, hints missing; among them: a new field whose columns are all empty; an unknown column whose key the profile's new field has already; a left-out table; the first, the second and no usable alternative; override won, lost, own word, new word, status column absent, two columns, colliding keys, 501 combinations; a parent in two parts; an unknown date-time column in an export with its own zone; 51 tables), 1 title `applied: …`
  (`applyPlan` on the override sample gives the expected option in every row), 2 titles `valid: …` (for every sample and every single type, field or option removed from the targets, rule 8 holds), 1 title `nothing lost: …` (each column with data is used by the plan or in `open`, each table without an object in `open`)
- the package still builds for the browser; the diff of `surface.test.ts` (if it is there) has only our names and stands in the report

## Out of scope

- The real profiles (TIMPPS05 on) and the run over the fixtures (TIMPPS08a); changing `proposePlan`: a fault there goes to the chain session.
