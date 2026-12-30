STATUS: DONE

# TUP5S09a · Acceptance, first half: every reading on the finished source

Verify: exit 0 in 5889 s
KUP3: 100 % (21 of 21 matrix cases)
K1 seconds: 277 of 240 (run again alone: 261 of 240; missed on time, complete run passed)
K2 seconds: 85 of 100
Selftest: 21.4 of 45
Frozen files: frozen ok: 54 frozen files match the manifest and are reviewed
Deleted files: none (`git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` printed nothing)
Attempt 1: discarded by the gate only because the track session had changed this brief and carried d4d0c906c (main's test) while the step was open; its readings are of this same source and stay. The gate removed its report when it issued attempt 2, so this report is written again.
For the chain session:
- `origin/main` has gone on: it is e7da8fba17 and is not an ancestor of HEAD 825f59082b. Nothing merged here; the last merge is made when the pull request is at the head of the lane. The readings are on the branch with main 79c123d8e2 merged.
- K1 missed only on time: 277 s, then 261 s run again alone, limit 240 s. Both runs complete, 4,655 cases, 0 failed, 158 of 158 tables. No limit raised.
- Full verifies that ended red or were stopped before the green one, each on tests of `main` alone (logs .tmp/TUP5S09a-verify-1.log to -5.log):
  1. packages/jobs/test/sleep.test.ts, `sleep-product-schedules` (exit 1 in 6901 s; green alone; repaired in `main`, TVSP2, pull request 196).
  2. packages/ads-wire-google/test/media.test.ts, "builds the largest image in under a second" (exit 1 in 5778 s; finding TUP5-F9).
  3. and 4. packages/server/test/sites/door/review-order41.test.ts, "`for` gives a ticket ..." (finding TUP5-F10, repaired in `main` 79c123d8e2; run 4 ended with exit 130 in 836 s).
  5. media.test.ts again (finding TUP5-F9; the branch now carries d4d0c906c of track TIMPS2 until it is in `main`).

## Done when

1. Full `pnpm verify` to exit 0, the merged `main` in it. Started and awaited by the track session (brief, "After the tenth and eleventh merge"). `.tmp/TUP5S09a-verify.log` ends:

       verify: ok in 5888.2 s
       exit 0 in 5889 s, tree 8257de8bddf52a50

2. `node autobuild/steps/tup5-checks.mjs lines TUP5S09a ...`: see "Checks on this report" below.

3. Rows of TUP5S09a in docs/KPI_LOG.md, each once (`grep "| TUP5S09a |" docs/KPI_LOG.md`, 3 rows):
   - KUP3: 100 % (21 of 21 matrix cases); `tup5-checks.mjs cases packages/server/test/personal/matrix.test.ts matrix=17`, 30 s; sources 0d668a07ee7cfe90.
   - K1: 0 leaks (4655 cases, 0 failed; tenant tables 158 of 158, procedures 354 of 354, jobs 80 of 80); autobuild/kpi.json holds the same.
   - K2: 100% (24545 of 24545 matrix cases); autobuild/kpi.json holds the same.

4. `node autobuild/steps/tup5-checks.mjs surface` (exit 0, after `git fetch origin main`):

       tup5 surface: 236 path(s) changed by this track since 640ee88df or unlike main 79c123d8e: none it must not touch, nothing of main lost, nothing deleted outside autobuild/, no new environment read

   `node tools/checks/frozen.mjs --reviewed` (exit 0): `frozen ok: 54 frozen files match the manifest and are reviewed`. `git rev-parse --is-shallow-repository` says `false`.

   `pnpm check:selftest` (exit 0, alone, 21.4 s): `selftest ok: 267 fixtures of 47 checks`.

5. The gate's suites (browser suite, K1, K2, `node tools/kpi/personal.mjs --gate`) are run by the gate; this builder ran neither the browser suite nor personal.mjs.

## Deviations

- Attempt 2 ran neither K1, K2, the matrix nor the verify again (the brief's "On attempt 2"). The K1, K2 and KUP3 numbers here are those of attempt 1 as its rows in docs/KPI_LOG.md hold them. `surface`, `frozen.mjs --reviewed`, the deleted-files command and `check:selftest` were run again, so their lines and `Selftest:` are of attempt 2.
- K1 is over its suite limit of 240 s on time alone (rule of "After the fourth merge").

## Skipped

None.

## Existing code (rule 14)

Rule 14: nothing was built; nothing searched.

## Checks on this report

`node autobuild/steps/tup5-checks.mjs verified TUP5S09a` (exit 0):

    tup5 verified: full pnpm verify exited 0 in 5889 s on source tree 8257de8bddf52a50

`node autobuild/steps/tup5-checks.mjs lines TUP5S09a 'KUP3:' 'K1 seconds:' 'K2 seconds:' 'Selftest:' 'Frozen files:' 'Deleted files:' 'For the chain session:'` (exit 0):

    tup5 lines: 7 line(s) in the report of TUP5S09a

No process started by this builder is running.
