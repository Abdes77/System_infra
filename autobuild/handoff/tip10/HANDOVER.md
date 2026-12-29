# Hand-over of track TIP10

Begun by chain F on `claude/final-build-tip10`; now chain C, branch `claude/final-build-tip10-c`. `autobuild/state.json` says how far the
steps are and `node autobuild/ab.mjs start` gives the next action; this file holds only what they do not say.

- 25 December 2026, 03:45 UTC: the corrected ten-step plan is applied (`autobuild/PLAN_REVIEW.md`, five rounds) and TIP1's KPI
  runner is in the tree unchanged (commit 61163375c of `claude/final-build-tip1`).
- 25 December 2026, 20:00 UTC: S01 to S05 and S09 done and reviewed, briefs corrected (round 8 of `PLAN_REVIEW.md`); `main` (cf5644d00) merged between S03 and S04 (conflict only in
  `docs/DECISIONS.md`, both sides kept). Then `main` (44bf6a0d1, with TAS3) merged after S09. Next: S10. What S03 cannot read is listed in `autobuild/reports/TIP10S03.review.md`.
- **29 December 2026: chain C carries the track on** on the copy `claude/final-build-tip10-c` (session `session_01Mqro95h5DyKhWk1rccZrkk`, check-in at
  minute 56). Nothing waits for 31 December or for chain F any more, and chain F's branch is not written to.
  - S10 is reviewed and closed (7 of 10). Then `main` (4117a9995) was merged: four conflicts, both sides kept, and the two text corrections of the earlier
    merge's reader made. Next: S07, S06, S08, the closing (`autobuild/CHAIN_C.md`, difference 6: no pull request, one message to the chain session).
  - A builder starts its full `pnpm verify` detached in a worktree of its commit and ends; the session waits for it and writes `Verify: exit <n>`.
  - At the closing: `tools/test/count-baseline.json` gets the track's tests from the last full run.
- To change the plan between two steps: `ab.mjs pause <reason>` before the gate that closes a step, the gate, edit, `ab.mjs replan`,
  `ab.mjs resume`, `ab.mjs next`.
- **TAS3** is in `main` and joined: the client sends camera and microphone `(self)`; `docs/THREAT_MODEL.md` says it.
- `hardening.md`, `s02-hardening.md`, `camera-security.md`, `reader-packages.md`: the readings the plan rests on.
- A slow `pnpm verify`: rebuild `erp_test` between two steps with no test running (drop, `pnpm db:setup`, `pnpm db:migrate`).
- This folder is deleted when the track closes.
