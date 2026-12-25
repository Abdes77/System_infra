# Hand-over of track TIP10

Session `session_016RdqYjjaQxgH3BgHzgpWfJ`, chain F, branch `claude/final-build-tip10`. Written 25 December 2026, 02:12 UTC.
`autobuild/state.json` says how far the steps are; this file holds only what it does not say.

- **Done and reviewed:** TIP10S01. **In work:** the review of TIP10S02. `node autobuild/ab.mjs start` gives the action.
- **Waiting: a corrected plan** in `plan-r2/` (ten steps; new TIP10S09 and TIP10S10, hardening, after S05). `ab.mjs replan` refuses while a
  step is issued, and a passing gate issues the next step at once. So, when TIP10S02's review agent has finished:
  1. `node autobuild/ab.mjs pause "replan before S03"`, then the gate, so that S03 is not issued;
  2. copy `plan-r2/plan.json`, `plan-r2/PLAN_REVIEW.md` and `plan-r2/steps/*` over those of `autobuild/`;
  3. `node autobuild/ab.mjs replan`, then `node autobuild/ab.mjs resume` and `node autobuild/ab.mjs next`.
  Not tried yet: that the gate runs while paused. If it does not, pause right after the gate and look in `cmdReplan` first.
- **KPI runner:** TIP1's, reviewed, commit 61163375c on `claude/final-build-tip1`. In the same pause, before the replan, take over
  unchanged and commit: `git checkout 61163375c -- tools/kpi/industry.mjs tools/kpi/test/industry.test.ts
  tools/kpi/test/industry-files.test.ts tools/kpi/test/industry-fixtures`. TIP10 writes only `tools/kpi/industry/KIP10.mjs` and `kip10/`.
- **Slow verify:** `erp_test` had grown to 685 MB. In the pause, with no test running: drop it, `pnpm db:setup`, `pnpm db:migrate`.
- **TAS3** changes the same header line, test, check and fixtures as TIP10S04: the joint end state is in the brief of S04.
- `hardening.md`, `camera-security.md`, `reader-packages.md`: the readings the plan rests on.
- This folder is deleted when the track closes.
