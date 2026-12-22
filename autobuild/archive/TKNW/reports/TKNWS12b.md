STATUS: DONE

Start: `git apply --3way autobuild/failed/TKNWS12.patch` applied cleanly (kpi.json, KPI_LOG rows, suites.json). Its older KPI_LOG rows stay as that run's real readings; this run's rows are appended and tagged TKNWS12b. The merge base is 3f8d8bec (after `git fetch origin main`).

## Done when
1. `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,egress:attacks,kpi:k1,kpi:k2,kpi:k4 --strict` exit 0. Every suite passed: verify 654.3 s, test:e2e 1920.9 s (under the 2,100 s cap), check:selftest 12.7 s, kpi:k1 75.1 s, kpi:k2 37.2 s, kpi:k4 177.9 s, frozen:reviewed, e2e-gate:reviewed, egress:attacks.
   - K1 detail: "1560 cases, 0 failed; tenant tables covered 68 of 68; tenant procedures covered 141 of 141; tenant jobs covered 34 of 34". 0 leaks. The detail line does not name the knowledge items one by one. The knowledge tables 3700 to 3702, the ten `knowledge.*` procedures and the two jobs are in the covered sets (`packages/server/test/isolation-inputs/knowledge.ts`, `isolation-jobs/knowledge.ts`, `TENANT_TABLES`).
   - K2: 100% (12134 of 12134).
   - K4: 0 failed of 5113 requests, p50 14 ms, p95 73 ms, jobs 1534 events, 0 lost, 0 twice. It passes with tenants 3700 to 3702 migrated.
2. `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7` exit 0, all pass.
   - K3: list p95 28.1 ms, grouped total 502.8 ms, index ready 3 of 3 fields. Main's reading from the TKNWS12 run was 38.6 ms and 482.6 ms. p95 is better. Total is 20 ms higher, within the run-to-run spread; this track changes no list code.
   - K5: signup 3.48 s, provisioning 0.71 s. Main: 4.52 s, 0.76 s.
   - K6: navigation p95 33 ms, shell 298.88 kB. Main: 43.8 ms, 299.44 kB.
   - K7: 100% (68 of 68 fixtures open). Main has 69 cases; one merged after this track's last merge.
   - Main's readings are from the TKNWS12 run; I did not re-run main.
3. KK1: `pnpm test packages/server/test/knowledge/crawl.test.ts`: 11 of 11 pass. KK2: `extract.test.ts`: 12 of 12 pass. KK3: `KNOWLEDGE_KPI=1 pnpm test .../retrieve.test.ts`: 10 of 10 pass. Printed: "expected fact in the first 5 for 36 of 36 questions (100.0 %)" and "p95 3.0 ms, median 2.1 ms, max 3.5 ms over 50 questions" (target 30 ms). All six files in `packages/server/test/knowledge` together: 70 of 70.
4. `git diff --stat $(git merge-base HEAD origin/main) -- e2e` prints nothing. The same for `-- e2e apps packages/blocks packages/blocks-staff packages/ui packages/builder`: nothing.
5. `node tools/checks/frozen.mjs --reviewed` exit 0. `node tools/checks/findings.mjs --schema` exit 0. The accept run also ran frozen:reviewed and e2e-gate:reviewed, both pass. No finding of this track is open at high. TKNWS11's F-29 and F-30 are closed (`closedBy` set).
6. Reviews: `autobuild/reports/TKNWS03.review.md`, `TKNWS05`, `TKNWS09`, `TKNWS10` and `TKNWS11.review.md` all exist and are not empty. `autobuild/FABLE_OWED.md` has the rows for TKNWS03, TKNWS05, TKNWS09, TKNWS11 and `TKNWS11 (review)`. TKNWS10's review says no `src` repair was made, so no row is due for it. Nothing was added.
7. Requirement proofs:
   - Q37.1: `packages/knowledge/test/{robots,frontier,html,text,extract,rank}.test.ts`
   - Q37.2: `packages/db/test/knowledge-tables.test.ts`
   - Q37.3: catalog and feature-key checks in `pnpm verify`, plus `packages/server/test/knowledge/items.test.ts`
   - Q37.4: `packages/server/test/knowledge/items.test.ts`
   - Q37.5: `packages/server/test/knowledge/{sources,crawl}.test.ts` (KK1)
   - Q37.6: `packages/server/test/knowledge/{model,extract}.test.ts` (KK2)
   - Q37.7: `packages/server/test/knowledge/retrieve.test.ts` (KK3)
   - Q37.8: `packages/server/test/procedures/knowledge.test.ts`
   - Q37.9: `packages/server/test/isolation/knowledge.test.ts`, `isolation-inputs/knowledge.ts`, `isolation-jobs/knowledge.ts`, K1
   - Q37.10: empty diffs of item 4, `THIRD_PARTY.md` rows for the ported files
8. Verify duration: 654.3 s (32690 tests passed, 30 skipped, 905 files). Main's last reading in `docs/KPI_LOG.md` is 898.3 s (TVSP close, 2026-12-17). No rise.

KPI rows are appended to `docs/KPI_LOG.md` (K1, K2, K4, K5, K6, K7, KVSP1, KK1 to KK3, tagged TKNWS12b). `autobuild/kpi.json` and `docs/acceptance/suites.json` are written by the measurements. K3 went to the log through the measurement (row "TKNWS12b K3").

Deviations: none. The two diff checks use the merge base, as the brief says.
Skipped: none. No live check was needed.
For the chain session: verify time is lower than main's last reading; no rise to report.
