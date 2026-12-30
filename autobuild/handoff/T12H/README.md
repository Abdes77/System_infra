# Hand-over of track T12H (chain A since 29 December 2026)

Branch `claude/final-build-t12h-a`, a copy of chain F's `claude/final-build-t12h` (draft pull request 221, not pushed to any more).

- **Closed** (table in `autobuild/GITHUB_VERIFY.md`): T12HS01 to T12HS05.
- **Built and reviewed:** T12HS06 (1b4139495), T12HS07a, T12HS07b. Their full verify is owed; one GitHub run may cover T12HS06, T12HS07a, T12HS07b, T12HS08a.
- **Main 5656e4d24 is merged** and joined with T12HS06 (`autobuild/reports/T12HmergeMain6.md`; reviewed, repaired). Main deletes `autobuild/plan.json`,
  `state.json`, `SPEC.md`, `PLAN_REVIEW.md` without a conflict: at every merge see that ours are still there, and that
  `git diff --no-renames --stat origin/main -- autobuild/archive` prints nothing (git writes ours over an archived run as a "rename").
- **Full runs:** GitHub by draft pull request 281 (order 1031): no pull request of the lane waits for a machine, no conflict with main, one run at a time.
- **Local databases:** never run a test from a second worktree: its migrations stay in the shared test databases. Repair: with no test running drop
  `erp_test`, `erp_multi_*`, `erp_moved_*`, then `pnpm db:setup`, `pnpm db:migrate --target test`.
- **Changing the plan or a brief:** only while the run is paused and nothing is issued (`pause` before a gate), then `replan`, `resume`, `next`.
- **Now:** `node autobuild/ab.mjs next`.
- **Closing:** pull request 281; it says that it replaces 221.
