# TWS5: hand-over at the pause of 24 December 2026 (chain A: the account stops)

15 of 17 steps are done, reviewed and pushed. TWS5S15 (acceptance) was issued and its agent was cut off in the middle; TWS5S16 (documents) and the closing are open.

- `TWS5S15.patch` holds what the agent had written: `docs/KPI_LOG.md`, `autobuild/kpi.json`, `docs/acceptance/suites.json`, three rows of `autobuild/FINDINGS.md`, one line of `docs/DECISIONS.md`. Nothing of it is gated and there is no report.
- Every KPI was measured and met by the agent's own rows (24 December, 06:50 to 08:30 UTC): KWS14 0, KWS15 0, TWS5-SPEED 19.4 ms (target 20), K1 0 leaks (3,391 cases, 125 of 125 tables, 293 of 293 procedures, 65 of 65 jobs), K2 100 %, K3 55.9 ms and
  623 ms, K4 0 failed of 5,108, K5 8.24 s, K6 98.8 ms, K7 100 %; `test:e2e` 191 passed, 0 failed.
- **THE STEP CANNOT PASS AS IT IS WRITTEN, and the agent was about to report BLOCKED:** its gate runs `accept:run --only check:selftest,kpi:k1,kpi:k2,kpi:k4 --strict`, and there the suites `kpi:k1` (limit 240 s) and `kpi:k2` (limit 100 s) were stopped
  on time in both runs; run directly they pass in 337 s and 100 s. K1 is over its limit without this track's two files (19 s), so it is a matter of main (rows TWS5-TWS5S15-1 to -3). No limit was raised. The keeper has to settle it first (a faster
  suite, or its decision on the limits); see whether a newer main has done so before the step is run again. A limit is never raised by this track.
- The step's full `pnpm verify` was running at the cut and was stopped: the line `Verify: exit 0` is still to be earned.
- Main 3dc414200 is merged (between S13 and S14); the next merge is the one at closing. Main's record lines of frozen contracts stay.
- Reviews of the whole track are done, on Opus (`TWS5S14.review.md`) and on Fable (`TWS5-fable.review.md`); nothing is owed.
- TWS5-SPEED: 16.7 to 18.6 ms in three runs of 24 December, one reading of 20.5 ms (target 20): row TWS5-TWS5S14a-1 in `autobuild/FINDINGS.md`. Nothing else may run beside it.
- Rebuild `erp_test` before a full verify (order 165): `drop database erp_test`, `pnpm db:setup`, `pnpm db:migrate --target test`.
- For the closing message: (1) for TWS11: facts of origin `public` stand after `website` (S14a), and row TWS5-TWS5S14a-2 (`storeWebsiteFacts` lets a `public` fact block the company's own) is TWS11's; not told to chain A yet.
  (2) `autobuild/failed/TWS5-midnight-sealed-path.patch`: a tried repair of a defect of main, row TWS5-merge-1. (3) The `Deploy:` line is note 11a of `autobuild/plan.json`.

To go on: a fresh session runs `node autobuild/ab.mjs takeover --lean`, sets `commit_trailer` in the plan only between two steps (the guard counts it as an agent's edit otherwise), reads the `notes` of the plan, makes its own check-in,
then `node autobuild/ab.mjs resume` and `start`: TWS5S15 is issued again.

From the chain session, received after the pause (24 December): the account resumes on Tuesday 29 December, 16:00 UTC, and chain A wakes this track. Main was cc4631227 at 07:11 UTC.
To repair in this track before it closes: `packages/server/test/knowledge/profile.test.ts` looks for a short run of digits in text that also holds ids, so a random id can make it fail; it must look for the whole planted number instead
(reported by chain A, not checked here).
