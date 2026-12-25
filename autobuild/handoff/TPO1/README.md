# Hand-over of track TPO1 (chain F, session_016RdqYifDTcz8omrf4YQ44H)

- **Done and reviewed:** TPO1S01 (the sender in `connectors/send/`), TPO1S02 (5801, more vendors), TPO1S03 (5802, 5803, 5808, the feature keys), TPO1S04 (5800, 5805, 5806), TPO1S04b (5804, the ceiling of costs). `main` 1d977f9e2 merged on 25 December; the plan has 37 steps and was read against it (`autobuild/PLAN_REVIEW.md`, last paragraphs). `critic-*.md` beside this file are the readings; all their findings are in the briefs.
- **Fable:** only the review of TPO1S18, before the merge (orders 871, 874, 877); everything else on Opus.
- **From chain F:** its "repairs 21" (TPO1-F3) has to be in `main` before TPO1S18; it was asked on 25 December to pass on three ways to make the browser suite faster (`autobuild/RUN.md`), wanted before TPO1S15.
- **Next:** `node autobuild/ab.mjs status`, then `resume` when it says paused, then `start`.
- Before TPO1S20: read `BEFORE` of `autobuild/steps/tpo1-e2e.mjs` again after every merge of `main`.
- At closing: `node tools/accept/run.mjs --floor --raise` after a passing accept run (CHAIN.md, rule 8).
- Rules for timeouts, the test database, changes of the plan and who repairs what: `autobuild/RUN.md`. A full verify red only in a test that compares ids or their times, green alone: known (order 591); record it, run once more.
- TPO9 closes on claude/final-build-tpo9-e; its later commits (TPO9S09b and after) come with `main`. Its lines in DECISIONS.md stand under "track TPO9 (steps merged into TPO1)" and come a second time then: drop ours.
- Check-in: trig_01CsjmBANKM9ytEaGXa2YzMc, hourly at minute 42.
