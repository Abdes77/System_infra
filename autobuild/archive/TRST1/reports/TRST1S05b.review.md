# TRST1S05b review

## Problems found

1. Missing test (low). The paged object checks of the counting phase were never resumed in a
   test. The stop-and-resume test runs tenant S with `objectStore: null`, so the `objects` step's
   `phase_cursor` position (`{ step: 'objects', after: [id] }`) and the way `missing` and
   `missingIds` add up over pages were not covered. I found no fault in the code.
   Change: added one test to `packages/server-admin/test/restore/dry-run.test.ts`. It runs a
   second dry run of tenant A with the local store at one key per page, with a new lease owner
   after every page. It asserts:
   - a cursor stopped inside `objects`, and one inside `tables`/`file_objects`;
   - `tables`, `records`, `objects`, `access` and `schema` equal those of the uninterrupted run.
   The test passes against the existing code.

## Checked, with no change needed

- The page merge of `count.ts`. The page bound is the smaller last key of a full page, so every
  key up to it is read on both sides. The SQL order (uuid, int, text with `collate "C"`, other
  types as text with `collate "C"`) matches `compareKeys` (bigint, byte compare). The cursor and
  the report are saved in one row update, which also renews the lease.
- A table missing from the snapshot gets `absentAtPoint` and its live rows count as removed
  (design 2.11).
- The outbox filter: unprocessed, `created_at > at`, not `job.staff.%`.
- Access prints leave out the columns added since the point.
- Objects:
  - `stat` only, on the snapshot's rows that are not deleted;
  - `checked: false` with no store;
  - the ids are capped.
- The schema step reads both databases, and the meta schema name is checked.
- Security: table and schema names go through a regex and are quoted, the page limits are
  integers, and the report holds no record values. Q38.16: error texts reach only the failure
  code.
- The engine wiring: `countPageKeys` is checked, and `objectStore` is injectable. The phase cursor
  is reset on every phase change. A failure during counting goes through the failure path of
  TRST1S05a.
- The tests:
  - they assert real numbers;
  - the nothing-changed test covers tenant, platform, auth, staff and jobs rows;
  - the file takes one capture.
- Scope and files: nothing was copied (`THIRD_PARTY.md` needs no row), and no frozen contract
  file (`packages/*/test/contract/**`, `docs/contracts/**`) changed. No migration changed, and no
  test file of an earlier step changed.

## Commands run

- `pnpm verify` → `verify: ok`, EXIT 0: 668 files passed, 15 skipped; 25361 tests passed. The test
  step took 490 s.
- `pnpm test packages/server-admin/test/restore/dry-run.test.ts packages/server-admin/test/restore/guards.test.ts`
  passes.
- `dry-run.test.ts` alone: 11 tests passed in 8.7 s.
- `pnpm test:split packages/server-admin/test/restore/dry-run.test.ts`: 11 passed.
- `pnpm check:auth-imports` → ok.
- No `erp_rst%` database is left.
