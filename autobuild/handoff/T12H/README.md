# Hand-over of track T12H (chain A since 29 December 2026)

Branch `claude/final-build-t12h-a`, a copy of chain F's `claude/final-build-t12h` (draft pull request 221, not pushed to any more).

- **Closed** (table in `autobuild/GITHUB_VERIFY.md`): T12HS01, T12HS01b, T12HS01c.
- **Built and reviewed, not closed:** T12HS02a (c7f9adadc), T12HS02b (1b2afba0b), T12HS03 (4bdb4802d), T12HS03b (f1f109dda).
- **Main 5067f0a71 is merged** (3f606898a): `autobuild/reports/T12HmergeMain2.md`, approved in `T12HmergeMain2.review.md`. The open briefs
  were corrected after it.
- **Running since 29 December, 13:13 UTC:** the full `pnpm verify` on 3f606898a in a worktree of its own. Exit 0: four `local` lines in
  `autobuild/GITHUB_VERIFY.md` with that commit and base 5067f0a71. Red: find the cause, it closes nothing. Lost with the container: run
  it again on the head, with no other database work beside it (all vitest processes share `erp_test`).
- **Then:** `node autobuild/ab.mjs resume`, `next`: T12HS04a.
- **Closing:** the pull request comes from this branch and says that it replaces 221.
