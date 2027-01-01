STATUS: DONE

Verify: exit 0
Verify time: 1818 s

One full run on the final code: `Test Files 1505 passed | 26 skipped (1531)`, `Tests 57747 passed | 48 skipped (57795)`;
typecheck, lint and check ok in the same run. This step skips no test.

## Done when

- **`pnpm test packages/db/test/copy/verify.test.ts packages/db/test/copy/engine.test.ts` passes**: yes,
  `Tests 34 passed (34)` (31 + 3), alone and in the full verify.
  - Equal sides: no bucket differs in any copied table, each with rows, beside neighbours that only one side has. Case
    "have no bucket that differs, in every copied table, beside neighbours".
  - Planted on the target for `rt_sample` (record), `notifications` (append) and `integration_connections` (whole): a
    missing row, an extra row, a changed value, one microsecond, JSON null for SQL null. Each is found in exactly the
    bucket the test computes itself from the text of the key, then repaired; a neighbour's row stays as it was.
  - Two rows of one bucket that swap their values are found (count and total of the column stay the same).
  - `rt_sample` with another column order on the target verifies equal, and a changed value in the moved column is found.
  - A trigger `enable always` that spoils one row again: `ok: false`, `rounds: 3`, the table and its bucket named.
  - 64 and 1,024 buckets, chosen by the side with more rows (`manyRows` is the parameter). `tenantSums` of the tenant do
    not change when neighbours get rows.
  - Also: every copied table with different rows on both sides repaired in one round; a repair killed after each of its
    six commits, then found and finished by the next check; a stop signal; a lost lane.
- **The engine as a whole**: `engine.test.ts`. Bulk copy, writes through the record store and `commitChange`, a round, more
  writes, a `final` round, then `verifyAndRepair` answers `{ ok: true, rounds: 0, repaired: [], differing: [] }`. A second
  case makes changes no round sees (a deleted `append` row, a notification marked unread, a row with an old id): exactly
  those two tables are repaired.
- **At most four connections per side**: yes. With eight lanes offered on each side, four transactions are open at most and
  lanes five to eight are never used.
- **Two files at most 30 s, no case over 5 s**: in the full verify 8.7 s and 5.1 s; slowest cases 2.2 s and 2.7 s.
- **typecheck, lint and check pass**: in the verify above.

## Findings

- **The old-statistics trap was real in the repair.** Measured with 300,000 rows of a tenant and statistics from before it
  came:
  - A delete by a range of the key used another index and read all rows of the tenant for each batch. Now one pass lists
    the addresses of the rows (`ctid`) in a cursor on the server, and each batch deletes by address.
  - The batch read on `record_index_v2` read and sorted all remaining rows for each batch. `readTable` in `bulk.ts` now
    switches sorting off for its read, so it follows the primary key.
  - The test "… reads by its key and deletes by address, with old statistics" explains the real statements. It fails when
    either setting is taken out (I tried both).
- **For TS6DS07a and TS6DS07b: a repair rewrites whole buckets, as the brief asks.** When a daily clean-up deleted more than
  a few thousand scattered rows of a big table, nearly every bucket differs and the online pass copies nearly the whole
  table again, at the rate of `throttle` (default 20,000 rows a second). Pass a `throttle` for the window.
- **The check itself has no throttle.** The online pass reads every row of the tenant on four lanes of the source.
- **`bytea_output` is not among the settings of `session.ts`.** If two databases had different values, tables with `bytea`
  columns would differ after every repair and the window would be given up; no wrong copy could pass. The PostgreSQL
  default is the same everywhere, so I left it. I did not test it.

## What the reviewer should know

- `verifyTable` reads each side once, always with 1,024 buckets, and adds them up to 64 when the table is small. The number
  of buckets depends on the count, so counting first would have read every table twice.
- "Largest first" is by bytes on disk of the smaller side (whole table, all parts), not by the tenant's rows: it needs no
  read of the rows and no statistics. It only decides the order.
- `verifyTable`, `verifyTenant` and `repairBuckets` take a `CatalogTable` from `copiedTables`, like `copyTable`.
- When one lane fails or `signal` stops the check, `verifyTenant` rejects only after all lanes are free again.
- Repairs run one after the other on the first lane of each side, so the rate of `throttle` holds.
- A column only one side has is not compared; the preflight refuses such a pair (`columns_differ`).
- `rows` of a check is the count of the source. `rowHashSql` is exported too, for the timed sample of TS6DS08a.

DECISIONS: TS6DS06: each side is read once with 1,024 buckets, which are added up to 64 for a table up to the limit, because a count before it would read every table twice.
DECISIONS: TS6DS06: the largest table first goes by the bytes on disk of the smaller side, because it costs no read and does not depend on statistics.
DECISIONS: TS6DS06: a repair deletes rows by their address from a list made in one pass, because every other delete can read all rows of the tenant per batch when the target's statistics are old.
DECISIONS: TS6DS06: `verifyTenant`, `repairBuckets` and `verifyAndRepair` reject with the signal's reason when they are stopped, because a partial answer could be read as "equal".

Deviations:
- `packages/db/src/copy/bulk.ts` (TS6DS04) changed, outside "Owns": one statement in the read transaction of `readTable`
  (above). It applies to the bulk copy and the rounds too; their tests pass unchanged.
- The differing buckets of a table are repaired together in one pass, not bucket by bucket: no index knows the bucket of a
  row, so each bucket alone would cost a pass over the tenant's rows.

Skipped: none.

Existing code (rule 14): not searched; this is platform-specific.

After the run `ps -ef | grep -c "[v]itest"` prints 0 and no scratch database of this step is left. `autobuild/state.json` was
already modified when I started; I did not touch it.
