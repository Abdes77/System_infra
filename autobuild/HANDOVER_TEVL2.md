# TEVL2, hand-over (chain A, session_016VpDmoLMdG9uAU1HK7CjjD; before it chain F)

Written 29 December 2026, 12:25 UTC. Branch `claude/final-build-tevl2-f-a` (copy of chain F's `claude/final-build-tevl2-f`; push only to the copy).

- **State on 29 December:** waits for TINB4, which chain A builds since 12:19 UTC (session_016VpDmmZ5JSCZiuRmGyRnsB,
  `claude/final-build-tinb4-e-f-a`). That track merges `main` itself, so `main` 5067f0a71 is NOT merged here: a merge was begun and
  dropped unfinished, untested and unreviewed (15 files in conflict against 5067f0a71). No product code changed since af9bc8eea.
- **Who goes on:** the chain session wakes this session when TINB4 is in `main`; the hourly check-in is off until then.

- **Done and reviewed:** all 13 steps. Main is merged up to `25691b4a5` (`3fdb80a14`, for TINB4; reviewed, `autobuild/archive/TEVL2/reports/TEVL2mergemain2.review.md`); TINB4 is merged up to its reviewed S08d
  (`ffabbcf00`), without its run files; the CRM import profiles are repaired (`6aaa9b1a4`, for TINB4 to cherry-pick).
  The briefs S07a to S09 hold both critics' findings (not taken: a higher gate limit in S08).
- **Now:** the run is finished and archived in `autobuild/archive/TEVL2/`. The track waits for TINB4 (not in `main`; parked at `53c9801b60`).
- **When TINB4 is in `main`:** merge `main` (an `opus` builder agent; TINB4's run files in `autobuild/reports/TINB4*` go where `main` has
  them), an independent review of the merge if it touches isolation or permissions, the checks of S06, S07a, S07b once more, then
  `pnpm verify`, `pnpm test:e2e`, both `--reviewed` checks, the reading of deleted files, delete this file, draft pull request,
  `subscribe_pr_activity`, "ready" with the `Deploy:` line to the chain session (`CHAIN.md` step 6, `CHAIN_F.md` 10).
