# Hand-over of track TAB4

For whoever continues: autobuild/steps/TAB4-session.md is the procedure; autobuild/state.json is where the run is.
Session: session_016RdqYhVbz9akyiTBSGAWhq (chain F). Check-in: trig_01616Bn7w5oococuJsBdpS5E, minute 36.

## State on 25 December 2026, 04:52 UTC

- **Done and reviewed:** TAB4S01.
- **TAB4S02a (migrations 4330 to 4333): built, gate passed (commit e64c7bdcf); its review is issued and was started at 04:52 UTC.** Full `pnpm verify`: exit 0 in 3,499 s, 96,954 tests. The run before it, on the same code, was red on KINB9 alone (packages/server/test/inbox/ai/kpi.test.ts:215, 8,235 ms for 8,000; not touched by this track). A full run takes about 60 minutes here.
- **The run is paused on purpose:** a replan is due when that review has passed.
- **Plan:** 24 steps; rounds 2 to 4 and the later points are in autobuild/PLAN_REVIEW.md.

## Next

1. Is autobuild/reports/TAB4S02a.review.md there and its agent ended: `node autobuild/ab.mjs gate --wait 540`. Is it not there and no agent running: `resume`, `next` (it prints the review again), start the reviewer, `pause` again.
2. The gate passed: `node autobuild/ab.mjs replan`, `resume`, `next`.
3. Then TAB4S02b, S03a, S03b, S05a, S05d, S05b, S07a: they need only `main`.
4. Then the merge of TAB2 at 15774e4fd27cc80d09b4c234fff5a31d1a4a87b2 (order 542), list 3 of the session page. Look on the board first whether chain E named a later head.
5. TAB3 is not ready (`node autobuild/steps/tab4-checks.mjs condition TAB3`). Its TAB3S09d takes on the comparison of confirmed amounts and the switch limits.

## Said to others

- TAB5, TAB6, TWS6: the changed `Proposer` (reader in every member, `prepare` with an id, `madeByStaff`, `past`) and the rules for `facts` and `amounts` (order 610).
- Chain E: conditions of the past-figures hook, order 569, and its answer on ended tests with little history, order 632: both are in TAB4S03d.md.
