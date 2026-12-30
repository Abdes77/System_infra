# TADM: hand-over (last change 30 December 2026, 08:05 UTC)

Chain C builds on the copy `claude/final-build-tadm-e-c`. 33 steps are closed, the last TADMS11b; the plan has 76 since TADMS06b holds 23c and 24a, and TADMS25a holds 18e. What follows can be built without TADS; everything else waits for TADS in `main`.

| Step | State | Where |
| --- | --- | --- |
| TADMS25a (with 18e) | issued; built and reviewed, its full run goes | lane 3, `TADMS25a.patch` |
| TADMS25b | built, money review under way | lane 2, `TADMS25b.patch` (over 25a) |
| TADMS26c | being built over 25b | lane 6 |
| TADMS06c | not begun, after 26c | |
| merge of `main` (e7da8fba17) | made and checked in lane 4, NOT reviewed; the newer b7b7de539b is being added | `merge-main.bundle` (tag `tadm-merge-main`, on 4a74ed7da6 and main): `git fetch <bundle> tadm-merge-main`; report `TADM-merge-main.md` in it |

- `tools/`: `join-rec.sh <n> <step>` joins with the record of a lane, `close.sh <n> <step>` makes both gates; `rebase-lane.sh <n> <step>` moves a lane's work to the current commit; `lane-save.sh <n> <step>` makes a step's one full run in its lane; `safe.sh` makes the patches here.
  Copy them to `.tmp/`. With the record of that run (`autobuild/reports/<step>.verify.json`) a join needs no second run.
- Join: when `ab.mjs next` has issued the step, apply its patch, copy report, record and lines, then the gate, then the review report back in place and the gate again.
- After a restart of the machine: `pg_ctlcluster 16 main start`, `lane.sh up <n>`. On a new machine: a seed (stop the cluster, copy `/var/lib/postgresql/16` to `16.seed`,
  start it), `lane.sh up <n>`, then in the lane `git apply --3way autobuild/handoff/TADM/<step>.patch` and `git reset -q` (the patches hold the reports too).
- `phases.sh` in one lane at a time: `flock /var/tmp/tadm-lanes/lock/phases ...`; two at once run out of memory.
- Money steps (18d, 20d, 18e, 25a, 25b): one review each on Fable at high, before the join, while the week is under 70 %.
- The gate runs K1: give it the machine alone, `lane.sh full .tmp/close-alone.sh <n> <step>`. When `ads_watch_next` goes over its 5 s, the main checkout's test database has grown (finding F70, mended by TADMS06c): `lane.sh full .tmp/regate.sh <n> <step>` makes it anew first.
- Before the full run of the merge of `main`: chain A's six test repairs (order 1092), only between two steps, or a `main` that holds pull request 312 (order 1105).
