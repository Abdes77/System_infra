# TKNWS12b review · Acceptance (diff checks against the merge base)

Reviewed the diff 430a8487..e7c01346. It changes `autobuild/kpi.json`, `docs/acceptance/suites.json` and `autobuild/state.json`, adds rows at the end of `docs/KPI_LOG.md`, and adds the report `autobuild/reports/TKNWS12b.md`. No code, test or frozen contract file changed, no test was loosened and nothing was copied, so no `THIRD_PARTY.md` row is due. No repair was made, so there is no duplicate of main's code.

## Problems found

1. **The "not worse than main" verdict for K3 was not complete (low, brief and honest readings).**
   - Item 2 says K3, K5, K6 and K7 must be "not worse than main". The report gives K3 as list p95 28.1 ms and total 502.8 ms, against main's 38.6 ms and 482.6 ms. It explains the 20 ms rise as run-to-run spread.
   - The commit also holds a later K3, K5, K6 and K4 run: the last four rows of `docs/KPI_LOG.md` and `autobuild/kpi.json`. In that run K3 was list p95 44.9 ms and total 693.5 ms, and K4's latency p95 was 3941 ms, so the machine was under load. Neither the report nor any row compares that reading with main. The only `TKNWS12b K3` row is the one the measurement wrote, and it checks only the absolute target.
   - Both readings meet the absolute target (300 ms and 1000 ms). The track changes no list or grouping code (`git diff --stat <merge base> HEAD -- packages tools` shows only knowledge, schema, catalog, config and test wiring), so the rise is not caused by this track. No target was described as met when it was missed.
   - **Changed:** I added one row at the end of `docs/KPI_LOG.md`. It records both K3 readings against main's reading, gives the rise in each, and says why it is put down to load.
2. **The wording about TKNWS10's FABLE_OWED row is slightly off (info).**
   - The report says TKNWS10's review "says no `src` repair was made". That review did repair `packages/knowledge/src/html.ts` (hidden-text detection). What it said is that no file under `packages/server/src/knowledge/**` changed.
   - The plan asks for an independent review of TKNWS10 "for any repair of isolation, permissions or the gate". The `html.ts` repair is none of those, so no `TKNWS10` row is due. The conclusion holds. I did not change the report.

## Checked, no change needed

- **Item 4:** `git diff --stat $(git merge-base HEAD origin/main) -- e2e` prints nothing. The wider diff with `apps`, `packages/blocks`, `packages/blocks-staff`, `packages/ui` and `packages/builder` also prints nothing. The merge base is 3f8d8bec.
- **Item 5:** `node tools/checks/frozen.mjs --reviewed` exits 0 ("52 frozen files match the manifest and are reviewed"). `node tools/checks/findings.mjs --schema` exits 0. This track's findings F-29 and F-30 are both low and closed (`closedBy` set).
- **Item 6:** the review reports of TKNWS03, 05, 09, 10 and 11 exist and are not empty. `autobuild/FABLE_OWED.md` has the rows TKNWS03, TKNWS05, TKNWS09, TKNWS11 and `TKNWS11 (review)`.
- **K1 coverage:** `isolation-inputs/knowledge.ts` names the ten `knowledge.*` procedures. `isolation-jobs/knowledge.ts` names `knowledge.crawl` and `knowledge.extract`. `tenant-tables.ts` lists the three knowledge tables. The quoted detail line matches the KPI_LOG rows.
- **KK readings, re-run here:**
  - `crawl.test.ts`: 11 of 11 pass.
  - `extract.test.ts`: 12 of 12 pass.
  - `KNOWLEDGE_KPI=1` `retrieve.test.ts`: 10 of 10 pass. It printed "36 of 36 questions (100.0 %)" and "p95 4.2 ms, median 2.7 ms, max 5.8 ms over 50 questions".
  - The builder's figures (11, 12 and 10 tests; 36 of 36; p95 3.0 ms over 50 questions and 500 facts) are consistent with these.
- **Verify duration:** main's last reading of 898.3 s (TVSP close) is in `docs/KPI_LOG.md`. The branch's readings, 654.3 s in the report and 674.7 s in `suites.json`, are both lower, so nothing is owed under "For the chain session".
- **Readings in the report against the KPI_LOG rows:** K1, K2, K4 (5113 requests, p95 73 ms), K5, K6, K7, KVSP1 and KK1 to KK3 match.
- **`pnpm verify`:** exits 0 after my change (905 files passed, 32690 tests passed, 30 skipped).
- I did not re-run the strict `pnpm accept:run` of item 1. It includes `test:e2e`, which takes about 33 minutes, and my change is one line of documentation. Its suites in `docs/acceptance/suites.json` passed in this commit.
