STATUS: DONE

# TIMPS1S08b · What a person settled, the model leaves alone

Verify: exit 0 in 3043 s
Added to verify: 8.6 s

One whole run, by the reviewer after the last change of code: 95,219 tests passed, 63 skipped, none failed. (The builder's own run before the review: exit 0, 95,215 passed.)

A person's decisions about a plan are kept in `tenant.intake_projects.plan_settled`. A turn of the model puts back whatever it changed of them and says so in `dropped`. The writer refuses a turn that did not.

## Done when

1. `pnpm test packages/server/test/intake/settled.test.ts`: `Tests 31 passed (31)` (27 before the review).
   - **Through the procedures and the real `proposeWithModel`:**
     - a guessed date order agreed to by `checked`, and an order saved in the plan;
     - a field the person gave a column, and a column without a place they agreed to (no mark);
     - a column left out, a former own id, a former currency column;
     - a table taken out, and a table given a type.
   - In each of the first seven the rest of the answer is still taken.
   - **The pure function `keepSettled`:** another own id, a currency in both directions, a new column in the field of a settled one, another type, constants, `match`, the label of a new type, references, two tables of one type. Also 300 made-up pairs of plans: nothing settled changes, the plan has no error, and every `taken` has its word.
   - **What the model's side never does itself:** it asks nothing about a column that is the own id or gives a currency, and gives no second type. Those answers are held against `keepSettled` only.
   - A save of the unchanged plan settles nothing, also with the fields in another order; a second save takes the place of the first.
   - A new proposal empties the list when `done`, not when it fails or is cancelled. A new collect keeps it.
   - `by` and `at` are those of the save. The audit entry holds a number (`settled: 7`) and no name of the file.
   - A client that repeats ends after three calls with every answer against a settlement.
   - A table put back whole names each other column as `table_kept`.
2. **Erasure, export, restore, K1**
   - Erasure: `projects.remove` and the real sweep delete the row and the list with it (`settled.test.ts`).
   - Export: it reads every column from the catalog, so `plan_settled` goes out as `plan_checks` does. `packages/server-admin/test/lifecycle/export.test.ts` now reads both back from an exported file.
   - Restore: the hook needs no change. `restore/intake.test.ts` has a settled project at the restore point and finds it unchanged.
   - K1's fingerprint hashes each whole row as text (`x::text`), so it sees the column without a change. Read in `world.ts`, not tested by itself.
3. The five files of the brief, with `export.test.ts`: `Test Files 6 passed (6)`, `Tests 171 passed (171)`.
4. `node autobuild/steps/timps1-gate.mjs cases 1 3 16`: ok, exit 0. `procedures.test.ts` and `packages/api-contract`: `Tests 631 passed (631)`. `fences`: ok.
5. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.

## Red without each refusal

| Taken out | What failed |
| --- | --- |
| the call of `keepSettled` in `keep` | 9 tests: the turns against a person's date order (agreed, saved), field, column without a place, left-out column and own id, currency, table taken out; the client that repeats; only the list is saved |
| the check in `savePlan` | 1 test: "refuses a turn that changes something settled, whoever forgot to put it back" |

The reviewer took both out again after the two repairs: 11 tests failed for the first, the same 1 for the second.

Both were put back. Afterwards I simplified one inner function (`withColumns`); the call and the check did not change, and I did not take them out again.

I also took out or changed 27 single conditions. Four stayed green at first:
- two had no test and now have one: the order of two fields of one column, and an open question listed twice;
- one condition was not needed and is gone;
- one change was only another name for a member.

Two of the 27 say nothing: that renaming, and one that did not compile.

For the chain session:
- **`settled_by_person`**, `{ table, column, code }` in `dropped`: the column is as the person left it, or it could not stand beside one that is. `column` null: the whole table is as it was. It stands only where the model wanted something else: what it only agreed with a person about is neither in `taken` nor in `dropped` (repair 1 of the review).
- **`table_kept`**: the model had settled this column too, and it went back with its table.
- **What counts as settled**, in `plan.save` only:
  - a column when its fields, the type of its table, or its being the own id or a currency's column changed;
  - a table when its type (with the label of a new one), `match` or a field without a column changed, or it was put in or taken out;
  - every column in `checked`, also one without a place: the model then gives it none, and it stays open.
- **A corrected type** (repair 2 of the review): it settles the type and every column the new type gives a field. A column that filled a field, or gave a currency, and does neither after that save is free again, and an earlier settlement of it goes, unless `checked` names it.
- **What a screen has to do about the columns a corrected type freed:** the model maps them in the next turn only while the table is still in `stillToAsk`, from the column its entry stands at. When the list is empty nobody is asked, and a save puts nothing back into it. `open` does not name these columns either: they are in `issues` as `column_not_used` (warning). So the screen reads them there, says that they are not used, and lets the person give them fields in `plan.save`. The other way is a new proposal, which starts anew and loses the corrected type and all that was settled.
- **Nothing goes back into `stillToAsk`**: the list means what the model is still to be asked. An entry that came back each time would never end and would cost a turn each time.
- Answers have no new member, inputs neither.

Deviations:
- A column that a field of another table finds records by (`reference.by.column`) is not counted as a use of that column. Otherwise agreeing to `firms.Name` would keep the model from every reference to a firm by its name. The change still counts for the field that refers.
- A field that refers to a table by that table's own id does count that id and that type as its own. So a person who changes the own id of a table settles the columns that refer to it by it too.
- Where the plan put together again has an error, only the model's field that causes it goes back when that is enough, else the whole table. The brief names the whole table, and also asks to keep what can be kept.
- A save drops entries whose table or column cannot be imported now, so that the list stays within the tables there are.
- One existing test changed: in `propose.test.ts` the person had named `Weight` in `checked` and the model then took it. By this step it may not, so the test now expects `settled_by_person`. `plan.test.ts` expects the number in the audit entry.
- Outside "Owns": the test of the export, and the seed of the restore test. The helpers for an answer of the model moved from `propose.test.ts` to `support.ts`.

Known limits:
- When all of an answer goes back, this call says `source: 'rules'`. The list the model's side keeps still notes that it took part, so a later call may say `rules+ai`. The list is opaque here.
- The model may still be asked about a settled column, as the brief says. That costs its place in the turn.

Not mine: `autobuild/state.json` and `autobuild/handoff/TIMPS1/CLOSING_NOTES.md` are changed in the working tree; I did not touch them.

Skipped: none.

Rule 14: nothing generic was built, so nothing was searched for; `isDeepStrictEqual` compares. Rule 16: no screen, as the brief says.
