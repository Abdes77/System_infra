STATUS: BLOCKED

Model: Sonnet 5.6

One reading fails: `pnpm test:e2e` is red (189 passed, 1 failed). The failure is reproducible and, by reading, caused by this track. Every other reading is at target. This step repairs nothing.

## The failing command

`K4_STEP=TSCH2S09 pnpm accept:run --only test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict` (run once), exit 1 after 2,411 s:

```
fail       2007.6 s  test:e2e
accept: not passed: test:e2e
[chromium] › e2e/admin/connectors.spec.ts:9:1 › the owner reads the connector types from the navigation
1 failed, 189 passed (33.3m)
connectors (en): accessibility findings   (and the same for ar-XB)
[serious] scrollable-region-focusable: Scrollable region must have keyboard access
  <div data-slot="table-container" class="relative w-full overflow-x-auto">
```

- Not a timeout (2,007.6 s of 2,400 s), so no second run of the suite under "Keep going".
- Run again alone (`pnpm exec playwright test --trace off e2e/admin/connectors.spec.ts`, not through `accept:run`, so `suites.json` is untouched): same two findings, exit 1.
- `main` is green on GitHub with the same test.
- Likely cause (read, not proven by a change): the table of `/home/user/System_infra/apps/admin/src/routes/connectors.tsx` lists every connector type with its hosts and operations joined into one cell each, and cells are `whitespace-nowrap` (`packages/ui/src/components/ui/table.tsx`). The track's `google_calendar` and `microsoft_calendar` rows make the table wider than its container, and the scroll container cannot be focused.
- Suggested repair, for a step that may change code (rule 16 allows it, an existing screen the track broke): let the hosts and operations cells of that page wrap (`className="whitespace-normal"`). Then run the seven suites again, because the gate reads only entries recorded after the last code change.
- No security cause, so no `findings.json` entry and no `HUMAN_TODO` item. Recorded as `autobuild/FINDINGS.md` TSCH2-09-2.

## Done when

### 1. Full verify: holds

`pnpm verify`, in the background, nothing beside it:

Verify: exit 0 in 1147 s

Test files: 1512 passed, 28 skipped (1540). Tests: 57897 passed, 50 skipped (57947). The log ends `verify: ok in 1147.0 s`. No code or test changed after it. It is over the limit of 1,000 s (FINDINGS TSCH2-09-1).

### 2. Accept command: does NOT hold

`docs/acceptance/suites.json`:

| Suite | Result | Wall time / limit |
| --- | --- | --- |
| test:e2e | **fail** | 2007.6 s / 2400 s |
| check:selftest | pass | 24.8 s / 60 s |
| kpi:k1 | pass | 149.4 s / 240 s |
| kpi:k2 | pass | 41.2 s / 100 s |
| kpi:k4 | pass | 187.2 s / 340 s |
| frozen:reviewed | pass | 0.7 s / 30 s |
| e2e-gate:reviewed | pass | 0 s / 30 s |

(The `verify` entry in that file is older, from 21 December; this step did not run that suite, as the brief says.)

- **K1** (target 0 leaks): `0 leaks (2564 cases, 0 failed; tenant tables covered 98 of 98; tenant procedures covered 229 of 229; tenant jobs covered 50 of 50)`. All tables, procedures and jobs are covered, so `schedule_calendars`, `schedule_offers`, the four `schedule.calendars.*` procedures and `schedule.calendars.sync` are too. The cases `TSCH2 attack 1` to `26` of `packages/server/test/isolation/schedule.test.ts` each passed in the verify run's JSON report (that file 43 of 43). Target met.
- **K2** (target 100 %): `100% (13003 of 13003 matrix cases pass, 0 fail)`. Target met.
- **K4**: `0 failed of 5113 requests` (60/s over 85 s; p50 14 ms, p95 170 ms); old browser session kept working; 1534 jobs events, 0 lost, 0 run twice; migrations held back and applied under load: `3730_schedule_calendars`, `3731_schedule_holds_caller`, `3732_schedule_offers`, `3733_schedule_holds_caller_idx` (release before: main at 6befe96fab74). No further `373x` file exists. Target met.

### 3, 4 and 6. KS3, KS4, KS5, diffs, checks: hold

One after the other:

- **TSCH2-KS3**: `pnpm test packages/server/test/schedule/ai-tools.test.ts`, 20 of 20 passed. Target met.
- **TSCH2-KS4**: `pnpm test packages/server/test/schedule/calendars.test.ts`, 44 of 44 passed. Target met.
- **TSCH2-KS5**: `pnpm test packages/server/test/schedule/booking-callers.test.ts`, 50 of 50 passed. Target met.
- `git diff --quiet origin/main...HEAD -- e2e` exit 0 (no browser test added); the same for `apps packages/blocks packages/blocks-staff packages/ui packages/builder`, exit 0 (no screen). History is not shallow; `origin/main` is 507155d4f, merge base 6befe96fab74.
- `node tools/checks/frozen.mjs --reviewed`: `frozen ok: 53 frozen files match the manifest and are reviewed`, exit 0.
- `node tools/checks/findings.mjs --schema`: `findings ok`, exit 0. The track's findings F-3730, F-3731 and F-3732 are all `low`; none at high.

## 5. GitHub e2e run

Latest run on `main`: `ci` 51414001738 at 507155d4f, completed `success`; jobs `verify`, `e2e`, `migrate`, `deploy` all `success`. The one before it (51402210585, 4f3f199ba) had `verify` failed and `e2e` success. These are runs of `main`, not of this branch.

## 7. FABLE_OWED reading (not a gate)

TSCH2S08a: `Model: fable`. TSCH2S08b: `Model: fable`. Neither ran on Opus, so `autobuild/FABLE_OWED.md` needs no row for them, and it has none.

## 8. Requirement lines

All named files passed in this step's verify run.

- Q37.50: `packages/server/test/schedule/google-calendar.test.ts` (17) and `microsoft-calendar.test.ts` (19), with `packages/scheduling/test/calendars-google.test.ts` and `calendars-microsoft.test.ts`. Fakes only; no live call.
- Q37.51: `packages/db/test/schedule-calendars.test.ts` (12: checks, keys, indexes, restore kind, tenant isolation).
- Q37.52: `packages/server/test/schedule/calendars.test.ts`; whole flow once per vendor in `calendars-flow.test.ts`.
- Q37.53: `packages/server/test/schedule/ai-tools.test.ts` and `ai-prompt.test.ts`; `calendars-flow.test.ts`.
- Q37.54: `packages/server/test/procedures/schedule-calendars.test.ts` (23); `calendars-flow.test.ts`.
- Q37.55: `packages/server/test/isolation/schedule.test.ts`, `TSCH2 attack 1` to `26`.
- Q37.56: the two empty diffs of item 4 (no screen, no browser test); ported files recorded in `THIRD_PARTY.md`.
- Q37.57: the `TSCH2S07b` cases of `packages/server-admin/test/restore/swap.test.ts` (4 passed). Caveat already recorded as TSCH2-08b-1: only the first of them fails alone when the lock is removed.
- Q37.58: `packages/server/test/schedule/booking-callers.test.ts`; `calendars-flow.test.ts`.

## Files written

`docs/KPI_LOG.md` (rows for K1, K2, TSCH2-KS3, KS4, KS5 and the browser suite; the K4 row was written by the measurement), `autobuild/kpi.json` and `docs/acceptance/suites.json` (by the measurements), `autobuild/FINDINGS.md` (TSCH2-09-1, TSCH2-09-2), this report.

Deviations: the failing browser test was run once more by itself, outside `accept:run`, to tell a flake from a real failure. No other deviation.

Skipped: none by this step. The live calendar checks stay owner work (`docs/HUMAN_TODO.md` 12.TSCH2-1 and 12.TSCH2-2).
