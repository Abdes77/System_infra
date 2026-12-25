# Hand-over of track TPO1 (chain F, session_016RdqYifDTcz8omrf4YQ44H)

- **Done and reviewed:** the plan (34 steps, in force since 25 December 04:20 UTC; `autobuild/PLAN_REVIEW.md`); TPO9's reviewed state 0961720cc merged; TPO1S01 (the sender in `connectors/send/`), its review on Fable.
- **Built, not verified: TPO1S02** (25 December 04:38 UTC). `TPO1S02.unverified.patch` beside this file holds all of it. Its own tests (9 files, 356 cases), the neighbouring suites (169 files, 8,109 cases), lint, check and typecheck passed, as its builder reports. Missing: the full `pnpm verify`, held back because the account's usage ended, the report `autobuild/reports/TPO1S02.md`, the gate and the review.
- **Next command, in the same container:** the work lies in the tree; let the builder run the full verify and write the report, then `node autobuild/ab.mjs gate --wait 540`. **In a new container:** `node autobuild/ab.mjs resume`, `next`, then `git apply autobuild/handoff/TPO1/TPO1S02.unverified.patch`, and tell the builder what is there and what is missing. Delete the patch before the gate runs.
- **Do not edit** `5801_vendor_keys.sql`, not even its comments: local databases already applied it, and the migrator refuses a changed file.
- **Corrections of the plan, not in force:** `critic-door.md` (S07d, S07, S07e, S07b) and `critic-health.md` (S06, S09, S09d, S09c) hold 16 findings. The planner works them into a copy of the briefs. They go in after S02 is closed (`pause`, edit, `validate`, `replan`), and after one more reading. S06 and everything after it must not be built before that.
- Rules for timeouts, the test database, changes of the plan and who repairs what: `autobuild/RUN.md`. A full verify red only in a test that compares ids or their times, green alone: known (order 591); record it, run once more.
- TPO9 closes on claude/final-build-tpo9-e; its later commits (TPO9S09b and after) come with `main`.
- Check-in: trig_01CsjmBANKM9ytEaGXa2YzMc, hourly at minute 42.
