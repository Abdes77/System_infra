# Readings on the merged tree (25 December 2026), written by the closing script


Chain E, branch `claude/final-build-tui06-e`, tree a07239304a:

- [x] `pnpm verify`: exit 0, 2,842.5 s, 114,849 passed, 63 skipped, 0 failed, ended 09:16 UTC. (Chain C's own script read the same on 77f4e0237: exit 0, 2,641 s, 114,849 passed; its commit 69c5398a.)
- [x] `pnpm accept:run --only kpi:k6 --strict`: exit 0, 146.9 s of 225. Navigation p95 56.6 ms (limit 150). First load 325.57 kB gzip: under the hard limit of 350, over the track's own size limit (324.35) by 1.22 kB, NOT MET. Ended 09:19 UTC.
- [x] `pnpm kpi:k2 --gate`: exit 0, 79.2 s of 100, 23,864 of 23,864 cases, met on time. Ended 09:21 UTC.
- [x] `pnpm kpi:k1 --gate`: exit 0, 188.2 s of 240, 0 leaks in 3,953 cases (133 of 133 tables, 316 of 316 procedures, 69 of 69 jobs), met on time. Ended 09:24 UTC.
- [x] `pnpm accept:run --only test:a11y --strict`: exit 0, 382.2 s of 566, 31 passed, 0 failed, 0 flaky. Ended 09:30 UTC.
- [x] `node tools/checks/report.mjs --extras`: exit 0 after the rows of `docs/BUILD_REPORT.md` were corrected.
