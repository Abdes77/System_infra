# Hand-over of track TPO1 (begun by chain F, continued by chain C on a copy)

- **Done and reviewed:** TPO1S01 (the sender in `connectors/send/`), TPO1S02 (5801, more vendors), TPO1S03 (5802, 5803, 5808, the feature keys), TPO1S04 (5800, 5805, 5806), TPO1S04b (5804, the ceiling of costs), TPO1S05 (three connectors; Google's is `google_social`). `main` 44bf6a0d12 merged on 25 December; the plan has 34 steps in groups that share a full verify (`autobuild/RUN.md`) and was read against it (`autobuild/PLAN_REVIEW.md`, last paragraphs). `critic-*.md` beside this file are the readings; all their findings are in the briefs.
- **Fable:** only the review of TPO1S18, before the merge (orders 871, 874, 877); everything else on Opus.
- **From chain F:** bundle 2 and repairs 23 and 25 are merged; its repairs 26 (`oauth/{refresh,store,flow}.ts`) come as one more small merge, between two groups.
- **Next:** `node autobuild/ab.mjs status`, then `resume` when it says paused, then `start`.
- Before TPO1S20: read `BEFORE` of `autobuild/steps/tpo1-e2e.mjs` again after every merge of `main`.
- At closing: `node tools/accept/run.mjs --floor --raise` after a passing accept run (CHAIN.md, rule 8).
- Rules for timeouts, the test database, changes of the plan and who repairs what: `autobuild/RUN.md`. A full verify red only in a test that compares ids or their times, green alone: known (order 591); record it, run once more.
- TPO9 is in `main` and merged.
- Check-in: trig_018tDAa4wmVpUTj3M5DPbUJv, hourly at minute 51 (chain C).
