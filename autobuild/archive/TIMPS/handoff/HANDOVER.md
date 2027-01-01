# TIMPS: hand-over, 1 January 2027, 10:45 UTC

Branch `claude/final-build-timps-e`, main 954aa3f539 merged in. Closed: 16 of 18 steps (S11, undo over a real load, went to TIMPS2's closing: `autobuild/handoff/TIMPS2/`). The work of `NEXT-REPAIR.md` is done and reviewed (`autobuild/reports/TIMPS-after-S12a.md`, `TIMPS-joints.md`, `TIMPS-joints.review.md`, `TIMPS.fable3.md`).

Left: the whole run on GitHub (draft pull request of this branch), S13a (measures KIMP4 and KIMP5 again, documents), S13 (acceptance), READY to the chain session.

- A commit to a protected path between the issue of a step and its gate is put back by the gate. So: merges and repairs only between steps, followed by `node autobuild/ab.mjs takeover --lean`, `watchdog <id>`.
- At the closing: `autobuild/plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md` of `main` belong to another track. Archive ours, then put main's versions back.
- `packages/server/test/intake/zz-review.test.ts`, a scratch file of a reviewer, waits for a person (a safety check refused its deletion). Named in READY.
- For READY: the wait of a load is measured by the worker's clock; a worker more than 30 s behind the database ends it too early (`stalled`), nothing is written wrongly. Not measured: an import that updates existing records; speed with fsync on.
