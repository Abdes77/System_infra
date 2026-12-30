# TADM: hand-over (last change 30 December 2026, 14:05 UTC)

Chain C builds on the copy `claude/final-build-tadm-e-c`. 34 steps are closed, the last TADMS25a; the plan has 75 since TADMS06b holds 23c and 24a, TADMS25a holds 18e and TADMS25b holds 26c. What follows can be built without TADS; everything else waits for TADS in `main`.

| Step | State | Where |
| --- | --- | --- |
| TADMS25b with 26c | built, reviewed, joined; its first full run (5,125 s) was red in two tests, both faults of the merges and mended with the merge of TADY; that merge is in the branch; second full run together with 06c; afterwards `tools/briefs.py` writes the notes for later steps | lane 1, `TADMS25b.patch` (over d5293df8f5; applies to the head too) |
| TADMS06c | built, under review on the merged head; then one full run together with 25b (order 159) | lane 3, `TADMS06c.patch` (over 25b) |

- `main` is merged up to 0a1f28e748 and all three merges are reviewed (`autobuild/reports/TADM-merge-main.md`, `.review.md`). Its full run is that of TADMS25b with 26c, which comes next: until then the head has had typecheck, lint, check, K1, K2 and the tests of the parts it touches, no full run.
- `tools/`: `join-rec.sh <n> <step>` joins with the record of a lane, `close.sh <n> <step>` makes both gates; `rebase-lane.sh <n> <step>` moves a lane's work to the current commit; `lane-save.sh <n> <step>` makes a step's one full run in its lane; `safe.sh` makes the patches here.
  Copy them to `.tmp/`. With the record of that run (`autobuild/reports/<step>.verify.json`) a join needs no second run.
- Join: when `ab.mjs next` has issued the step, apply its patch, copy report, record and lines, then the gate, then the review report back in place and the gate again.
- After a restart of the machine: `pg_ctlcluster 16 main start`, `lane.sh up <n>`. On a new machine: a seed (stop the cluster, copy `/var/lib/postgresql/16` to `16.seed`,
  start it), `lane.sh up <n>`, then in the lane `git apply --3way autobuild/handoff/TADM/<step>.patch` and `git reset -q` (the patches hold the reports too).
- `phases.sh` in one lane at a time: `flock /var/tmp/tadm-lanes/lock/phases ...`; two at once run out of memory.
- Money steps (18d, 20d, 18e, 25a, 25b): one review each on Fable at high, before the join, while the week is under 70 %.
- The gate runs K1: give it the machine alone, `lane.sh full .tmp/close-alone.sh <n> <step>`. When `ads_watch_next` goes over its 5 s, the main checkout's test database has grown (finding F70, mended by TADMS06c): `lane.sh full .tmp/regate.sh <n> <step>` makes it anew first.
- Before the full run of the merge of `main`: chain A's six test repairs (order 1092), only between two steps, or a `main` that holds pull request 312 (order 1105).
