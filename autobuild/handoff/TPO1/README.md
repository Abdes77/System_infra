# Hand-over of track TPO1 (chain F, session_016RdqYifDTcz8omrf4YQ44H)

- **Done:** plan (34 steps in `replan/`), reviewed in two rounds, then read five more times against the code and the vendors' pages; TPO9's reviewed state 0961720cc merged; findings TPO1-F1 to F6.
- **In work:** see `node autobuild/ab.mjs start` and the last commits. TPO1S01 is built and its full verify was green (3,339 s); its review on Fable comes next.
- **Waiting in this folder:** `replan/` holds corrected briefs, `plan.json`, `SPEC.md`, `PLAN_REVIEW.md` and `docs/research/posts-sign-in.md`. They are NOT in force yet, because the plan cannot change while a step is issued. They replace the files in `autobuild/` **after TPO1S01's review has passed and before TPO1S02 is built**:
  1. before the last gate of TPO1S01: `node autobuild/ab.mjs pause replan`, then the gate (it judges, and issues nothing);
  2. `cp -r autobuild/handoff/TPO1/replan/{steps,plan.json,SPEC.md,PLAN_REVIEW.md} autobuild/`, `cp autobuild/handoff/TPO1/replan/docs/research/posts-sign-in.md docs/research/`, `git rm -r autobuild/handoff/TPO1/replan`;
  3. `node autobuild/ab.mjs validate`, `replan`, `resume`, then the loop.
- Rules for timeouts and for who repairs what: `autobuild/RUN.md`. A full verify red only in a test that compares ids or their times, green alone: known (order 591); record it, run once more.
- Check-in: trig_01CsjmBANKM9ytEaGXa2YzMc, hourly at minute 42.
- **Before TPO1S07e and S07b, and before S09 and S09d, are built:** one more reading against the code of the door; no critic has read their last changes.
