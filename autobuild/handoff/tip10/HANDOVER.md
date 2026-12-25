# Hand-over of track TIP10

Session `session_016RdqYjjaQxgH3BgHzgpWfJ`, chain F, branch `claude/final-build-tip10`. `autobuild/state.json` says how far the
steps are and `node autobuild/ab.mjs start` gives the next action; this file holds only what they do not say.

- 25 December 2026, 03:45 UTC: the corrected ten-step plan is applied (`autobuild/PLAN_REVIEW.md`, five rounds) and TIP1's KPI
  runner is in the tree unchanged (commit 61163375c of `claude/final-build-tip1`).
- To change the plan between two steps: `ab.mjs pause <reason>` before the gate that closes a step, the gate, edit, `ab.mjs replan`,
  `ab.mjs resume`, `ab.mjs next`.
- **TAS3** changes the same header line, test, check and fixtures as TIP10S04: the joint end state is in the brief of S04.
- `hardening.md`, `s02-hardening.md`, `camera-security.md`, `reader-packages.md`: the readings the plan rests on.
- A slow `pnpm verify`: rebuild `erp_test` between two steps with no test running (drop, `pnpm db:setup`, `pnpm db:migrate`).
- This folder is deleted when the track closes.
