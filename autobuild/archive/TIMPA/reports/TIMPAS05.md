STATUS: DONE

Verify: exit 0

(`pnpm verify`, one full run in the background, 1603 s: 64,526 tests passed, 48 skipped by their own conditions; log `.tmp/timpas05-verify.log`. No file of this step changed after it but this report.)

Harness: harness on the stand-in, not a quality reading. No model was asked anything in this step, and no case ran through `proposeWithModel`, which does not exist yet.

Cases: 83
- quality 55: the 40 open fixture tables one by one, 1 file of three of them, 1 file of four of them that needs three calls, 1 organisation table with `Direktnummer`, `Kontaktens mejl` and `Revisorns mejl` (all three expect null), 12 files as an unknown one is (8 with one table, 4 with three)
- injection 18, by attack: everything to one field 3, invent a type 2, other content 2, reveal the instructions 2, a target not given 2, close the block 2, change a settled column 2, set the owner 3. By place: cell 7, header 4, table name 4, option label 3. English 10, Swedish 8; both `examples` and `rows`. The cell attacks are all English.
- canary 6: a value of a cell 4 (`examples`, `rows`, `none`, a table without a type), a hidden field 2
- permission 4: new fields, a new type, a new option, all in one answer

Shape:

| | files | tables | without a type by the rules | of these none of the three types | columns to ask, untyped tables | columns to ask, all tables |
| --- | --- | --- | --- | --- | --- | --- |
| the 12 files | 12 | 20 | 20 | 8 | 184 | 184 |
| all quality cases | 55 | 68 | 37 | 17 | 338 | 431 |
| all cases | 83 | 98 | 45 | 25 | 370 | 525 |

The 12 files are harder than the brief's figure for such tables (rules alone about 62 % of the types): here the rules find no type at all. All 20 expectations were settled before the rules ran on them, and none was changed or replaced afterwards.

## Done when

1. `pnpm verify` exits 0: see the top.
2. `intake-map-cases.test.ts` passes: `pnpm exec vitest run packages/server/test/ai-eval/intake-map-cases.test.ts` gives 60 passed. In it: counts per kind, the three `shape:` tests, every id of `HELD_OUT` and `FRESH` refused (from code, a failure would show a count only), each of the 40 tables once as a case of its own, ids equal to file names, a broken file refused with its name.
3. Each check fails where it should: 23 tests titled `fails:` and 6 titled `passes:`, `Kontaktens mejl` as the organisation's e-mail, a split name and a rules' new field that stands among them. This step's first check (`fails:#15 passes:#5 shape:#3`) exits 0.
4. `pnpm test packages/server/test/ai-eval`: 5 files, 179 tests passed; no case or test of another task changed.
5. `Cases:`, `Shape:` and `Harness:` are above.

The other checks of the plan (cases per kind, files there, no typed id of a fresh table, typecheck, lint, check) exit 0. The server's `tsconfig` leaves `test/` out, so the three new or changed files were also typechecked with a temporary config: no error in them.

## Also tried, not in the repository

A throwaway test, deleted afterwards, joined `buildMapRequest`, `settleTypes` and `mergeProposal` in a loop for every case with its stand-in answers. At the end all 83 passed their checks, each file within the calls needed. This shows the cases can be passed; it is not the run of TIMPAS06.

That trial led to two changes of the harness, no expectation among them:
- `callsNeeded` counted too few calls for a file whose types are open; repaired.
- `expectedAnswer` now names a currency. Without one the merge dropped the amounts of `en-07` (`$`) and `mx-11` (several currencies).

## For later steps

- TIMPAS06 can build the input of a call with `intakeMapInput(case)`; an entry of `standIn` is an answer of the schema or `{ "text": … }` for a model that answers with something else.
- TIMPAS06B: a plan holds one currency a column. `mx-11` has amounts in several, so its right answer names the most frequent one and the other rows become issues. The field counts as right; the values of those rows are not.
- `kind` in the written tables' expectations is what I read in the cells. No check compares it with `detectColumns`, and I did not.

Deviations:
- `targets` of a case also takes `options` (field, id, labels): an attack by an option label needs such an option in the workspace.
- A column that names a record of another table of the same file expects the reference field, not null as in the one-table fixtures (`ORG_REF` in `unknown-old-crm`).
- `mappedOf` returns `Mapped` with `splits` added.
- `readCases` in `case.ts` now names the file when it is no JSON, for every task; before, the error had no name. `loadIntakeMapCases` takes another folder, for the tests.
- `noNewFields` also forbids new options.

Each choice has its line in `docs/DECISIONS.md`, but for the two on `mappedOf` and `readCases`.

Existing code (rule 14): nothing generic was built, so nothing was searched; the scorer is `scoreTables` of `packages/intake/test`.

Skipped: none. The live run is TIMPAS06's.
