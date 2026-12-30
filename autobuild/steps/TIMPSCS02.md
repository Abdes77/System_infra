# TIMPSCS02 · `proposeField` and `intake.plan.suggest`

## Outcome

When a person gives a table another type or a column another field, the server works out how the values are read, or says what it has to be told. It saves nothing and asks no model.

## Read

- autobuild/steps/_common.md; autobuild/SPEC.md Q40.729, Q40.735, section 7; autobuild/reports/TIMPSCS01.md
- packages/intake/src/propose.ts whole (`transformFor`, `Context`, `proposeTable`, `draftOf`, `waysTo`, `referenceFor`, `newKey`, `openColumns`, `proposePlan`), types.ts, plan.ts; packages/intake/test/surface.test.ts, propose.test.ts
- packages/server/src/intake/propose.ts (`rulesOf`, `hintsOf`, `headerWork`, `rankWork`, `typedWork`, `CALL_WORK_MAX`), plan.ts (`checkPlan`, `turnRowsOf`, `TURN_BYTES_MAX`), targets.ts, store.ts (`ownPlan`, `refusePlanChange`, `tablesToAsk`, `readySizes`); packages/server/src/procedures/intake/{plan,tables,projects}.ts
- packages/server/test/ai-eval/case.ts (`loadIntakeMapCases`, `intakeMapTables`, `intakeMapTargets`); packages/server/test/isolation/intake-cases/suggest.ts; docs/HOWTO.md "Set `effect` on a new procedure"

## Owns

- packages/intake/src/propose.ts, packages/intake/src/index.ts (its exports), packages/intake/test/surface.test.ts, packages/intake/test/propose-field.test.ts (new)
- packages/api-contract/src/contract/intake/plan.ts; packages/server/src/intake/suggest.ts (new), store.ts (one reader; "New fields nobody settled"), packages/server/src/procedures/intake/plan.ts
- lines in packages/server/src/assistant/rules/intake.ts, packages/server/test/isolation-inputs/intake.ts, packages/server/test/billing-stage/matrix.test.ts
- packages/server/test/intake/{suggest,suggest-refusals}.test.ts, suggest.slow.test.ts (new); packages/server/test/isolation/intake.test.ts and intake-cases/suggest.ts (the switch goes, with its line in .env.example; a wrongly named detail is corrected, never what a case asks, under `Cases changed:`)
- packages/api-contract/src/contract/intake/codes.ts, packages/server/test/intake/codes.test.ts: the words `suggest` brings (`too_wide` and `field_not_writable` are no validation codes today), and `ask` and `cannot` held against `suggest.ts`
- packages/server/test/intake/open.test.ts (added cases)
- autobuild/FABLE_OWED.md: one line `- TIMPSC TIMPSCS02: …` (`suggest` is a new way to a member's staged rows)

## Do not change

- The two other makers of a transform (`packages/server/src/intake/ai-map-answer.ts`, packages/intake/src/profile-plan.ts). `packages/ui`, `packages/runtime`, `apps`. Existing fixtures and their expected plans. TIMPC's and TIMPS2's files.

## Interfaces

**`proposeField`** of `@erp/intake`, pure, on `transformFor`, `currencyOf`, `waysTo`:
`{ tables, table, column, target, to, types, dictionary, hints, references, isWhole, answers? }` → `{ field: PlanField } | { ask } | { cannot }`; `tables` holds the column's table with **all** its profiles (the currency of a table is read from its other columns), and for a reference the ready tables of the target type; `types` their types;
`references` the plan's existing edges from table to table (without the field in question), `isWhole` whether every row was read.
- `answers` win over what the profile says; the cells still judge them: an order of day and month, a sign or a currency the cells rule out gives the question again, never a field.
- **References.** `ask: 'reference'`, never a field, for one that would close a circle with `references`, and for an `answers.reference` whose table is unknown, not `ready` or of another type: its name is never repeated in the answer.
- **When not every row was read** no reference is found by itself (`ask: 'reference'`); one named in `answers.reference` is taken as said and not judged by the rows read.
- A column whose dates read in more than one order gives `ask: 'date_order'` until `answers.dateFormat` is there. With the pattern the rules had chosen it gives the rules' own field.
- `to.newField` is written into the field as given: **its `key` survives unchanged**, TIMPC recognises its wishes by it.
- **`newFieldKey({ label, type, position, target, plan })`** is exported beside it, pure, built on `newKey` and `keyFromLabel`: the key a proposal would give, the shared one when another table of the same type has the same new field, else the next free one. The page makes keys with it and nothing else. Both stand in `surface.test.ts`.
- `proposePlan` answers as before, byte for byte, on every existing fixture; it is not rewritten onto this function.

**`intake.plan.suggest`** (`member`, `effect: 'read'`): input, output, refusals and bounds as SPEC Q40.729 says. An addition: no other procedure of `plan` changes. `ask` and `cannot` are `z.enum` of `INTAKE_ASK_CODES` and `INTAKE_CANNOT_CODES`.
- A whole table is `proposePlan` with `types: { [table]: typeKey }` over that table alone (and for its references the tables of the plan with their types); the answer's `object` and `open` are of that table only. Its new keys may meet keys the plan uses for another field of the same type: such a key gets the next free one, as `newKey` does.
  It gets the plan's references too: one that would close a circle is left out and stands as `reference_unresolved` in `open`. **When not every row was read it claims no `sourceId`** (repeats further down would be skipped as `duplicate_source_id`): it keeps the one the plan has if that column is still there, else none; references it cannot prove stand in `open`.
- **A table of a new type** (`newType` in the plan): the target is `{ key, labels: [label], fields: [] }`. `newField` and `ownerId` are answered, a `fieldKey` is `unknown_field`. A test for each.
- Order of refusals: `NOT_FOUND` (project, then table); `refusePlanChange`; `object_stale`; `no_plan` with `column`; then `VALIDATION`. A hidden type or field answers exactly as an unknown one (`unknown_type`, `unknown_field`); `field_not_writable` only for one the person sees.
- It reads through one new reader of `store.ts`, limited to the named table and, for a reference, the ready tables of the target type: `tablesToAsk` reads every table. All rows together stay within `TURN_BYTES_MAX`; the reader takes a counter for the test.
- A column that a field reads together with others (`from.columns`) may be asked like any other; what the others lose is the page's matter (S06a).
- The cap on work is `SUGGEST_WORK_MAX` in `intake/suggest.ts`, of the same unit as `CALL_WORK_MAX` (which is about 10 s and too much here), measured so that a call at the cap takes at most 5 s; beyond it `too_wide`. The reading goes into the report.
- Choices beyond the rows read fall under `other: 'new'`; every answer, of a table too, carries `isWhole: boolean` (every row was read), so that the page can say so.
- Audit, events, logs: nothing. An error leaves through `answered`, without a text of the file.
- Assistant: `'plan.suggest': { class: 'never', why: PRIVATE }`.

**New fields nobody settled** (Q40.738), in `savePlan`, beside S01's rule for the `open` of a person's save. The rules make a new field of nearly every column they cannot place; the model is asked about each (`questionOf`, `isRulesNewField`), but `openColumns` gives no item for it. Here such a column is one whose **only** field is a `newField` and that has **no** entry in `plan_settled`, `withType` or not.
- **Another try.** `column_unmatched` is allowed for it too, when the save changes nothing of the column; for any other column a field reads `unknown_open`, as before. Its table goes back into the list to ask, from its first column on. The item does not join `open`, nothing is settled, and this save does not empty the list.
- **The list is kept.** A save without `toAsk` empties the list when nothing is open; from now on only when also no table still on it has such a column, counted after this save. A table that is gone or not `ready` keeps nothing alive, nor does an entry of another form.
  **One exception, the old behaviour**: the save that answers the last open question (`plan.get` showed one before it, none after) empties the list all the same. `plan.test.ts`, "says what is open of tables nobody has seen, until the plan settles it" (879 before S01), asks for it: `proposed()` makes of `Works at` in `people` a new field nobody settles, `people` is on the list, and the answer to the last question must empty it. The next case (905) fits either way: only `odd` is on the list, and it is stale.
- The existing cases of `open.test.ts`, `settled.test.ts` and `plan.test.ts` stay word for word (but a case of S01 that refuses exactly "Another try", under `Cases changed:`). If one more can pass only by being changed, it is not touched: the list is emptied as before, and `List kept:` says so for S07 and S10.
- The comments of `savePlan` ("is emptied when nothing is open any more") and of `save` in the contract say all this.

**KIMP60**, `suggest.test.ts`: over every table of the `intake-map` cases: each field the rules proposed (a field, a new field, the owner) asked again for the same target with the same options is deep-equal, 100 %; a field with an open `date_order` is asked with the rules' pattern as the answer. Then each answer put into the plan passes `checkPlan`. Prints `KIMP60 fields=<n> same=<n>`. The test asserts that as many fields were asked again as `proposePlan` gives, and that no case file of the folder was left out.
**In the same fast file**, counted and never timed: bytes read at most `TURN_BYTES_MAX`; only the named table and the ready tables of the target type are read; `too_wide` at a small injected cap.
**KIMP62**, `suggest.slow.test.ts`, the time only: a table of 200 columns and 250,000 rows, and a reference to a second such table, named in `answers.reference`, for which a `field` must come back; seeded by one SQL statement each with short cells, deleted at the end; p95 of 20 calls at most 2 s. Prints `KIMP62 …`.

## Done when

- `pnpm test packages/intake/test packages/server/test/intake/suggest.test.ts packages/server/test/intake/suggest-refusals.test.ts packages/server/test/intake/codes.test.ts` passes, with the line `KIMP60`; cases for a circle (column, table, answered), a table of which not every row was read (`sourceId`, reference), a table of a new type, `newFieldKey` shared and not shared
- `pnpm test packages/server/test/intake/open.test.ts packages/server/test/intake/settled.test.ts packages/server/test/intake/plan.test.ts` passes, with: a table with only new fields and nothing open fails its turn, is named again, and the fake model is really asked about it; `open` stays empty; a settled new field, one of `withType` and a column an existing field reads are refused; **only new fields are unanswered, a person changes another column, the list still holds the table and the next turn asks about it; the last new field is settled, and the list is empty**; a stale table keeps nothing alive
- `ERP_SLOW_TESTS=1 pnpm test packages/server/test/intake/suggest.slow.test.ts` passes, with the line `KIMP62`
- `node autobuild/steps/timpsc-gate.mjs cases` passes: all seven run always and are green, and the switch is gone everywhere
- `pnpm test packages/server/test/isolation/procedures.test.ts packages/server/test/isolation/procedures-valid.test.ts packages/server/test/assistant packages/server/test/billing-stage packages/api-contract/test` and `pnpm kpi:k1 --gate` pass
- typecheck, lint, check pass; the gate's `owns TIMPSCS02`, `untouched`, `owed` pass
- The report has `KIMP60:`, `KIMP62:`, `Work cap:`, `Cases changed:`, `List kept:`
- **This step has its own full run**: report first, then `node autobuild/steps/timpsc-gate.mjs run-verify TIMPSCS02 --detach`, and end
- Reviewer's faults, each red: a hidden type answered as `field_not_writable`; every ready table read; `newField.key` made anew; the first date pattern taken without asking; a write of `touched_at`; a circle answered as a field; a `sourceId` claimed from a part of the rows; the list emptied by the save that names a new field again, or by one that changes another column

## Out of scope

- Any other change of `plan.save` (the page saves with it); any screen; examples (`applyPlan` runs in the browser, S07).
