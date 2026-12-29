STATUS: BLOCKED

Step TIMPDWS02, "The version on a line". The code is complete and the full verify passes. One "Done when" item cannot pass in this tree: a case of the frozen file `packages/server/test/limits/import-job.slow.test.ts` fails, and it fails the same way without this step's change.

T09F: 6b5a0cbf10b328c9bff08d8410b1e5487e2c98af, not in main; it changes only `parseCsv` in `csv-import.ts` (an optional `maxRows`) and nothing in `records-import.ts`. The branch has moved since 82fc9a38, its change of the two files has not. None of our lines is in a place the brief lists for T09F, except the type of the `row` parameter of `writeRow` and `writeCommandRow` (T09F will change the parameters beside it).

## What blocks

`packages/server/test/limits/import-job.slow.test.ts`, line 131, `runImports`: `maxPasses: 2000` is too low for the case "1,200 rows with the real slice: more than one run, every row once, counted once". It ends with `runJobsUntilIdle: still busy after 2000 passes`.

- **Cause**: each of the 1,200 new records also queues one `workflows.trigger` and one `formula.recompute`, and the harness runs about one job a pass. Counted in a scratch copy of HEAD: the queue is empty at pass 2,411 (2,416 jobs: 1,200 + 1,200 + 16 others). The import itself is `done` before pass 500. No job loops.
- **Not from this step**: an untouched copy of HEAD (5be18014c) failed with the same error (1 failed, 2 passed). In this tree it failed 3 of 3 runs.
- **This step's code passes with a higher limit**: in the scratch copy with this step's two files and only `maxPasses` raised to 20000, 3 of 3 passed (107.70 s). The copy is deleted.
- **Repair needed, by whoever may change that file**: raise `maxPasses` on line 131, for example to 5000. No assertion changes. The file is on the `untouched` list of `timpdw-checks.mjs`, so that list has to allow it, or the repair has to come from `main`. `ERP_SLOW_TESTS=1` is not part of `pnpm verify`, so nothing else shows this failure.

## Done when

- **Holds. `node autobuild/steps/timpdw-checks.mjs version green`**: `timpdw version green: ok`. In the full verify: `KLOST: 500 cases, seed 20261222, 0 edits lost, 0 records created`.
- **Holds. `pnpm test packages/server/test/csv packages/server/test/limits packages/server/test/procedures/csv-audit.test.ts packages/server/test/procedures/reports.test.ts`**: `Test Files 21 passed (21)`, `Tests 186 passed (186)`, no file edited.
- **Does not hold. `ERP_SLOW_TESTS=1 pnpm test packages/server/test/limits/import-job.slow.test.ts`**: `Tests 1 failed | 2 passed (3)`, see "What blocks".
- **Holds on the second run. `pnpm test packages/server/test/isolation/jobs.test.ts packages/server/test/isolation/limits.test.ts`**: `Test Files 2 passed (2)`, `Tests 63 passed (63)`. The first run gave 6 failed, 57 passed, see "Flake seen".
- **Holds. `small` and `untouched`**: `timpdw small: ok`, `timpdw untouched: ok`. 20 added and 4 rewritten lines of code, comments not counted.
- **Holds. The full verify**, run once: `Test Files 1411 passed | 26 skipped (1437)`, `Tests 51460 passed | 46 skipped (51506)`.

Verify: exit 0 in 1611 s

- **The report check**: run on the draft of this report, `timpdw report TIMPDWS02: ok`.

## What was built

- `packages/server/src/jobs/records-import.ts`: `Line.version`; `lineOf` makes a line with a bad `version` unreadable and keeps its command id; the two added `invalid_row` checks in the loop; `parsed.version` is set after `readRow`. No existing statement of the loop moved.
- `packages/server/src/procedures/csv-import.ts`: `ParsedRow.version`; `writeRow` throws `NotFoundError` for a version without a readable record, before the dry branch and before any create, and writes at `row.version ?? existing.version`.
- The comments named in the brief say what a stored line may hold, that `importStart` writes no version, and who may.
- `docs/DECISIONS.md`: one line.

## Flake seen

`packages/server/test/isolation/limits.test.ts`, "T06C attack 6": the test looks for the number 3217 anywhere in the answer's text, headers included, and that run's random `x-request-id` was `01a29bcf-3217-73db-a286-b2baf16ff0e5`. Nothing of the other tenant was in the answer. The other 5 failures (attacks 7 to 9 and two review cases) report `B changed: platform.tenant_overrides`; I read them as following from attack 6 stopping halfway, and did not prove that separately. All passed in the second run and the full verify was green. The file is frozen for this track, so it was not changed.

Deviations:

- About twice the ten lines the brief aims for (20 of at most 30): the two checks take four lines each, and `lineOf` reads the version without a type cast.

Code search (builder rule 14): not needed, this is the platform's own import.

Skipped: none.
