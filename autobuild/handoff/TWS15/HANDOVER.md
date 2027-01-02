# TWS15, early part: hand-over

Branch `claude/final-build-tws15`, base `main` at `1d94f40546`. True at 2 January 2027.

- **State (2 January, 10:40 UTC):** the plan is reviewed (11 findings written in). S01 is built and pushed as wip, not through its gate and NOT REVIEWED: nobody has compared old and new yet. Green so far by its builder's own run: signup, billing and plan-terms. Next: its gate, its review (line by line against `1d94f40546`), one whole GitHub run, then S02. `node autobuild/ab.mjs status` says where it stands.
- **Read, in this order:** `autobuild/SPEC.md` (one page: what, decisions, known limit), `autobuild/plan.json`, the brief of the next step in `autobuild/steps/`. Nothing else is needed to go on.
- **Go on with:** `node autobuild/ab.mjs status`, then `node autobuild/ab.mjs takeover --lean` in the new session (change `commit_trailer` in `plan.json` to that session's lines), then `autobuild/ORCHESTRATOR.md` from "Start".
- **Runs on GitHub:** one draft pull request, "TWS15: ... (draft, not for landing)", not opened yet. Each step owes a whole green run on its closing commit (order 1574); runs of the lane go first.
- **Shared files:** TWS3 changes `packages/server/src/sites/**` and `packages/site/**` and lands first; take `main` again after it.
- **At the closing:** `main`'s own `autobuild/{plan.json,state.json,SPEC.md,PLAN_REVIEW.md}` and `autobuild/steps/T12I*.md` belong to T12I. Archive this run to `autobuild/archive/TWS15/`, then put them back exactly: `git checkout origin/main -- autobuild/plan.json autobuild/state.json autobuild/SPEC.md autobuild/PLAN_REVIEW.md autobuild/steps`.
- **Left out on purpose:** `autobuild/specs/TWS15B/SPEC.md`.
