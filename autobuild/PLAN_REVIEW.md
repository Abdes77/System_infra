# Review of the plan of track TIMPS1 (22 December 2026)

Three critics read `autobuild/plan.json` and the briefs. Their findings reached the planning agent as one numbered list
without the critics' names, so the first column says "not named". Numbers are those of that list. "Applied" means as asked.

| No. | Critic | Step | What was done |
| --- | --- | --- | --- |
| 1 | not named | S04 to S10c, S11 | Applied. The six case files of S03 are in `protect` of every step after S03 up to S10c, one by one; `settle.ts`, `staging.ts`, `plan.ts` in the steps after S09b, S06d, S07. New files there stay possible. S11 may only add or tighten |
| 2 | not named | S03, gate script | Applied. `red` wants `failed` for every "TIMPS1 case" test and one plain world test that passed; tried with failed, skipped and passed reports |
| 3 | not named | S12, gate script | Applied. The command `full` and its 2,400 s check are gone; the gate reads the builder's line, the copy of the report and the three `--only` phases; the DECISIONS line with seconds and differences 5 and 8 is a check |
| 4 | not named | S12 | Applied. `pnpm kpi:k4 --gate` (900 s), `kpi:k5` and `kpi:k7` (300 s each), with `kpis` entries and brief lines |
| 5 | not named | S09a, S12 | Applied. The full 1,000/1,000/1,000 measure is in `mark.slow.test.ts` (900 s in both steps), a small one in `mark.test.ts`; the KPI's changed command is a checked DECISIONS line |
| 6 | not named | S06a, S03, S06d | Applied. `scanSource` asks `stat` first (`file_gone`, the others go on; a store error retries), tested; the world's source has real bytes |
| 7 | not named | S02, S10b | Applied. The factory rows are ones the hook leaves alone; both briefs say so, and the hook's statements name only rows they change |
| 8 | not named | S06b | Applied. The brief's top says that the run is paused after S10b until both packages are finished and merged |
| 9 | not named | S09b | Applied. A staged row counts only when object key and source key equal the ledger's; test with the rows in another order |
| 10 | not named | S06c | Applied. 1 plus the greatest `object_no` of `intake_objects`, `intake_rows` and the project's `intake_writes`; no column |
| 11 | not named | S05, S06a, S10a | Applied, through one function `dropSourceFile` (S05) that all three use. The bytes go at once also within the hour; only `deleted_at` waits, so that the sweep removes them again should the link put them back. It replaces the order in design 5.7; S10a says so. S06a depends on S05 for it |
| 12 | not named | S05, S06c | Applied. `limits` is in `addSource` and `stagePage`; `JobContext` has none, so S06c names how a job reads them |
| 13 | not named | S02, S04 | Applied. `octet_length(<value>::text) <= 1048576` in the table and in the store, tested at the edge |
| 14 | not named | S10c, S06d | Applied. `intake_sources.notices` may name tables and zip entries, never a cell |
| 15 | not named | S06a, S06d, S10a | Applied. `{ clock?, sliceMs? }` |
| 16 | not named | all but S12 | Applied. The gate script's `added` reads the seconds from the copy and prints the line; it counts new test files, not tests added to files that exist. S10c totals the track and fails over 5 s a test |
| 17 | not named | all | Applied. The reviewer's rule stands in every brief; freshness holds in the phases build and review; the line needs its seconds and the copy `success: true` |
| 18 | not named | S11, S12 | Applied. K1's seconds are reported; over 240 s goes to the chain session, the limit stays |
| 19 | not named | S01 | Applied. Both pinned lists are owned; `packages/i18n` is in the test command |
| 20 | not named | S09a, S08 | Applied. S09a depends on S04, S08 on S06a |
| 21 | not named | S12 | Applied. `git fetch --unshallow` only when the clone is shallow; the check that it is not stays |
