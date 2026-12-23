STATUS: DONE

# TS6ES02: comparing two databases

`packages/records/src/store/compare.ts` (new) has `compareRecords` and `addToReport` with the types and limits of the
brief, exported from `packages/records/src/index.ts`. Tests: `packages/records/test/copy-back/compare.test.ts`, on
`packages/records/test/copy-back/kit.ts` (one tenant in the shared test database and in a scratch database).

Verify: exit 0
Verify time: 1316 s

(One full run after the last change of code and tests: 1526 test files passed, 26 skipped; 59328 tests passed, 48
skipped. None of the skips is in the new test file, which passed in it: 49 tests in 4.9 s.)

## Done when

- **The new test file passes, at least 14 cases, the shared test database as live and one scratch database as the copy.**
  `pnpm test packages/records/test/copy-back/compare.test.ts`: `Tests 49 passed (49)`; the slowest case took 0.6 s.
  - Each kind and each way into it, on `json` and on `table` (13 cases each): newer and older version, another version at
    the same time, the same version at another time and one microsecond later; deleted and gone live; deleted in the copy
    or not in it; the four combinations that are no difference.
  - Page sizes 1 to 5 give the same differences and report as one page per table. Every cursor, and the report, goes
    through JSON between two pages in every walk of the file.
  - The live side written to between two pages (changed before and after the cursor, deleted, removed, two added).
  - `typeId`, for types with and without a schema; types only in the copy and only live.
  - The copy in `legacy` with live in `split`, the reverse, and a side whose layout changes between two pages.
  - A neighbour tenant in both databases, also with the same record ids, never appears; nor when the statements run as a
    superuser, whom no row policy limits.
  - Marker values in every field and in the owner columns appear in no page, no report and no row the statements answer.
  - Both report limits, `truncated`, whole counts, arguments left unchanged, the default limits.
- **`explain` of both page statements with 20,000 rows uses the primary key and sorts nothing.** One case: first and later
  page, `tenant.records`, `tenant.records_v2` and `tenant.rt_sample`, before and after the copy has planner statistics; the
  plan is taken in the page's own transaction. Only `..._pkey` indexes; no sort, sequential scan or bitmap scan.
- **`RECORDS_TEST_LAYOUT=legacy pnpm test packages/records/test/copy-back`**: `Tests 115 passed (115)` (both files).
  The new file also passes with `ERP_TEST_ENV=split` (`Tests 49 passed (49)`).
- **typecheck, lint and check pass**: part of the verify run.
- After the runs `ps -ef | grep -c "[v]itest"` printed 0, and no `erp_ts6e%` database was left.

## Deviations:

- Each page runs `set_config('enable_sort', 'off', true)` in its transaction before the page statement. The first version
  did not, and the `explain` case failed on the copy: a database that was just loaded has no statistics, so the planner
  read and sorted all remaining rows for a page. So a page is two statements per side, in one transaction.
- The two sides are read one after the other, the copy first, not at the same time.

DECISIONS: TS6ES02: the cursor calls the table of the `json` types `records` whatever the layout of a side, so it stays valid when a side moves from `legacy` to `split` between two pages; the other tables follow in name order.
DECISIONS: TS6ES02: a cursor whose table is no longer walked (its type left the schema) goes on at the next table in name order; a malformed cursor or page size is a `TypeError`.
DECISIONS: TS6ES02: with the `typeId` of a type in `types` only that type's own table is walked; a `typeId` that `types` does not have walks every table. The answer is the same, with fewer pages.
DECISIONS: TS6ES02: an id that belongs to one type in the copy and to another live is `deleted` in the first and `created` in the second.
DECISIONS: TS6ES02: a type without a record that is not deleted is absent from `counts` and from the report.
DECISIONS: TS6ES02: pages switch sorting off for their own transaction, because a copy that was just loaded has no planner statistics.

## Skipped:

None.

## Plan changes needed:

- TS6ES07:
  - Save `cursor.compare` and `cursor.report` in one update per page. `addToReport` adds: a page added twice counts twice.
  - `next: null` means "finished", and a `cursor` of null means "start". Store the end as something other than null, or a
    stop just after the last page walks everything again on top of the finished report.
  - A `table` type that only the copy's configuration has is compared only when `types` contains it; `defaultSchemaOf` of
    the live tenant does not. `json` types need nothing: their ids come from the rows. No product type is a `table` type
    today.
  - A type of the schema without records is not in the report; a page that wants a row for it adds zeros itself.
- TS6ES08:
  - A record written back still counts as `changed` in a later walk: its live version and time are new. A second request
    `{ changed: true }` finds it again, and `writeBackRecord` answers `unchanged` when the values are equal.
  - The cursor moves per page (5,000 rows by default), results are saved every 50 records. After a stop inside a page the
    page is walked again: its written `changed` records come again and are answered `updated` once more, so results must not
    count an id twice; its `restored` records are no longer `deleted` and do not come again, so their saved results must be
    kept. A smaller `pageSize` shortens the repeat.
  - Writing back while walking is safe: a page is read whole before its records are written, and the walk never returns to
    an id before its cursor.

Rule 14: platform code, no search. No new screen.
