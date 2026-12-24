# TWS5: hand-over at the pause of 24 December 2026 (chain A: the account stops)

15 of 17 steps are done, reviewed and pushed. TWS5S15 (acceptance) was issued and its agent was cut off in the middle; TWS5S16 (documents) and the closing are open.

- `TWS5S15.patch` holds what the agent had changed: readings only (`docs/KPI_LOG.md`, `autobuild/kpi.json`, `docs/acceptance/suites.json`, perhaps rows in `autobuild/FINDINGS.md`). Nothing of it is gated. There is no report, so it is not
  known which commands ended well: use it to see what was measured, or run the step anew without it.
- Main 3dc414200 is merged (between S13 and S14); the next merge is the one at closing. Main's record lines of frozen contracts stay.
- Reviews of the whole track are done, on Opus (`TWS5S14.review.md`) and on Fable (`TWS5-fable.review.md`); nothing is owed.
- TWS5-SPEED: 16.7 to 18.6 ms in three runs of 24 December, one reading of 20.5 ms (target 20): row TWS5-TWS5S14a-1 in `autobuild/FINDINGS.md`. Nothing else may run beside it.
- Rebuild `erp_test` before a full verify (order 165): `drop database erp_test`, `pnpm db:setup`, `pnpm db:migrate --target test`.
- For the closing message: (1) for TWS11: facts of origin `public` stand after `website` (S14a), and row TWS5-TWS5S14a-2 (`storeWebsiteFacts` lets a `public` fact block the company's own) is TWS11's; not told to chain A yet.
  (2) `autobuild/failed/TWS5-midnight-sealed-path.patch`: a tried repair of a defect of main, row TWS5-merge-1. (3) The `Deploy:` line is note 11a of `autobuild/plan.json`.

To go on: a fresh session runs `node autobuild/ab.mjs takeover --lean`, sets `commit_trailer` in the plan only between two steps (the guard counts it as an agent's edit otherwise), reads the `notes` of the plan, makes its own check-in,
then `node autobuild/ab.mjs resume` and `start`: TWS5S15 is issued again.
