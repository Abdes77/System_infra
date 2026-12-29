# TVSP2: handover note

## 29 December 2026, 14:00 UTC: third merge of main, undo blocks, balanced shards

Read `reports/TVSP2-merge-main-2.md` first. Branch `claude/final-build-tvsp2-b-a`, pull request 196. Nothing below is reviewed yet.

- **Done:** merge of main 5067f0a71 (typecheck, lint, check green); 509 more test files with an undo block; balanced shards; repair of the worker that got slower with every file (`closeConnections`).
- **Open, in this order:**
  1. GitHub's run of the pull request: the measurement of speed, and the first run of all files on this tree. The runs of f20875b39 and 1e19d166a were red in four files, both causes repaired. The run of 5be5a3d6c no longer had them, but two others (`experiments/tenant-tick`, `billing/revenue-webhook`), which have a process of their own again; GitHub has not run that yet. More files with work that outlives them may show up the same way: take their undo block out, or make them wait for their work.
  2. An independent review of everything since 486ce89d9. No product code of sign-in, permissions or isolation differs from main, but about 40 test files of sign-in have a changed first hook.
  3. The new `node-fresh` files ran once with two workers, all together, and not yet all in one worker (`vitest run --project node-fresh --maxWorkers=1`, over 40 minutes here).
- **Done and checked:** the count baseline (3,221 files, 142,667 tests; all 142,611 of main are in it by name).
- **Not touched:** the points of the older note below.

## 24 December 2026, before the pause to 29 December 16:00 UTC

- **State:** 13 of 15 steps done; main d156b873f and cc4631227 are merged (`reports/TVSP2-merge-main.md`, `reports/TVSP2-merge-main.review.md`). No conflict is open. The run is paused and lies in `autobuild/archive/TVSP2/`, so that main's `autobuild/` stays clean when the pull request lands. No agent runs.
- **To resume for S08 and S09:** after the pull request is in main, merge main into `claude/final-build-tvsp2-b-a`, `git mv` the files of `autobuild/archive/TVSP2/` back into `autobuild/` (all but `FABLE_OWED.md`, which never moved), commit, `node autobuild/ab.mjs takeover --lean`, `resume`, `watchdog <check-in id>`, check-in on (`trig_01CXZZqDapvmx32a23znQqxS`), `start`. S08 was issued but no agent has begun it.
- **Correct before S08 starts:** `checks/whole-verify.mjs` calls `autobuild/verify-split.mjs`, which main deleted; two commands in `plan.json` name cases main renamed; the limits (whole verify 1,000 s, target 850 s) were set for about 57,600 tests, and the merged tree has 84,153 (one cold run 1,732 s).
- **Not proven here:** a whole verify, K1/K2 and split on the tree of the second merge. A planted leak against the isolation suite with the undo blocks in place was not run. Commit a5aeb8c6e (checks) was not reviewed.
- **When pull request 186's rebuild was merged,** step 06's compaction of a grown test database was taken out with its tests; main's `rebuild-grown.mjs` stays.
- **Open notes:** the review's table; `packages/server/test/isolation/changes.test.ts` calls `feed.expire()` without a second try; the delete of `tenant.jobs_done` in `packages/db/src/logs.ts` is slow with stale statistics; `packages/server/test/email/events.test.ts` and `cron-drain.test.ts` failed once each without a cause found; KINB9 does not count a worker's polling (about 1.5 s).
