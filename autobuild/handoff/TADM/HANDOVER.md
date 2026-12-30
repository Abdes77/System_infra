# TADM: hand-over (last change 30 December 2026, 06:20 UTC)

Chain C builds on the copy `claude/final-build-tadm-e-c`. 32 steps are closed, the last TADMS26b; the plan has 77 since TADMS06b holds 23c and 24a. What follows can be built without TADS; everything else waits for TADS in `main`.

| Step | State | Where |
| --- | --- | --- |
| TADMS11b | issued; built and reviewed; first full run red on one test of ours (mended), the second goes | lane 5, `TADMS11b.patch` |
| TADMS18e with TADMS25a | both built and reviewed on Fable; become one step TADMS25a (`tools/merge-18e.py` changes plan and briefs, while no step is issued) | lane 3, `TADMS25a.patch` holds both |
| TADMS25b | WORK IN PROGRESS, not reviewed: being built on 25a | lane 2, `TADMS25b.patch` (over 25a) |
| TADMS26c, 06c | not begun, in this order | |
| merge of `main` (e7da8fba17) | WORK IN PROGRESS, not reviewed: committed in lane 4 on 4a74ed7da6, being repaired | `merge-main.remerge.diff` (how conflicts were resolved, over the automatic merge), then `merge-main.after.patch` |

- `tools/`: `join-rec.sh <n> <step>` joins with the record of a lane, `close.sh <n> <step>` makes both gates; `rebase-lane.sh <n> <step>` moves a lane's work to the current commit; `lane-save.sh <n> <step>` makes a step's one full run in its lane; `safe.sh` makes the patches here.
  Copy them to `.tmp/`. With the record of that run (`autobuild/reports/<step>.verify.json`) a join needs no second run.
- Join: when `ab.mjs next` has issued the step, apply its patch, copy report, record and lines, then the gate, then the review report back in place and the gate again.
- After a restart of the machine: `pg_ctlcluster 16 main start`, `lane.sh up <n>`. On a new machine: a seed (stop the cluster, copy `/var/lib/postgresql/16` to `16.seed`,
  start it), `lane.sh up <n>`, then in the lane `git apply --3way autobuild/handoff/TADM/<step>.patch` and `git reset -q` (the patches hold the reports too).
- `phases.sh` in one lane at a time: `flock /var/tmp/tadm-lanes/lock/phases ...`; two at once run out of memory.
- Money steps (18d, 20d, 18e, 25a, 25b): one review each on Fable at high, before the join, while the week is under 70 %.
