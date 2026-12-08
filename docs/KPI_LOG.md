# KPI log

One row per KPI reading: date, step, KPI, reading, note. `node tools/checks/kpi-log.mjs <id>`
fails unless this table has a row for that KPI.

| Date | Step | KPI | Reading | Note |
| --- | --- | --- | --- | --- |
| 2026-12-06 | S025 | K3 | list p95 676.2 ms; total 5413 ms | target missed; without (store refuses it until S022) the read condition; 2000000 records, page 50 |
| 2026-12-06 | S025 | K3 | list p95 715.9 ms; total 6914.9 ms | target missed; without (store refuses it until S022) the read condition; 2000000 records, page 50 |
| 2026-12-06 | S026 | K3 | list p95 665.8 ms; total 2402.5 ms | target missed; without (store refuses it until S022) the read condition; 2000000 records, page 50 |
| 2026-12-06 | S026 | K3 | list p95 685.7 ms; total 2102.4 ms | target missed; without (store refuses it until S022) the read condition; 2000000 records, page 50 |
| 2026-12-06 | S026 | K3 | list p95 658.6 ms; total 875.5 ms | target missed; without (store refuses it until S022) the read condition; 2000000 records, page 50 |
| 2026-12-06 | S025 | K3 | list p95 646.5 ms; total 855.2 ms | target missed; without (store refuses it until S022) the read condition; 2000000 records, page 50 |
| 2026-12-06 | S023 | K2 | 100% (737 of 737) | target met; matrix.test.ts on both storage settings, 736 matrix cases plus the case-count test |
| 2026-12-06 | S027 | K3 | list p95 780.2 ms; total 944.4 ms | target missed; with the read condition; S027 baseline with read and write enforcement in the store; 2000000 records, page 50 |
| 2026-12-06 | S027 | K3 | list p95 754.8 ms; total 989.4 ms | target missed; with the read condition; S027 round 1 (EXPLAIN: parallel seq scan, read condition tested on every row): the read condition is written after the query filter; 2000000 records, page 50 |
| 2026-12-06 | S027 | K3 | list p95 575.5 ms; total 848.5 ms | target missed; with the read condition; S027 round 2 (EXPLAIN: row columns built for all 99,000 filtered rows before the top-N sort): list picks the page ids in an inner query and builds only those rows; scan floor about 490 ms, list target needs an index (S026 note); 2000000 records, page 50 |
| 2026-12-06 | S025 | K3 | list p95 569.8 ms; total 851.4 ms | target missed; with the read condition; 2000000 records, page 50 |
| 2026-12-06 | S066 | K5 | signup 3.33 s; provisioning 0.76 s | target met; mock payment; browser test e2e/signup.spec.ts |
| 2026-12-06 | S066 | K5 | signup 3.55 s; provisioning 0.79 s | target met; mock payment; browser test e2e/signup.spec.ts |
| 2026-12-06 | S066 | K5 | signup 3.96 s; provisioning 0.79 s | target met; mock payment; browser test e2e/signup.spec.ts |
| 2026-12-06 | S068 | K5 | signup 3.37 s; provisioning 0.67 s | target met; mock payment; browser test e2e/signup.spec.ts |
| 2026-12-06 | S066 | K5 | signup 3.08 s; provisioning 0.66 s | target met; mock payment; browser test e2e/signup.spec.ts |
| 2026-12-06 | S081 | K6 | navigation p95 395.1 ms; shell 259.05 kB gzip | target missed; visited p95 42.6 ms, hovered p95 395.1 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-06 | S081 | K6 | navigation p95 396.6 ms; shell 259.05 kB gzip | target missed; visited p95 34.5 ms, hovered p95 396.6 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-06 | S082 | K6 | navigation p95 366.7 ms; shell 259.43 kB gzip | target missed; visited p95 30.3 ms, hovered p95 366.7 ms; browser test e2e/perf/navigation.spec.ts; S082 round 1: hovering or focusing a navigation item prefetches the page's data into the query cache (same keys as the hooks); the 300 ms left is React holding back content that follows a Suspense fallback |
| 2026-12-06 | S082 | K6 | navigation p95 76.5 ms; shell 259.49 kB gzip | target met; visited p95 37.7 ms, hovered p95 76.5 ms; browser test e2e/perf/navigation.spec.ts; S082 round 2: the hover also preloads the block chunks, and a loaded block renders without Suspense, so no fallback is shown and no 300 ms hold applies |
| 2026-12-06 | S081 | K6 | navigation p95 80.7 ms; shell 259.49 kB gzip | target met; visited p95 35 ms, hovered p95 80.7 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-07 | S083 | K4 | 0 failed of 5166; old session worked | target met; pnpm rehearse:upgrade |
| 2026-12-07 | S083 | K4 | 0 failed of 5289; old session worked | target met; pnpm rehearse:upgrade |
| 2026-12-07 | S083 | K4 | 0 failed of 5161; old session worked | target met; pnpm rehearse:upgrade |
| 2026-12-07 | S086 | K6 | navigation p95 82 ms; shell 259.49 kB gzip | target met; integration run; visited p95 41 ms, hovered p95 82 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-07 | S081 | K6 | navigation p95 80.7 ms; shell 259.49 kB gzip | target met; visited p95 29 ms, hovered p95 80.7 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-07 | S087 | K1 | 0 leaks (291 cases) | target met; packages/server/test/isolation, 8 of 8 tenant tables and 27 of 27 tenant procedures covered; `pnpm kpi:k1:selftest` red on each of the three planted leaks |
| 2026-12-07 | S083 | K4 | 0 failed of 5471; old session worked | target met; pnpm rehearse:upgrade |
| 2026-12-07 | S066 | K5 | signup 2.99 s; provisioning 0.66 s | target met; mock payment; browser test e2e/signup.spec.ts |
| 2026-12-07 | S081 | K6 | navigation p95 77.7 ms; shell 259.49 kB gzip | target met; visited p95 26.8 ms, hovered p95 77.7 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-07 | S083 | K4 | 0 failed of 5109; old session worked | target met; pnpm rehearse:upgrade |
| 2026-12-07 | S066 | K5 | signup 3.42 s; provisioning 0.72 s | target met; mock payment; browser test e2e/signup.spec.ts |
| 2026-12-07 | S081 | K6 | navigation p95 68.2 ms; shell 265.98 kB gzip | target met; visited p95 32 ms, hovered p95 68.2 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-08 | T04S17 | K4 | 0 failed of 5889; old session worked | target met; pnpm rehearse:upgrade |
| 2026-12-08 | T04S17 | K4 | 0 failed of 6369; old session worked | target met; pnpm rehearse:upgrade |
| 2026-12-08 | T04S17 | K4 | 0 failed of 5955; old session worked | target met; pnpm rehearse:upgrade |
| 2026-12-08 | T04S17 | K4 | 0 failed of 5885; old session worked | target met; pnpm rehearse:upgrade |
| 2026-12-08 | T04S17 | K4 | 0 failed of 5769; old session worked | target met; pnpm rehearse:upgrade |
| 2026-12-08 | T04S24 | K5 | signup 4.54 s; provisioning 0.75 s | target met; mock payment; browser test e2e/signup.spec.ts |
| 2026-12-08 | T04S24 | K6 | navigation p95 85.2 ms; shell 272.38 kB gzip | target met; visited p95 44.9 ms, hovered p95 85.2 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-08 | T04S24 | K3 | list p95 634.5 ms; total 1029.3 ms | target missed; with the read condition; 2000000 records, page 50 |
| 2026-12-08 | T04S24 | K3 | list p95 630.4 ms; total 914.2 ms | target missed; with the read condition; 2000000 records, page 50 |
| 2026-12-08 | T04S24 | K3 | list p95 611.5 ms; total 847.6 ms | target missed; with the read condition; 2000000 records, page 50 |
| 2026-12-08 | T04S24 | K5 | signup 3.36 s; provisioning 0.8 s | target met; mock payment; browser test e2e/signup.spec.ts |
| 2026-12-08 | T04S24 | K6 | navigation p95 95.8 ms; shell 272.38 kB gzip | target met; visited p95 43.5 ms, hovered p95 95.8 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-08 | T04S24 | K6 | navigation p95 86.1 ms; shell 272.38 kB gzip | target met; visited p95 43.5 ms, hovered p95 86.1 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-08 | T04S24 | K3 | list p95 580.3 ms; total 776.7 ms | target missed; with the read condition; 2000000 records, page 50 |
| 2026-12-08 | T04S24 | K5 | signup 3.36 s; provisioning 0.73 s | target met; mock payment; browser test e2e/signup.spec.ts |
| 2026-12-08 | T04S24 | K6 | navigation p95 94.1 ms; shell 272.38 kB gzip | target met; visited p95 45.2 ms, hovered p95 94.1 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-08 | T04S24 | K6 | navigation p95 96.1 ms; shell 272.38 kB gzip | target met; visited p95 48 ms, hovered p95 96.1 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-08 | T04S24 | K6 | navigation p95 48.7 ms; shell 272.49 kB gzip | target met; visited p95 48.7 ms, hovered p95 37.7 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-08 | T04S24 | K3 | list p95 559.1 ms; total 764.2 ms | target missed; with the read condition; 2000000 records, page 50 |
| 2026-12-08 | T04S24 | K5 | signup 3.27 s; provisioning 0.7 s | target met; mock payment; browser test e2e/signup.spec.ts |
| 2026-12-08 | T04S24 | K6 | navigation p95 39.6 ms; shell 272.49 kB gzip | target met; visited p95 34.3 ms, hovered p95 39.6 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-08 | T04S25 | K1 | 373 cases, 0 failed; tenant tables covered 11 of 11; tenant procedures covered 36 of 36 | target met; `pnpm kpi:k1` (acceptance of track T04) |
| 2026-12-08 | T04S25 | K2 | 6627 of 6627 matrix cases pass, 0 fail (frozen matrix 737, preview matrix 5890) | target met; `pnpm kpi:k2` (acceptance of track T04) |
| 2026-12-08 | T04S25 | K7 | 65 of 65 fixture cases open, 0 fail | target met; `pnpm kpi:k7` (acceptance of track T04) |
| 2026-12-08 | T04S25 | KF9a | 6 kinds, 2000 cases each, laws L1 to L5 hold | target met; `KF9_FULL=1 pnpm test packages/config/test/merge-laws.test.ts packages/config/test/server` |
| 2026-12-08 | T04S25 | KF9b | 12 fixtures, 11 overrides converted, 0 differing objects | target met; `KF9_FULL=1 pnpm test packages/config/test/merge-laws.test.ts packages/config/test/server` |
| 2026-12-08 | T04S25 | KF9c | 1 revs, 1 versions, doc 38 bytes, 5000 objects | target met; `KF9_FULL=1 pnpm test packages/config/test/merge-laws.test.ts packages/config/test/server --silent=false` |
| 2026-12-08 | T04S25 | KF9d | cold 132.4 ms, warm 2.6 ms, resolveConfig calls 1, 5000 objects, 300 roles | target met; `KF9_FULL=1 pnpm test packages/config/test/merge-laws.test.ts packages/config/test/server --silent=false` |
| 2026-12-08 | T04S25 | K4 | 0 failed of 5402; old session worked | target met; pnpm rehearse:upgrade |
