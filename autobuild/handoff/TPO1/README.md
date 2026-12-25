# Hand-over of track TPO1 (chain F, session_016RdqYifDTcz8omrf4YQ44H)

- **Done:** plan (30 steps with TPO1S07d), reviewed in two rounds, then read twice more against the code and the vendors' pages; TPO9's reviewed state 0961720cc merged; findings TPO1-F1 to F6.
- **In work:** see `node autobuild/ab.mjs start` and the last commits. TPO1S01 is the first step.
- **Waiting in this folder:** `replan/` holds corrected briefs, `plan.json`, `SPEC.md`, `PLAN_REVIEW.md` and `docs/research/posts-sign-in.md`. They are NOT in force yet, because the plan cannot change while a step is issued. They replace the files in `autobuild/` **after TPO1S01's review has passed and before TPO1S02 is built**:
  1. before the last gate of TPO1S01: `node autobuild/ab.mjs pause replan`, then the gate (it judges, and issues nothing);
  2. `cp -r autobuild/handoff/TPO1/replan/{steps,plan.json,SPEC.md,PLAN_REVIEW.md} autobuild/`, `cp autobuild/handoff/TPO1/replan/docs/research/posts-sign-in.md docs/research/`, `git rm -r autobuild/handoff/TPO1/replan`;
  3. `node autobuild/ab.mjs validate`, `replan`, `resume`, then the loop.
- **To read before TPO1S07b is built:** the part of its brief about opening the sealed box for `prepare` and `publish` and `bytesOf`; no critic has read it.
- Rules for timeouts and for who repairs what: `autobuild/RUN.md`. A full verify red only in a test that compares ids or their times, green alone: known (order 591); record it, run once more.
- Check-in: trig_01CsjmBANKM9ytEaGXa2YzMc, hourly at minute 42.
- **TPO1S01, attempt 1** (25 December, 02:41 UTC): built, full verify exit 0 in 3,773 s, but the gate wants `connectors/send/index.ts`, which the brief did not name. `TPO1S01.attempt1.patch.gz` holds the whole attempt on 6e6cfd92e (`gunzip -c … | git apply --binary`), in case the container is lost before attempt 2 is committed. Delete it with the folder `replan/`.
