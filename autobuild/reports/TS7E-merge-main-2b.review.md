REVIEW: PASS

Independent review (docs/REQUIREMENTS.md section 12, tenant and region isolation) of the repairs after `TS7E-merge-main-2.review.md`: `git diff c17e04f3a..ef6576cf2` (commits 03b32cf3b, ef6576cf2), branch `ts7e-merge-main-2`. The reviewer saw neither the merge nor the repairs being made and judged the code before the author's section "Repairs after the review".

No way was found by which a process opens a database, a credential or a job of another region, or an unknown one, through the new path. No finding must be repaired; findings 1 to 3 are low, 4 to 6 are notes.

## Findings

### 1. LOW: the second seam that names databases, the option `databases` of `startWorker`, still passes `region-sweeps`
- Where: `tools/checks/region-sweeps.mjs:33-35`, `packages/jobs/src/worker.ts:131` and `:241-243`; the text `docs/HOWTO.md:857`.
- Sequence: a later production caller writes `startWorker({ databases: async () => ['na1'] })` in `apps/worker`; the worker opens that queue whatever its region, exactly as with `databaseIds`, and `pnpm check` is green (tried on a temporary tree: the line passes, `databaseIds` beside it is refused). No such caller exists today. It was so before the repair.
- Smallest repair: refuse the key `databases:` inside a call of `startWorker`, or rename the seam to a name the check can hold (`databaseIdsNow`); until then one clause in HOWTO that `databases` is not looked for.

### 2. LOW: two ids that differ only in case are judged differently by the row and by the list
- Where: `packages/db/src/registry.ts:294` (`regionWithoutList`) with `packages/db/migrations/platform/3113_database_region.sql:20-24` (`order by d.id limit 1`: the first) against `registry.ts:178-181` (the list: the last one read wins).
- Sequence, tried: rows `DUPA` in `eu` and `dupa` in `na`, the EU's environment names `dupa`. List read: `WrongRegionError`. List refused: the row answers `eu` and the database opens. With the regions swapped the two answers are swapped too, so neither order is the right one.
- Reach: only with two such rows, which no command makes and only staff SQL by hand can: the open finding TS7B-F6. The database opened is the one the environment itself names.
- Smallest repair: none here; TS7B-F6's proposed check on `platform.databases.id` closes both. Add this sequence to that finding.

### 3. LOW: three sentences say a little more than the code does
- `docs/DECISIONS.md:13243`: "the check `region-sweeps` excepts no list of databases"; it excepts `dispatchDatabaseIds` for `packages/jobs/src/testing.ts`, as it did before. Say "no further list".
- `docs/ARCHITECTURE.md:5356`: "in every other case the guard refuses"; a region already remembered goes on, and while the platform function does not exist yet (42883) a named database counts as `eu` (unchanged, `registry.ts:319-327`). Say "for a database it does not know yet" and name the upgrade.
- `packages/db/src/registry.ts:15-16` and `:81-82`: "once a list named it", "the lists named"; the row is remembered as well.

### 4. NOTE: the row is not shared between callers
`registry.ts:294` asks one row per waiting call. Tried: 50 reads at once in a new process with a refused list make 2 list queries and 45 row queries (the platform pool has 4 connections), then none, because the region is remembered. While the row is refused too, each call costs one list and one row query (10 calls: 10 and 10); before, one. There is no loop of its own: nothing retries inside the guard, and the worker asks every 5 s. No storm. If wanted: share the running row query per key.

### 5. NOTE: a dedicated database the environment names gets the pool of a shared one
With a refused list its kind is unknown, so `kindNow` (`packages/db/src/tenant-db.ts:233`) opens 10 connections instead of 3 for as long as that pool lives. It was so for a retired one. `main` is shared, so production is not concerned.

### 6. NOTE: a code of the driver that looks like a SQLSTATE
`E2BIG` has five characters with a digit and passes `isPlatformAnswer` (`registry.ts:279`). No socket read gives it, and nothing depends on it: the condition only decides whether the row is asked, never what the region is.

## The questions

1. **`databaseRegion`.** The region always comes from the platform: every way through `regionWithoutList` returns a row's region or throws the list's error, and `assertServedRegion` judges it as before.
   - Regional (`na`), served elsewhere (`ca`) and unfit `APP_REGION`: refused, no row asked. No `APP_REGION` is the EU, as everywhere. Staff (role `admin`) never asks the guard. No tool calls it.
   - A database the environment does not name (so every sealed credential) is refused before the row; `databaseUrl` is reached only after the guard. Jobs: `servesQueueDatabase` and `localDatabaseIds` go through the same function; `queueDatabases`, which decides before a credential is read, is unchanged.
   - Retired: its row's region, as with a list that is read. Unknown: refused with the list's error, stricter than with a list that is read (there it counts as `eu`). Moved: a tenant's move is judged by `hosting.enter`, not here.
   - Cache: a row's region is remembered without an expiry, like a listed one. It cannot outlive a change: `databases_region_fixed` (3111) and `databases_id_fixed` (3114) refuse the update and `erp_admin` may not delete (3113); only the migrator could. A failure or a missing row is not remembered (tried).
   - Codes, each tried with a row in `eu`, one in `na`, none, and an id not named: 57P01, 57P03, 08006, 08P01, 53300, 28P01, 42501, 57014, XX000: `main` opens by its row, `na1` is `WrongRegionError`, the other two get the list's error. 42883 keeps the old rule of the upgrade. `ECONNREFUSED`, `EPIPE`, `CONNECTION_CLOSED`, `TIMEOUT`, no code: refused, no row asked. After a 57P01 or a class 08 the row is a second question to the same platform; if it does not answer, it is refused.
2. `git diff f91b68c12 -- packages/jobs/test/registry-databases.test.ts` and `git diff 1e8676ba1 -- packages/db/test/regions/guard.test.ts` are both empty. The new cases bite; seven rules were taken out one by one, table below. The staff case guards an older rule and was not tried.
3. `region-sweeps` is stricter in every respect: no name, folder or file kind left it, and the exception of `testing.ts` is the same one name. Each of the seven new exceptions and the old one is needed: with any one removed the check fails on that file. What `expire-job.ts` is given does meet `guardRegion` (`expireFeed`, `tenant-db.ts:700`).
4. `skippedAloud` and both phases of `another region` go red without their rule. `TS7EmergeMain1.review.md` is byte for byte `TS7E-merge-main-1.review.md`, and that review did read the hash of the line (6b2ee369). THREAT_MODEL RG-2, the DECISIONS lines and the worker's 5 s and 60 s in ARCHITECTURE (`worker.ts:417`) say what the code does, but for finding 3. `tenancy.md` 4.1 holds as it stands: refused before any connection is opened.
5. Nothing else changed: 15 files, the only product code is `registry.ts`. No test loosened (the refactor in `other-region.test.ts` runs the same context), no `skip`, `only`, `todo`, time limit or cap changed.

## What was run (worktree `/home/user/ts7e-merge`; every temporary change removed, `git status` clean before this file)

| Run | Exit | Result |
|---|---|---|
| `pnpm test` guard-refused-list, guard, registry-databases | 0 | 3 files, 61 passed |
| temporary probe file (codes, 50 at once, both refused, twins), removed | 0 | 20 passed, answers above |
| guard-refused-list and guard with a rule of `registry.ts` taken out: a missing row counts as `eu` | 1 | 2 failed |
| the same: an id not named is asked | 1 | 2 failed |
| the same: a regional deployment asks | 1 | 3 failed (`na`, `ca`, `garbage`) |
| the same: no SQLSTATE condition | 1 | 5 failed |
| the same: the row not remembered | 1 | 3 failed |
| the same: the row's own error thrown | 1 | 1 failed |
| the same: `eu` assumed instead of the row | 1 | 3 failed |
| `line.test.ts`, `other-region.test.ts` with both rules of server-admin taken out | 1 | 5 failed, the three new assertions among them |
| `pnpm test packages/server-admin/test/lifecycle` | 0 | 16 files, 273 passed |
| `pnpm test packages/db/test/regions packages/db/test/registry packages/jobs/test packages/server/test/regions` | 0 | 61 files, 746 passed, 3 skipped |
| `region-sweeps.mjs` as it is; with each exception removed (8 runs) | 0; 1 each | |
| `pnpm check`; `node tools/checks/frozen.mjs --reviewed` | 0; 0 | 232 fixtures of 42 checks; 54 frozen files |
| `pnpm typecheck` (from the cache); `pnpm lint` | 0; 0 | 53 tasks; warnings only |

## Not checked

- The full `pnpm verify`, `kpi:`, the browser suites, the contract and isolation suites the author lists (`pnpm test:contract`): not run here.
- A real loss of the connection between list and row, and anything against Neon or its pooler: the codes were given to the list by a mock; the row was asked of a local database.
- A row query that hangs: read only; it waits as every platform query does.
- The merge itself and the parts the first review already judged.
