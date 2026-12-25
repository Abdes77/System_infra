# Hand-over of track TIP10

Session `session_016RdqYjjaQxgH3BgHzgpWfJ`, chain F, branch `claude/final-build-tip10`. Written 25 December 2026, 02:12 UTC.
`autobuild/state.json` says how far the steps are; this file holds only what it does not say.

- **Done and reviewed:** TIP10S01. **In work:** TIP10S02 (build issued 01:42 UTC). `node autobuild/ab.mjs start` gives the action.
- **Waiting: a corrected plan** in `plan-r2/` (nine steps; new TIP10S09, hardening, after S05). `ab.mjs replan` refuses while a
  step is issued, and a passing gate issues the next step at once. So, when TIP10S02's review agent has finished:
  1. `node autobuild/ab.mjs pause "replan before S03"`, then the gate, so that S03 is not issued;
  2. copy `plan-r2/plan.json`, `plan-r2/PLAN_REVIEW.md` and `plan-r2/steps/*` over those of `autobuild/`;
  3. `node autobuild/ab.mjs replan`, then `node autobuild/ab.mjs resume` and `node autobuild/ab.mjs next`.
  Not tried yet: that the gate runs while paused. If it does not, pause right after the gate and look in `cmdReplan` first.
- **KPI runner:** TIP1 builds `tools/kpi/industry.mjs` and pushes it as its own commit; chain F's session sends the commit. Take it
  over unchanged before TIP10S08. TIP10 writes only `tools/kpi/industry/KIP10.mjs`.
- **TAS3** changes the same header line, test, check and fixtures as TIP10S04: the joint end state is in the brief of S04.
- `hardening.md`, `camera-security.md`, `reader-packages.md`: the readings the plan rests on.
- This folder is deleted when the track closes.
