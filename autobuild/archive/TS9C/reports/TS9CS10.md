STATUS: DONE

# TS9CS10 · Acceptance: the readings

`node tools/kpi/k3-ready.mjs` exited 0 (`erp_perf` present, 45 GB free), so nothing was seeded. Commands ran one at a time, each ended with exit 0.

## Done when

- `TS9B-KT2` of this step with value 0: `TS9B_STEP=TS9CS10 pnpm kpi:totals --exactness --gate` (exit 0): "TS9B-KT2: 0 differences in 5,129 comparisons answered from stored totals (1,407 more answered live); target met". `detail` in autobuild/kpi.json starts `TS9CS10 2026-12-25T16:28:47.069Z`.
- `TS9B-KT1` is TS9CS08's, the code being the same: the brief's comparison printed `same` twice (both readings came in with 4bff06c1a). `detail` starts `TS9CS08 2026-12-25T12:13:04.948Z`.
- docs/KPI_LOG.md has TS9CS10 rows for TS9B-KT2, K3, K4, K5 and K6, and the TS9CS08 row for TS9B-KT1. K7 writes no log row; its result is in autobuild/kpi.json and docs/acceptance/suites.json.
- docs/acceptance/k3-vs-base.json (step TS9CS08, unchanged) compares with a71abc736, the code before the track.
- docs/acceptance/suites.json: `K3_STEP=TS9CS10 pnpm accept:run --only kpi:k3` pass, exit 0, 27.4 s; `... --only kpi:k4,kpi:k5,kpi:k6,kpi:k7` pass, exit 0: 225.8 s, 44.6 s, 156.1 s, 16 s. No `timedOut`.
- `git status`: autobuild/kpi.json, docs/KPI_LOG.md, docs/acceptance/suites.json, docs/DECISIONS.md (one line), this report; autobuild/state.json is the orchestrator's change. No server or worker process is running.

## Readings

TS9B-KT1: 38.91 ms worst p95 (TS9CS08): count by month 15.91, sum by status 9.09, own records by month 38.91, sum by two keys 21.14; target p95 <= 150 ms for each of 4; met.
TS9B-KT2: 0 differences in 5,129 comparisons (TS9CS10); target 0 in >= 5000; met.
K3: list p95 34.6 ms, grouped total 676.3 ms; target <= 300 ms and <= 1000 ms; met.
K4: 0 failed of 5107 requests, 1532 jobs events, 0 lost, 0 run twice (latency p50 5479 ms, p95 9198 ms); target 0 failed of >= 5000, 0 lost or twice; met.
K5: signup 8.08 s, provisioning 1.23 s; target <= 60 s and <= 5 s; met.
K6: navigation p95 92.9 ms, shell 323.38 kB gzip; target <= 150 ms and <= 350 kB; met.
K7: 100 % (70 of 70 fixture cases open); target 100 %; met.
K3 against the start: not worse than a71abc73 (TS9CS08, 3 rounds each, same data and machine): grouped total median 663.4 ms against 658.2 ms (ratio 1.008, limit 5 % worse), list p95 median 45.4 ms against 56.7 ms; absolute 1000 ms met.
Before (main): from origin/main:autobuild/kpi.json, recorded in other runs on another machine, so not compared as a measure of change: TS9B-KT1 44.47 ms (3 questions, TS9BS17); TS9B-KT2 0 in 5,243 (TS9BS17); K3 list p95 50.6 ms, total 821.5 ms; K4 0 failed of 5591 (p95 12304 ms); K5 7.27 s and 1.43 s; K6 56.6 ms and 325.57 kB; K7 100 % (70 of 70). K5 signup (8.08 s) and K6 navigation p95 (92.9 ms; 65.5 ms in the branch's earlier reading) read higher here, both within target; the cause was not investigated.
Not measured: none of the entries the brief names. TS9B-KT3 and KT4 are outside this step and keep their earlier readings.

Verify: not asked by this step (TS9CS11).
Reused: the existing commands `kpi:totals`, `accept:run` and `tools/kpi/k3-ready.mjs`; no code written.
Deviations: none.
Skipped: none.
