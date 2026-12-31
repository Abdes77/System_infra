STATUS: DONE

TS9AS04: a local hot standby (`pnpm db:replica start|stop|status`, `tools/db/replica.mjs`) and the `test:replica` suite (KR1). The standby ran in this sandbox; nothing was refused, so there is no exit 3.

## Done when

1. **`pnpm verify` exits 0 within 1000 s, with the standby stopped.**
   - First run (standby stopped): `verify: pnpm typecheck ok in 79.2 s`, `pnpm lint ok in 3.3 s`, `pnpm check ok in 59.2 s`, `verify: pnpm test ok in 976.6 s`, `verify: ok in 976.7 s`, exit 0 in 977 s.
   - That was close to the limit, so I ran `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` (`deleted 64, failed 0`) and a second verify. It ended in 930 s with one failure that has nothing to do with this step: `packages/server/test/settings-module/resolver.test.ts > ignores rows written behind the store's back` checks that the log does not contain `'999'`. The random module name of that run was `read_8999703a07_1`, and it contains `999`. Run on its own the file passes (8/8). The file is under `packages/server` (do not change), so I left it as it is. It is listed below as a flaky test for its owners.
   - Both runs happened with `erp_perf` seeded (2,000,000 records), which makes the cluster 6.3 GB. That is likely why they took longer than the 665 s recorded before.
2. **`pnpm test:replica` exits 0 with the three cases passing.** The last run:
   ```
   replica: started in 5.9 s
   replica: running on port 5434 (in recovery)
         Tests  3 passed (3)
   replica: stopped
   exit 0
   ```
   The three cases in `packages/db/test/reporting.replica.test.ts`:
   - The reporting read sees `pg_is_in_recovery()` true, with `source 'reporting'` and `application_name=erp_reporting`. The same read without the option sees false.
   - An `insert` sent straight to the standby URL as `erp_client` is refused with `code '25006'`.
   - A `commitChange` on the primary (a `user_roles` row plus its outbox row) is read through the option handle once `reportingState('main')` is usable with lag 0. The test polls with `setReportingProbeForTests(null)` between polls, for at most 30 s.
3. **Afterwards nothing runs.** `pnpm db:replica status` printed `replica: not running`. `pg_isready -h localhost -p 5434` printed `localhost:5434 - no response` (exit 2). `.tmp/replica` is gone.
4. **The default run skips the file.** `pnpm test packages/db/test/reporting.replica.test.ts` without `ERP_REPLICA_TESTS` printed `No test files found, exiting with code 1`. The exclude list shows `**/*.replica.test.{ts,tsx}`.
5. **`vitest list --filesOnly` with and without `ERP_REPLICA_TESTS=1`.** Both lists were sorted first, because vitest prints files in a different order each time. `diff <(sort l0.txt) <(sort l1.txt)` shows exactly one line: `> [node-isolated] packages/db/test/reporting.replica.test.ts` (961 lines against 962).
6. **Suite entry and time budget.**
   - `tools/accept/suites.json` has `{"id":"test:replica","command":"pnpm test:replica","step":"TS9AS04","timeout":120}`.
   - After the measurement, `node -e` over the list gives: core total **11,580 s** (cap 12,600 s); core plus extras **16,200 s** (cap 16,200 s). No `minPassed` was changed.
   - `pnpm exec vitest run tools/accept tools/test/vitest-projects.test.ts` passes 81/81.

### Measurements
measured with erp_perf seeded

- `pnpm perf:seed`: `perf:seed: done in 196 s` (big tenant 2,000,000/2,000,000).
- `du -sh /var/lib/postgresql/16/main` gave `6.3G	/var/lib/postgresql/16/main`.
- `df -h /var/lib/postgresql/16/main` gave `/dev/vda        252G   18G   52G  26% /`.
- `pnpm test:replica`, three runs, all exit 0 with 3/3 passing. Wall times were 10.5 s, 9.5 s and 8.2 s; `start` alone took 5.9 s, 4.8 s and 4.1 s.
  - The slowest run is 10.5 s. 1.5 times that, rounded up to ten seconds, gives a minimum of 20 s.
  - I set the timeout to 120 s to leave room for a base backup of 6.3 GB when the page cache is cold.
- The extras total (core plus extras) was already exactly at its 16,200 s cap (`tools/accept/test/accept.test.ts` checks it), so adding 120 s meant lowering another suite. I lowered **`kpi:k6` from 520 s to 400 s**:
  - Measured here: `pnpm kpi:k6` exit 0, wall 142.1 s (`K6: navigation p95 75.1 ms ... shell 299.57 kB gzip ...; target met`).
  - It took 131.8 s in `docs/acceptance/suites.json`.
  - 400 s is at least 1.5 times 142.1 s (213 s). There is a DECISIONS line for it.
  - That measurement also appended its usual K6 row to `docs/KPI_LOG.md` and updated `autobuild/kpi.json`.

### Stop in every case (also checked by hand)
- **Pass:** the runs above end with `replica: stopped`.
- **Failure:** in an early run, while `perf:seed` was writing, case 3 hit vitest's 5 s default limit. The suite exited 1 and the standby was still stopped and its folder removed. After that I gave cases 1 and 3 a limit of 45 s (30 s catch-up plus 15 s).
- **Error and SIGINT during the base backup:** a Ctrl-C to the process group gave `replica: pg_basebackup failed: Interrupt`. The folder was removed and nothing answered on 5434.
- **SIGINT during vitest:**
  - `kill -INT <node pid>` gave `replica: stopped`, exit 130.
  - A Ctrl-C to the pnpm process group during vitest gave `replica: stopped` and `ELIFECYCLE`.
  - Each time, `status` then printed `not running` and `.tmp/replica` was gone.
- **SIGTERM to pnpm alone:** pnpm exits without passing the signal on, but the runner keeps going, finishes and stops the standby.
- **Limit:** the acceptance runner's SIGKILL 5 s after SIGTERM could cut the stop short. If that happens, the next `start` or `stop` removes what was left.

## Deviations
- **`pnpm test:replica` is `node tools/db/replica.mjs test [vitest options]`.** This is a fourth command of the same file, so the start, the vitest run and the stop share one process and its signal handlers. The brief lists only start, stop and status.
- **`tools/db/lib.mjs` (not in Owns):** the `runuser -u postgres` command line of `psql` became a shared, exported `asPostgres(cmd, args)`. `psql` and `replica.mjs` both use it, so the pattern exists once and is not copied.
- **`tools/test/vitest-projects.test.ts` (not in Owns):** I added one assertion: `nodeTestFiles()` holds no `*.replica.test.ts`. It sits next to the existing slow-test assertion and proves the exclusion.
- **The standby's own `postgresql.conf`:**
  - It has what the brief lists: port 5434, `listen_addresses='localhost'`, the socket in `.tmp/replica` itself, `hot_standby=on`, and the main cluster's `hba_file` and `ident_file`.
  - The log is `log/replica.log` inside the folder, plus `startup.log` for what `pg_ctl -l` writes.
  - It also sets `fsync = off` (the copy is thrown away) and copies the five settings a hot standby needs at least as high as the primary.
  - `pg_basebackup` also gets `-c fast --no-sync`.
- **Exit 3:** it is given only when the tool itself is refused: EACCES/EPERM when starting it, SIGSYS, or a `runuser:` line saying permission denied or not permitted.
- **An accidental acceptance run:** I started `node tools/accept/run.mjs --help`, expecting help text, but it began an acceptance run (verify, then the e2e suite). I stopped it and its process group within about two minutes. It had overwritten `docs/acceptance/suites.json`, which I restored byte for byte from HEAD (`git show HEAD:docs/acceptance/suites.json`). No servers were left running. It left a git-ignored scratch folder, `.tmp/inbox-e2e`.
- **Rule 14:** I looked only at what is installed. Node's `child_process` and `util.parseEnv` cover the process handling and `.env.test`; no package was added.
- **Flaky test, for its owners:** `packages/server/test/settings-module/resolver.test.ts` fails whenever the random module name contains `999`.
- **No UI** (nothing for `autobuild/UI_DEFERRED.md`).

## Skipped
None. The live standby check ran here; no `docs/HUMAN_TODO.md` line was needed.
