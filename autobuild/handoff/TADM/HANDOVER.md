# TADM: hand-over (last change 30 December 2026, 18:35 UTC)

Chain C builds on the copy `claude/final-build-tadm-e-c`. 34 steps are closed, the last TADMS25a; the plan has 75 since TADMS06b holds 23c and 24a, TADMS25a holds 18e and TADMS25b holds 26c. What follows can be built without TADS; everything else waits for TADS in `main`.

| Step | State | Where |
| --- | --- | --- |
| TADMS25b with 26c, and the code of 06c | built and reviewed; one shared full run is under way (order 159); afterwards `tools/briefs.py` | lane 1, `TADMS25b.patch` (over the head) |
| TADMS06c | built and reviewed; its code goes with 25b, its reports and its part of `docs/ARCHITECTURE.md` close it. Before it is issued its last check in the plan becomes `verified TADMS25b` | `06c/` |

- `main` is merged up to 44b7b2e62c and all merges are reviewed (`autobuild/reports/TADM-merge-main.md`, `.review.md`). Its full run is that of TADMS25b with 26c, which comes next: until then the head has had typecheck, lint, check, K1, K2 and the tests of the parts it touches, no full run.
- `tools/`: `join-rec.sh <n> <step>` joins with the record of a lane, `close.sh <n> <step>` makes both gates; `rebase-lane.sh <n> <step>` moves a lane's work to the current commit; `lane-save.sh <n> <step>` makes a step's one full run in its lane; `safe.sh` makes the patches here.
  Copy them to `.tmp/`. With the record of that run (`autobuild/reports/<step>.verify.json`) a join needs no second run.
- Join: when `ab.mjs next` has issued the step, apply its patch, copy report, record and lines, then the gate, then the review report back in place and the gate again.
- After a restart of the machine: `pg_ctlcluster 16 main start`, `lane.sh up <n>`. On a new machine: a seed (stop the cluster, copy `/var/lib/postgresql/16` to `16.seed`,
  start it), `lane.sh up <n>`, then in the lane `git apply --3way autobuild/handoff/TADM/<step>.patch` and `git reset -q` (the patches hold the reports too).
- `phases.sh` in one lane at a time: `flock /var/tmp/tadm-lanes/lock/phases ...`; two at once run out of memory.
- Money steps (18d, 20d, 18e, 25a, 25b): one review each on Fable at high, before the join, while the week is under 70 %.
- The gate runs K1: give it the machine alone, `lane.sh full .tmp/close-alone.sh <n> <step>`. When `ads_watch_next` goes over its 5 s, the main checkout's test database has grown (finding F70, mended by TADMS06c): `lane.sh full .tmp/regate.sh <n> <step>` makes it anew first.
- Before the full run of the merge of `main`: chain A's six test repairs (order 1092), only between two steps, or a `main` that holds pull request 312 (order 1105).

## Exact next commands (30 December 2026, 18:35 UTC)

1. TADMS25b is issued; its content lies in lane 1 and as `TADMS25b.patch` over the head (reports with the line `Verify:` in `06c/`). Its full run of 16:39 UTC was green: exit 0 in 5,688 s, 3,858 test files, 175,547 tests.
   The record `TADMS25b.verify.json` the gate reads was deleted by a second start of the same run (a mistake with a script); it is not written by hand. Make it anew: `.tmp/lane-save.sh 1 TADMS25b` (about 95 minutes, machine alone), or take it when the second run (started 18:14 UTC) ended with `"exit": 0`.
2. `.tmp/join-rec.sh 1 TADMS25b`, then `autobuild/steps/lane.sh full .tmp/close-alone.sh 1 TADMS25b` (pauses before the last gate), commit, push.
3. While paused: `python3 .tmp/briefs.py`, commit, `node autobuild/ab.mjs replan`, `resume`, `next` (issues TADMS06c).
4. TADMS06c: `git apply autobuild/handoff/TADM/06c/arch.patch`, its two reports from `06c/`, its lines into DECISIONS and FINDINGS, then both gates (K1 is among its checks: databases made new first, machine alone).
5. Then everything waits for TADS: pause the run, tell the chain session.

- Order 1199 (the gate can delete `plan.json` after a merge of `main` inside a step): looked at for TADMS25b with the gate's own `merge-tree`: of the 139 guarded files `main` changes none, so its gate is safe. Merge `main` again only between two steps.
