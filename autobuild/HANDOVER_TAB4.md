# Hand-over of track TAB4

For whoever continues: autobuild/steps/TAB4-session.md is the procedure; autobuild/state.json is where the run is.
Session: session_016RdqYhVbz9akyiTBSGAWhq (chain F). Check-in: trig_01616Bn7w5oococuJsBdpS5E, minute 36.

## State on 25 December 2026, about 02:15 UTC

- **Done and reviewed:** TAB4S01.
- **TAB4S02a (tables 4330 and 4331): built, not reviewed, no complete full verify through the gate.** Its first full `pnpm verify` was ended by our own limit of 2,700 s against a hang. The tests of that run went on to their end by themselves: 97,017 tests, 3 red:
  - packages/server/test/isolation/experiments.test.ts, "TAB1 attack 8 ... in the three tables" (isolation, close to this step);
  - packages/server-admin/test/export-delete/export-delete.test.ts, "archives the record table of the tenant's layout only" (this step changed that test file);
  - packages/server/test/inbox/ai/kpi.test.ts, KINB9 (a time measurement, known under load).
  What the builder found about them is in autobuild/reports/TAB4S02a.md.
- **Plan:** 24 steps. Rounds 2 to 4 of its review are in autobuild/PLAN_REVIEW.md.
- **The limit is corrected** in autobuild/steps/tab4-checks.mjs (5,400 s, and it ends the whole family of processes).

## Next

1. `node autobuild/ab.mjs start` says where the run is. TAB4S02a needs one full verify to its end (45 to 60 minutes, alone on the machine), its gate and its review.
2. Then TAB4S02b, S03a, S03b, S05a, S05d, S05b, S07a: they need only `main`.
3. Then the merge of TAB2 at 15774e4fd27cc80d09b4c234fff5a31d1a4a87b2 (order 542), list 3 of the session page. Ask the board first whether chain E named a later head.
4. TAB3 is not ready (its condition: `node autobuild/steps/tab4-checks.mjs condition TAB3`). It takes on the comparison of confirmed amounts as TAB3S09d.

## Said to others

- TAB5, TAB6, TWS6: the changed `Proposer` (reader in every member, `prepare` with an id, `madeByStaff`, `past`) and the rules for `facts` and `amounts` (order 610).
- Chain E: conditions of the past-figures hook, order 569. Asked, not answered: whether past figures may also count when ended tests give under 50 values.
