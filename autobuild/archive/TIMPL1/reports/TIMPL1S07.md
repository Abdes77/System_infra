STATUS: DONE

# TIMPL1S07: Acceptance and documents

KIMP54: 5,000 of 5,000 seeded wrong bodies (seed 40, 42 kinds) refused by the schema and 5,000 of 5,000 by `checkPublish`, the function `publish` calls; of one body of each kind, 40 refused by `staff.intakeProfiles.publish` itself and 2 by the table; 2 test files, 70 tests passed
K4: met on the second run, 0 failed of 5,106 requests, 1,531 job events, 0 lost, 0 run twice, old session worked; `4030_intake_profiles.sql`, `4031_intake_profiles_fix.sql` and `4032_intake_profile_offers_profile_idx.sql` held to step 4 and applied under load (release before: main at 21abb65dc961); the first run missed with 1 failed of 5,104, see "K4, the first run"
Deploy: three additive platform migrations (4030, 4031, 4032), no variable; 4032 builds its index outside a transaction
Deleted files: none
Screens owed: Staff: offered and published profiles: review with unfamiliar words marked; publish, reject, rename, retire (`staff.intakeProfiles.offers`, `.offer`, `.publish`, `.reject`, `.list`, `.get`, `.rename`, `.retire`)
Verify: exit 0
Verify time: 1886.1 s
Verify over the limit: 1001.3 s and 1001.1 s, no failed test stands in the logs of the two stopped runs, which keep only the last lines of the output; the full run after them had none
For the chain session: TIMPL1 ready once this step is reviewed and committed. Steps S01 to S07 done, none blocked or skipped. Readings: KIMP54 5,000 of 5,000 wrong bodies refused by the schema and by the check of publish; K1 0 leaks in 3,063 cases; K2 19,052 of 19,052; K4 0 failed of 5,106 on the second run, the first missed with 1 of 5,104 (ECONNRESET at the rehearsal's proxy on a read of `me`, about 31 s after the migrations; cause not traced). `pnpm verify` exit 0 in 1,886.1 s (76,303 tests passed, 50 skipped); inside the acceptance run it ran out of its 1,000 s twice. `pnpm test:e2e` was not run. Deploy: three additive platform migrations (4030, 4031, 4032), no variable; 4032 builds its index outside a transaction. Deleted files: none. Not verified: no offer was made from a real import plan, there is no screen, no hosted database was migrated. Screen owed: staff review of offered and published profiles (in the build report, no row in UI_DEFERRED.md). A Fable review is owed for TIMPL1S06 (autobuild/FABLE_OWED.md). TIMPK is in `main`, and `main` 21abb65dc is merged. This session has no hourly check-in: the permission system refused a new one.

## Done when

- **`timpl1-checks.mjs docs` and `accepted TIMPL1S07` pass.** `timpl1 docs ok`; `timpl1 accepted ok`.
- **KIMP54 and K4 are at target and logged; the two `--reviewed` checks pass.** Readings above; `docs/KPI_LOG.md` has one row of KIMP54 and two of K4 (missed, met). `node tools/kpi/validate.mjs --pass K1 --pass K2 --pass K4`: `autobuild/kpi.json ok`. `frozen.mjs --reviewed`: "frozen ok: 53 frozen files match the manifest and are reviewed". `e2e-gate.mjs --reviewed`: "e2e-gate ok: 0 recorded exceptions are reviewed".
- **No file was deleted and `packages/intake` is as the track found it.** `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` prints nothing (`origin/main` fetched, still 21abb65dc). `git diff --quiet 21abb65dc -- packages/intake` exits 0 and nothing is changed there.
- **Typecheck, lint and check pass; every line above; `Verify: exit 0`.** `timpl1-checks.mjs static` after the last change of a document: `pnpm typecheck ok`, `pnpm lint ok`, `pnpm check ok`, `timpl1 static ok`.

Before K4, one after the other: `pnpm kpi:k1 --gate` exit 0, "K1: 0 leaks (3063 cases, 0 failed; tenant tables covered 106 of 106; tenant procedures covered 250 of 250; tenant jobs covered 54 of 54)"; `pnpm kpi:k2 --gate` exit 0, "K2: 100% (19052 of 19052 matrix cases pass, 0 fail ...)".

## The acceptance run

`pnpm accept:run --only verify,check:selftest --strict` ended with `exit 1` both times, on time alone (`timedOut: true`). `check:selftest` passed both times (43.2 s, 41.6 s). As the brief says for this case, the plain `pnpm verify` then ran to its end: `exit 0`, 1,885 test files (1,858 passed, 27 skipped, none failed), 76,353 tests (76,303 passed, 50 skipped, none failed). Log `.tmp/timpl1/TIMPL1S07.log`, JSON `.tmp/timpl1/TIMPL1S07-verify.json`. The decision that names difference 5 is in `docs/DECISIONS.md`. The results in `docs/acceptance/suites.json` did not change (`verify` fail on time, `check:selftest` pass), so the suites table of `docs/BUILD_REPORT.md` was left as it is.

Verify notes: the first acceptance run began after `vacuumdb --full` on `erp_test`; the second on an `erp_test` that had been dropped and built anew; the plain full run after another `vacuumdb --full`, not on a rebuilt database. The coordinator's advice to rebuild before each full run came while that last run was going, and no full run was started after it. The plain full run was the first run to reach its end, and none of the failures known to come and go appeared in it.

## K4, the first run

One of 5,104 requests failed: a read of `me`, answered with 502 by the rehearsal's proxy (`proxy: B failed: read ECONNRESET`), about 31 s after the three migrations had been applied. No code of the shelf runs in that request, and T06C and TINB2S13 met the same error before (`docs/DECISIONS.md`). The cause was not traced. The rerun, with no change in between, met the target. The gate runs K4 again and can meet this failure again.

## What was written

`docs/ARCHITECTURE.md`, `docs/RUNBOOK.md`, `docs/BUILD_REPORT.md`, `docs/KPI_LOG.md`, `docs/DECISIONS.md`; `docs/acceptance/suites.json` and `autobuild/kpi.json` by their commands. Only lines were added to the documents; no code, test, check or configuration was changed.

Attempt 1 of this step failed by the orchestrator's own change to `autobuild/steps/timpl1-checks.mjs` after the step had been issued; no builder ran. This is attempt 2, on Opus at high by the owner's rule for a second attempt. The build report and the decisions say so.

Deviations:
- `docs/ARCHITECTURE.md` got two lines the brief does not name: the row of `staff.intakeProfiles.*` in the table of staff procedures (section 13), and in section 2 that `server` may import `packages/intake` already, because the line before it says no package may yet.
- No new decision line says that offers are not in the tenant export: a line of S03 says it already, and the S07 line points to it.
- The `Deploy:` line above goes on after "no variable", because the gate's `report` check wants more text after the words it looks for. In `docs/BUILD_REPORT.md` the line stands as the brief gives it.

Skipped: none; the step needs no account.

Rule 14 (existing code): no search; documents only. Rule 16: the owed screen is the line `Screens owed:`. Frozen files changed: none.
