STATUS: DONE

Step TIMPDWS02a, "The version on a line". The saved work of TIMPDWS02 is back in the two import files, unchanged, and every check of the brief passes. The full verify ran twice: the first run failed in a test world this step does not touch, the second exited 0.

T09F: 12976845a238f9fcbd7ad9b0bae641e2d892d4b7, not in main; it changes only `parseCsv` in `csv-import.ts` (an optional `maxRows`) and nothing in `records-import.ts`. The branch was at a83c4601b when the step started; its change of the two files is the same in both. `origin/main` (ce9e5f39) changes neither file.

None of our lines is in a place the brief lists for T09F, except the type of the `row` parameter of `writeRow` and `writeCommandRow`, which sits beside the parameters T09F will change.

## Done when

- **Holds. `node autobuild/steps/timpdw-checks.mjs version green`**: `timpdw version green: ok`. The full verify printed `KLOST: 500 cases, seed 20261222, 0 edits lost, 0 records created`.
- **Holds. `pnpm test packages/server/test/csv packages/server/test/limits packages/server/test/procedures/csv-audit.test.ts packages/server/test/procedures/reports.test.ts`**: `Test Files 21 passed (21)`, `Tests 186 passed (186)`, no file edited.
- **Holds. `ERP_SLOW_TESTS=1 pnpm test packages/server/test/limits/import-job.slow.test.ts`**: `Test Files 1 passed (1)`, `Tests 3 passed (3)`, on the file as `main` has it.
- **Holds. `pnpm test packages/server/test/isolation/jobs.test.ts packages/server/test/isolation/limits.test.ts`**: `Test Files 2 passed (2)`, `Tests 63 passed (63)`, on the first run.
- **Holds. `small` and `untouched`**: `timpdw small: ok`, `timpdw untouched: ok`.
- **Holds on the second run. The full verify**: `Test Files 1411 passed | 26 skipped (1437)`, `Tests 51460 passed | 46 skipped (51506)`.

Verify: exit 0 in 1507 s

- **The report check**: run on the draft of this report, `timpdw report TIMPDWS02a: ok`.

## The two full verify runs

1. 04:20 to 04:46 UTC, exit 1 in 1547 s: `Test Files 1 failed | 1410 passed | 26 skipped (1437)`, `Tests 51443 passed | 63 skipped (51506)`.
   - **What failed**: `packages/server/test/isolation/print.test.ts`, in its set-up, so its 17 tests did not run. `seedSchedule` in `packages/server/test/isolation/world.ts` got `schedule.book answered 422`, `schedule_slot_unavailable`.
   - **Alone**: run by itself right after, it passed, `Tests 17 passed (17)`.
   - **Likely cause, read from the code and the log, not reproduced**: the world lists the free slots and then books the first one, on a 30-minute grid with a lead time of 0 hours. By its place in the log the file ended between about 04:29:58 and 04:30:12, so the slot of 04:30 had most likely started between the two calls. The import code is not involved. This flake is not on the brief's list; any suite that builds this world can meet it at a full or half hour. Nothing was edited for it.
2. 04:46 to 05:11 UTC, exit 0 in 1507 s, the line above.

The step was paused by a usage limit after the second run. Checked afterwards: since that run started no tracked or new file of `packages`, `apps`, `tools` or `templates` has changed (only files git ignores, such as build output). So it stands and there was no third run.

## What was built

- `git apply autobuild/failed/TIMPDWS02.patch` fitted. Read against this brief, nothing was wrong, so nothing was changed: the working tree's change of `packages` has the same `git patch-id` as the saved patch.
- `packages/server/src/jobs/records-import.ts`: `Line.version`; `lineOf` makes a line with a bad `version` unreadable and keeps its command id; two added `invalid_row` checks in the loop; `parsed.version` is set after `readRow`. No existing statement of the loop moved.
- `packages/server/src/procedures/csv-import.ts`: `ParsedRow.version`; `writeRow` throws `NotFoundError` for a version without a readable record, before the dry branch and before any create, and writes at `row.version ?? existing.version`.
- The comments the brief names describe the version, say that `importStart` writes none, and say who may.
- `docs/DECISIONS.md`: the saved line `- TIMPDWS02: …` holds every choice; no second line.

Deviations:

- About twice the ten lines the brief's outcome names (20 added, of at most 30): the two checks take four lines each, and `lineOf` reads the version without a type cast.

Code search (builder rule 14): not needed, this is the platform's own import.

Skipped: none.
