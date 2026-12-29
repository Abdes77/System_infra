# TS6B: hand-over (chain A, 29 December 2026)

Chain A runs this track on claude/final-build-ts6b-f-a (a copy of chain F's branch), session_016VpDmp4CZjarB4QvfcVe9H, check-in trig_01ETatC7oaAka9Kx1CdorHN3 (minute 15).

- Done and reviewed: TS6BS01 to TS6BS14b (21 of 25 steps).
- Main 5067f0a71 is joined and tested (autobuild/reports/TS6BmergeMain5067f.md, review in three rounds). Left before TS6BS14c: the line of shard 2/2 in that report (.tmp/ts6bmerge/v2.log), T1 of the third round; then `replan` while paused, `resume`, `next`.
- The briefs, plan.json and the check `suites` already fit the joined tree (briefs-6 is in).
- The security review is owed on Fable before the track lands (FABLE_OWED.md), over the whole track with TS6BS14c, TS6BS14d and the merge.
- Order and traps: autobuild/steps/ORCHESTRATOR_NOTES.md. Not yet deployed anywhere.
- K1 and K2 may miss their suite's time with every case passed: order 327 holds.
