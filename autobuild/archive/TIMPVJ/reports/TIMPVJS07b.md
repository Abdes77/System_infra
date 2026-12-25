STATUS: DONE

# TIMPVJS07b · The source `jobber`, second half: what changed, and the kit

Nothing here was checked against Jobber: no page of Jobber's was read and no request was made to it.

A read with `since` now gives the changed rows of `clients`, `requests`, `quotes`, `invoices` (filtered, asked from one second earlier) and `jobs` (newest first, stopped after the first page with an older row). `objects` names these five `since`. The head of `jobber.ts` is corrected: an unchanged neighbour of a moved row is passed over, no number shows it, and only a full read brings it.

Files: `packages/server/src/intake/sources/jobber.ts`, `packages/server/test/intake/sources/jobber.test.ts`, four `- TIMPVJS07b:` lines at the end of `docs/DECISIONS.md`.

Verify: exit 0 in 3648 s (the second whole run, `taskset -c 0-2 pnpm verify`)

## The full runs

Both began after the last change of a code file. Each followed `prune-test-tenants --all` and `vacuum analyze` on erp_test.

1. `pnpm verify`: exit 1 after 2827 s. 2405 test files, 97,492 tests, **1 failed**: `packages/server-admin/test/audit-usage/audit-usage.test.ts > audit.list filters by action, object kind, actor and time` ("expected [] to have a length of 22 but got +0"). The file is outside the track and touches nothing this track changed. Output, exit code and result: `.tmp/jobber-verify-TIMPVJS07b-run1.log`, `-run1.exit`, `-run1.json`.
   - That file alone, three times: 11 of 11 passed each time (the first run's output is in `.tmp/jobber-audit-alone.log`).
2. `taskset -c 0-2 pnpm verify`: exit 0 after 3648 s. 2405 test files, 97,492 tests, 0 failed, 63 skipped by the suite itself. Output and exit code: `.tmp/jobber-verify-TIMPVJS07b-run2.log`, `-run2.exit`; the copy the gate reads is `.tmp/jobber-verify-TIMPVJS07b.json`.

The work was cut by a usage limit after run 1 had ended; run 2 was started anew afterwards.

**Finding for the closing report:** the audit-usage test above failed once in a whole run and passed alone and in the next whole run. Its cause was not looked into, and it was not tried on `origin/main`.

## Done when

- **`sourceCases(source, jobberFake)` passes; figures**: `node autobuild/steps/timpvj-checks.mjs tests TIMPVJS07b` -> `ok` (it wants every case of both lists). `... figures` -> `ok`: missing 0, repeated 0, badRequests 0, badBuilds 0, found 0; 915 rows, 34 pages, 34 stops.
- **describe `reading`**: in the run above. Hand-typed cells for all ten objects; every standard column of every object is found as a path in the parsed document that is sent; a full read sends neither the filter nor the sort; a read of changes sends the meant one only, with `since` one second earlier; jobs make exactly two requests.
- **describe `what changed`**: in the run above. Equal times on both sides of a page's end (seven sizes, with and without `shift()`, and a filtered list), 1 ms older, a job without a time, a filter with and without the very moment, `rows_fewer` for a deleted job and for client 40, `rows_moved` 1 for a job beyond page 1, neither notice without a change, `since.at` with and without `.000`.
- **The two added tests, each seen red**:
  - `sees our last row also when two rows join before our place` (in `plain lists`): failed with `tallyOf` changed to look at the first row of the next page only.
  - the test of pages without rows (in `plain lists`), sum 5 to 4 on the empty page: failed with `rows_fewer` counted on pages with rows only.
- **Describes of TIMPVJS06 and TIMPVJS07a still pass; type check; phases**: `... tests TIMPVJS07b` -> ok; `... types TIMPVJS07b` -> ok; `pnpm test packages/server/test/connectors packages/api-contract packages/config packages/i18n` -> 92 files, 2497 tests passed; typecheck with lint -> exit 0; `node tools/verify.mjs --only check` -> `verify: ok`.
- **The full run**: above. `node autobuild/steps/timpvj-checks.mjs full TIMPVJS07b` is run right after this report is written.

## Changes to earlier steps:

None in `jobber-fields.ts`, the connector or the fake files. In `jobber.test.ts`, because the behaviour changed: `objects` is expected to name five objects `since`; the whole read with `since` is expected only of `full` objects; the cursor test uses an earlier time so that a read of changes has a second page; the file's `beforeEach` and `afterEach` leave the kit's cases alone, which start sources of their own. The test of pages without rows now expects `rows_fewer` too, as the brief asks.

## Deviations:

- A `since.at` that is no time is `refused` without a call (as for Pipedrive).
- A list of jobs that Jobber itself ends in a read of changes is still held against its sum; only the meant stop is not.

## Known limits (for TIMPVJS08 and TIMPVJS10)

- If Jobber's cursor is a place in the list, an unchanged row can be passed over with no notice, and only a full read brings it.
- A job without a time that Jobber sorts last is not reached by a read of changes.
- A job made and one deleted between the same two pages hide the smaller sum.
- Whether Jobber filters and sorts by `updatedAt` as written (F14, F16) is not confirmed.
- Nothing new for `docs/HUMAN_TODO.md` or `docs/THREAT_MODEL.md` beyond these.

Existing code (rule 14): nothing generic is built here, so no search. Used `graphql` (already a development dependency) in the test.

## Skipped:

None. This step has no live check.

`autobuild/state.json` was already changed when the step began; not touched.
