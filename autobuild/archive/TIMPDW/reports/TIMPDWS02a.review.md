No changes needed.

No code and no test was changed, so the full verify was not run again; the builder's line stands (`.tmp/verify-own.log` ends with `Verify: exit 0 in 1507 s`).

## What was checked

- **Records without a version**: every added condition in the loop is behind `line.version !== undefined`; `writeRow` falls back to `existing.version`. No existing statement moved, so a line without `version` takes the path it had.
- **Never a create**: a version with a blank line, with mode `create`, without an id cell or without an id column ends as `invalid_row`; a record that is not readable or is gone throws `NotFoundError` before the dry branch and before `store.create`. A record deleted between the read and the update is refused by `store.update`, which never creates.
- **`lineOf`**: `null`, text, fractions, 0, negative and unsafe numbers make the line unreadable and keep the command id, so the final count in `commandIdsOf` stays right.
- **Replay**: read in `packages/records/src/store/commands.ts`: the command id is claimed in `authorize`, before the version is judged in `apply`. An old version does not turn a replay into `conflict`; a record that is no longer readable is answered `written` through `claimed`.
- **Access and tenants**: the write still goes through the importer's own record store. An id of another tenant and an unreadable id both answer `not_found`; a `conflict` row error names no field and no value.
- **`importStart`**: its input ignores a `version` and it stores only `commandId` and `cells` (IVC-06).
- **Tests**: both files of S01 read in full. They assert stored rows, versions, history and row errors against the real database; the only mock wraps the importer's store to inject crashes.
- **Comments and scope**: the comments the brief names are true. Only the two import files changed under `packages`, with the same patch id as `autobuild/failed/TIMPDWS02.patch`. No frozen contract file changed, no file was copied, no secret is involved.
- **T09F** at 12976845a238: it changes `csv-import.ts` only, and is not in `main`; `origin/main` changes neither file against this tree.

## Commands run

- `node autobuild/steps/timpdw-checks.mjs version green`, `small`, `untouched`, `report TIMPDWS02a`: all ok.
- `pnpm test` on `test/csv`, `test/limits`, `csv-audit.test.ts` and `reports.test.ts` of `packages/server`: 21 files, 186 tests passed.
- `pnpm test` on `isolation/jobs.test.ts` and `isolation/limits.test.ts`: 2 files, 63 tests passed.
- `ERP_SLOW_TESTS=1 pnpm test packages/server/test/limits/import-job.slow.test.ts`: 3 tests passed.
