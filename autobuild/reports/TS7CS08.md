STATUS: DONE

# TS7CS08 · The job workers and the files as targets of the switch-over

`node autobuild/steps/ts7c-checks.mjs ready early` passed before the work (TS6A and TS7A are here).

## Done when

- `node autobuild/steps/ts7c-checks.mjs tests tools/standby/test/targets.test.ts:18 tools/standby/test/hosting.test.ts tools/standby/test/switch.test.ts tools/standby/test/no-leak.test.ts tools/standby/test/no-leak.slow.test.ts tools/rehearse/test/standby.test.ts`
  printed `ts7c tests: ok, 195 test(s) of 6 file(s) passed, none skipped`.
- Full `pnpm verify`: `Test Files 1574 passed | 26 skipped (1600)`, `Tests 59965 passed | 48 skipped (60013)`.

Verify: exit 0 in 1479 s

- `docs/DECISIONS.md` ends with five `- TS7CS08: ...` lines: values that may be missing and why, a planned switch asks for them, two worker targets, no health address for a manual target, `erp_dispatch` refused outside `DISPATCH_*`.

## What changed

- `tools/standby/targets.json`: `client` and `admin` get the optional files group; new `worker` and `worker-staff` (manual, optional, `eu`, no health address).
- `tools/standby/hosting.mjs`: `checkTargets` knows `optional`, `optionalVariables` and the missing `healthUrl`; `prepareHosting` takes `mode`, `noWorkers`, `region` and answers `leftOut`; `healthStage` records `none` without an address.
- `tools/standby/switch.mjs`: `--no-workers`; the plan and the report print the left-out lines; the health line of a worker.
- Tests: new `targets.test.ts`; in `hosting.test.ts` the committed-list case names four targets (same assertions on the first two) and its planned runs get `--no-workers`; the same option in `no-leak.test.ts` (one call) and `no-leak.slow.test.ts` (one call).

Rule 14: no search (the brief says so).

Deviations:
- `switch.mjs` has one change beyond the owned places, needed to record what was left out: the state file's `hosting` stage gets a field `leftOut`. It is kept beside `result`, which stays keyed by target with the driver's outcome only (an existing case compares `result.client` exactly).
- `--no-workers` is not kept in the state file, so `--resume` of a planned switch needs it again; without it the resume is refused and the message names the option. TS7CS14 (runbook) should say so: `docs/RUNBOOK.md` was not among this step's files.

Skipped: none.
