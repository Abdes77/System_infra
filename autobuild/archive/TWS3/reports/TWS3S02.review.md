No changes needed. This review changed nothing outside `autobuild/`.

Changed frozen file, read and accepted by this review:

- `docs/contracts/tenancy.md` (clause 5.1, one more named exception: `insertBeacon(db, rows)`)

No file under the brief's "Do not change" was touched by the step or by this review.

## Checked by running

**As `erp_client`, in SQL on `erp_test`, all rolled back.** Each of these was refused:

- a consent changed, deleted, truncated, deleted by `merge`; its trigger switched off; `session_replication_role` set;
- `site_beacons` truncated;
- a visitor with the neighbour's site (foreign key), and one with the neighbour's tenant (row security);
- a token hash or a country with a line break behind it.

With no tenant set, 0 rows are read. `erp_client` and `erp_admin` are not members of `erp_migrator`, so the way the triggers leave open for the purge is not theirs. All six tables have row security, forced, and select, insert, update and delete for the two app roles and nothing more. The two new functions are `security invoker`, can be executed by `erp_migrator` alone, and read no row: no function of this step sees more than one company.

**The tests tried against broken code**, put back each time:

| Broken | Result |
| --- | --- |
| the look at `marketing` taken out | 3 cases fail |
| `for share` taken out | 4 fail |
| the order of the ids taken out | 2 fail (the deadlock case, and the next one, on the cap) |
| a second function that calls `runWriteTransaction` in write-path.ts, not exported from the entry | exports.test.ts fails |

**Commands.**

- First list of "Done when": 17 files, 1,689 tests passed. Second list: 24 files, 291 passed.
- `migrations.mjs`, `feature-keys.mjs`, `frozen.mjs`: exit 0. `verify.mjs --only typecheck`, `--only lint`, `--only check`: ok. The test setup's migration applies 0 files.
- `packages/server-admin/test/restore`, `packages/server-admin/test/lifecycle`, `packages/server/test/sites`, `packages/server/test/isolation/sites.test.ts` and `packages/db/test/sites-tables.test.ts` together, three times: **once red, twice green** (92 files, 1,488 tests). The red one was `packages/server-admin/test/restore/api-keys.test.ts`, whose one test did not run, so it failed outside the test, probably in its `beforeAll`. **The cause is not known**: my filter had thrown the message away, and it did not come back. Alone and with its folder (30 files, 272 tests) it passes. It names no table of this step. If the gate shows it, keep its message.

Not run: `pnpm verify` (left to the orchestrator), the browser suites, `pnpm test:split`, the KPIs.

## Checked by reading

- **Registrations** against the migration files: `TENANT_TABLES`, the Drizzle definitions, the row factories, the rights, the export columns. Columns, checks and kinds of restore agree; `token_hash` is left out of the export with its reason, `site_beacons` is `transient`.
- **Texts without a limit**: none. Every text and json column has a length, a pattern, a closed list or a limit of bytes. The limit of `source` holds the longest text in the widest writing, so a hostile address is no database error.
- **`insertBeacon`**: nothing in `packages/*/src` or `apps` calls it yet, as the brief wants. The tenant is the transaction's and not the row's; a row's other members are dropped; the statement is constant; errors name the member and not the value.
- **The clause against the code**, word for word: true. It locks the visitors its rows name for share, inserts at most 500 rows into one table, and writes no audit row, event, pointer or feed row. Beyond the sentence, PostgreSQL itself takes its usual key lock on the site's row for the foreign key. No writer in `packages/server/src/sites` or the 45xx migrations takes `for update` on that row, so nothing waits for it.
- **Deviations of the builder**: `on_request` for `company` is right, `no-crm-code` does refuse that word in strings of the source. The `RangeError` for an empty list and the four more indexes are sound. A consent can be added with an old `at`; a real one can still be neither changed nor deleted early.

## For the chain session

None of these is a fault of this step.

- `company` is stored as `on_request`: "Contracts" (`takeBack`), Q45.301, Q45.312 and S11 still have the old word.
- Clause 5.1: the sentence after the new exception, "From part 11 on they act on the event", means the three outbox functions, and now stands behind `insertBeacon`. The brief fixed the place and allowed no other word. S17 reads the clause again and could put the names in.
- "At most 25 hours" in the clause becomes true with the cleaning of S11. Until then nothing writes the table and `sites.tracking` is off.
- S09: `counted` holds 65,536 bytes. That is enough for `countedPerVisit: 200`, so the fold has to stop at that number before it writes: a row above the limit would fail the whole change, with up to 1,000 page views, again and again.
- The comment at `runWriteTransaction` in `packages/db/src/tenant-db.ts` says that only `commitChange` calls it. That was not true before this step either; left as it is.

Verify: exit 0, code 991230422aa5941b, 3756 s, 2027-01-01 02:52 UTC, 1 commands of the brief
