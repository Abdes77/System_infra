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
| 2026-12-08 | T07BS17 | KF1 | 1086/1086 server and browser | target met; 0 corrections |
| 2026-12-08 | T07BS17 | KF2 | 10000 generated cases, 0 differences; 500 SQL formulas x 30 rows, 0 differences | target met; json and table storage |
| 2026-12-08 | T07BS17 | KF3 | 15.47 kB gzip, no Chevrotain | target met; limit 25 kB |
| 2026-12-08 | T07BS17 | KF4 | 57.6 ms for 10000 evaluations | target met; limit 250 ms |
| 2026-12-08 | S025 | K3 | list p95 615.9 ms; total 854.8 ms | target missed; with the read condition; 2000000 records, page 50 |
| 2026-12-08 | S081 | K6 | navigation p95 108.7 ms; shell 265.98 kB gzip | target met; visited p95 40.2 ms, hovered p95 108.7 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-08 | S025 | K3 | list p95 645.4 ms; total 897 ms | target missed; with the read condition; 2000000 records, page 50 |
| 2026-12-08 | S081 | K6 | navigation p95 109.1 ms; shell 265.98 kB gzip | target met; visited p95 43.7 ms, hovered p95 109.1 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-07 | T01CS04 | KF | recovered in 3.9 s; 42 tables equal; sign-in ok | pnpm rehearse:recovery; a second local database as the other host |
| 2026-12-08 | T01CS07 | KF | recovered in 4.2 s; 42 tables equal; sign-in ok | pnpm rehearse:recovery; a second local database as the other host |
| 2026-12-08 | T01CS07 | K5 | signup 5.49 s; provisioning 1.13 s | target met; mock payment; browser test e2e/signup.spec.ts |
| 2026-12-08 | T01CS07 | K5 | signup 3.57 s; provisioning 0.61 s | target met; mock payment; browser test e2e/signup.spec.ts |
| 2026-12-07 | P00S11 | K6 | navigation p95 78.4 ms; shell 266.11 kB gzip | target met; visited p95 44.3 ms, hovered p95 78.4 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-07 | P00S11 | K3 | list p95 639.6 ms; total 733.1 ms | target missed; with the read condition; 2000000 records, page 50 |
| 2026-12-07 | P00S11 | K6 | navigation p95 84.9 ms; shell 266.11 kB gzip | target met; visited p95 39.4 ms, hovered p95 84.9 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-07 | P00S11 | K3 | list p95 579.1 ms; total 746.9 ms | target missed; with the read condition; 2000000 records, page 50 |
| 2026-12-08 | P00S11 | K6 | navigation p95 95.3 ms; shell 266.11 kB gzip | target met; visited p95 35.9 ms, hovered p95 95.3 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-08 | P00S11 | K3 | list p95 542.3 ms; total 851.2 ms | target missed; with the read condition; 2000000 records, page 50 |
| 2026-12-08 | T01BS06 | K3 | list p95 28.3 ms; total 679.6 ms | target met; with the read condition; 2000000 records, page 50 |
| 2026-12-08 | T01BS06 | K3 | list p95 29.8 ms; total 669 ms | target met; with the read condition; 2000000 records, page 50 |
| 2026-12-08 | T01BS07 | K3 | list p95 29.5 ms; total 669.6 ms | target met; with the read condition; 2000000 records, page 50 |
| 2026-12-08 | T01BS07 | K3 | list p95 29 ms; total 658.8 ms | target met; with the read condition; 2000000 records, page 50 |
| 2026-12-08 | T01BS07 | K3 | list p95 25.7 ms; total 691.2 ms | target met; with the read condition; 2000000 records, page 50 |
| 2026-12-08 | S083 | K4 | 0 failed of 5111; old session worked | target met; pnpm rehearse:upgrade |
| 2026-12-08 | S066 | K5 | signup 3.76 s; provisioning 0.64 s | target met; mock payment; browser test e2e/signup.spec.ts |
| 2026-12-08 | S081 | K6 | navigation p95 71.2 ms; shell 266.11 kB gzip | target met; visited p95 30.5 ms, hovered p95 71.2 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-08 | S083 | K4 | 0 failed of 5112; old session worked | target met; pnpm rehearse:upgrade |
| 2026-12-08 | S066 | K5 | signup 3 s; provisioning 0.56 s | target met; mock payment; browser test e2e/signup.spec.ts |
| 2026-12-08 | S081 | K6 | navigation p95 70.2 ms; shell 266.11 kB gzip | target met; visited p95 30.6 ms, hovered p95 70.2 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-08 | T01BS09 | K3 | list p95 20.1 ms; total 660.3 ms | target met; with the read condition; 2000000 records, page 50 |
| 2026-12-08 | S083 | K4 | 0 failed of 5107; old session worked | target met; pnpm rehearse:upgrade |
| 2026-12-08 | T01BS09 | K3 | list p95 23.6 ms; total 692.8 ms | target met; with the read condition; 2000000 records, page 50 |
| 2026-12-08 | S083 | K4 | 0 failed of 5105; old session worked | target met; pnpm rehearse:upgrade |
| 2026-12-08 | T01BS09 | K3 | list p95 29 ms; total 704.7 ms | target met; with the read condition; 2000000 records, page 50 |
| 2026-12-08 | T01BS09 | K3 | no reading: `pnpm exec tsx tools/perf/k3-run.ts` failed (1) | |
| 2026-12-08 | S083 | K4 | 0 failed of 5106; old session worked | target met; pnpm rehearse:upgrade |
| 2026-12-08 | T01BS09 | K3 | list p95 26.9 ms; total 722.2 ms | target met; with the read condition; 2000000 records, page 50 |
| 2026-12-08 | S083 | K4 | 0 failed of 5108; old session worked | target met; pnpm rehearse:upgrade |
| 2026-12-08 | T08BS08 | K6 | navigation p95 91 ms; shell 266.11 kB gzip | target met; visited p95 40 ms, hovered p95 91 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-08 | T08BS08 | K6 | navigation p95 87.5 ms; shell 266.11 kB gzip | target met; visited p95 44.8 ms, hovered p95 87.5 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-08 | T08BS08 | K6 | navigation p95 96.4 ms; shell 266.11 kB gzip | target met; visited p95 34 ms, hovered p95 96.4 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-08 | T01C | K5 | signup 3.98 s; provisioning 0.79 s | target met; mock payment; browser test e2e/signup.spec.ts |
| 2026-12-08 | T01C | K5 | signup 3.73 s; provisioning 0.67 s | target met; mock payment; browser test e2e/signup.spec.ts |
| 2026-12-08 | T01B | K3 | list p95 33.5 ms; total 698.9 ms | target met; with the read condition; 2000000 records, page 50 |
| 2026-12-08 | T01B | K4 | 0 failed of 5411; old session worked | target met; pnpm rehearse:upgrade |
| 2026-12-08 | T01B | K3 | list p95 31.5 ms; total 885.2 ms | target met; with the read condition; 2000000 records, page 50 |
| 2026-12-08 | T01B | K4 | 0 failed of 5465; old session worked | target met; pnpm rehearse:upgrade |
| 2026-12-08 | T01B | K5 | signup 3.11 s; provisioning 0.58 s | target met; mock payment; browser test e2e/signup.spec.ts |
| 2026-12-08 | T01B | K6 | navigation p95 79.6 ms; shell 266.17 kB gzip | target met; visited p95 41.4 ms, hovered p95 79.6 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-08 | S081 | K6 | navigation p95 95 ms; shell 266.18 kB gzip | target met; visited p95 41.6 ms, hovered p95 95 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-08 | S025 | K3 | list p95 562.5 ms; total 789.3 ms | target missed; with the read condition; 2000000 records, page 50 |
| 2026-12-08 | manual | K3 | no reading: `pnpm exec tsx tools/perf/k3-run.ts` failed (1) | |
| 2026-12-08 | S083 | K4 | 0 failed of 5350; old session worked | target met; pnpm rehearse:upgrade |
| 2026-12-08 | manual | K3 | list p95 34.8 ms; total 746.8 ms | target met; with the read condition; 2000000 records, page 50 |
| 2026-12-08 | manual | K3 | list p95 26 ms; total 674.3 ms | target met; with the read condition; 2000000 records, page 50 |
| 2026-12-08 | S083 | K4 | 0 failed of 5226; old session worked | target met; pnpm rehearse:upgrade |
| 2026-12-08 | S066 | K5 | signup 3.25 s; provisioning 0.56 s | target met; mock payment; browser test e2e/signup.spec.ts |
| 2026-12-08 | S081 | K6 | navigation p95 79.1 ms; shell 266.18 kB gzip | target met; visited p95 38.2 ms, hovered p95 79.1 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-08 | S081 | K6 | navigation p95 85.8 ms; shell 266.18 kB gzip | target met; visited p95 42.3 ms, hovered p95 85.8 ms; browser test e2e/perf/navigation.spec.ts |
