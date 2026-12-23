STATUS: DONE

# TS7AS01 · Private PostgreSQL clusters and a migrated pair for the standby tests

Files: `tools/standby/pg-local.mjs` (new), `tools/standby/test/support.ts` (new),
`tools/standby/test/pg-local.test.ts` (new, fast), `tools/standby/test/pg-local.slow.test.ts` (new),
`docs/DECISIONS.md` (three lines at its end).

## Done when

- `pnpm verify` exits 0. Ran in the background with its output in `.tmp/verify.log`:
  `Test Files 927 passed | 17 skipped (944)`, `Tests 33497 passed | 30 skipped`,
  `verify: pnpm test ok in 894.5 s`, `verify: ok in 894.7 s`, exit 0.
- `ERP_SLOW_TESTS=1 pnpm test tools/standby/test/pg-local.slow.test.ts` passes twice in a row. I ran it
  four times in all, the last two after the last edit to the file. Every run gave `Tests 10 passed (10)`
  in 7.1 to 7.3 s (`Duration 7.19s`, `7.17s`, `7.07s`). After each run `pgrep -fa '[.]tmp/standby/'`
  printed nothing and `ls -A .tmp/standby` printed nothing. The same checks after verify also printed nothing.
- `pnpm test tools/standby/test/pg-local.test.ts` gives `Tests 5 passed (5)`.
- `pnpm test tools/test/vitest-projects.test.ts` gives `Tests 45 passed (45)`. No slow file runs in verify:
  the verify log has only `tools/standby/test/pg-local.test.ts`.
- `docs/DECISIONS.md` has the reuse line (`TS7AS01: reuse existing roles ... of tools/db/lib.mjs instead of port`)
  and the CI line (`TS7AS01 (Q31.2, CI): ...`). A third line records the extra settings of the private clusters.
- Wall time and the cost to verify:
  - The slow file takes about 7.2 s of wall time: two clusters migrated in parallel, three more clusters,
    and one child-process cluster.
  - The fast file adds about 0.09 s to verify (`tools/standby/test/pg-local.test.ts (5 tests) 87ms`).
  - Verify as a whole took 894.7 s. That is under the 1,000 s limit but above the brief's figure of about 800 s.
    The increase does not come from this step.

## What the slow test proves

- Two clusters run at the same time on different ports, and neither uses 5432.
- Each data folder has mode 0700 and belongs to `postgres` when the process is root.
- The settings are `wal_level=logical`, `max_replication_slots=10`, `max_wal_senders=10` and `listen_addresses=127.0.0.1`.
- The six `erp_*` roles have the attributes of design 2.3, and their `pg_*` memberships were checked through `pg_auth_members`.
- On database `erp`, the owner is `erp_migrator` and `erp_replicator` has `CREATE`.
- A wrong password over TCP is refused with `28P01`.
- `meta.schema_migrations` (kind, name, checksum) is the same on both sides, with both platform and tenant files.
- Every `url()` connects as its role, and the four setup roles use the local passwords.
- `primaryEnv`, `standbyEnv` and `standbyVars` have the right shape.
- `kill()` makes connections fail. A later `startCluster` leaves a killed cluster alone when its owner is alive, and `restart()` brings it back on the same port.
- `stop()` removes the folder, after `kill()` too, and can be called twice.
- A cluster whose owner was a child process ended by SIGKILL, with its server still running, is stopped and removed by the next `startCluster`. Afterwards its postmaster pid is gone and its port refuses connections.
- The shared cluster's `pg_postmaster_start_time()` is the same at the end of the file as at the start.

## Existing code first (rule 14)

What I searched and what I used:
- Installed packages: no `embedded-postgres`, `pg-test-util`, testcontainers or similar package is installed.
- npm: `embedded-postgres` (MIT) downloads its own PostgreSQL binaries as platform packages. Design 2.11 does not allow a downloaded server; it requires the system's PostgreSQL 16 found through `PG_BINDIR`.
- npm: `pg-test-util` (MIT) only administers a server that already runs.
- Result: I wrote the small launcher. From main I reused `roles`, `hasCommand`, `literal` and `root` of `tools/db/lib.mjs`, `migrate()` of `@erp/db`, and the `postgres` client that the repository already uses (DECISIONS line).

## Interfaces as built (for later steps)

**`findBinDir(env, { pgConfigBindir, defaultDir })`**
- The second argument lets a test supply its own candidates.
- The error message names `PG_BINDIR`, `pg_config --bindir` and `the default folder <dir>`, and gives the reason each candidate failed.

**`startCluster({ passwords, binDir })`**
- `passwords` accepts `erp_*` names or short names.
- It resolves to `{ port, dir, url, createDatabase, query, stop, kill, restart }`.
- `query(db, sql)` runs as superuser `postgres` over the socket, using simple protocol so multi-statement text works, and returns the rows.

**Other exports**
- `stopAll()`, `sweep()`, `waitFor()` (a throw counts as "not yet"; the timeout message names the label and the last error), `startPair({ passwords, log })`.
- Also exported: `envOf(cluster, db)`, `pidAlive`, `ROLE_NAMES`, `STANDBY_TMP`, `DEFAULT_BINDIR`.

**`support.ts`**
- `usePair(options)` and `useCluster(options)` each return a getter function.
- `PAIR_START_MS` and `CLUSTER_START_MS` are the hook timeouts.

## Deviations

- Extra server settings: `fsync=off` and `shared_buffers=32MB`, plus `--no-sync --locale=C -E UTF8 -U postgres` for initdb. All are recorded in DECISIONS.
  - The data is throwaway, and `kill()` is a crash of the server, not of the machine, so nothing is lost.
  - These settings do not change anything the tests check.
- The superuser is `postgres` whether or not the process is root.
- Leftover folders:
  - A folder without an owner file counts as a leftover only after 60 s, because another worker may still be creating it.
  - A zombie pid, or a pid whose start time differs from the owner file's (`/proc/<pid>/stat`), counts as dead.
- Lazy import: `startPair` imports `migrate.ts` inside the function, not at the top of the file. This lets `startCluster` run under plain `node`; the slow test's orphan-owner child uses it that way.

## Skipped

- Live checks: none. The step needs no account.
- The runner-image readme for Q31.2 could not be read: `gh api repos/actions/runner-images/...` answered that GitHub access to that repository is not enabled for this session. The CI line in DECISIONS says so, and it was never a reason to block.

## UI deferred

None.
