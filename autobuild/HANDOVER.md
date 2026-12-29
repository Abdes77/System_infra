# TS6B: hand-over (chain A, 29 December 2026)

Chain A runs this track on claude/final-build-ts6b-f-a (a copy of chain F's branch), session_016VpDmp4CZjarB4QvfcVe9H, check-in trig_01ETatC7oaAka9Kx1CdorHN3 (minute 15).

- Done and reviewed: TS6BS01 to TS6BS14b (21 of 25 steps).
- Main 5067f0a71 is joined (autobuild/reports/TS6BmergeMain5067f.md and .review.md, two rounds). Next, in this order: the database tests of that report on the joined tree, their repairs, a reading of commit a97b327036 and of those repairs, a full `pnpm verify`; then `node autobuild/ab.mjs replan` while paused, `resume`, `next` (TS6BS14c).
- The briefs, plan.json and the check `suites` already fit the joined tree (briefs-6 is in).
- The security review is owed on Fable before the track lands (FABLE_OWED.md), over the whole track with TS6BS14c, TS6BS14d and the merge.
- Order and traps: autobuild/steps/ORCHESTRATOR_NOTES.md. Not yet deployed anywhere.
- K1 and K2 may miss their suite's time with every case passed: order 327 holds.
- Known red by date: `stack.slow.test.ts` in the last week of a month (TS6B-F9).
