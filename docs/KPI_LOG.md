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
| 2026-12-08 | S066 | K5 | signup 2.93 s; provisioning 0.53 s | target met; mock payment; browser test e2e/signup.spec.ts |
| 2026-12-08 | S081 | K6 | navigation p95 67 ms; shell 265.98 kB gzip | target met; visited p95 31.6 ms, hovered p95 67 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-08 | S066 | K5 | signup 2.99 s; provisioning 0.55 s | target met; mock payment; browser test e2e/signup.spec.ts |
| 2026-12-08 | S081 | K6 | navigation p95 68.3 ms; shell 265.98 kB gzip | target met; visited p95 32.8 ms, hovered p95 68.3 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-08 | S066 | K5 | signup 3.67 s; provisioning 0.69 s | target met; mock payment; browser test e2e/signup.spec.ts |
| 2026-12-08 | S081 | K6 | navigation p95 84.8 ms; shell 265.98 kB gzip | target met; visited p95 41.1 ms, hovered p95 84.8 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-08 | T02AS11 | K4 | 0 failed of 6255; old session worked | target met; pnpm rehearse:upgrade |
| 2026-12-08 | T02AS11 | K3 | list p95 605.4 ms; total 1009.5 ms | target missed; with the read condition; 2000000 records, page 50 |
| 2026-12-08 | T02AS11 | K3 | list p95 630.5 ms; total 805.7 ms | target missed; with the read condition; 2000000 records, page 50 |
| 2026-12-08 | T02AS11 | K4 | 0 failed of 6010; old session worked | target met; pnpm rehearse:upgrade |
| 2026-12-08 | T02AS11 | K3 | list p95 614.7 ms; total 771.2 ms | target missed; with the read condition; 2000000 records, page 50 |
| 2026-12-08 | T02AS11 | K4 | 0 failed of 6075; old session worked | target met; pnpm rehearse:upgrade |
| 2026-12-08 | T02AS11 | K3 | list p95 598.3 ms; total 842.8 ms | target missed; with the read condition; 2000000 records, page 50 |
| 2026-12-08 | T02AS11 | K4 | 0 failed of 7031; old session worked | target met; pnpm rehearse:upgrade |
| 2026-12-08 | T02AS11 | K3 | list p95 625.7 ms; total 876.3 ms | target missed; with the read condition; 2000000 records, page 50 |
| 2026-12-08 | T02AS18 | KJ1 | 0 lost, 0 twice of 2000 events, 5 kills | target met; pnpm kpi:jobs (whole run 414.9 s) |
| 2026-12-08 | T02AS18 | KJ2 | p95 1.35 s | target met; pnpm kpi:jobs (whole run 414.9 s) |
| 2026-12-08 | T02AS18 | KJ3 | p95 1.26 s | target met; pnpm kpi:jobs (whole run 414.9 s) |
| 2026-12-08 | T02AS18 | KJ1 | 0 lost, 0 twice of 2000 events, 5 kills | target met; pnpm kpi:jobs (whole run 413.4 s) |
| 2026-12-08 | T02AS18 | KJ2 | p95 1.33 s | target met; pnpm kpi:jobs (whole run 413.4 s) |
| 2026-12-08 | T02AS18 | KJ3 | p95 1.16 s | target met; pnpm kpi:jobs (whole run 413.4 s) |
| 2026-12-08 | T02AS18 | KJ1 | 0 lost, 0 twice of 2000 events, 5 kills | target met; pnpm kpi:jobs (whole run 415.7 s) |
| 2026-12-08 | T02AS18 | KJ2 | p95 1.38 s | target met; pnpm kpi:jobs (whole run 415.7 s) |
| 2026-12-08 | T02AS18 | KJ3 | p95 1.02 s | target met; pnpm kpi:jobs (whole run 415.7 s) |
| 2026-12-08 | T02AS19 | K4 | 0 failed of 5955; old session worked; jobs 1786 events, 0 lost, 0 twice | target met; pnpm rehearse:upgrade |
| 2026-12-08 | T02AS19 | K4 | 0 failed of 6494; old session worked; jobs 1948 events, 0 lost, 0 twice | target met; pnpm rehearse:upgrade |
| 2026-12-08 | T02AS19 | K4 | 0 failed of 6365; old session worked; jobs 1909 events, 0 lost, 0 twice | target met; pnpm rehearse:upgrade |
| 2026-12-08 | T02AS20a | K3 | list p95 591 ms; total 781.9 ms | target missed; with the read condition; 2000000 records, page 50 |
| 2026-12-08 | T02AS20a | K3 | list p95 558.8 ms; total 758.9 ms | target missed; with the read condition; 2000000 records, page 50 |
| 2026-12-08 | T02AS20a | K3 | list p95 558.6 ms; total 874.2 ms | target missed; with the read condition; 2000000 records, page 50 |
| 2026-12-08 | T02AS20a | K3 | list p95 550.4 ms; total 802 ms | target missed; with the read condition; 2000000 records, page 50 |
| 2026-12-08 | T02AS20a | K3 | list p95 611.5 ms; total 771.5 ms | target missed; with the read condition; 2000000 records, page 50 |
| 2026-12-08 | T02AS20a | K3 | list p95 622.4 ms; total 967.6 ms | target missed; with the read condition; 2000000 records, page 50 |
