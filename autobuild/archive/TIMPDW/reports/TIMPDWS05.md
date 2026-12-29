STATUS: DONE

TIMPDWS05, "Acceptance and documents". The acceptance commands ran on the finished tree (8c61a6bdb, holding
`origin/main` 1071cf86f), the four documents say what was built, and "Ready" below lists what is left. No code
and no test was changed.

Time only: `pnpm accept:run --only verify,check:selftest --strict` exit 1, its `verify` stopped at 1,000 s
(1,001.1 s, no failing test), `check:selftest` passed in 40.8 s
Verify: exit 0 in 1674 s
Deploy: nothing but code (no migration, no variable, no start-up check)
Deleted files: none

## Done when

- **Acceptance.** The acceptance run ended as above, so it was not repeated; the one full `pnpm verify` says
  `Test Files 1472 passed | 26 skipped (1498)`, `Tests 55660 passed | 48 skipped (55708)`,
  `verify: ok in 1673.6 s`. No run of the known flake was needed. `docs/DECISIONS.md` has the line.
- **No lost edit.** `pnpm test packages/server/test/csv/import-version.test.ts`: 31 tests passed;
  `KLOST: 500 cases, seed 20261222, 0 edits lost, 0 records created`.
- **KPIs**, each `--gate` with exit 0, one at a time, K3 alone, none repeated:

| KPI | At the start | Now |
| --- | --- | --- |
| K1 | 2,375 cases | 0 leaks, 2,517 cases; 96 of 96 tables, 225 of 225 procedures, 49 of 49 jobs |
| K2 | 12,974 | 100 %, 13,003 of 13,003 |
| K3 | list p95 47.7 ms, grouped total 553.3 ms | 55.8 ms, 753.9 ms; index ready 3 of 3; target met (300 ms, 1,000 ms) |

- **Frozen.** `git fetch --unshallow origin` ran first; `node tools/checks/frozen.mjs --reviewed`:
  `frozen ok: 53 frozen files match the manifest and are reviewed`.
- **Checks.** `node tools/checks/findings.mjs --report`: `findings ok`. `node tools/verify.mjs --only check`:
  `verify: ok in 92.1 s`, run with all documents in their final state.
- **Track checks.** `node autobuild/steps/timpdw-checks.mjs docs`: ok. `accepted`: ok.
- **Deleted files.** `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'`
  printed nothing.
- **Report.** `node autobuild/steps/timpdw-checks.mjs report TIMPDWS05` on the draft: ok.

## Ready

ready, waits for T09F in main

The closing suites run now on the newest `main`, and once more after T09F has merged. Looked at: T09F head
b6675860b9d15a922e4e6319e684bbd090ff76cf, not in `main` (1071cf86f). Its two import files are unchanged
since TIMPDWS04's trial merge. Its branch has built steps up to T09FS07a.

Left to do after T09F merged:

1. Merge `origin/main`, `pnpm install`. T09F's lines in `records-import.ts` and `csv-import.ts` stay
   unchanged, ours beside them: in `records-import.ts` `Line.version`, the reading in `lineOf`, the two
   `invalid_row` checks and `parsed.version = line.version`; in `csv-import.ts` `ParsedRow.version`,
   `version` in the `row` type of `writeRow` and `writeCommandRow`, the `NotFoundError` guard (put it right
   after T09F's `let existing` block, before `if (options.dry)`) and `row.version ?? existing.version`.
   Expect conflicts in those two files (comments and the first lines of `writeRow`), and also in
   `docs/DECISIONS.md`, `docs/KPI_LOG.md`, `autobuild/kpi.json` and shared files under `autobuild/`.
2. Refuse a line with `version` in an import with `match_field_id`: `invalid_row` in the loop, and `writeRow`
   given both a match and a version refuses, before `findMatch` (T09F returns `unchanged` for a record that
   already holds the values, ahead of our guard). Otherwise the version is compared with the record the match
   found, not the one it was decided on. Our own lines beside T09F's, with a new case in
   `import-version.test.ts`.
3. Register T09F's two kinds in `uses.ts`, with a case for each:
   - `defineConnectionUse(tableUse('import_schedule', 'import_schedules'));` (the table is
     `tenant.import_schedules` with `connection_id`, migration `0950_import_schedules.sql`; the catalog test
     fails until then and is not edited);
   - `defineConnectionUse(configUse('data_source', …));` by `connectionKey` (design D17 counts both). The
     body names the connection's key as the member `connectionKey`; a stored patch names it as
     `set['/connectionKey']`, so `names` must read both, and a connection without a key matches nothing.
     A third form, added at closing after the step's review: a whole stored entry of unreadable kind
     (`storedObjects` in `uses.ts`), which `names` gets as it is stored; give it a case too.
4. An independent review of the merged writer and of the two registrations, by an agent that did not see the
   work, before landing.
5. Correct the sentences of HOWTO and BUILD_REPORT that say T09F is awaited or not counted.
6. Run T09F's tests, unedited:
   - `packages/config/test/data-source-kind.test.ts`
   - `packages/server/test/procedures/builder-data-sources.test.ts`
   - `packages/server/test/connectors/body-option.test.ts`
   - `packages/server/test/datasources`
   - `packages/runtime/test/data/data-sources.test.tsx`
   - `packages/db/test/import-schedules-tables.test.ts`
   - `packages/server/test/import-schedules`
   - `packages/server/test/procedures/import-schedules-preview.test.ts`
   - `packages/server/test/procedures/import-schedules.test.ts` (not on the branch yet)
   - `packages/server/test/isolation/data-sources.test.ts` (not on the branch yet)

   `CASES` of `autobuild/steps/t09f-checks.mjs` on that branch names no file outside this list; compare
   again then and add what is new.
7. Run our four test files (`csv/import-version.test.ts`, `isolation/import-version.test.ts`,
   `connectors/uses.test.ts`, `isolation/connection-uses.test.ts`),
   `pnpm test packages/server/test/limits packages/server/test/csv packages/server/test/connectors`, the slow
   import test (`ERP_SLOW_TESTS=1 pnpm test packages/server/test/limits/import-job.slow.test.ts`),
   `pnpm verify`, `pnpm test:e2e`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k3 --gate`,
   `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed`.
8. After the archive move:
   `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` prints nothing.

## Written

`docs/ARCHITECTURE.md` (one paragraph in section 10), `docs/HOWTO.md` ("Say that your module uses a
connection"), `docs/BUILD_REPORT.md` ("Final build, track TIMPDW"), `docs/DECISIONS.md` (two `TIMPDWS05`
lines). The commands wrote `docs/acceptance/suites.json`, `docs/KPI_LOG.md` and `autobuild/kpi.json`.

Deviations:

- The two ARCHITECTURE sentences stand below the table of section 10, not in a row (DECISIONS).
- K1 at the start is the brief's 2,375; TIMPDWS04 reported 2,439 from `autobuild/kpi.json` before S01's
  commit. Both are below today's 2,517.
- K3's single readings are higher than at the start. The target is met; BUILD_REPORT does not claim "not
  worse" from them and quotes the chain's comparison of the TIMPDWS04 gate. No `kpi:k3:compare` was run.
- The step was stopped by a usage limit after K3; the finished runs stand, since no code or test changed.

Code search (builder rule 14): not needed, documents only. UI: none.

Skipped: none. Not run by this step, as the brief says: `pnpm test:e2e` and the merge of `main`.
