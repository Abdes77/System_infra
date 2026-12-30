STATUS: DONE

Merge of `main` (37dc321c4c, track TADY, prepaid advertising money) into track T18L (3f61ce2769, base c504fa1d67). Resolved and staged, not committed. No contradiction between the two sides about money or kept books was found.

## In conflict, and how it was settled

| Place | Result |
| --- | --- |
| `lifecycle/retained.ts` | Both groups stand in `RETAINED_ON_DELETION`, the chart first. One setting says from when the years count: `yearsFrom`, absent, `'books'` or `'deletion'`. Main's `books: true` became `yearsFrom: 'books'` with the same meaning. Two flags could both have been set, which means nothing; any other value is now a TypeError. `columns` (closed list) goes with each |
| `lifecycle/delete.ts` | One function per table gives the start of its years. Main's settling before the line and the track's `began` are both whole |
| `packages/db/test/tenant-tables.test.ts` | 68 restore, 75 keep (80 with the five counted apart), 2 counters, 9 transient, 9 guard |
| `docs/DECISIONS.md` | Main's block, then the track's section; every line of both sides is there. Three new lines at the end |
| `docs/ARCHITECTURE.md`, `docs/HOWTO.md` | Say both groups. Also `docs/RUNBOOK.md` and a comment in `api-contract-admin/src/contract.ts`, which git had merged alone and which named the chart only |

Merged by git alone and read: `tenant-tables.ts`, `client-role.extras.json`, `tenant-rows.ts`, `export-columns.ts`, feature list and keys, `contract.test.ts`, `schema/tenant.ts`, lock file (`pnpm install --offline --frozen-lockfile` passes). No frozen file differs from both sides; `frozen.mjs`: 54 match.

## Found beside the conflicts

- **A deletion that main's release left in the middle of the kept tables would have gone wrong.** Its cursor has no `began` and its place in the list is another table's now, so it would have ended `cursor_lost`. It now starts a new pass (`passOfBefore`); a file it had finished is registered and certified.
- **`delete-all.slow.test.ts`** (not in `pnpm test`) did not know the three advertising kinds. It now counts every kept table. The planted unpaid charge is settled before the rows are counted, because the deletion's own settling writes an audit row.

## Changed in existing tests

- `advertising.test.ts`: the closed list of kept tables has one more entry, the chart. The three of main are asserted as before. Every other assertion of both sides is unchanged, except in the slow test above.

## Migrations

Files are applied by name, each one a database does not have yet; an applied one may not change (checksum). Main's 4172 replaces the whole list of kinds. No number of block 18 can run after it on a new database, so the track's `1806` is gone and `platform/4174_retained_kinds.sql` holds the full list. This follows the earlier cases 2004 (T20E) and 3612 (TINB2). It is an exception to the number blocks, recorded in `docs/DECISIONS.md`. No other function or constraint is replaced by both sides.

Run with the real files, into empty databases that were dropped afterwards:

| Order | Applied | Check afterwards |
| --- | --- | --- |
| fresh | 297 files, 4172 before 4174 | all seven kinds, validated |
| main first | 290 files of main, then 7: 4174 and tenant 1800 to 1805 | the same |
| track first (with 1806) | 290 files of the track, then 8, 4174 the last of the platform's | the same |

The list: `audit`, `documents`, `documentfiles`, `adsfunds`, `adscharges`, `adsrefunds`, `ledgeraccounts`. `pg_dump -s` of the three databases is identical. `packages/db/test/migrate/retained-kinds.test.ts` keeps the fresh and the main-first order proven, the latter with registered files of main's kinds.

**A local database with registered files of kind `ledgeraccounts` refuses 4172** ("violated by some row"). This happened in the separate PostgreSQL: 24 rows left by earlier test runs were deleted from `platform.retained_archives` of its `erp_test`, then the migration passed. The shared test database may need the same before its migration:
`delete from platform.retained_archives where kind = 'ledgeraccounts'`. No hosted database can hold such rows.

## Tests (separate PostgreSQL, one or two files at a time, last run of each green)

- New: `kept-kinds.test.ts` 8 (the four kinds written, counted, certified, compared and expiring in one deletion; the older release's cursor), `retained-kinds.test.ts` 3.
- `server-admin/test/lifecycle`: ledger-accounts and export-pieces 19, refunds and documents 53, delete and line 142, line-pool and purge-late 13, procedures and settles 19, archive and export 27, deleted and runners 11, auto and alert-rules 31, `delete-all.slow` 1.
- advertising and delete-advertising 14; export-delete and delete-cancels 38; funds/deletion and restore/advertising-money 31.
- `db`: tenant-tables with `api-contract` contract.test 28; ads-funds-tables and ledger 409; migrate and check 24.
- Isolation: client-role and lifecycle 18, tables and client-functions 695, advertising-funds and kept-files 211, whole and restore/outside 19. Ledger: records 34, server roles and reader 80.
- Typecheck of db, api-contract, api-contract-admin, server, server-admin, config, records, ledger: no error. Biome on the touched files, `migrations.mjs`: passed.

## Still to run

- `pnpm verify`, K1, K4, browser suites; the remaining files of `server/test/ledger` and `server/test/advertising`; `stack.slow.test.ts`.
- An independent review: the merge changes what a deletion keeps.

## Plan changes needed

Not changed here, because the files belong to the coordinator:
- `autobuild/steps/t18l-checks.mjs`: `MIGRATIONS` names `1806_retained_ledger_accounts`; it has to be `4174_retained_kinds`, or the check `k4` stops.
- `autobuild/plan.json` (the K4 target and two file lists), `autobuild/SPEC.md`, `T18LS08c.md`, `T18LS20.md`, `T18LS25.md`, `NEEDS.md`: 1806 is now platform 4174. A further repair stays 1807, unless it changes the list of kinds.
