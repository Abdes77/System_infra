# TADOS04 · review

`adsHealth` follows the table of Q41.1911 and contract section 4. No product code changed; one test added.

## Found and changed

1. **Low: a recorded decision had no test.** `docs/DECISIONS.md` says an alarm of a day after today (UTC) does not count, but with
   `a.day <= today` taken out every worked state still passed, and the generated run makes no such day. New test in `health.test.ts`:
   an alarm of 1 March 2027 gives nothing in the last millisecond of 28 February and `bad` at midnight. The altered function answers
   `bad` in the first of the two, so the test catches it.

## Checked, nothing to change

- Each row against the table, not the cases. Strict: 180 minutes, 60 minutes, 2 days back, under 80 % of the month, under 10 % of the
  budget, over 1 % of what was spent. Not strict: at least 90 %. All in UTC; month lengths and 29 February come from the calendar.
- `runs_though_stopped` compares stop and reading of the same platform. An unreadable tenant is judged by alarms, `sealed`, `breaker` and
  `staffTasks` only and is never null. `off` or never read is null only when nothing runs and nothing is in flight.
- 39 altered copies of the function (limits, strictness, left-out conditions), run outside the repository against the worked states with
  the time zone set to New York: 37 caught. The two others: the one above, and a stop limit later by one millisecond, which the states
  cannot see because they are written in whole seconds. The code is right there; no test was added for it.
- The case types equal the exported types without a cast; the test folder is part of the typecheck. The generated run meets every reason
  and every health.
- No file under `cases/**`, `cases.test.ts` or the package index changed; no copied file, no frozen contract file, no secret. The lines in
  `docs/DECISIONS.md` are the session's (contract section 7).

## Run after the change

- `tado-checks.mjs tests …/health.test.ts …/cases.test.ts`: 2 files, 575 tests passed. `scope` and `protected TADOS04`: exit 0.
- `node tools/verify.mjs --only lint`, `--only typecheck`, `--only check`: exit 0 each.
- Not run: the full `pnpm verify` (contract section 1: only a test changed), and `verified TADOS04`, which reads this report.

Changed after the full run: packages/server-admin/test/advertising/overview/health.test.ts
