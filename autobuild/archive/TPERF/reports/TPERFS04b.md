STATUS: DONE

TPERFS04b follows the cause TPERFS04a found: `none`. No product code was changed. This step records the decision and proves with its own K4 series that this working tree is at main's level.

Cause: none (from `autobuild/reports/TPERFS04a-cause.json`). Over 8 alternating runs of each tree, 70afa92 (main with T12C) against 42269c6 read steady p50 20/20 ms, steady p95 82/91 ms and total p95 305/282.5 ms (head/base). That is below every threshold of the cause rule, and `moreNeeded` is false.

Repair: none. Nothing under `packages/`, `apps/`, `tools/`, `e2e/` or `templates/` changed (`git diff --quiet HEAD -- packages apps tools e2e templates` prints "no product/tool change"). The working tree is at level, so the fallback series against 70afa92 was not needed and was not taken.

Before and after: all medians are in ms, as steady p50 / steady p95 / total p95.
- 42269c6 (main before T12C):
  - TPERFS04a pooled series, 8 runs: 20 / 91 / 282.5.
  - This step's series, 5 runs: 14 / 36 / 69.
- 70afa92 (main with T12C), TPERFS04a pooled series, 8 runs: 20 / 82 / 305.
- This working tree, this step's series, 5 runs: 13 / 34 / 63.

There was one series in this step: `autobuild/reports/TPERFS04b-k4.json`, 5 alternating rounds. Per-run total p95:
- head: 63, 84, 56, 67, 38;
- base: 56, 93, 64, 87, 69.

The verdict is `at level` with a limit of 600 ms. `specTargetMet` is true: 0.6 s met. The series did not flip on noise, so there is no `-first` file.

Changed sensitive files: none

## Done when

- **`pnpm verify` exits 0.** I ran it after the first `docs/DECISIONS.md` line was written. It printed `Test Files 793 passed | 15 skipped (808)`, `Tests 30988 passed | 25 skipped (31013)`, `verify: ok`, exit 0. After it, only the K4 series, a second `docs/DECISIONS.md` line and this report were added. None of them is checked by verify's code steps.
- **`autobuild/reports/TPERFS04b-k4.json`.**
  - I ran `K4_STEP=TPERFS04b node tools/kpi/k4-compare.mjs --base 42269c6 --rounds 5 --head-harness --gate --out autobuild/reports/TPERFS04b-k4.json` after the last change, with nothing else running. It exited 0 and printed `K4 p95 vs 42269c6: head median 63 ms, base median 69 ms; at level (limit 600 ms); 0.6 s met`.
  - The file holds:
    - base `42269c6aa450daec822ab462c30e89f98496e613`, 5 runs;
    - head `worktree: true`, 5 runs;
    - every head run with `targetMet: true`, 0 failed, and totals of 5111, 5105, 5105, 5106 and 5115 requests;
    - `verdict: "at level"`, `limitMs: 600`, `specTargetMet: true` (63 <= 600), `step: "TPERFS04b"`.
  - The gate's freshness check prints "newer than every file" for `packages` and `apps`.
- **K1, K2 and the scope-index tests.**
  - `pnpm kpi:k1 --gate` exits 0: `K1: 0 leaks (1231 cases, 0 failed; tenant tables covered 47 of 47; tenant procedures covered 100 of 100; tenant jobs covered 20 of 20)`.
  - `pnpm kpi:k2 --gate` exits 0: `K2: 100% (12007 of 12007 matrix cases pass, 0 fail ...)`.
  - `pnpm test packages/records/test/scope-index --reporter=json --outputFile=.tmp/tperf-scope-index.json` exits 0 with `passed 51 failed 0 skipped 0 success true`.
  - `packages/records/src` is unchanged, so `test:legacy` and the K3 readings are not required.
- **Request path.** The cause is `none`, so no new counting test is required. I still ran `pnpm test packages/server/test/request-path packages/permissions/test/matrix/scopes.test.ts`: it exits 0 with `Test Files 9 passed (9)` and `Tests 3679 passed (3679)`.
- **The report lines.** `Cause:`, `Repair:`, `Before and after:` and `Changed sensitive files:` are above. `docs/DECISIONS.md` ends with two `- TPERFS04b:` lines: the cause with TPERFS04a's medians, and this tree's series.
- **No worktree or process left.** `git worktree list` prints only `/home/user/System_infra  e8fbec6a [claude/final-build-tperf]`. `pgrep -fa 'tools/dev/stack.mjs|apps/worker/src/main.ts|apps/admin/server/worker.ts|tools/rehearse/'` finds nothing, and no `/tmp/k4-*` directory remains.

## Rule 14

No search was needed. Nothing was built, because the cause is `none`.

Deviations: none. The machine read lower than in TPERFS04a's first file (total p95 around 40 to 90 ms on both trees, as in TPERFS04a's second file). That is why this series' medians are far below the pooled 8-run medians of TPERFS04a. Both trees moved together.

Skipped: none. No account, key or live service is needed. No screen was in scope, so there is no `autobuild/UI_DEFERRED.md` line.
