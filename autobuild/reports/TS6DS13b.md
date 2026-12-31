STATUS: DONE

# TS6DS13b: a move of 1,000,000 records meets its targets

Part 2 of 3 of step TS6DS13c, on 31 December 2026 (UTC), on the code after the merge of `main` (c2f01ddd71). The full size was run once and
met every target. **Repairs: none needed.** Nothing in `packages/`, `tools/` or a test was changed. The full verify, the review and the line for it
belong to `TS6DS13c.md`.

## The readings, 1,000,000 records

`KDB_STEP=TS6DS13b pnpm kpi:move --gate --log`, exit 0, 1,272.5 s in all (14:14:59 to 14:36:12). Nothing else ran beside it.

| | Reading | Target |
| --- | --- | --- |
| KDB5 | 0 differing of 9,038,322 rows in 18 tables; other tenants 0 of 410 rows; 17,609 stored writes, 0 lost, 0 wrong; 100 refused, 0 of them there | met |
| KDB6 | read-only for 27.2 s; no table copied again in the window | met (at most 300 s) |
| KDB7 | 0 failed of 39,288 requests of the other tenants, 38,888 of them during the move; moving tenant 0 failed of 13,751 reads and of 5,893 writes | met |

774 rows written on the target after the switch are left out of the comparison of KDB5, as 13a defined it.

| Part | Time |
| --- | --- |
| Bulk copy | 461.2 s, 9,213,479 rows, 19,978 a second: the engine's own limit of 20,000 sets it |
| Rounds | 2, the one in the window included (23,614 and 24,116 rows) |
| Window | 27.2 s: last round 3.4 s, verification 23.8 s (88%); the switch is the small rest |
| Old slice deleted during the move | 100,000 rows of `command_log` and 100,000 of `jobs_done`, before the first round |

The online pass before the window copied parts of seven tables again (`audit_log_v2`, `record_versions`, `records_v2`, `command_log`, `outbox_v2`, `jobs_done`,
`search_index`). The verification in the window found nothing left to copy.

**Seen beside it, not changed:** that online pass was the second longest part, about 6 minutes (between 770 and 1,160 s of the log, whose lines come every
30 s), while the tenant worked as usual. A check of all tables takes about 20 s, so most of it was copying again. Probable cause, not measured: a
difference copies its whole bucket again, and some thousand writes and the deleted slice, spread by hash over at most 1,024 buckets, touch most of
them, at 20,000 rows a second. It costs no target anything.

**The machine:** 4 CPUs (Intel Xeon), 16 GB memory, no swap, PostgreSQL 16.16, Node 22.24.0; source, target, platform, API, worker and load all on it.
Of the disk 10.2 GB was used at most, of 57 GB free; at least 13.1 GB of memory stayed available.
**This PostgreSQL runs with `fsync`, `full_page_writes` and `synchronous_commit` off** (its configuration file, for tests; `shared_buffers` 128 MB,
`max_wal_size` 1 GB). It was so before this step.

## The estimate beside the real window

| | Seconds | To the real 27.2 s |
| --- | --- | --- |
| `estimateWindow`, five times | 45.9, 45.0, 45.7, 45.4, 45.7 | 1.7 times |
| What `db:move` prints | "about 1 min" | 2.2 times, by rounding up |

The command prints whole minutes only, so the seconds come from a script of its own, outside the repository: the same seed of 1,000,000 records, the
same functions, **after the run and without the load**. Compared in seconds, the estimate is within the factor of two, and `plan.ts` stays (line in
`docs/DECISIONS.md`). 30 s of it are the fixed floor for the last round and the switch, which took 3.4 s here; the check was reckoned at 15 to 16 s and
took 23.8 s. The two errors partly cancel. In the same script `verifyTenant` alone took 19.5 and 19.4 s, with the source on both sides.
For a small tenant the floor decides: at 100,000 records at least 30 s against 3.0 s. The announced time is 1 minute either way, its lowest value.

## Before it: 100,000 records

`pnpm kpi:move --gate --records 100000`, exit 0, 227.1 s: 0 differing of 904,080 rows, 2,317 stored writes with 0 lost; window 3.0 s of at most 60 s (verification
2.5 s); bulk 46.4 s, 19,859 rows a second; 0 failed of 5,094 requests. `autobuild/kpi.json` was saved before it and put back after it.

## Done when

| Command | Exit | Result |
| --- | --- | --- |
| `KDB_STEP=TS6DS13b pnpm kpi:move --gate --log` | 0 | above; three rows in `docs/KPI_LOG.md` |
| `node tools/checks/kpi-log.mjs KDB5`, `KDB6`, `KDB7` | 0, 0, 0 | a row for each |
| `autobuild/kpi.json` | | the full reading, measured 14:34:38, after the commit `TS6DS13c: 13a built` (13:39:38); byte for byte the same after the tests |
| `pnpm typecheck`, `pnpm lint`, `pnpm check`, at the same time | 0, 0, 0 | 64 of 64, all from the cache; 61 warnings; 49 checks, 314 fixtures |
| the tests below, one run, 251 s | 0 | 141 files, 4,991 passed |

`pnpm test packages/db/test/copy packages/db/test/hosting packages/db/test/write-path packages/db/test/contract packages/server-admin/test/coverage.test.ts packages/i18n
tools/checks tools/test tools/kpi/test`. Of the 738 cases of `copy` the slowest took 3.8 s, of the 73 of `hosting` 0.5 s: none over 5 s. Seven cases over
5 s are elsewhere, none of them touched here: four in `tools/kpi/test/revenue`, one each in `totals`, `k1` and `tools/test/shard-split`.

After the last run: no vitest and no process of this step left; the databases of `multi` are migrated.

## Not proven

- Times with a durable disk: with `fsync` on, or on a hosted database, writing is slower. The window is mostly reading, but its last round, the
  bulk copy and the catch-up write.
- Two databases on two servers, with a network between them: here both are on one server and share its CPUs.
- The estimate in seconds at the moment of the run, under its load: only its rounded minute was printed there.
- One run at full size, so nothing is said about how much the 27.2 s vary.
- Records of the seed's shape: 1,000,000 of one type, one version each, no files.

Deviations:
- The seconds of the estimate were measured beside the command, not by it: its output belongs to 13a.
- Rule 14: nothing was searched for and no code was written.

Skipped: none.
