# Hand-over of track TAB4

For whoever continues: autobuild/steps/TAB4-session.md is the procedure; autobuild/state.json is where the run is.
Session: session_016RdqYhVbz9akyiTBSGAWhq (chain F). Check-in: trig_01616Bn7w5oococuJsBdpS5E, minute 36.

## State on 25 December 2026, 05:03 UTC

- **Done and reviewed:** TAB4S01, TAB4S02a (migrations 4330 to 4333).
- **Nothing is being built. The run is paused** only because the account may stop at about 05:05 UTC.
- A full `pnpm verify` takes about 60 minutes here. KINB9 can turn it red (order 453); see autobuild/steps/TAB4-common.md.
- **Plan:** 24 steps; rounds 2 to 4 and the later points are in autobuild/PLAN_REVIEW.md. The replan after TAB4S02a is done.

## Next

1. `node autobuild/ab.mjs resume`, `node autobuild/ab.mjs next`: it issues TAB4S02b.
2. Worth a look before that: whether order 159 (steps that are each reviewed share one full verify) may save some of the hour-long runs of the steps that need only `main`.
3. Then TAB4S02b, S03a, S03b, S05a, S05d, S05b, S07a: they need only `main`.
4. Then the merge of TAB2 at 15774e4fd27cc80d09b4c234fff5a31d1a4a87b2 (order 542), list 3 of the session page. Look on the board first whether chain E named a later head.
5. TAB3 is not ready (`node autobuild/steps/tab4-checks.mjs condition TAB3`). Its TAB3S09d takes on the comparison of confirmed amounts and the switch limits.

## Said to others

- TAB5, TAB6, TWS6: the changed `Proposer` (reader in every member, `prepare` with an id, `madeByStaff`, `past`) and the rules for `facts` and `amounts` (order 610).
- Chain E: conditions of the past-figures hook, order 569, and its answer on ended tests with little history, order 632: both are in TAB4S03d.md.
