# Hand-over of track T17O (30 December 2026, 04:40 UTC)

**Last state without T15I: commit 406444dfc5** (holds main 79c123d8e). By the chain session's decision of 30 December 2026, 04:35 UTC, T15I's branch `claude/final-build-t15i-f-a` is merged after it (merge commit, nothing pushed to that branch, nothing changed in its files) and T17OS04 to T17OS18 are built on it. If the full run of the three waiting steps is red only because of T15I's unfinished work, they are run on this commit plus main in a second worktree.

**Closed:** T17OS01, T17OS02a, T17OS06a. **Built and independently reviewed, not closed:** T17OS02, T17OS03, T17OS06b (code at 9197e91d9; main 79c123d8e merged). They wait for one full run at exit 0.

**Full runs so far** (none counts): 5 red of 146,054 on af9c92ed0 (`revenue/deletion`, since repaired in main; T17O-F1); stopped at a red one on 9197e91d9 (T17O-F2); a third on 9197e91d9 with `packages/ads-wire-google/test/media.test.ts`, a limit in time (order 1043, repaired in pull request 304). No failure in this track's code.

**To close the three steps, when pull request 304 is in main:**
1. Merge main (lists: theirs first, ours last; `tools/test/count-baseline.json` as JSON, key by key, indent 1, `tests` = sum), typecheck, lint, check, `pnpm db:migrate` and `--target test`, push.
2. `node autobuild/steps/t17o-checks.mjs verify T17OS02`, `wait T17OS02`; or GitHub's run on a draft pull request and `t17o-checks.mjs github T17OS02` (orders 1031, 1038).
3. Exit 0: write `Verify: exit 0 in <n> s` in `autobuild/reports/T17OS02.md`, `verified T17OS02`, `node autobuild/ab.mjs gate --wait 540`. For the review action the independent review is done: its report is `autobuild/reviews-pending/T17OS02.review.md`; copy it to `autobuild/reports/`, then the gate.
4. The same for T17OS03 and T17OS06b: their code is on the branch, their reports and review reports lie in `autobuild/reviews-pending/` (`verify <step>` takes over the green run of the same code). Delete that folder at the end.

**All other steps wait for T15I** (`waits_for` in `autobuild/plan.json`). Its steps 01a, 01b, 04, 05c, 08, 11b and 14 free T17OS04 to T17OS18 and are done with review on chain A's branch; T17OS20 to T17OS22 need T15I closed and in main. Then: merge, refresh the briefs that say `Refreshed against: not yet`, `replan`, `ready T17OS04`.

**Open:** K1 took 271 to 331 s here against the 240 s of `ready T17OS20` (goes to main's keeper before T17OS20). K4 answered slowly (median 8.6 to 11.2 s; about 5 s before the switch too), cause unknown, 0 failed requests. T17OS12 needs its `Option:` line. Local databases that held an older `1700` to `1702` are made anew (`erp_multi_*` and `erp_moved_*` too).
