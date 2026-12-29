# TADM: hand-over (last change 29 December 2026, 22:50 UTC)

Chain C builds on the copy `claude/final-build-tadm-e-c`. 28 of 79 steps are closed. What follows can be built without TADS; everything else waits for TADS in `main`.

| Step | State | Where |
| --- | --- | --- |
| TADMS18d | built; money review under way when this was written | lane 1, `TADMS18d.patch` |
| TADMS06b, TADMS23c, TADMS24a | built and reviewed, wait for their join | lanes 2, 3, 4, `<step>.patch` |
| TADMS11b | being built | lane 5, `TADMS11b.patch` (an unfinished state) |
| TADMS26b | built, under review | lane 6, `TADMS26b.patch` |
| TADMS20d, 18e, 25a, 25b, 26c, 06c | not begun, in this order | |

- `ab.mjs` has TADMS18d issued. Join order: 18d, then the reviewed steps in the order `ab.mjs next` issues them, by `autobuild/steps/join.sh <lane> <step>`, then the gate.
- After a restart of the machine: `pg_ctlcluster 16 main start`, `lane.sh up <n>`. On a new machine: a seed (stop the cluster, copy `/var/lib/postgresql/16` to `16.seed`,
  start it), `lane.sh up <n>`, then in the lane `git apply --3way autobuild/handoff/TADM/<step>.patch` and `git reset -q` (the patches hold the reports too).
- `phases.sh` in one lane at a time: `flock /var/tmp/tadm-lanes/lock/phases ...`; two at once run out of memory.
- `pending-brief-edits.md`: what the later briefs have to take in, only while no step is issued.
- Money steps (18d, 20d, 18e, 25a, 25b): one review each on Fable at high, before the join, while the week is under 70 %.
