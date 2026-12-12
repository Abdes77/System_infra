STATUS: BLOCKED

Cause: `pnpm verify` fails at `pnpm test` on one test that depends on the UTC date, in code outside this track. `git diff HEAD -- packages apps e2e templates tools` is empty, so running it again on the same code cannot change the result (brief, "A retry"). This step may not repair, skip or loosen a test, so it stops here.

Failing test: `packages/db/test/platform/fx-rates.test.ts` > "fx_rates_put never changes a stored day" > "a second put of a stored day returns 0 and leaves the row, fetched_at included" (line 238).

Last lines of the failure (`autobuild/logs/TNAV2S05.build.1.log`, the same output as the gate's two runs):

    AssertionError: expected [ ...(3) ] to deeply equal [ ...(2) ]
    +   [ "QAL", "1.000000000000", "EUR", "ecb" ],      (an extra row)
    ❯ packages/db/test/platform/fx-rates.test.ts:238:73
    Test Files  1 failed | 790 passed | 15 skipped (806)
    Tests  1 failed | 30772 passed | 25 skipped (30798)
    Start at  00:29:18
    verify: FAILED at "pnpm test"

Why it fails today and passed earlier:
- The test "still compares with a day exactly 10 days earlier" (line 205) picks `start` from the weekday list `w` by today's weekday. It stores `QAL` on that day.
- Today (2026-12-12, a Saturday, UTC) `start` is `w[5]`. The test at line 230 uses `w[5]` for `QAH` and `QAI` and expects exactly those two rows, so it also sees `QAL`.
- The run of `pnpm verify` at 23:21 UTC on 2026-12-11 passed: `Tests 30773 passed`, `verify: ok` (`.tmp/tnav2-verify.log`). The calendar day changed between the runs, and no code did.

Fix needed, owned by the track that owns `packages/db/test/platform/fx-rates.test.ts` (the country-pack or FX track, not TNAV2): make the "never changes a stored day" test choose a day no other test uses, or filter `stored` to its own currencies (`QAH`, `QAI`). The result will also vary with the date after that, until it is fixed.

Done when, as far as it ran:
- Document lines of item 3 are in the working tree from the earlier attempt and add only lines: `git diff --numstat HEAD -- docs` shows ARCHITECTURE 18/0, BUILD_REPORT 54/0, DECISIONS 3/0, KPI_LOG 3/0.
- K6 (`K6_STEP=TNAV2S05 pnpm kpi:k6`, ran once by the earlier attempt): `autobuild/kpi.json` K6 is navigation p95 39.3 ms and shell 298.44 kB gzip, `pass: true`. Against main (57 ms, 297.79 kB): shell is within 298.79 kB (met); p95 is under 150 ms (met) and under 85.5 ms (met).
- `pnpm test:pwa`, the two guards and the eleven test files: outputs from the earlier attempt are in `.tmp/tnav2-pwa.log`, `.tmp/tnav2-guards.log` and `.tmp/tnav2-tests.log`. I did not run them again, because nothing changed since.
- `pnpm verify` exits 0: NOT MET (above).
- I did not re-run `node tools/checks/report.mjs`, `findings.mjs --report` or the plan's `checks`: the step cannot reach DONE while `pnpm verify` fails.

Deviations: none.
Skipped: none (no live checks).
Plan changes needed: none.
