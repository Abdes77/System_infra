STATUS: DONE

# TS6DS08b: the command `pnpm db:move`, and the whole move in one run

## Built
- `packages/db/src/move-schedule.ts`: `scheduleTenantMove`, `rescheduleTenantMove`, `MoveProblem` (exported from `@erp/db`);
  `moveProblems` and `openOperations` by path only. The preflight now takes its open operations from there.
- `tools/db/move.mjs` (`db:move`): `schedule`, `plan`, `run --id`, `run --watch`, `abort`, `list`, `drain`.
- `tools/db/move-watch.mjs`: the order of `run --watch`, one piece of work a turn.
- Repair in the engine: the check of an online pass reads a large table in ranges of 100,000 rows and looks at its signal
  between them (`verify.ts`, option `rangeRows`). The check in the window is unchanged. 300,000 records, measured once
  by hand: 1.26 s whole, 1.39 s in ranges.

## Done when
1. `pnpm test packages/db/test/copy tools/db/test/move.test.ts packages/db/test/write-path`: exit 0, `Test Files 28 passed
   (28)`, `Tests 724 passed (724)`. After it `tools/db/**` and `move.test.ts` changed once more (two cases added);
   `move.test.ts` alone then: 44 of 44; all of it is in the full verify below. No case over 5 s: in that verify this
   step's slowest took 3,836 ms ("keeps both windows ..."), the slowest of the folder too.
   - `schedule.test.ts` (21 cases): each code; four schedules at once give one move; a reschedule too soon; a drain's
     spread, its warning, who is left.
   - As a child process: `schedule` stores the minutes, `plan` and `list`; `run --now`, then a drain of the jobs of `b` runs the
     tenant's open event there; `abort`; a usage error of each command; `SIGTERM` during the copy under `--watch`, then
     a second run that goes on from the saved batch.
   - `run --watch`, in the test's process with the real engine, a turned clock and short waits: each case the brief names,
     and a platform database that goes away in the middle of the switch.
   - After every case all output and every stored `error` is searched for `postgres://`, a password and `v1.`.
   - Cases that drain, watch or change the registry run on `scratchMulti()`.
2. Typecheck, lint and check: exit 0, on their own before the last edits and inside the full verify.

Verify: exit 0
Verify time: 2364 s

`Test Files 2394 passed | 34 skipped`, `Tests 97573 passed | 63 skipped`. `ps -ef | grep -c "[v]itest"`: 0 afterwards.

Findings:
- This was the second full verify. The first, on the same tree, ended with exit 1 after 2,261 s: two cases of
  `packages/records/test/totals-tenant-parallel.test.ts` ("keeps the other tenant out of a total by choice / by month that
  runs with parallel workers", `expected 0 to be greater than or equal to 1`). It is on the brief's list of known red; this
  change does not touch it. That file alone: 6 of 6. Nothing was changed between the two runs.
- A new time given in the moment a runner opens the window may come too late: the runner has read the old time, and the
  window opens at that one, which was announced. Not repaired.
- A tenant's own save that does not end also holds up giving up its window, because both need the tenant's lock. It ends
  with that transaction. Seen in a test, engine of TS6DS07b, not changed.

Existing code: platform-specific (move engine, registry, tenant isolation); nothing was searched for. The command line is
read by Node's `parseArgs`, as in `databases.mjs`. Nothing was copied.

Deviations:
- The watch has a file of its own, `tools/db/move-watch.mjs`, which the brief does not list.
- Two changes in `packages/db/test/copy/kit.ts`: `seeWorker` taken out of `addMove`, and no send delay in the proxy of
  `cutAtSwitch` (each short statement waited about 40 ms).
- `rescheduleTenantMove` answers a wrong state with a new code, `not_reschedulable`.
- `target_full` and `target_not_empty` also count open moves on their way to the target.
- The watch also makes rounds for a `ready` move whose window is over 15 minutes away, after copies and minutes.
- The watch also leaves `window_missed` and `notice_missing` to a person: only a new time ends them.
- A drain has no `--notice-hours`: it refuses a `--start` less than 48 hours ahead before it changes anything.
- Each of the last four, the ranges and the check of the roles' URLs has its reason in `docs/DECISIONS.md`, but the drain's.

Skipped: none. Nothing ran against a hosted database, and no `docs/HUMAN_TODO.md` entry is needed.

Plan changes needed:
- TS6DS11a: `hasFiles` is a boolean, asked before the call; the staff member goes in as `staffId`. `moves.reschedule` maps
  `too_soon` to `VALIDATION` and `not_reschedulable` to `CONFLICT`. The command has no reschedule, so `moves.reschedule` is the
  only way to a new time.
- TS6DS11b: the restore and deletion check of the preflight and of `scheduleTenantMove` is one function, `openOperations` in
  `packages/db/src/move-schedule.ts`; the lock on the tenant's row belongs before `moveProblems` in `scheduleTenantMove`.
- TS6DS11c: the closed list also needs `window_missed` and `notice_missing`; their text says that the move needs a new time.
- TS6DS11d: the wait of a cleaning for an archive run must answer `at` (as `later` does) with a code that is not in
  `NEEDS_PERSON` of `tools/db/move-watch.mjs`, or the watch leaves that move alone.
- TS6DS13b: a change of the check has two forms to look at, whole (window) and in ranges (online pass).
- TS6DS16: read `tools/db/move-watch.mjs` too. The runbook names the codes the watch leaves alone, that `run --id` or a new time
  ends that, `--lead-hours`, and the 48 hours of a drain.
- TS6DS10b, TS6DS10c, TS6DS10d, TS6DS12, TS6DS13a, TS6DS13c, TS6DS14, TS6DS15: none.
