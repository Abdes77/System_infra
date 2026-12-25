No fault in the measurement: every reading in the report is the one its log recorded, and every "Done when" item holds. Three statements around the readings are wrong or incomplete. They are corrected here and not in `autobuild/reports/TIMPVHS08.md`, because a reviewer writes only this file under `autobuild/`. No code, test, limit, check or document was changed. TIMPVHS09 copies the readings of this step into `docs/BUILD_REPORT.md`; it should use the corrections below.

## Found

1. **"Against main" for K2 and K6 does not show what the track did (minor, wording).** The report compares with `autobuild/kpi.json` at the merge base b0f3c081, as the brief orders, but two of the readings in that file are older than the merge base:
   - K2, 23,830 cases: measured at acd363a2fe (24 December, 15:24 UTC). Main then got `packages/permissions/test/matrix/part-15.test.ts` and `part-36-reply-options.test.ts`. This track changed no file of the permission matrix, so the 34 further cases are main's.
   - K6, 323.35 kB and 65.5 ms: measured at f3605ffc03 (25 December, 02:17 UTC). Main then changed `packages/api-contract/src`, `packages/config/src` and `packages/builder/src/forms/SettingsForm.tsx`. That is the likely cause of the 0.03 kB; I did not measure the merge base.
   - K1's 25 further cases are the track's: `packages/server/test/isolation/account-hosts.test.ts` has 25.
2. **K6 has the target "not worse" in the track's spec, and the report does not say so (minor).** It names only the limits of the gate (150 ms, 350 kB). The first reading, 70.5 ms and 323.38 kB, is above main's recorded one by 5.0 ms and 0.03 kB. The gate's own run afterwards gave 60.4 ms and 323.38 kB, so the navigation time is spread between runs. The size is 0.03 kB above an older reading, and no file of an app or a client package changed in this track. The brief asks for the difference to be named, not for zero.
3. **The track has eight new test files with 273 tests, not seven with 224 (minor).** The report leaves out `packages/server/test/connectors/account-today.test.ts` (49 tests). All 273 passed in the full run.

After the builder's report the gate ran K6 and the three short suites again. So `docs/KPI_LOG.md` has two K6 rows of this step (70.5 and 60.4 ms) where the report says one, `autobuild/kpi.json` holds 60.4 ms, and `docs/acceptance/suites.json` holds 18.9 s and 1.7 s where the report has 18.1 s and 2.1 s. Nothing is wrong there.

For the closing: K1 took 238.6 s of its 240 s. It may well be stopped by its time in the next acceptance run on this container; that would be a miss on time, not a leak.

## Checked against the logs and the recorded files

- **First check:** the review file ends with `Final commit: 310269c799...` and `Verdict: approved`; since that commit nothing under `packages`, `apps`, `tools` or `e2e` changed.
- **Suites:** the three short ones, K1 and K2 are `pass` in `docs/acceptance/suites.json`, with exit 0 and no time-out. K1: 0 leaks over 3,984 cases, tables 133 of 133, procedures 316 of 316, jobs 69 of 69. K2: 23,864 of 23,864. The gate's `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` gave the same.
- **Connector tests:** 25 files, 896 tests passed. H19 (three tests) and O10 passed in the full run too. The 375,000 settings are in the report of TIMPVHS07, with the limit that they ran on the code of S06.
- **Full verify:** log and JSON agree: exit 0, 2,965 s, 2,661 files (34 skipped), 114,320 passed, 0 failed, 63 skipped. It began at 17:34:15 UTC on 689b8a4ce3, after the last commit of code (17:15:53 UTC), and by the times of the logs after the other commands had ended. No test of the track's files was skipped.
- **Decision line:** at the end of the TIMPVH section. "Departs from the track's spec" is true of the owner's spec (`autobuild/specs/TIMPVH/SPEC.md`, step outline); `autobuild/SPEC.md` already has the full verify in its place.
- **Migrations, frozen files, deleted files:** none in the track's diff against main. The new test files hold no `.skip`, `.only`, `.todo` or `.fails`. No existing test file changed.
- **Scope:** only the files the brief names changed, with `autobuild/state.json`, which is the orchestrator's. No file was copied. No server or test process was left running.

No suite, test or verify was run in this review, as the brief says for the reviewer: the gate does.
