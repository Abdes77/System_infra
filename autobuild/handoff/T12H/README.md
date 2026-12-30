# Hand-over of track T12H (chain A since 29 December 2026)

Branch `claude/final-build-t12h-a`, a copy of chain F's `claude/final-build-t12h` (draft pull request 221, not pushed to any more).

- **Closed** (table in `autobuild/GITHUB_VERIFY.md`): T12HS01 to T12HS03b.
- **Built and reviewed, full verify owed:** T12HS04a, T12HS04b, T12HS04c, T12HS05.
- **Main 79c123d8e is merged**; reports `autobuild/reports/T12HmergeMain{2,4}.md` with their reviews.
- **Running since 30 December, 02:45 UTC:** the full `pnpm verify` of that merge commit in `/home/user/t12h-verify`. Exit 0: four `local` lines in
  `autobuild/GITHUB_VERIFY.md` with its commit and base 79c123d8e. Red: find the cause. Lost with the container: run it again, with no other
  database work beside it, in a folder that the user `postgres` can enter (not the scratchpad).
- **GitHub instead** (order 1031): draft pull request 281, when no pull request of the lane waits for a machine and the branch does not conflict
  with main; at most one run per track, cancelled after 20 minutes in the queue.
- **Changing the plan or a brief:** only while the run is paused between two steps (`pause` before the review's gate), then `replan`, `resume`, `next`.
- **Then:** `node autobuild/ab.mjs resume`, `next`: T12HS06.
- **Closing:** pull request 281; it says that it replaces 221.
