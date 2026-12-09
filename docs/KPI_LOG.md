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
| 2026-12-08 | T11BS01 | K4 | 0 failed of 5882; old session worked | target met; pnpm rehearse:upgrade |
| 2026-12-08 | T11BS01 | K4 | 0 failed of 6185; old session worked | target met; pnpm rehearse:upgrade |
| 2026-12-08 | T11BS01 | K4 | 0 failed of 6133; old session worked | target met; pnpm rehearse:upgrade |
| 2026-12-08 | T11BS05 | KF1 | max p95 27.5 ms at 5,000 tenants | target met; p95 at 5,000: first page 5.4 ms, search 27.5 ms, filtered next page 7.3 ms; at 50,000 (no target): first page 7.7 ms, search 137.3 ms, filtered next page 13.3 ms; plans at 50,000: created_desc on tenants_created_idx, name_asc on tenants_name_idx; search "Copper Garden" matched 35 at 5,000; page 50 |
| 2026-12-08 | T11BS05 | KF1 | max p95 21.4 ms at 5,000 tenants | target met; p95 at 5,000: first page 4.7 ms, search 21.4 ms, filtered next page 5.6 ms; at 50,000 (no target): first page 7.9 ms, search 148.2 ms, filtered next page 9.7 ms; plans at 50,000: created_desc on tenants_created_idx, name_asc on tenants_name_idx; search "Copper Garden" matched 35 at 5,000; page 50 |
| 2026-12-08 | T11BS05 | KF1 | max p95 22.3 ms at 5,000 tenants | target met; p95 at 5,000: first page 4.4 ms, search 22.3 ms, filtered next page 4.4 ms; at 50,000 (no target): first page 9.3 ms, search 143.7 ms, filtered next page 10.7 ms; plans at 50,000: created_desc on tenants_created_idx, name_asc on tenants_name_idx; search "Copper Garden" matched 35 at 5,000; page 50 |
| 2026-12-08 | T11BS06 | K4 | 0 failed of 6247; old session worked | target met; pnpm rehearse:upgrade |
| 2026-12-08 | T11BS06 | KF1 | max p95 25.2 ms at 5,000 tenants | target met; p95 at 5,000: first page 3.9 ms, search 25.2 ms, filtered next page 4.7 ms; at 50,000 (no target): first page 8.3 ms, search 144.2 ms, filtered next page 9.4 ms; plans at 50,000: created_desc on tenants_created_idx, name_asc on tenants_name_idx; search "Copper Garden" matched 35 at 5,000; page 50 |
| 2026-12-08 | T11BS06 | K3 | list p95 561.5 ms; total 722.2 ms | target missed; with the read condition; 2000000 records, page 50 |
| 2026-12-08 | T11BS06 | K5 | signup 3.26 s; provisioning 0.72 s | target met; mock payment; browser test e2e/signup.spec.ts |
| 2026-12-08 | T11BS06 | K6 | navigation p95 82.3 ms; shell 266.11 kB gzip | target met; visited p95 32.3 ms, hovered p95 82.3 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-08 | T11BS06 | K4 | 0 failed of 6127; old session worked | target met; pnpm rehearse:upgrade |
| 2026-12-08 | T11BS06 | KF1 | max p95 21.5 ms at 5,000 tenants | target met; p95 at 5,000: first page 3.5 ms, search 21.5 ms, filtered next page 6.5 ms; at 50,000 (no target): first page 8 ms, search 116.8 ms, filtered next page 8.1 ms; plans at 50,000: created_desc on tenants_created_idx, name_asc on tenants_name_idx; search "Copper Garden" matched 28 at 5,000; page 50 |
| 2026-12-08 | T11BS06 | K3 | list p95 526 ms; total 907 ms | target missed; with the read condition; 2000000 records, page 50 |
| 2026-12-08 | T11BS06 | K5 | signup 3.57 s; provisioning 0.72 s | target met; mock payment; browser test e2e/signup.spec.ts |
| 2026-12-08 | T11BS06 | K6 | navigation p95 76.2 ms; shell 266.11 kB gzip | target met; visited p95 40.7 ms, hovered p95 76.2 ms; browser test e2e/perf/navigation.spec.ts |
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
| 2026-12-08 | T11BS06 | K4 | 0 failed of 6316; old session worked | target met; pnpm rehearse:upgrade |
| 2026-12-08 | T11BS06 | KF1 | max p95 24.1 ms at 5,000 tenants | target met; p95 at 5,000: first page 6.6 ms, search 24.1 ms, filtered next page 4.3 ms; at 50,000 (no target): first page 7 ms, search 135 ms, filtered next page 10.9 ms; plans at 50,000: created_desc on tenants_created_idx, name_asc on tenants_name_idx; search "Copper Garden" matched 28 at 5,000; page 50 |
| 2026-12-08 | S081 | K6 | navigation p95 95 ms; shell 266.18 kB gzip | target met; visited p95 41.6 ms, hovered p95 95 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-08 | S025 | K3 | list p95 562.5 ms; total 789.3 ms | target missed; with the read condition; 2000000 records, page 50 |
| 2026-12-08 | T11BS06 | K4 | 0 failed of 6302; old session worked | target met; pnpm rehearse:upgrade |
| 2026-12-08 | T11BS06 | KF1 | max p95 25 ms at 5,000 tenants | target met; p95 at 5,000: first page 6.5 ms, search 25 ms, filtered next page 5.5 ms; at 50,000 (no target): first page 8 ms, search 141 ms, filtered next page 11.1 ms; plans at 50,000: created_desc on tenants_created_idx, name_asc on tenants_name_idx; search "Copper Garden" matched 28 at 5,000; page 50 |
| 2026-12-08 | S081 | K6 | navigation p95 85.8 ms; shell 266.18 kB gzip | target met; visited p95 42.3 ms, hovered p95 85.8 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-08 | T11BS06 | KF1 | max p95 15.3 ms at 5,000 tenants | target met; p95 at 5,000: first page 4.5 ms, search 15.3 ms, filtered next page 4.6 ms; at 50,000 (no target): first page 6.9 ms, search 130.2 ms, filtered next page 9.8 ms; plans at 50,000: created_desc on tenants_created_idx, name_asc on tenants_name_idx; search "Copper Garden" matched 28 at 5,000; page 50 |
| 2026-12-08 | T10PS10 | K6 | navigation p95 99.9 ms; shell 266.11 kB gzip | target met; visited p95 35.9 ms, hovered p95 99.9 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-08 | T10PS10 | K6 | navigation p95 86.8 ms; shell 266.11 kB gzip | target met; visited p95 50.2 ms, hovered p95 86.8 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-08 | T10PS10 | K6 | navigation p95 89.7 ms; shell 266.11 kB gzip | target met; visited p95 34.6 ms, hovered p95 89.7 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-08 | T10P | K6 | navigation p95 77.9 ms; shell 266.18 kB gzip | target met; visited p95 40.2 ms, hovered p95 77.9 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-08 | T14PS06 | KM1 | 195 table rows, 203 tests passed in happy-dom and 203 in node; 2000 of 2000 generated | target met |
| 2026-12-08 | S081 | K6 | navigation p95 93.9 ms; shell 266.18 kB gzip | target met; visited p95 49.5 ms, hovered p95 93.9 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-08 | S081 | K6 | navigation p95 65.5 ms; shell 266.18 kB gzip | target met; visited p95 32.9 ms, hovered p95 65.5 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-08 | S083 | K4 | 0 failed of 6915; old session worked | target met; pnpm rehearse:upgrade |
| 2026-12-08 | S083 | K4 | 0 failed of 6902; old session worked | target met; pnpm rehearse:upgrade |
| 2026-12-08 | S083 | K4 | 0 failed of 6795; old session worked | target met; pnpm rehearse:upgrade |
| 2026-12-08 | S083 | K4 | 0 failed of 6428; old session worked | target met; pnpm rehearse:upgrade |
| 2026-12-09 | T13AS10 | KI2 | p95 120.8 ms | target met; p95 120.8 ms, median 89.9 ms over 50 calls; 1000 ids over 10 types, every id confirmed (packages/server/test/device/open-timing.ts) |
| 2026-12-09 | T13AS10 | KI1 | warm p95 582.5 ms | target missed; warm p95 582.5 ms, warm median 522.6 ms, cold median 632.3 ms, warm/cold median 0.83 (at most 0.6); cold p95 662.8 ms; 15 warm and 15 cold runs, 50 rows, production build (e2e/perf/warm-start.spec.ts) |
| 2026-12-09 | T13AS10 | KI2 | p95 77.1 ms | target met; p95 77.1 ms, median 67.3 ms over 50 calls; 1000 ids over 10 types, every id confirmed (packages/server/test/device/open-timing.ts) |
| 2026-12-09 | T13AS10 | KI1 | warm p95 350.1 ms | target met; warm p95 350.1 ms, warm median 299.1 ms, cold median 614.6 ms, warm/cold median 0.49 (at most 0.6); cold p95 724.4 ms; 15 warm and 15 cold runs, 50 rows, production build (e2e/perf/warm-start.spec.ts) |
| 2026-12-09 | S081 | K6 | navigation p95 107.8 ms; shell 274.19 kB gzip | target met; visited p95 45.3 ms, hovered p95 107.8 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-09 | S081 | K6 | navigation p95 81.3 ms; shell 273.93 kB gzip | target met; visited p95 42.2 ms, hovered p95 81.3 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-09 | T13AS10 | KI2 | p95 73.1 ms | target met; p95 73.1 ms, median 59.1 ms over 50 calls; 1000 ids over 10 types, every id confirmed (packages/server/test/device/open-timing.ts) |
| 2026-12-09 | T13AS10 | KI1 | warm p95 310.9 ms | target met; warm p95 310.9 ms, warm median 269 ms, cold median 607.4 ms, warm/cold median 0.44 (at most 0.6); cold p95 669.4 ms; 15 warm and 15 cold runs, 50 rows, production build (e2e/perf/warm-start.spec.ts) |
| 2026-12-09 | T13AS10 | KI2 | p95 90.6 ms | target met; p95 90.6 ms, median 72.8 ms over 50 calls; 1000 ids over 10 types, every id confirmed (packages/server/test/device/open-timing.ts) |
| 2026-12-09 | T13AS10 | KI1 | warm p95 348.1 ms | target met; warm p95 348.1 ms, warm median 275.9 ms, cold median 624.4 ms, warm/cold median 0.44 (at most 0.6); cold p95 668.2 ms; 15 warm and 15 cold runs, 50 rows, production build (e2e/perf/warm-start.spec.ts) |
| 2026-12-09 | S081 | K6 | navigation p95 77 ms; shell 273.93 kB gzip | target met; visited p95 33 ms, hovered p95 77 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-09 | T13AS10 | KI2 | p95 68.2 ms | target met; p95 68.2 ms, median 60.8 ms over 50 calls; 1000 ids over 10 types, every id confirmed (packages/server/test/device/open-timing.ts) |
| 2026-12-09 | T13AS10 | KI1 | warm p95 252.9 ms | target met; warm p95 252.9 ms, warm median 223.9 ms, cold median 575.5 ms, warm/cold median 0.39 (at most 0.6); cold p95 634.2 ms; 15 warm and 15 cold runs, 50 rows, production build (e2e/perf/warm-start.spec.ts) |
| 2026-12-09 | S081 | K6 | navigation p95 75.2 ms; shell 273.92 kB gzip | target met; visited p95 31 ms, hovered p95 75.2 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-09 | S081 | K6 | navigation p95 68 ms; shell 274 kB gzip | target met; visited p95 27 ms, hovered p95 68 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-09 | S081 | K6 | navigation p95 63.8 ms; shell 274 kB gzip | target met; visited p95 29.9 ms, hovered p95 63.8 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-09 | S081 | K6 | navigation p95 100.6 ms; shell 274.02 kB gzip | target met; visited p95 44.1 ms, hovered p95 100.6 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-09 | S081 | K6 | navigation p95 85.8 ms; shell 274.02 kB gzip | target met; visited p95 39.6 ms, hovered p95 85.8 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-09 | T13AS12 | KI3 | 14 of 14 device browser tests pass (at rest 2, wipes 7) | target met |
| 2026-12-09 | S083 | K4 | 0 failed of 7087; old session worked | target met; pnpm rehearse:upgrade |
| 2026-12-09 | T13AS10 | KI2 | p95 124.9 ms | target met; p95 124.9 ms, median 103.7 ms over 50 calls; 1000 ids over 10 types, every id confirmed (packages/server/test/device/open-timing.ts) |
| 2026-12-09 | T13AS10 | KI1 | warm p95 410.1 ms | target met; warm p95 410.1 ms, warm median 352.5 ms, cold median 705.6 ms, warm/cold median 0.5 (at most 0.6); cold p95 753.1 ms; 15 warm and 15 cold runs, 50 rows, production build (e2e/perf/warm-start.spec.ts) |
| 2026-12-09 | T13AS12 | K3 | list p95 41.5 ms; total 1075.3 ms | target missed; with the read condition; 2000000 records, page 50 |
| 2026-12-09 | S066 | K5 | signup 4.48 s; provisioning 0.77 s | target met; mock payment; browser test e2e/signup.spec.ts |
| 2026-12-09 | S081 | K6 | navigation p95 91.1 ms; shell 274.02 kB gzip | target met; visited p95 47.8 ms, hovered p95 91.1 ms; browser test e2e/perf/navigation.spec.ts |
| 2026-12-09 | S083 | K4 | 0 failed of 6915; old session worked | target met; pnpm rehearse:upgrade |
| 2026-12-09 | T13AS10 | KI2 | p95 117.6 ms | target met; p95 117.6 ms, median 98.7 ms over 50 calls; 1000 ids over 10 types, every id confirmed (packages/server/test/device/open-timing.ts) |
| 2026-12-09 | T13AS10 | KI1 | warm p95 387.3 ms | target met; warm p95 387.3 ms, warm median 329.8 ms, cold median 669.2 ms, warm/cold median 0.49 (at most 0.6); cold p95 720.1 ms; 15 warm and 15 cold runs, 50 rows, production build (e2e/perf/warm-start.spec.ts) |
| 2026-12-09 | T13AS12 | K3 | list p95 38.5 ms; total 992.3 ms | target met; with the read condition; 2000000 records, page 50 |
| 2026-12-09 | S066 | K5 | signup 4.55 s; provisioning 0.75 s | target met; mock payment; browser test e2e/signup.spec.ts |
| 2026-12-09 | S081 | K6 | navigation p95 107.1 ms; shell 274.02 kB gzip | target met; visited p95 50.3 ms, hovered p95 107.1 ms; browser test e2e/perf/navigation.spec.ts |
