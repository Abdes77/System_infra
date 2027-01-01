# TIMPS2 (undo of an import): hand-over, 1 January 2027, 03:05 UTC

Branch `claude/final-build-timps2-f` (chain F; it replaces `claude/final-build-timps2`). Main 07ecfa14fa is merged. The track rests by order 1343, until Tuesday 5 January (chains A, C, D) or Thursday 7 January, 13:00 UTC (chain F). No pull request is open. Nothing is online.

**Closed and reviewed:** S01, S02, S02b, S03, S04 (5 of 9).

**Open: S05** (starting an undo, and the list of what was kept), attempt 1 of 4. Built; the last commit of the branch holds it as unfinished work. Its own checks passed: `beside` (1,992 tests), `green case matrix mark`, `mounted`, `prepare`, K2 at 100 percent, `fences`. Not done: the whole verify (started at 03:00 UTC and stopped after a minute by order 1343, so it says nothing), the gate, the independent review.

**Next, in this order**
1. `pg_ctlcluster 16 main start`, `pnpm install --frozen-lockfile`, `pnpm db:setup`. The run is paused, and its runner is the session of chain F: another session takes it over first (`node autobuild/ab.mjs takeover`), then `node autobuild/ab.mjs resume`. Do not start a builder for S05: `next` says the action was issued and its report is there.
2. `mkdir -p .tmp/timps2; setsid nohup node autobuild/steps/timps2-gate.mjs run TIMPS2S05 > .tmp/timps2/start-TIMPS2S05.log 2>&1 &` (the whole verify, 75 to 90 minutes).
3. Before the gate, compare the counts by hand: `node tools/test/count.mjs --compare tools/test/count-baseline.json .tmp/timps2/<tree>.vitest.json`. The baseline was joined file by file when main was merged and no whole run has judged it yet. Every lost title must be one that main renamed or removed, in a file this branch did not change; only then write the baseline again.
4. `node autobuild/ab.mjs gate --wait 540`, then the review it prints. Then S05b, S06 (Fable review owed, line in `autobuild/FABLE_OWED.md`), S07, and the closing by CHAIN.md step 6.

**For the reviewer of S05**
- The builder took no condition out of the source to see a test fail; most of that work is left.
- No procedure may answer `undo_command_id`, and nothing may start the job past the refusal `newer_run` (reviews of S03 and S04; they stand in the brief).
- The query plan of `kept` was not read; its paging was tried with 300 rows.

**Traps**
- Everything under `autobuild/steps/` is protected while a step is open, and an edit there costs an attempt. Briefs, the step gate and main's merge only between two steps: `ab.mjs pause` before the last gate of a step.
- Order 1263 is in `timps2-gate.mjs`: S05 and S07 run everything; S05b and S06 run the packages changed since the last whole green run and their users. That run is looked for in `.tmp/timps2`, which a new machine does not have: there it runs everything until one whole run has passed.
- The gate deletes the report of a step when it fails: keep a copy outside `autobuild/reports`. The report goes back, with what happened, when there is nothing to build.
- At the last merge of main only `docs/DECISIONS.md` (both sides kept) and the count baseline were in conflict. The baseline: for each file main's entry where main changed it, else ours; then the sums again.
- `vcard.test.ts:54` of `packages/intake-files` is a test of time that was red once under load; it is with the keeper.

**Numbers taken:** tenant migration 4007 (an index on the ledger). No feature key, no dependency.

**Owed to others**
- To the merge with TIMPS, by whoever lands second: the case that `intake.load.start` refuses the preview from before an undo (`run_active` while it runs, `preview_outdated` after it stopped).
- TIMPC reads `undone_by_run_id` (a run that is `done`) and its `counts.undo.kept`. The undo does not clear `batch_import_id`; TIMPS does when a load is settled (its S10b).
- S07 names the owed undo screen.
- This note goes when the track closes.
