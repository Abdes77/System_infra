STATUS: DONE

The saved patch `autobuild/failed/TS6DS04.patch` was applied with `git apply` and read against the brief. Nothing in it
needed a change: the three files are exactly as in the patch. The patch and its note are where they were.

Verify: exit 0
Verify time: 1756 s

One full run, on the final code: `Test Files 1502 passed | 26 skipped (1528)`, `Tests 57666 passed | 48 skipped (57714)`.
This step skips no test.

## Done when

- **`pnpm test packages/db/test/copy/bulk.test.ts` passes**: yes. `pnpm test packages/db/test/copy`: `Test Files 4 passed
  (4), Tests 92 passed (92)`, 40 of them in `bulk.test.ts`, which also passed in the full verify.
  - After `copyTenant` every copied table has rows and is equal on both sides; the `skip` tables (list taken from
    `MOVE_POLICIES`) have one row on the source and none on the target; the neighbours in both databases are unchanged.
  - Killed at every batch boundary, before and after the save, and started again: same rows and same counts
    (`batchRows: 2`, all copied tables in groups of 12).
  - Exact: microseconds, BC dates, infinity, numerics beyond 2^53, NaN, all 256 byte values, JSON null beside SQL null,
    an array with NULL and `'NULL'`, a generated column, `command_log` with another column order on the target.
  - Stale holders for every second unique index of the catalog (whole, partial, nulls not distinct), read from the
    catalog, and a planted expression index (the catalog has none among the copied tables; the kinds are the three above).
  - Rate with the injected clock. Pause with a real `erp_client` backend at `maxActive = 0`: three pauses of 1 s, nothing
    written during them, none after it ends.
- **`EXPLAIN` uses the primary key** for `tenant.records_v2` and `tenant.audit_log_v2`: yes, a case each. It also checks
  that a late position reads under 12 pages, so the scan starts at the position.
- **At most 30 s, no case over 5 s**: in the full verify the file took 13.5 s; its slowest case took 0.8 s.
- **Typecheck, lint and check pass**: `pnpm typecheck ok in 101.8 s`, `pnpm lint ok in 7.7 s`, `pnpm check ok in 106.2 s`,
  all inside the verify above.

## Findings

- **The cleanup hook did not overrun.** The log has no "Hook timed out". The reporter does not show the time of a hook.
  The file took 13.5 s with its hooks and its 40 cases 9.6 s, so all hooks together (making the two databases and seeding
  them, and the `afterAll` of `dated/scratch.ts`) took at most about 3.9 s. `storage-default.test.ts` passed too.
- The tests that were red in the old container all passed here, with no limit changed.

## What the reviewer should know

- `tenant_id` stays out of the keyset row comparison. With it PostgreSQL 16 starts at the tenant's first row for every
  batch and the copy becomes quadratic.
- A batch is read through a cursor, so its rows are of one moment; otherwise one batch could hold a unique value twice.
- `writeRows` takes a `CatalogTable` from the new `copiedTables(...)`, not a name, so no batch reads the catalog.
  `copyTable` and `copyTenant` answer `true` at the end and `false` when `signal` stopped them.
- Also exported for TS6DS05 and TS6DS06: `copiedTables`, `textColumns`, `keysetRead`, `TextRow`. `kit.ts` also gained
  `rowsByTable`, `rowsOf` and `sameTenant`.
- A column only on the source is not copied and gives no error here (design 2.19); the preflight refuses such a pair.
- The first builder reports that broken versions of the code failed the tests (`tenant_id` in the row comparison, no
  nulls-not-distinct, a wrong last key, own role counted, no size limit, saved position ignored, no pause, no removal of
  holders). I did not repeat that.

DECISIONS: TS6DS04: "the engine's own" backends are those of its role (`usename <> current_user`), because its lanes are several and their process ids change; other work of `erp_migrator` is therefore not counted.
DECISIONS: TS6DS04: the activity check is the first statement of a batch's read transaction, which ends before a pause; a transaction of its own cost four more round trips per batch.
DECISIONS: TS6DS04: the rate is kept per batch (a batch takes at least the time its rows may take), so it holds over all tables without shared state and saves up no burst.
DECISIONS: TS6DS04: `save` is also called at the end of each table, so `done` is right when the copy ends.

Deviations: `writeRows(tx, table, rows)` and `copyTable` take `table` as a `CatalogTable`, not as a name (see above).

Skipped: none.

Existing code (rule 14): not searched, as the brief says.

After the run `ps -ef | grep -c "[v]itest"` prints 0 and no scratch database is left. `autobuild/state.json` was already
modified, and the old report already removed from the tree, when I started.
