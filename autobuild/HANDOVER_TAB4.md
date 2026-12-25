# Hand-over of track TAB4

For whoever continues: autobuild/steps/TAB4-session.md is the procedure; autobuild/state.json is where the run is.
Session: session_016RdqYhVbz9akyiTBSGAWhq (chain F). Check-in: trig_01616Bn7w5oococuJsBdpS5E, minute 36.

## State on 25 December 2026, 20:45 UTC: stopped by the account's weekly limit until 31 December, 13:00 UTC

- **Done and reviewed, 9 of 24:** TAB4S01, S02a (migrations 4330 to 4333), S02b, S03a, S03b, S05a, S05d, S05b, S07a.
- **The run is paused** ("merge of TAB2"), no step is issued. `main` at 44bf6a0d121e5c384ce113961b9c397b1ea07009, which holds TAB2, is merged in commit c4d5f577a2. The checks on the merged tree (list 3, point 9 of the session page) were still running; what ran, what is open and what is red stands in autobuild/reports/TAB4-merge-TAB2.md. A commit marked "WIP, not reviewed" holds repairs that are not finished.
- A full `pnpm verify` takes about 65 minutes here. KINB9 can turn it red (order 453), and T12E harden 10 when it runs across a full minute; see autobuild/steps/TAB4-common.md and the report of TAB4S02b.

## Next

1. A new container: `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, the migrations on all three targets.
2. Finish list 3, point 9 of the session page (the open lines of autobuild/reports/TAB4-merge-TAB2.md; its commit has the subject "TAB4: repairs after the merge of TAB2"), then point 10: `t4 needs TAB2`, `ab replan`, `ab resume`, `ab next`: it issues TAB4M2, which proves the merge with a full verify and a review. Then S06a (Sonnet), S06b, S03c, S03d.
3. TAB3 is built on by chain F on branch claude/final-build-tab3-e-f. The chain session sends the head when TAB3S14b is reviewed; before that nothing of TAB3 is merged. Nothing left to build: pause, write autobuild/PAUSED.md, push, and send the chain session "parked".

## Said to others

- TAB5, TAB6, TWS6: the changed `Proposer` (reader in every member, `prepare` with an id, `madeByStaff`, `past`) and the rules for `facts` and `amounts` (order 610).
- Chain E: conditions of the past-figures hook, order 569, and its answer on ended tests with little history, order 632: both are in TAB4S03d.md.
