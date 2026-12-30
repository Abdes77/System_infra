# T16C, merge 8 (587cf98e51: track cb078489a5, main 37dc321c4c): review

**Verdict: the merge is right. No code correction needed.** One thing has to be done on the local test database
before anything runs there on the merged tree (1); three small text corrections (2 to 4).

## Findings

1. **Before the next run on this machine (not a fault of the code): `erp_test` cannot be migrated.** It has `1605`,
   not `4172`, and five rows of kind `stockledger` in `platform.retained_archives`, left by tests of the track today.
   `packages/db/migrations/platform/4172_retained_ads.sql:5-8` validates a list without `stockledger`, so it stops with
   23514 (shown on a database of my own: the track's migrations, one such row, then the merged ones; without the row all
   apply). The global setup migrates before it deletes old rows, and `tools/db/prune-test-tenants.mjs` does not name
   this table, so I expect every vitest run on `erp_test` to fail in its setup. Remedy: with no run on it, delete these five
   rows, or drop `erp_test` and let the setup make it anew. I did neither: other worktrees were using this server.
   A database that never had `1605` is not concerned; `1605` was never in `main`.
2. **Small.** `docs/ARCHITECTURE.md:4240` ends "so do those of a table marked `books`, as the three of advertising
   money are": the stock ledger is one too since this merge. Add "and the stock ledger".
3. **Small.** `docs/KPI_LOG.md:3414`: an empty line between main's rows and ours, in neither parent; it cuts the
   Markdown table, so the three T16CS17 rows no longer show as rows. Remove it. `kpi-log.mjs` reads them all the same.
4. **Notes that still say platform `1605`** (to be corrected later, as announced): `autobuild/steps/T16CS21.md:13` and
   `:49` (the second is the `Deploy:` text, the one that matters most), `autobuild/steps/WAITS.md:81`,
   `autobuild/steps/T16CS02b.md:24` and `:79` (ranges that include it), `autobuild/plan.json:17` and `:91` (the KPI
   target). No code, test or document under `docs/` depends on it; `docs/DECISIONS.md` names it only to say what
   became of it. Older reports stay as they are.

## The questions

- **Migration, new database and main's database:** both end with the same seven kinds (`audit`, `documents`,
  `documentfiles`, `adsfunds`, `adscharges`, `adsrefunds`, `stockledger`). Tried on databases of my own, since dropped:
  new, 298 files in name order; main's 290 files, then the 8 of the track.
- **Number outside the block:** no problem. The migrator sorts by name and applies what is missing;
  `tools/checks/migrations.mjs` knows no blocks. No branch known here has another `4179`; the spec of TADX leaves
  4172 to 4179 free and TADO begins at 4180. On those branches only `1517`, `1605`, `4172` and `4179` set this check.
- **`books: true`:** right. The posted moves are kept by `documents.ts` with `countedFrom`; without `books` the entries
  would go earlier than the moves they explain. The years count from the entry's `created_at`, as the moves' do from
  `posted_at`. I did not check in the posting code that both always fall in the same year.
- **Deletion:** `rt_stock_entry` goes the same way as the three advertising tables: written in `retain`, its standing
  read before the first row and compared in the closing transaction. Waits for refunds or advertising money, and
  changed rows, start a new pass over all four tables. Entries never change, so `created_at` as `changed` is enough: a
  new entry changes the count and the sum. Settling the money does not touch the stock tables.
- **Entries wanted by main's news:** none missing found. Export columns, restore kinds, the lists of procedures, jobs,
  client functions and feature keys hold both sides.
- **Counts of `tenant-tables.test.ts`, worked out from base, track and main:** restore 65+4+0 = 69, keep 76+0+4 = 80
  (75 without the five counted elsewhere), guard 7+3+0 = 10, counter 2, transient 9. They agree with the test and the list.
- **DECISIONS and KPI_LOG, by script:** main's text whole and first; nothing lost or doubled. Only differences: the line
  edited on purpose, two new lines of the merge, and the empty line of finding 3.

## Ran

In `/home/user/t16c-verify`, `--maxWorkers=1`, server on 5432, but with `ERP_TEST_ENV=split` (the repository's three
separate test databases), because of finding 1. So these tests have **not** run on `erp_test`.

- 11 files, 151 tests passed: lifecycle `stock-ledger` and `advertising`, `tenant-tables`, `export-secrets`,
  `client-functions`, `jobs/accounts`, `ads-connectors`, `gate`, `delete-advertising`, contract (api-contract),
  `templates`.
- 5 files, 111 tests passed: lifecycle `alert-rules` and `procedures`, `ads-funds-tables`, `no-record-data`,
  `advertising/funds/deletion`.
- No failure, none on time. Other worktrees ran tests on the machine meanwhile.

**Not run:** the contract test that reads `client-role.extras.json`, lifecycle `delete` and `documents`, typecheck,
lint, check, frozen, `pnpm verify`.

## Read

The merge against its automatic form, both sides of the four conflicts, `retained.ts`, `kept-tables.ts`,
`open-funds.ts`, the retain and closing parts of `delete.ts`, `countedFrom` in `documents.ts`, migrations 1517, 4172 and
4179, the migrator's file order, `migrations.mjs`, the test setup, main's changes to the shared lists. TADY's own code
was not reviewed. The worktree's HEAD also holds the later commits; the four run files were left to the track.
