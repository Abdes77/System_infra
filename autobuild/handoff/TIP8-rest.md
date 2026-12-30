# TIP8 at rest (30 December 2026, 15:05 UTC)

The account rests until Tuesday 5 January 2027, 21:00 UTC. Track session: chain D's; branch `claude/final-build-tip8-d`.

- Closed: S01, S03, S04, S02 (4 of 21). S05 is built and gated (e313f805d9), **not reviewed**.
- The run is paused. To go on: `git fetch --unshallow origin` in a new container, `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`; then `node autobuild/ab.mjs resume` and `next`: it gives the review of S05 (its changes are `git show e313f805d9`).
- After S05 is closed, with the run paused: merge main (2f26226093 or newer). Keep this run's own `plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md`, `steps/TIP8*`, `reports/TIP8*`; `docs/DECISIONS.md` keeps both sides. A merge or a pick never goes into an open step, but for main itself.
- Then correct the briefs from the findings of `autobuild/reports/TIP8S05.md`: F05-1 to TIP8S08 (`planUpgrade` sees the other layers as composed before the upgrade), F05-2 to TIP8S06 (the deviation on 7.10 and 10.7 in `docs/contracts/configuration.md` is no longer true), F05-3 to TIP8S06.
- To tell the chain session: when S09 is pushed. This file goes when the track goes on.
