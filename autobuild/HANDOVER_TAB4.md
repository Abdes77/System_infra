# Hand-over of track TAB4

For whoever continues: autobuild/steps/TAB4-session.md is the procedure; autobuild/state.json is where the run is.
Session: session_016RdqYhVbz9akyiTBSGAWhq (chain F). Check-in: trig_01616Bn7w5oococuJsBdpS5E, minute 36.

## State on 25 December 2026, 19:50 UTC

- **Done and reviewed, 9 of 24:** TAB4S01, S02a (migrations 4330 to 4333), S02b, S03a, S03b, S05a, S05d, S05b, S07a.
- The run is paused for the merge of TAB2, which is in `main` now: `origin/main` at 44bf6a0d121e5c384ce113961b9c397b1ea07009 is merged (session page, list 3).
- A full `pnpm verify` takes about 65 minutes here. KINB9 can turn it red (order 453), and T12E harden 10 when it runs across a full minute; see autobuild/steps/TAB4-common.md and the report of TAB4S02b.

## Next

1. Finish list 3 of the session page (merge commit, repairs, `t4 needs TAB2`, `ab replan`, `ab resume`, `ab next`): it issues TAB4M2. Then S06a (Sonnet), S06b, S03c, S03d.
2. TAB3 is built on by chain F on branch claude/final-build-tab3-e-f. The chain session sends the head when TAB3S14b is reviewed; before that nothing of TAB3 is merged. Nothing left to build: pause, write autobuild/PAUSED.md, push, and send the chain session "parked".

## Said to others

- TAB5, TAB6, TWS6: the changed `Proposer` (reader in every member, `prepare` with an id, `madeByStaff`, `past`) and the rules for `facts` and `amounts` (order 610).
- Chain E: conditions of the past-figures hook, order 569, and its answer on ended tests with little history, order 632: both are in TAB4S03d.md.
