STATUS: DONE

TKNWS12 · Acceptance (attempt 2). Attempt 1 failed only on `frozen:reviewed`. It flagged lines 1281, 1442 and 1649 of `docs/DECISIONS.md` (contract records for `tenancy.md` and `permissions.md`) with "no merge commit holds ...". Those records came from main. The merge commits that hold those contract versions now exist in the repository's refs (main and the other tracks merged since then), so the check passes without any change. I ran the whole strict run again so that every reading below comes from one run on this tree. No code, test or frozen file was changed in this attempt.

## Done when

1. **`pnpm verify` exits 0.** It ran as the `verify` suite of the strict run below: `pass 648.9 s  verify`. Tail: `Test Files  905 passed | 17 skipped (922)`, `Tests  32690 passed | 30 skipped (32720)`.

2. **The strict `pnpm accept:run` of item 1 exits 0.**
   `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,egress:attacks,kpi:k1,kpi:k2,kpi:k4 --strict` ran in the background. Output:
   ```
   pass        648.9 s  verify
   pass       1939.9 s  test:e2e
   pass         15.2 s  check:selftest
   pass         90.8 s  kpi:k1
   pass         44.1 s  kpi:k2
   pass        180.4 s  kpi:k4
   pass          0.3 s  frozen:reviewed
   pass            0 s  e2e-gate:reviewed
   pass          3.4 s  egress:attacks
   ITEM1 EXIT 0
   ```
   - test:e2e: `184 passed (32.2m)`, which is 1939.9 s, under the 2,100 s cap.
   - **K1** (`detail`): `K1: 0 leaks (1560 cases, 0 failed; tenant tables covered 68 of 68; tenant procedures covered 141 of 141; tenant jobs covered 34 of 34)`. This covers:
     - the three knowledge tables 3700 to 3702;
     - the ten `knowledge.*` procedures (`packages/server/test/isolation-inputs/knowledge.ts`);
     - the jobs `knowledge.crawl` and `knowledge.extract` (`packages/server/test/isolation-jobs/knowledge.ts`).
   - **K2**: `K2: 100% (12134 of 12134 matrix cases pass, 0 fail (frozen matrix 737, preview matrix 5890, workflow principal matrix 988, matrix folder 4519))`.
   - **K4**: `0 failed of 5111 requests (60/s over 85 s; A 534, B 4577; latency p50 19 ms, p95 225 ms); old browser session kept working after the switch ...; jobs: 1534 events counted, 0 lost, 0 run twice; online steps under load: 0300_record_versions 190 rows, 0301_record_links 258 rows`. Target met, with migrations 3700 to 3702 in the tree.

   **The run of item 2 exits 0.** `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7` printed `pass kpi:k3`, `pass kpi:k5`, `pass kpi:k6`, `pass kpi:k7` and `ITEM2 EXIT 0`. Each reading against `main` (`git show origin/main:autobuild/kpi.json`):

   | KPI | This branch | main | Verdict |
   | --- | --- | --- | --- |
   | K3 | list p95 38.7 ms, grouped total 567.8 ms | 38.6 ms, 482.6 ms | See below |
   | K5 | signup 4.03 s, provisioning 0.81 s | 4.52 s, 0.76 s | Not worse |
   | K6 | navigation p95 39.8 ms, shell 298.88 kB gzip | 43.8 ms, 299.44 kB | Not worse |
   | K7 | 100% (68 of 68 fixture cases open, 0 fail) | 100% (69 of 69) | Not worse |

   - K3 is a real reading: the record index was ready (`index ready: 3 of 3 fields, 6000000 entries`; 2,000,000 records, split layout, with the read condition). The p95 is the same as main's. The grouped total is 85 ms higher, but well under the 1,000 ms target, and this step's first run gave 516.2 ms. The track changes no list or grouping code, so I count the difference as run-to-run spread. It is recorded in KPI_LOG, not hidden.
   - K7: main has one fixture case that was merged after this track's last merge of main.

3. **KK1, KK2 and KK3 tests pass.**
   - `pnpm test packages/server/test/knowledge/crawl.test.ts` (KK1): `Tests  11 passed (11)`.
   - `pnpm test packages/server/test/knowledge/extract.test.ts` (KK2): `Tests  12 passed (12)`.
   - `KNOWLEDGE_KPI=1 pnpm test packages/server/test/knowledge/retrieve.test.ts` (KK3): `Tests  10 passed (10)`. The verbose run printed:
     - `KK3 retrieval: expected fact in the first 5 for 36 of 36 questions (100.0 %)`
     - `KK3 retrieval timing over 500 facts: p95 4.0 ms, median 2.7 ms, max 4.4 ms over 50 questions (target 30 ms)`

   **Both `git diff --stat` of item 4.**
   - `git diff --stat origin/main -- e2e` prints nothing: no browser test was added.
   - The second command, `git diff --stat origin/main -- e2e apps packages/blocks packages/blocks-staff packages/ui packages/builder`, does print six files under `packages/blocks`. None of them comes from this track. Main moved after this track's last merge (commit `19e00c1a T09BS03: The runtime reads views`, merged into main by PR #56). Measured against the merge base, the track's own diff is empty: `git diff --stat $(git merge-base HEAD origin/main) HEAD -- e2e apps packages/blocks packages/blocks-staff packages/ui packages/builder` prints nothing. So the track adds no screen, block or page. See Deviations.

4. **`node tools/checks/frozen.mjs --reviewed` exits 0.** Output: `frozen ok: 52 frozen files match the manifest and are reviewed`.
   - `node tools/checks/findings.mjs --schema` exits 0: `findings ok: docs/security/findings.json, docs/security/findings.lock.json and docs/THREAT_MODEL.md agree`.
   - The track has two findings, F-34 (low) and F-35 (low). Both are closed by their tests. No finding of the track is open at high.
   - `pnpm check` passes, including the frozen, e2e-gate and findings checks.

   **Every review report and `FABLE_OWED.md` row of item 6 exists.**
   - Review reports, none empty: `TKNWS03.review.md` 2664 B, `TKNWS05.review.md` 5556 B, `TKNWS09.review.md` 4749 B, `TKNWS10.review.md` 4206 B, `TKNWS11.review.md` 4935 B.
   - `autobuild/FABLE_OWED.md` rows: lines 113 to 117 are `| TKNW | TKNWS03 |`, `TKNWS05`, `TKNWS09`, `TKNWS11` and `TKNWS11 (review)`.
   - No `TKNWS10` row is due: its review says "No source file under `packages/server/src/knowledge/**` or `procedures/knowledge.ts` changed, so no `autobuild/FABLE_OWED.md` row is due".

5. **The report has every reading.** K1 to K7, KK1 to KK3, the verify duration and the requirement lines are all here. Every reading is also a row in `docs/KPI_LOG.md`, added lines only. The rows of attempt 1 stay because they were real readings too; this attempt's rows come after them.

## Verify duration (item 8)

- `pnpm verify` on this branch: 648.9 s in this attempt (644.2 s in attempt 1).
- main's last reading in `docs/KPI_LOG.md`: 898.3 s warm (TVSP close, 2026-12-17).
- No rise, so nothing to report to the chain session.

## Requirements

- **Q37.1:** `packages/knowledge/src/{robots,frontier,html,extract,text,rank,categories}.ts`. Proved by `packages/knowledge/test/*.test.ts`; `imports.test.ts` proves there is no `@erp/server` import and no network.
- **Q37.2:** `packages/db/migrations/tenant/3700_knowledge_sources.sql`, `3701_knowledge_items.sql`, `3702_knowledge_crawl_pages.sql`. Proved by `packages/db/test/knowledge-tables.test.ts`; the K1 run covers 68 of 68 tables.
- **Q37.3:** `packages/config/src/features.ts` (`knowledge.core`, `knowledge.crawl`, both off) and the catalog namespace `knowledge` in `packages/i18n/locales/en.json` and `ar-XB.json`. Proved by the `feature-keys` and `literal-text` checks of `pnpm check`.
- **Q37.4:** `packages/server/src/knowledge/items.ts`. Proved by `packages/server/test/knowledge/items.test.ts`.
- **Q37.5:** `packages/server/src/knowledge/{site,sources,crawl,crawl-job,jobs}.ts`. Proved by `packages/server/test/knowledge/sources.test.ts` and `crawl.test.ts` (KK1).
- **Q37.6:** `packages/server/src/knowledge/{model,extract}.ts`. Proved by `packages/server/test/knowledge/model.test.ts` and `extract.test.ts` (KK2).
- **Q37.7:** `packages/server/src/knowledge/retrieve.ts`. Proved by `packages/server/test/knowledge/retrieve.test.ts` (KK3, with `KNOWLEDGE_KPI=1`).
- **Q37.8:** `packages/api-contract/src/contract/knowledge.ts` and `packages/server/src/procedures/knowledge.ts`. Proved by `packages/server/test/procedures/knowledge.test.ts`, `packages/server/test/isolation-inputs/knowledge.ts` and K1 (141 of 141 procedures).
- **Q37.9:** proved by `packages/server/test/isolation/knowledge.test.ts`, `packages/server/test/isolation-jobs/knowledge.ts`, K1 (0 leaks, 34 of 34 jobs) and the `egress:attacks` suite (pass).
- **Q37.10:**
  - No page or block: the track's own diff against the merge base, under `e2e`, `apps`, `packages/blocks*`, `packages/ui` and `packages/builder`, is empty.
  - No file under `e2e/`: `git diff --stat origin/main -- e2e` is empty.
  - Ported files are recorded: `THIRD_PARTY.md` has 23 lines that name knowledge files. TKNWS13 checks these rows.

## Deviations

- Item 4, the second `git diff --stat` against `origin/main`, is not empty: it lists six files under `packages/blocks`. All six come from main's T09B merge (PR #56, commit `19e00c1a`), which landed after this track last merged main. The track itself changes none of these paths: the diff against the merge base is empty. Merging main is out of scope for this step (it belongs to the closing of the track session). After that merge the literal command will print nothing.

## Skipped

- None. Every live check of this step ran locally.

## Searches (rule 14)

- None: acceptance readings are not generic code.

## For the chain session

- Nothing to report: verify did not rise.
