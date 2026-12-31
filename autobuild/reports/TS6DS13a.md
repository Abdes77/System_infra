STATUS: DONE

# TS6DS13a: the command that measures a move

Part 1 of 3 of step TS6DS13c. Two agents worked on it: the **builder** wrote the command and its tests and stopped before this report
(his results are from `autobuild/handoff/TS6D/HANDOVER.md`), the **finisher** (this report, 31 December 2026) proved what was open and
changed no code. The full verify, the review and the line for it belong to `TS6DS13c.md`.

## Built

- `tools/kpi/move.mjs`: the run and the verdicts. `tools/kpi/move-run.ts`: the workspaces, the old slice, the comparison of rows.
  `tools/kpi/move-load.mjs`: the load of `tools/rehearse/load.mjs` as a child, with the ledger.
- `package.json` (`kpi:move`), `tools/kpi/lib.mjs` (`moveTargets`), `tools/perf/seed.ts` (`seedTenant` takes its database, region and plan as
  parameters; `seedHistory`).
- Tests: `tools/kpi/test/move.test.ts`, `tools/kpi/test/move-compare.test.ts`, `tools/perf/test/seed-tenant.test.ts`. Six lines in
  `docs/DECISIONS.md`.

## Done when

All by the finisher on the final code, unless a line says otherwise.

| Item | Command | Result |
| --- | --- | --- |
| Verdicts for planted results | `pnpm test tools/kpi/test/move.test.ts tools/perf/test` | exit 0, 11 files, 101 tests |
| The gate at 20,000 | `pnpm kpi:move --gate --records 20000` | exit 0 in 217 s (builder: exit 0, twice) |
| Databases migrated and empty | row counts of every table of `platform`, `tenant`, `jobs`; `pnpm db:migrate --target multi` | only the rows of the migrations and the registered `b`, no tenant; `ok, 0 file(s) applied` |
| No process left | `ps -ef` for the API, worker, `db:move`, migrator, `kpi:move`, vitest | none |
| The copy tests after the runs | `pnpm test packages/db/test/copy` | exit 0, 24 files, 734 tests |
| Static checks | `pnpm typecheck`, `pnpm lint`, `pnpm check` | exit 0, 0, 0 |
| Tests of reviewed lists | `pnpm test packages/db/test/write-path packages/db/test/contract packages/server-admin/test/coverage.test.ts packages/i18n tools/checks tools/test tools/kpi/test tools/perf/test` | exit 0, 108 files, 3,896 tests |

Each planted result of the brief has its case in `move.test.ts`: a differing row, a lost write, a refused write that is there, 301 s at full
size and 61 s at a small one, a write refused outside the window, a failed read of a tenant that stays, 4,999 requests.

The readings at 20,000 records:

| | Builder, in `autobuild/kpi.json` | Finisher |
| --- | --- | --- |
| KDB5 | 0 differing of 181,264 rows; other tenants 0 of 410; 2,316 stored writes, 0 lost, 0 wrong; 6 refused, 0 there | 0 of 181,110; 0 of 414; 2,319, 0, 0; 2 refused, 0 there |
| KDB6 | 1.9 s of at most 60 s | 0.9 s of at most 60 s, verification 80% of it; bulk 9.5 s, 19,419 rows a second |
| KDB7 | 0 failed of 5,092, 1,063 of them during the move | 0 failed of 5,091, 846 of them during the move |

`autobuild/kpi.json` was saved before the finisher's runs and put back: it holds the builder's reading, unchanged (same SHA-256).

## Two proofs that were open (finisher)

**It refuses to start beside a test run.** `pnpm test packages/db/test/copy` detached, and after its line `global setup: ok`
`pnpm kpi:move --records 1000`: exit 1 in 0.6 s with `kpi:move: a test run uses the databases of target multi; nothing was changed`. The
test run was still at work then and ended green (exit 0, 734 tests). The oids of the three databases and `autobuild/kpi.json` were the
same before and after.
The row counts were not all the same: five small differences (one plan, one tenant, two rows of `jobs.due`, one outbox row, one role row).
To tell whose they were, the refusal was run again with the lock of a test run held by an idle session, so that nobody wrote: exit 1, the
same text, and every row count, oid and `kpi.json` the same. So the differences are the writes of the running tests.

**SIGTERM inside the read-only window.** `pnpm kpi:move --gate --records 20000`, SIGTERM to its process 9 ms after the server's clock said
the window had begun (`state` `read_only`, `read_only_ended_at` null). The move gave the window up 46 ms later (`ready`, `stopped`, "the
tenant works on main"). Exit 143 about 3 s after the signal, no process left, the three databases migrated and without a tenant,
`autobuild/kpi.json` and `docs/KPI_LOG.md` unchanged. One try, early in the window; not tried during the verification or the switch.

SIGTERM in the bulk copy (builder): exit 143 after 5 s, no process left, databases empty.

No code had to change for either.

## Repaired on the way (builder)

- `tools/perf/seed.ts`: all history tables share one time.
- `tools/kpi/move-run.ts`: the comparison leaves out a record's row only when the ledger wrote that record, and after the switch.
- `tools/kpi/move.mjs`: a promise that was not awaited; the text of KDB7 says how many requests the move itself saw.

## Not proven

- The full size: 1,000,000 records and the 300 s window belong to TS6DS13b.
- At 20,000 records most requests of KDB7 fall before or after the move, because the move is short; the reading says how many.

Seen beside it, not changed: `pnpm test packages/db/test/copy` leaves one plan row and a few rows of `jobs.due` in the databases of `multi`.
`kpi:move` drops them, and the tests passed again after it.

Deviations:
- Three files that "Owns" does not name: `move-run.ts` (needs the product's TypeScript modules after the environment is set), `move-load.mjs`
  (a child, so that a busy parent does not slow the load) and `move-compare.test.ts` (needs a database).
- The targets are `moveTargets`, not entries of `targets`; the window is announced half a day ahead and opened with `--now`; the old slice goes
  as soon as its two tables are copied. Reasons in `docs/DECISIONS.md`.
- Rule 14: the finisher searched nothing and wrote no code; the handover names no search of the builder. The load generator and the seed
  statements are the repository's own, reused.

Skipped: none.
