# Hand-over of track TSHO18

- Planned and reviewed (`autobuild/plan.json`, `autobuild/PLAN_REVIEW.md`), 7 steps. How far the build is: `autobuild/state.json` (`node autobuild/ab.mjs start` gives the next action; the loop is `autobuild/ORCHESTRATOR.md`).
- No step runs a whole `pnpm verify`. The one whole run is at closing, after `main` is merged in: GitHub's jobs on the DRAFT pull request ("Final build, TSHO18: the pure rules of the market", first line "draft, not for the lane"), or locally in shards when a pull request of the lane waits for a machine or ours waits over 20 minutes.
- Closing: `autobuild/CHAIN.md` step 6 a to c, then one message to `@parent`. Do not join the lane, merge nothing. At closing this file is deleted.
