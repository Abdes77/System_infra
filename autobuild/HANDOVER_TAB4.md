# Hand-over of track TAB4

For whoever continues: autobuild/steps/TAB4-session.md is the procedure; autobuild/state.json is where the run is.
Session: session_016RdqYhVbz9akyiTBSGAWhq (chain F). Check-in: trig_01616Bn7w5oococuJsBdpS5E, minute 36.

## State on 25 December 2026, 10:55 UTC

- **Done and reviewed:** TAB4S01, TAB4S02a (migrations 4330 to 4333), TAB4S02b, TAB4S03a.
- Round 5 of the brief readings is in the briefs (autobuild/PLAN_REVIEW.md); `main` is merged after it, on the wish of the chain session.
- A full `pnpm verify` takes about 60 minutes here. KINB9 can turn it red (order 453), and T12E harden 10 when it runs across a full minute; see autobuild/steps/TAB4-common.md and the report of TAB4S02b.

## Next

1. `node autobuild/ab.mjs resume`, `node autobuild/ab.mjs next`: TAB4S03b, then S05a, S05d, S05b, S07a: they need only `main`. S03b and S05a have a Sonnet builder: session page, list 2.
2. Then the merge of TAB2 at 15774e4fd27cc80d09b4c234fff5a31d1a4a87b2 (order 542), list 3 of the session page. Look on the board first whether chain E named a later head.
3. TAB3 is not ready (`node autobuild/steps/tab4-checks.mjs condition TAB3`). Its TAB3S09d is done (order 790, head 91a288c444).

## Said to others

- TAB5, TAB6, TWS6: the changed `Proposer` (reader in every member, `prepare` with an id, `madeByStaff`, `past`) and the rules for `facts` and `amounts` (order 610).
- Chain E: conditions of the past-figures hook, order 569, and its answer on ended tests with little history, order 632: both are in TAB4S03d.md.
