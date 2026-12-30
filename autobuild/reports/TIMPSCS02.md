STATUS: DONE

# TIMPSCS02: `proposeField` and `intake.plan.suggest`

`proposeField` and `newFieldKey` stand in `@erp/intake`. `intake.plan.suggest` answers how a table is read as another type, or a column for another field; it writes nothing and asks no model. `intake.plan.save` allows another try for new fields nobody settled and keeps the list of what may be asked for them. The switch of the attack cases is gone.

## Done when

1. `pnpm test packages/intake/test packages/server/test/intake/suggest.test.ts packages/server/test/intake/suggest-refusals.test.ts packages/server/test/intake/codes.test.ts`: `Test Files 37 passed (37)`, `Tests 2380 passed (2380)`, exit 0, with the line `KIMP60 fields=439 same=439`. The named cases:
   - a circle: `suggest.test.ts` "is left out of a table and stands open", "is asked for a column, also when the person named the table"; `propose-field.test.ts` "one that would close a circle is asked, found or said"
   - not every row read: `suggest.test.ts`, "a table of which not every row is read" (own id, reference, bytes)
   - a table of a new type: a new field and the owner in `suggest.test.ts`, a `fieldKey` in `suggest-refusals.test.ts`
   - `newFieldKey` shared and not shared: `propose-field.test.ts` and, through the procedure, `suggest.test.ts`
2. `pnpm test packages/server/test/intake/open.test.ts packages/server/test/intake/settled.test.ts packages/server/test/intake/plan.test.ts`: `Test Files 3 passed (3)`, `Tests 120 passed (120)`, exit 0. The new cases are in `open.test.ts`, "new fields nobody settled" (8), and hold every case the brief lists. In four of them the list is put into the database by the test, see `For S07:`.
3. `ERP_SLOW_TESTS=1 pnpm test packages/server/test/intake/suggest.slow.test.ts`: `Tests 2 passed (2)`, exit 0, with the line `KIMP62`.
4. `node autobuild/steps/timpsc-gate.mjs cases`: `timpsc-gate cases: ok`, exit 0. It was the first time the seven cases ran against a real procedure.
5. `pnpm test packages/server/test/isolation/procedures.test.ts packages/server/test/isolation/procedures-valid.test.ts packages/server/test/assistant packages/server/test/billing-stage packages/api-contract/test`: `Test Files 51 passed (51)`, `Tests 2649 passed (2649)`, exit 0. The first run had one red, `contract.test.ts` "has exactly the procedures of ARCHITECTURE section 10"; see `Deviations:`.
   `pnpm kpi:k1 --gate`, after `prune-test-tenants.mjs --all`: `K1: 0 leaks (4863 cases, 0 failed; tenant tables covered 159 of 159; tenant procedures covered 361 of 361; tenant jobs covered 80 of 80)`, exit 0.
6. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each; check and typecheck again after the last change of a document. The gate's `owns TIMPSCS02`, `untouched` and `owed`: ok.
7. More than asked: `pnpm test packages/server/test/intake packages/db/test/intake`: `Test Files 131 passed (131)`, `Tests 7476 passed (7476)`, exit 0.
8. The full run is started by this step's last command, `node autobuild/steps/timpsc-gate.mjs run-verify TIMPSCS02 --detach`. It had not run when this was written.
9. The reviewer's faults, each planted alone and taken out again:

| Fault | Red | Test that saw it |
| --- | --- | --- |
| a hidden type answered as `field_not_writable` | yes | suggest-refusals, and TIMPSC case 3 |
| a hidden field answered so | yes | suggest-refusals: a hidden one is as unknown as any |
| every ready table read | yes | suggest: only the table and, for a reference, the tables of its type |
| `newField.key` made anew | yes | propose-field: is written as given, its key above all |
| the first date pattern taken without asking | yes | suggest: dates with two readings are a question |
| a write of `touched_at` | yes | suggest: nothing is written |
| a circle answered as a field, for a column and for a table | yes, both | suggest: a circle of references |
| a `sourceId` claimed from a part of the rows | yes | suggest: claims no own id but the one the plan has |
| references kept from a part of the rows | yes | the same |
| the list emptied by the save that names a new field again | yes | open: the save that answers the last question |
| the list emptied by one that changes another column | yes | open: a change of another column keeps the list |
| the exception left out (the list never emptied by the last answer) | yes | open: the save that answers the last question |
| a new key that means something else in the plan | yes | suggest: the key of a new field is shared |

KIMP60: fields=439 same=439 (100 %), over all cases of `intake-map`; every answer in the plan passes `checkPlan`. A whole table asked again is the same too, for these cases and all fixtures of `@erp/intake`.
KIMP62: 200 columns, 250,000 rows, 20 calls each, p95: a column 173 ms, a reference named in `answers` to a second such table 185 ms, a whole table 220 ms (limit 2 s). Two earlier runs gave at most 224, 252 and 308 ms.
Work cap: `SUGGEST_WORK_MAX` = 200,000,000, half of `CALL_WORK_MAX`. The slowest of 3 calls: 221 headers with the dearest labels, just below the cap, 150 ms; a table of 200 references beside 49 tables of the type, with all the rows a call reads, 587 ms; one such reference 630 ms (limit 5 s). By the bound of 25 ns a unit in `propose.ts` it would be 5 s. The unit overstates long, nearly equal labels, so such a survey type is refused from 222 unknown headers on although it would be quick.
Cases changed: no case of S01 in `open.test.ts`, `settled.test.ts` or `plan.test.ts` was changed. In `open.test.ts` the helpers `proposed` and `askedOut` take other tables as an option. In `intake-cases/suggest.ts` only the switch, its stand-in test and the header comment went; what the cases ask is as it was. In `codes.test.ts` the last case, which was to fail with `suggest.ts`, now holds both lists against the types and against the words `proposeField` says; the reader of refused inputs also knows `refusal(…)`.
List kept: as the brief says, with its exception; no existing case stood against it.
Rule 14: nothing here is generic. Reused: `transformFor`, `currencyOf`, `waysTo`, `findSourceId`, `newKey`, `keyFromLabel`, `applyTransform`, the readings of `shapes.ts`, `typedWork`, `turnRowsOf`, and the SQL of `tablesToAsk`, now shared by both readers. No dependency, no copied file, no search.
Outside Owns: packages/intake/src/shapes.ts, one word: `saysScale` is exported, so that amounts in thousands are not offered with a currency
Outside Owns: packages/server/test/intake/suggest-support.ts, new: what the three test files of `suggest` share
Outside Owns: docs/ARCHITECTURE.md, `suggest` in the row of `intake.plan`, without which `contract.test.ts` fails
Outside Owns: .env.example, the switch `TIMPSC_CASES` with its line, as the brief says

Deviations:
- `docs/ARCHITECTURE.md` is S10's, but `contract.test.ts` refuses a procedure section 10 does not name, and its list of exceptions takes only rows of a design table. The name and half a sentence were added.
- `proposePlan` has two more optional inputs, `sourceIds` and `references`; without them its answers are as before (all fixtures pass unchanged). `proposeField` takes an optional `sourceId` a table, `newFieldKey` an optional `table`. The reasons are in `docs/DECISIONS.md`.
- `readColumns`, `waysTo`, `findSourceId` and `tableCurrency` were cut or widened so that both functions use them; nothing was copied.
- A command runs after the report, the detached `run-verify`, as the brief asks and rule 13 does not foresee.

Skipped: nothing.

For S06a: `ask: 'options'` is answered by `separator`. The `open` of a column's answer is what a save without a field for the column can name. `newFieldKey` wants `table`, and a plan without the column's old field. `other: 'new'` stands in the map for choices beyond the rows read, `isWhole` says when that matters.
For S07: the job `intake.propose` writes an empty list when the rules leave nothing open, though they may have made new fields. The model is then asked about those only after another try is named in `open`. That was so before and is no part of this step.
For S10: `docs/ARCHITECTURE.md` section 10, the row of `intake.plan`: the two forms of `suggest`, its three answers for a column, `isWhole`, the order of refusals, `SUGGEST_WORK_MAX`; that `open` of `save` may name a new field nobody settled; and when `plan_to_ask` is kept ("The list is emptied when a new proposal is `done`" speaks of what is settled and stays right). `tools/test/count-baseline.json` has to learn `propose-field`, `suggest`, `suggest-refusals`, the new cases of `open.test.ts` and of `isolation/intake.test.ts`.
Tenants: 349 -> 328
Verify: exit 0 in 5261 s, 162352 tests
