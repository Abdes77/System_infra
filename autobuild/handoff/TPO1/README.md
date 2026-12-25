# Hand-over of track TPO1 (chain F, session_016RdqYifDTcz8omrf4YQ44H)

- **Done and reviewed:** TPO1S01 (the sender in `connectors/send/`), TPO1S02 (5801, more vendors). `main` b0f3c081f merged on 25 December; the plan has 36 steps and was read against it (`autobuild/PLAN_REVIEW.md`, last paragraphs). `critic-*.md` beside this file are the readings; all their findings are in the briefs.
- **Next:** `node autobuild/ab.mjs status`, then `resume` when it says paused, then `start`.
- The review of TPO1S02 changed `pacing.ts` and `ads-rules.ts` after the step's full verify; the next builder's full run covers it. When that run is red there, look at that change first.
- Before TPO1S20: read `BEFORE` of `autobuild/steps/tpo1-e2e.mjs` again after every merge of `main`.
- At closing: `node tools/accept/run.mjs --floor --raise` after a passing accept run (CHAIN.md, rule 8).
- Rules for timeouts, the test database, changes of the plan and who repairs what: `autobuild/RUN.md`. A full verify red only in a test that compares ids or their times, green alone: known (order 591); record it, run once more.
- TPO9 closes on claude/final-build-tpo9-e; its later commits (TPO9S09b and after) come with `main`. Its lines in DECISIONS.md stand under "track TPO9 (steps merged into TPO1)" and come a second time then: drop ours.
- Check-in: trig_01CsjmBANKM9ytEaGXa2YzMc, hourly at minute 42.
