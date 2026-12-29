# TS7AS01 review

No changes needed.

What I checked:

- Brief against `tools/standby/pg-local.mjs`.
  - `findBinDir` checks candidates in order and rejects a major version other than 16. Its error names `PG_BINDIR`, `pg_config --bindir` and the default folder.
  - The owner file is written before `initdb`.
  - As root, everything runs through `runuser -u postgres`, and the data folder is owned by postgres with mode 0700.
  - `initdb` gets `--auth-local=trust --auth-host=scram-sha-256`.
  - A failed bind is retried up to 5 times.
  - Settings: `listen_addresses`, `wal_level=logical`, the slot and sender limits, and the socket and log in the cluster's folder.
  - Roles: the attributes and passwords of `pnpm db:setup` (checked against `tools/db/setup.mjs` and `lib.mjs`), plus `erp_replicator` and `erp_backup` with the union of design 2.3. `erp_migrator` is in `pg_signal_backend`.
  - `createDatabase` makes `erp_migrator` the owner and grants `CREATE` to `erp_replicator`.
  - `url()` covers the six roles.
  - `kill()`, `restart()` and `stop()`: `stop()` is idempotent and also works after `kill()`.
  - `stopAll()` and the synchronous exit handler work.
  - The sweep touches only folders whose owner is dead (pid plus start time). `isServerOf` makes sure it never signals a reused pid.
  - `waitFor` works as specified.
  - `startPair`: cleanup after a half-way failure, `migrate({ env, log })` with an explicit env (`commandEnv` does not merge `process.env`), and `primaryEnv`, `standbyEnv` and `standbyVars` as in design 4.1.
- Security.
  - Passwords are quoted with `literal` and database names with `quoteIdent`.
  - The superuser socket sits in a 0700 folder.
  - TCP is 127.0.0.1 only, with scram.
  - No credential value is committed: the local passwords are the existing `tools/db/lib.mjs` ones, and the others are generated at run time.
- Tests.
  - The fast file uses injected candidates and starts nothing.
  - The slow file covers every item the brief lists, against real servers. It reads `pg_roles` and `pg_auth_members`, gets `28P01` on a wrong password, and compares `meta.schema_migrations` on the two sides. It also checks kill/restart/stop, the dead-owner orphan made by a SIGKILLed child, and that a killed cluster of a live owner survives. No weakening.
- Scope and records.
  - Only the owned files and new lines at the end of `docs/DECISIONS.md` (the reuse line and the CI line) were changed.
  - No frozen contract file was changed.
  - Nothing was copied, so `THIRD_PARTY.md` has nothing to add.
  - No other implementation of a private-cluster launcher exists in main.
- Commands run.
  - `ERP_SLOW_TESTS=1 pnpm test tools/standby/test/pg-local.slow.test.ts` twice: 10/10 passed each time, 7.4 s and 7.3 s. After each run, `pgrep -fa '[.]tmp/standby/'` and `ls -A .tmp/standby` printed nothing.
  - `pnpm test tools/standby/test/pg-local.test.ts tools/test/vitest-projects.test.ts`: 50/50 passed.
  - `pnpm verify`, in the background with its output in `.tmp/verify.log`: `verify: ok in 824.8 s`, exit 0. Afterwards no cluster process or folder was left.

Minor note, no change made:

- In `startCluster`, if `postgresIds()` or `chownSync` throws (root, but no `postgres` OS user), the new folder is not removed right away.
- `stopAll()`, the exit handler or the next sweep removes it later.
- This only happens on a misconfigured machine, and no test can provoke it here.
