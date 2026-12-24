STATUS: DONE

Model: Sonnet 5.6

The second, complete acceptance run of the track. Every reading is at target.

## Done when

### 1. Full verify

`pnpm verify`, in the background, nothing beside it, on commit 59fb0e9e3:

Verify: exit 0 in 1054 s

Test files: 1512 passed, 28 skipped (1540). Tests: 57897 passed, 50 skipped (57947). The log ends `verify: ok in 1053.7 s`. No code or test changed after it. It is over the limit of 1,000 s (`autobuild/FINDINGS.md` TSCH2-09b-1).

### 2. Accept command

`K4_STEP=TSCH2S09b pnpm accept:run --only test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`, run once, exit 0 (the background task ended with 0; `--strict` exits 1 on any fail). `docs/acceptance/suites.json`:

| Suite | Result | Wall time / limit |
| --- | --- | --- |
| test:e2e | pass (190 passed, 0 failed, 0 flaky) | 1960.4 s / 2400 s |
| check:selftest | pass (203 fixtures of 37 checks) | 25 s / 60 s |
| kpi:k1 | pass | 154 s / 240 s |
| kpi:k2 | pass | 42 s / 100 s |
| kpi:k4 | pass | 185.9 s / 340 s |
| frozen:reviewed | pass | 0.7 s / 30 s |
| e2e-gate:reviewed | pass | 0 s / 30 s |

No suite was stopped by its time limit. The `verify` entry in that file is old (21 December); this step does not run that suite, as the brief says.

- **K1** (target 0 leaks): `0 leaks (2564 cases, 0 failed; tenant tables covered 98 of 98; tenant procedures covered 229 of 229; tenant jobs covered 50 of 50)`. All are covered, so `schedule_calendars`, `schedule_offers`, the four `schedule.calendars.*` procedures and the job `schedule.calendars.sync` are too. `TSCH2 attack 1` to `26` each passed in the verify run's JSON report (`packages/server/test/isolation/schedule.test.ts`, 43 of 43). Met.
- **K2** (target 100 %): `100% (13003 of 13003 matrix cases pass, 0 fail)`. Met.
- **K4**: `0 failed of 5112 requests` (60/s over 85 s; p50 15 ms, p95 151 ms); old browser session kept working; 1534 jobs events, 0 lost, 0 run twice; held back and applied under load: `3730_schedule_calendars`, `3731_schedule_holds_caller`, `3732_schedule_offers`, `3733_schedule_holds_caller_idx` (release before: main at 6befe96fab74). No further `373x` file. Met.

### 3, 4 and 6. KS3, KS4, KS5, diffs, checks

Run one after the other, after the accept run:

- TSCH2-KS3: `pnpm test packages/server/test/schedule/ai-tools.test.ts`, exit 0, 20 of 20. Met.
- TSCH2-KS4: `pnpm test packages/server/test/schedule/calendars.test.ts`, exit 0, 44 of 44. Met.
- TSCH2-KS5: `pnpm test packages/server/test/schedule/booking-callers.test.ts`, exit 0, 50 of 50. Met.
- `git diff --quiet origin/main...HEAD -- e2e`: exit 0.
- `git diff --quiet origin/main...HEAD -- apps ':!apps/admin/src/routes/connectors.tsx' packages/blocks packages/blocks-staff packages/ui packages/builder`: exit 0. The excluded file is also equal to `origin/main`'s (4258035c0). The clone is not shallow; merge base 6befe96fab74.
- `node tools/checks/frozen.mjs --reviewed`: `frozen ok: 53 frozen files match the manifest and are reviewed`, exit 0.
- `node tools/checks/findings.mjs --schema`: `findings ok`, exit 0. The track's findings F-3730, F-3731 and F-3732 are all `low`; none at high.

## 5. GitHub e2e run

`main`, latest `ci` run 51431917616 at 84d043c3e: completed `success`; jobs `static`, `tests (1)` to `(3)`, `e2e`, `verify`, `migrate`, `deploy` all `success`. The one before (51422894438, 4258035c0): `e2e` success, `tests (2)` and so `verify` failed. These are runs of `main`, not of this branch.

## 7. FABLE_OWED reading (not a gate)

TSCH2S08a: `Model: fable`. TSCH2S08b: `Model: fable`. Neither ran on Opus, so `autobuild/FABLE_OWED.md` needs no row for them, and it has none.

## 8. Requirement lines

All named files passed in this step's verify run.

- Q37.50: `packages/server/test/schedule/google-calendar.test.ts` (17) and `microsoft-calendar.test.ts` (19), with `packages/scheduling/test/calendars-google.test.ts` (4) and `calendars-microsoft.test.ts` (3). Fakes only; no live call.
- Q37.51: `packages/db/test/schedule-calendars.test.ts` (12).
- Q37.52: `packages/server/test/schedule/calendars.test.ts` (44); the whole flow once per vendor in `packages/server/test/schedule/calendars-flow.test.ts` (11).
- Q37.53: `packages/server/test/schedule/ai-tools.test.ts` (20) and `ai-prompt.test.ts` (7); `calendars-flow.test.ts`.
- Q37.54: `packages/server/test/procedures/schedule-calendars.test.ts` (23); `calendars-flow.test.ts`.
- Q37.55: `packages/server/test/isolation/schedule.test.ts`, `TSCH2 attack 1` to `26`.
- Q37.56: the two empty diffs of item 4 (no screen, no browser test); ported files are recorded in `THIRD_PARTY.md`.
- Q37.57: the `TSCH2S07b` cases of `packages/server-admin/test/restore/swap.test.ts` (4 passed, and the `TSCH2S08b` case). Caveat already recorded as TSCH2-08b-1: of the three first cases only the first fails alone without the lock.
- Q37.58: `packages/server/test/schedule/booking-callers.test.ts` (50); `calendars-flow.test.ts`.

## Files written

`docs/KPI_LOG.md` (added rows; the K4 row by the measurement; the first run's rows kept), `autobuild/kpi.json` and `docs/acceptance/suites.json` (by the measurements), `autobuild/FINDINGS.md` (TSCH2-09b-1), this report.

Deviations: none.

Skipped: none by this step. The live calendar checks stay owner work (`docs/HUMAN_TODO.md` 12.TSCH2-1 and 12.TSCH2-2).
