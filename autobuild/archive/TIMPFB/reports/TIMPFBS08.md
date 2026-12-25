STATUS: DONE

# TIMPFBS08: Acceptance and documents (attempt 2)

The four commands exit 0 and the five documents hold the additions. No file under `packages/`, no test and no tool is changed by this attempt. One test of this track, `cuts.test.ts`, has a rare fault that this step may not repair (see "Open fault").

K1: 0 leaks (2709 cases, 0 failed; tenant tables covered 96 of 96; tenant procedures covered 225 of 225; tenant jobs covered 49 of 49)

KTIMPFB1: 0 requests to a host not allowed over 500 generated addresses (seed 40556: 158 allowed, 342 refused, 158 lookups, 158 requests)

KTIMPFB2: 0 states after a cut that break Q40.556, over 162 cut points (keepBytes 39, scanKept 69, dropKept 27, releaseForAttach 24, takeBack 3)

Verify: exit 0 in 1642 s

Deploy: nothing

Deleted files: none

Not verified: a real S3 store and a real scanner (local stand-ins only, and one store call is one step of the cuts), a real host of a platform for `fetchLink` (local test servers only), a use by a real caller (nothing calls these functions yet), and GitHub's checks. The Fable second look at the independent review (TIMPFBS07) is owed.

## Done when

1. The commands above exit 0.
   - `pnpm test packages/server/test/kept-files`: exit 0, `Test Files  5 passed (5)`, `Tests  251 passed (251)` (`.tmp/TIMPFBS08-a2-kept.log`). Run again with `--silent=false` to print seed and counts, same result (`.tmp/TIMPFBS08-a2-kept-loud.log`).
   - `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (2709 cases, 0 failed; ...)`.
   - `pnpm accept:run --only check:selftest --strict`: exit 0, `pass  33 s  check:selftest`.
   - `pnpm verify`: `.tmp/verify-TIMPFBS08.log` starts with `start 1797974217` and ends in `exit 0`; 1474 test files passed, 26 skipped; 56033 tests passed, 48 skipped.
2. The five documents (ARCHITECTURE, HOWTO, BUILD_REPORT, DECISIONS, KPI_LOG) hold the additions, added lines only.
   - `node autobuild/steps/timpfb-checks.mjs docs`: `docs: ok`, exit 0.
   - `node autobuild/steps/timpfb-checks.mjs scope`: `scope: ok`, exit 0.
3. `node autobuild/steps/timpfb-checks.mjs kpi-log`: `kpi-log: ok`, exit 0.
4. The full verify ran after the last document was written. Every file the track changed under `packages/` is older than the start of the run.
5. The report lines are above. `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` prints nothing.

## Open fault

In attempt 1 the first run of `pnpm test packages/server/test/kept-files` ended in exit 1, one test of 251: `cuts.test.ts`, "cut dropKept: ten files, of every status", with `stopped before remove #7: (e) dropKept again changed something` (`.tmp/TIMPFBS08-kept.log`). Check (d) held there. Every later run passed, including the runs and the full verify of this attempt on the unrepaired test.

Likely cause, read from the code and not proved: `rowsOf` (`packages/server/test/kept-files/cuts.test.ts`, about line 394) reads the rows without an `order by`, and check (e) compares them as ordered text. The repair is to add `order by id` to that query; no assertion changes. Attempt 1 made it and the gate restored the file, so it is left out here. It can make a later full verify fail once. It is in `docs/DECISIONS.md`.

## Deviations

- The brief says a failing test of this track is repaired, and also that tests are not changed. The second was followed, as the gate protects `packages/`. The test passed in all runs of this attempt.
- The DECISIONS line and the BUILD_REPORT row that attempt 1 wrote about its repair described a change that no longer existed; both are rewritten to say what is true.
- A first full verify of this attempt was cut off by a container restart (`verify: SIGTERM, stopping every phase`, no `exit` line). It was run again in full with the same command; that run is the one reported. Commands 1 to 3 ran before the restart, with the same code.
- The full verify took 1642 s, above the 1150 to 1370 s the brief expects.
- Rule 14: nothing searched; this step writes documents only.

## Skipped

None.
