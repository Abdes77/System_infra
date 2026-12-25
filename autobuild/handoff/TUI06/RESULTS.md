# Readings on the merged tree (25 December 2026), written by the closing script


Chain E, branch `claude/final-build-tui06-e`, tree a07239304a:

- [x] `pnpm verify`: exit 0, 2,842.5 s, 114,849 passed, 63 skipped, 0 failed, ended 09:16 UTC. (Chain C's own script read the same on 77f4e0237: exit 0, 2,641 s, 114,849 passed; its commit 69c5398a.)
- [x] `pnpm accept:run --only kpi:k6 --strict`: exit 0, 146.9 s of 225. Navigation p95 56.6 ms (limit 150). First load 325.57 kB gzip: under the hard limit of 350, over the track's own size limit (324.35) by 1.22 kB, NOT MET. Ended 09:19 UTC.
- [x] `pnpm kpi:k2 --gate`: exit 0, 79.2 s of 100, 23,864 of 23,864 cases, met on time. Ended 09:21 UTC.
- [x] `pnpm kpi:k1 --gate`: exit 0, 188.2 s of 240, 0 leaks in 3,953 cases (133 of 133 tables, 316 of 316 procedures, 69 of 69 jobs), met on time. Ended 09:24 UTC.
- [x] `pnpm accept:run --only test:a11y --strict`: exit 0, 382.2 s of 566, 31 passed, 0 failed, 0 flaky. Ended 09:30 UTC.
- [x] `node tools/checks/report.mjs --extras`: exit 0 after the rows of `docs/BUILD_REPORT.md` were corrected.
- [x] `pnpm accept:run --only test:e2e --strict`: read by chain C's script, commit 71918d492 (same code tree): exit 0, 2,179.7 s of 2,400, 216 passed, 0 failed, 0 flaky.
- [x] `node tools/accept/run.mjs --floor --raise`, then `--floor`: exit 0; `test:e2e` 213 to 216, `test:a11y` 30 to 31.
- [x] After the last change of files: typecheck, lint, check, `frozen --reviewed` (54 files; needs the whole git history), `e2e-gate --reviewed`, `report --extras`, `pnpm test tools/accept` (37 passed): exit 0 each.
- Seen, not of this track: `node tools/accept/run.mjs --check --extras` exits 1 for 17 suites without a recorded reading; main's list, not on the hand-over's list.

Chain C's own script, branch `claude/final-build-tui06`:

- verify: exit 0, 2641 s, on 77f4e0237, ended 09:00 UTC
      verify: node tools/db/ensure.mjs ok in 0.1 s
      verify: pnpm typecheck ok in 0.4 s
      verify: pnpm lint ok in 21.4 s
      verify: pnpm check ok in 85.0 s
            Tests  114849 passed | 63 skipped (114912)
      verify: pnpm test ok in 2640.9 s
      verify: ok in 2641.0 s
- e2e: exit 0, 2180 s, on 69c5398a6, ended 09:36 UTC
      pass       2179.7 s  test:e2e
