STATUS: DONE

Platform migration `3105_database_standbys.sql` creates `platform.database_standbys` and `platform.standby_credentials`; `packages/db/test/platform/database-standbys.test.ts` proves the grants, defaults, checks and keys.

## Done when

- `node autobuild/steps/ts7c-checks.mjs early`: `ts7c early: ok, 27 changed file(s), none outside the early step`
- `node autobuild/steps/ts7c-checks.mjs tests packages/db/test/platform/database-standbys.test.ts:10`: `ts7c tests: ok, 12 test(s) of 1 file(s) passed, none skipped`
- `pnpm db:migrate && pnpm db:migrate`: exit 0. First run `applied platform/3105_database_standbys.sql to erp_dev`, `ok, 1 file(s) applied`; second run `ok, 0 file(s) applied`.
- One full `pnpm verify`, first attempt, run to its end: `Test Files 1525 passed | 26 skipped`, `Tests 59227 passed | 48 skipped`, `verify: ok in 1579.3 s`.
- docs/DECISIONS.md: the line `- TS7CS01: ...` for the added revoke stands at the end, under the new heading `## Final build, track TS7C`.

Verify: exit 0 in 1580 s

Reused: `withConn` and `newId` of `@erp/db`; the 42501 pattern of `schedule-routes.test.ts`. No search (rule 14: the brief asks for none).

Deviations: none. Test detail: the case for `'platform'` runs in a transaction that is rolled back, so it neither keeps nor deletes a row whose id is not the test's own.

Skipped: none

Plan changes needed: none
