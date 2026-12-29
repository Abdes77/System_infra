# Hand-over of track TUI18 (deleted by the last commit of the close)

29 December 2026, 22:35 UTC, branch `claude/final-build-tui18-f-a`, chain A. All 27 steps are done and reviewed; the run is in `autobuild/archive/TUI18/`. Left of the close (`autobuild/CHAIN.md`, step 6):

1. merge `origin/main` once; the two SHOULD of `autobuild/reviews/TUI18-merge-main-3.review.md` repaired; both independently reviewed (Opus, high);
2. one full `pnpm verify` and one `pnpm test:e2e`, waited for by the session, not by an agent;
3. delete this folder; pull request (it replaces the old branch `claude/final-build-tui18-f`), GitHub green, `coord.mjs lane join ... --chain a`, one message to the chain session (`@parent`).
