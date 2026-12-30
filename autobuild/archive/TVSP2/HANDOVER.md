# TVSP2: handover note

## 30 December 2026: the last part, steps 08 and 09

All 15 steps are done. Branch `claude/final-build-tvsp2-b-a`, a small second pull request after 196. Read `reports/TVSP2S08.md` first.

- **Target missed:** a whole local run takes over 90 minutes (5,691 s, 5,912 s) against 850 s and the 1,000 s limit. GitHub's shards carry equal work.
- **Open at the closing:** GitHub's run of the last commit, all jobs green; its KVSP1 row, a `- TVSP2 close:` line and the verdict in the row QVSP2.5 of `docs/BUILD_REPORT.md`.
- **Open for the chain:** where `pnpm test:split` and `pnpm test:legacy` run from now on (measured last on 24 December and in TVSP2S07); the number of workers (chain A).
- **No longer true below:** the advice to resume the run with `ab.mjs`, and `whole-verify.mjs`.

## 29 December 2026, evening: main 6e466b920 merged, undo blocks, balanced shards, repairs after the review

Read `reports/TVSP2-merge-main-2.md` first. Branch `claude/final-build-tvsp2-b-a`, pull request 196.

- **Done:** four merges of main (5067f0a71, 7215d8ee0, 3e7bada16, 6e466b920); undo blocks for about 500 more test files; balanced shards; the repair of the worker that got slower with every file (`closeConnections`); no `node-fresh` file leaves a server, a request under way or a timer that does something to the next one; the count baseline.
- **Last merge of main:** 217c2c8ae (pull request 284); GitHub was green on ddd5322fb before it.
- **Reviewed:** everything up to 55c8762d1, pass with notes; the notes are repaired.
- **Open, in this order:**
  1. GitHub's run on the last commit. `verify` was green on 7912b7840; 55c8762d1 had one case out of time (`export-pieces`), repaired.
  2. A look at the commits after 55c8762d1: `export-pieces`, three files isolated again, the durations case, how `vitest.config.ts` stores what it found.
  3. The new `node-fresh` files have not all run in one single worker; they have in a shuffled order with two.
- **Not touched:** the points of the older note below.

## 24 December 2026, before the pause to 29 December 16:00 UTC

- **State:** 13 of 15 steps done; main d156b873f and cc4631227 are merged (`reports/TVSP2-merge-main.md`, `reports/TVSP2-merge-main.review.md`). No conflict is open. The run is paused and lies in `autobuild/archive/TVSP2/`, so that main's `autobuild/` stays clean when the pull request lands. No agent runs.
- **To resume for S08 and S09:** after the pull request is in main, merge main into `claude/final-build-tvsp2-b-a`, `git mv` the files of `autobuild/archive/TVSP2/` back into `autobuild/` (all but `FABLE_OWED.md`, which never moved), commit, `node autobuild/ab.mjs takeover --lean`, `resume`, `watchdog <check-in id>`, check-in on (`trig_01CXZZqDapvmx32a23znQqxS`), `start`. S08 was issued but no agent has begun it.
- **Correct before S08 starts:** `checks/whole-verify.mjs` calls `autobuild/verify-split.mjs`, which main deleted; two commands in `plan.json` name cases main renamed; the limits (whole verify 1,000 s, target 850 s) were set for about 57,600 tests, and the merged tree has 84,153 (one cold run 1,732 s).
- **Not proven here:** a whole verify, K1/K2 and split on the tree of the second merge. A planted leak against the isolation suite with the undo blocks in place was not run. Commit a5aeb8c6e (checks) was not reviewed.
- **When pull request 186's rebuild was merged,** step 06's compaction of a grown test database was taken out with its tests; main's `rebuild-grown.mjs` stays.
- **Open notes:** the review's table; `packages/server/test/isolation/changes.test.ts` calls `feed.expire()` without a second try; the delete of `tenant.jobs_done` in `packages/db/src/logs.ts` is slow with stale statistics; `packages/server/test/email/events.test.ts` and `cron-drain.test.ts` failed once each without a cause found; KINB9 does not count a worker's polling (about 1.5 s).
