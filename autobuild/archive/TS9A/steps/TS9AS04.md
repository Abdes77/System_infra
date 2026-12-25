# TS9AS04 · A local hot standby and the `test:replica` suite (KR1)

## Outcome

One suite proves the reporting copy against a real PostgreSQL hot standby, not only the stand-in
(`autobuild/SPEC.md` Q32.8, KR1; design part 32, 2.15):

- `pnpm db:replica start|stop|status` (`tools/db/replica.mjs`, plain Node like the other
  `tools/db/*.mjs`) makes a hot standby of the local cluster with `pg_basebackup -R -X stream` as
  the `postgres` system user over the local socket (the local `pg_hba.conf` allows `local
  replication all peer`), into `.tmp/replica`, and runs it on port 5434; `start` waits until it
  accepts connections and `pg_is_in_recovery()` is true; `stop` stops it (`pg_ctl stop -m fast`)
  and removes the folder, and leaves nothing running; both are safe to repeat. `status` prints
  exactly `replica: running on port 5434 (in recovery)` or `replica: not running`.
- `pnpm test:replica` starts the standby, runs `packages/db/test/reporting.replica.test.ts` with the
  standby's URL as the reporting copy (the `erp_client` URL of `.env.test` with port 5434 and
  `application_name=erp_reporting`, built at run time), and stops it in every case: pass, failure,
  error, Ctrl-C. Its exit code is vitest's.
- That file is excluded from the default `vitest` run, so `pnpm test` and `pnpm verify` skip nothing
  and need no standby.
- Suite `test:replica` (command `pnpm test:replica`, step `TS9AS04`) in `tools/accept/suites.json`.

Facts of this machine: the binaries of PostgreSQL 16 are in `/usr/lib/postgresql/16/bin`
(`pg_ctl` is not on the PATH); the cluster's configuration lives in `/etc/postgresql/16/main`, not in
the data folder, so the standby's folder needs its own minimal `postgresql.conf` (port 5434,
`hot_standby = on`, `listen_addresses = 'localhost'`, the socket folder, `hba_file` and
`ident_file` of the main cluster, a log file inside the folder). The folder must belong to
`postgres` with mode 0700; `.tmp/` is git-ignored (`tmp/` of the design is not, hence `.tmp/replica`).
The base backup copies the whole cluster: measure how long `start` takes here.

## The cases of `packages/db/test/reporting.replica.test.ts`

1. A read of `getTenantDb(tenant, 'client', { copy: 'reporting' })` runs on the standby:
   `select pg_is_in_recovery()` inside it is true and `tx.source` is `'reporting'`.
2. A write sent straight to the standby's URL (a connection opened by the test as `erp_client`) is
   refused by PostgreSQL with SQLSTATE `25006`.
3. A row written on the primary through `commitChange` (a handle without the option) is read through
   the option handle once `reportingState('main')` says usable with lag 0; poll it (clear the cache
   with `setReportingProbeForTests(null)` between polls) for at most 30 s.

## If the sandbox refuses

Exit 3 is only for a denial of the tools themselves: after `.tmp/replica` was created and given to
`postgres` (mode 0700), the operating system or the permission system denies `runuser` or
`pg_basebackup` (or the standby's `pg_ctl start`) itself (permission denied, not permitted, a
refused tool call). Then `replica.mjs` prints `replica: refused: <reason>` and exits 3, and
`pnpm test:replica` exits 3; quote the command's stderr word for word in your report. Your own
errors (a wrong path, a configuration the standby rejects, a timeout) are failures to repair, never
exit 3. Then, and only then: add the line of design section 8
"run `pnpm test:replica` on a machine with a local PostgreSQL 16 cluster" to section 9 of
`docs/HUMAN_TODO.md`, append `TS9AS04: the local standby could not run in this sandbox: <reason>`
to `docs/DECISIONS.md`, and say so in your report: KR1 is then recorded as not run, never as passed.
Any other failure is a failure to repair. Do not try another form of a refused command.

## What main already has: reuse it (a duplicate of existing code is a MUST finding for the reviewer)

- The opt-in exclusion of `vitest.config.ts` for slow tests (`skipSlow`, `ERP_SLOW_TESTS=1`, in the
  `exclude` list and in `nodeTestFiles`): add `*.replica.test.ts` the same way, collected only with
  `ERP_REPLICA_TESTS=1`, which `pnpm test:replica` sets. No second mechanism.
- `tools/db/lib.mjs`: `hasCommand` and the `runuser -u postgres` pattern of `psql` for commands run
  as `postgres`; `pg_ctlcluster 16 main start` for the primary.
- `reportingState`, `setReportingProbeForTests`, `@erp/db/testing` (TS9AS01): the test uses them.
- Rule 14 of `autobuild/RULES.md` (use existing code) applies to the process handling: one short
  look at installed packages first; most likely Node's `child_process` is all you need.

Append at the end of `docs/DECISIONS.md`:
`TS9AS04: reuse existing opt-in exclusion of vitest.config.ts (the ERP_SLOW_TESTS pattern) for *.replica.test.ts instead of port`;
`TS9AS04: reuse existing tools/db/lib.mjs (runuser as postgres, hasCommand) for pnpm db:replica instead of port`;
`TS9AS04: the standby folder is .tmp/replica, not tmp/replica (design 2.15), because .tmp/ is the repository's git-ignored scratch folder`.

## The acceptance time budget (CHAIN.md, "Room in the acceptance time budget")

The base backup copies the whole cluster, so measure it at its real size: first `pnpm perf:seed`
(repeat-safe; it seeds `erp_perf`, 2,000,000 records, skipped when its marker says done), then put
`du -sh` of the cluster's data folder (`/var/lib/postgresql/16/main`) and `df -h` of the disk in your
report. Measure `pnpm test:replica` three times; its suite timeout is at least 1.5 times the slowest wall
time, rounded up to ten seconds. The sum of the `timeout` of the suites without `extras` must stay
at most 12,600 s (`MAX_TOTAL_SECONDS` of `tools/accept/run.mjs`; about 11,580 s today). If it would
not fit, lower the timeouts of suites that run far under theirs (for example `kpi:k4`, 700 s, and
`kpi:k6`, 520 s, which ran 177 s and 132 s in `docs/acceptance/suites.json`): run each one you
lower, keep each new timeout at least 1.5 times its measured wall time, put the measurements in your
report and a DECISIONS line. Never raise a cap, never drop a suite, never change `minPassed`.

## Review

Opus at high. The reviewer checks: the standby is stopped and the folder removed after a pass, a
failure, an error and SIGINT (kill the test run once to see it); the refusal escape hatch (exit 3
only for a real denial; the reviewer runs `pnpm test:replica` itself); the vitest exclusion; each
lowered timeout against its measurement.

## Read

- `autobuild/SPEC.md` Q32.8; `docs/design/part-32.md` 2.15, section 8
- `tools/db/lib.mjs`, `tools/db/storage.mjs` (lines 1-40), `vitest.config.ts` lines 30-50 and 510-540
- `tools/accept/suites.json` (the shape of an entry), `tools/accept/run.mjs` lines 15-30
- `packages/db/test/reporting.test.ts` (TS9AS01: stand-in, tenants, helpers)

## Owns

- `tools/db/replica.mjs` (new), `package.json` (scripts `db:replica`, `test:replica`),
  `vitest.config.ts` (the exclusion only), `packages/db/test/reporting.replica.test.ts` (new),
  `tools/accept/suites.json` (the new entry; lowered timeouts only as above),
  `docs/DECISIONS.md` (lines at its end), `docs/HUMAN_TODO.md` (only the line above, only if refused)

## Do not change

Frozen files; `packages/db/src` (TS9AS01 and TS9AS02; report a defect there instead);
`packages/server`, `e2e`, `playwright.config.ts`, the cluster in `/etc/postgresql` (read only),
`minPassed` of any suite. Stop every server you start; never leave the standby running.

## Done when

- `pnpm verify` exits 0 within 1000 s (if near the limit, first
  `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`), with the standby stopped.
- `pnpm test:replica` exits 0 with the three cases passing (or exits 3 with the refusal recorded as
  above).
- Afterwards `pnpm db:replica status` prints `replica: not running` and nothing answers on port 5434.
- `pnpm test packages/db/test/reporting.replica.test.ts` without `ERP_REPLICA_TESTS` finds no test
  file.
- `tools/accept/suites.json` has the entry; the core total is at most 12,600 s (rechecked after the
  measurement); no `minPassed` changed; the report has the three measurements, the line
  `measured with erp_perf seeded`, the `du -sh` and `df -h` lines.
- `vitest list --filesOnly` with and without `ERP_REPLICA_TESTS=1` differ by exactly
  `packages/db/test/reporting.replica.test.ts` (the plan's check).

## Out of scope

The fallback and the retry (TS9AS02), the CSV export (TS9AS03), the K1 cases (TS9AS05), running the
suite inside the acceptance run (TS9AS08), documents (TS9AS09). No hosted database.
