# TWS15, early part: hand-over

Branch `claude/final-build-tws15`, base `main` at `1d94f40546`. True at 2 January 2027.

- **State (2 January, 15:20 UTC):** S01 to S05 are done: built, reviewed, gates passed (S05: `a5f3a5b787`). Whole GitHub runs: S01 green (53289508786), S02 and S03 green (53301762984). S04 and S05 together owe one, on the commit that merges `main` with TWS3 in it. S06 is issued: the required price review runs first, by an agent that saw nothing of the work (`autobuild/reports/TWS15prices.review.md`, row in `autobuild/FABLE_OWED.md`); then the merge of `main`, then S06's builder repairs, brings the documents up to date and runs K1 and K2. `node autobuild/ab.mjs status` says where it stands.
- **Read, in this order:** `autobuild/SPEC.md` (one page: what, decisions, known limit), `autobuild/plan.json`, the brief of the next step in `autobuild/steps/`. Nothing else is needed to go on.
- **Go on with:** `node autobuild/ab.mjs status`, then `node autobuild/ab.mjs takeover --lean` in the new session (change `commit_trailer` in `plan.json` to that session's lines), then `autobuild/ORCHESTRATOR.md` from "Start".
- **Runs on GitHub:** one draft pull request, "TWS15: the owner's own site, plans and offers (draft, not for landing)". Each step owes a whole green run on its closing commit (order 1574); runs of the lane go first.
- **Never change `plan.json` or a brief while a step is issued:** the gate takes it for the agent's doing, puts the old ones back and deletes the report. What the agents must know besides goes into `autobuild/handoff/TWS15/NOTES.md`, and each agent is told to read it. It may be changed only while `current` in `state.json` is null, then `node autobuild/ab.mjs replan`. **The commits of the script carry `[skip ci]`:** to start the run a step owes, push a commit without it.
- **Shared files:** TWS3 changes `packages/server/src/sites/**` and `packages/site/**` and lands first; take `main` again after it.
- **At the closing:** `main`'s own `autobuild/{plan.json,state.json,SPEC.md,PLAN_REVIEW.md}` and `autobuild/steps/T12I*.md` belong to T12I. Archive this run to `autobuild/archive/TWS15/`, then put them back exactly: `git checkout origin/main -- autobuild/plan.json autobuild/state.json autobuild/SPEC.md autobuild/PLAN_REVIEW.md autobuild/steps`.
- **Left out on purpose:** `autobuild/specs/TWS15B/SPEC.md`.
