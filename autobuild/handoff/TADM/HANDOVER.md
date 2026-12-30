# TADM: hand-over (last change 30 December 2026, 02:45 UTC)

Chain C builds on the copy `claude/final-build-tadm-e-c`. 29 of 79 steps are closed, the last TADMS18d. What follows can be built without TADS; everything else waits for TADS in `main`.

| Step | State | Where |
| --- | --- | --- |
| TADMS20d | issued by `ab.mjs`; built and reviewed, full run started 02:45 | lane 7, `TADMS20d.patch` |
| TADMS06b with 23c and 24a in it (one step, one run) | built and reviewed, full run green (record in the patch) | lane 2, `TADMS06b.patch` |
| TADMS26b | built and reviewed, waits for its full run and join | lane 6, `TADMS26b.patch` |
| TADMS11b | built and reviewed, waits for its full run and join | lane 5, `TADMS11b.patch` |
| TADMS18e, TADMS25a | being built on 20d | lanes 1 and 3 |
| TADMS25b, 26c, 06c | not begun, in this order | |

- `tools/`: `rebase-lane.sh <n> <step>` moves a lane's work to the current commit; `lane-save.sh <n> <step>` makes a step's one full run in its lane; `safe.sh` makes the patches here.
  Copy them to `.tmp/`. With the record of that run (`autobuild/reports/<step>.verify.json`) a join needs no second run.
- Join: when `ab.mjs next` has issued the step, apply its patch, copy report, record and lines, then the gate, then the review report back in place and the gate again.
- After a restart of the machine: `pg_ctlcluster 16 main start`, `lane.sh up <n>`. On a new machine: a seed (stop the cluster, copy `/var/lib/postgresql/16` to `16.seed`,
  start it), `lane.sh up <n>`, then in the lane `git apply --3way autobuild/handoff/TADM/<step>.patch` and `git reset -q` (the patches hold the reports too).
- `phases.sh` in one lane at a time: `flock /var/tmp/tadm-lanes/lock/phases ...`; two at once run out of memory.
- `plan-30-december.patch`: plan and briefs, to be applied and `replan`ned while no step is issued (after the gate of TADMS20d; pause first, contract section 3).
- Money steps (18d, 20d, 18e, 25a, 25b): one review each on Fable at high, before the join, while the week is under 70 %.
