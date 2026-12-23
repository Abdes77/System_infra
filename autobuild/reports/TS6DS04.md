STATUS: BLOCKED

The code and tests of the step are complete. What is missing is a green full `pnpm verify`: three runs, all red. After
the last run every failure left is a 5 s, 10 s or 120 s limit. At least one of those tests fails here without this
change too (see Findings). There is no `Verify` line with exit 0 because no run exited 0.

**What unblocks it:** one full `pnpm verify` on a machine that is fast enough, or a decision about the tests in
Findings. No code of this step is known to need a change.

## Done when

- **`pnpm test packages/db/test/copy/bulk.test.ts` passes**: yes, 40 cases. Last command, after the last change: `pnpm
  test packages/db/test/copy packages/db/test/write-path/exports.test.ts`: `Test Files 5 passed (5), Tests 99 passed
  (99)`.
  - Every copied table equal, `skip` tables empty on the target (list taken from `MOVE_POLICIES`), neighbours in both
    databases unchanged.
  - Killed at every batch boundary, before and after the save, and started again: same rows and same counts. 8 groups
    of tables, 2 kinds of kill.
  - Exact: microseconds, BC dates, infinity, numerics beyond 2^53, NaN, all 256 byte values, JSON null beside SQL null,
    an array with NULL and `'NULL'`, a generated column, `command_log` with another column order on the target.
  - Stale holders for every second unique index in the catalog (whole, partial, nulls not distinct), read from the
    catalog, and a planted expression index: the catalog has none today.
  - Rate with the injected clock. Pause with a real `erp_client` backend at `maxActive = 0`: three pauses, nothing
    written, no transaction open, none after it ends.
- **`EXPLAIN` uses the primary key** for `records_v2` and `audit_log_v2`: yes. It also checks that a late position reads
  under 12 pages, so the scan starts at the position.
- **At most 30 s, no case over 5 s**: 15 s alone. In verify run 3 the reporter gave 26.9 s for the file, slowest case
  1.2 s. But in that run the file was marked failed: all 40 cases passed and the cleanup hook timed out (Findings).
- **Typecheck, lint, check pass**: yes, in all three verify runs. **`Verify: exit 0`: no.**
- Broken versions fail the tests (each put back): `tenant_id` in the row comparison, no nulls-not-distinct, a wrong
  last key, own role counted, no size limit, saved position ignored, no pause, no removal of holders.

## Findings

Full verify, all on this machine (4 cores), nothing else running:

| Run | Result | Failed because of this step | Other failures |
| --- | --- | --- | --- |
| 1 | exit 1, 2466 s | `exports.test.ts`: a helper method named `begin()` matched its scan for `.begin(`. Renamed; it opened no transaction. | `implies`, `prune-test-tenants`, `leak`, `offline` (2), `request-path`, KINB9 (8336 ms, limit 8000) |
| 2 | exit 1, 2448 s | `bulk.test.ts`: cases too heavy, over 5 s under load, and later cases failed with them. Made much lighter. | `ai-eval/builder` (3), `storage-default` (hook), KINB9 (8217 ms) |
| 3 | exit 1, 2499 s | `bulk.test.ts`: cleanup hook over 10 s; its cases passed | `builder` (3), `offline`, `request-path`, `prune-test-tenants`, `storage-default` (hook), `resolve-tenant-domain`, `online/0300_record_versions` |

Run 3 is the only full run of the final code. I did not start a fourth: tests this change cannot touch were red twice.

- **The same failures without this change.** `request-path`, `offline` and `ai-eval/builder` together, three times each
  way. With the change: 4, 3 and 4 failed of 47. With my files moved away: 5, 1 and 0 failed. The case "a locked tenant
  answers 402" took 5.0, 5.0 and 4.8 s without it (limit 5 s). Three runs each are too few to say the change makes no
  difference to load; no product code imports `copy/bulk.ts`.
- **The cleanup hook is not explained.** It is the `afterAll` of `packages/db/test/dated/scratch.ts` (drops the scratch
  databases). `storage-default.test.ts` has its own such hook and timed out in runs 2 and 3. The longest checkpoint in
  those minutes was 2 s, so that alone is not the cause. It passed in every run of the file alone.
- The other failures of run 3 passed when run in a small group, except `request-path`.
- The TS6DS03a verify was green in 1926 s; these took about 2,450 to 2,500 s. I did not find out why.

## What the reviewer should know

- `tenant_id` stays out of the keyset row comparison. With it PostgreSQL 16 starts at the tenant's first row for every
  batch and the copy becomes quadratic.
- A batch is read through a cursor, so its rows are of one moment; otherwise one batch could hold a unique value twice.
- `writeRows` takes a `CatalogTable` from the new `copiedTables(...)`, not a name, so no batch reads the catalog.
  `copyTable` and `copyTenant` answer `true` at the end and `false` when `signal` stopped them.
- Also exported for TS6DS05 and TS6DS06: `copiedTables`, `textColumns`, `keysetRead`, `TextRow`. `kit.ts` also gained
  `rowsByTable`, `rowsOf` and `sameTenant`.
- A column only on the source is not copied and gives no error here (design 2.19); the preflight refuses such a pair.

DECISIONS: TS6DS04: "the engine's own" backends are those of its role (`usename <> current_user`), because its lanes are several and their process ids change; other work of `erp_migrator` is therefore not counted.
DECISIONS: TS6DS04: the activity check is the first statement of a batch's read transaction, which ends before a pause; a transaction of its own cost four more round trips per batch.
DECISIONS: TS6DS04: the rate is kept per batch (a batch takes at least the time its rows may take), so it holds over all tables without shared state and saves up no burst.
DECISIONS: TS6DS04: `save` is also called at the end of each table, so `done` is right when the copy ends.

Deviations: none from the brief's outcome, except the missing green verify.

Skipped: none.

Existing code (rule 14): not searched, as the brief says.

No `vitest` process and no scratch database is left. `autobuild/state.json` was already modified when I started.
