# TS6B: hand-over (chain F, 25 December 2026)

Chain F runs this track on claude/final-build-ts6b-f, session_016RdqYkCG2fnqMmAm5M3G65, check-in
trig_019Ns34vZF1jbAgWZ46YsX8Z (minute 2). It reports to session_016RdqYhGuzd8qWTWriut11c.

- Done and reviewed: TS6BS01 to TS6BS13; the merges of TS7B (b0c04a8bf) and main b069e2035
  (autobuild/reports/TS6BmergeTS7B.md, TS6BmergeTS7Bmain.review.md). Full `pnpm verify` on 3c9b4882b: exit 0, 3,097 s.
- TS6BS13a (the join, first part) done and reviewed; the repairs of autobuild/reports/TS6BmergeRepairs.review.md are in.
- TS6BS13b (the join, second part) done and reviewed; `pnpm verify` exit 0 in 2,441 s in its build.
- NOW: stop B, item 3 of ORCHESTRATOR_NOTES.md. The run is paused for it; the review has not started. It runs on Fable
  under 70 % of the week's Fable usage (it read 86 % on 25 December 05:20 UTC, before the account's reset: look again).
- To write into autobuild/FINDINGS.md at the closing: TS7B-F3, F5 and F6 are closed by TS6BS13b (its report).
- Waiting for pull request 220 in main: autobuild/steps/TS6B-dispatch-only-workers.md, then TS6B-dispatch-keys.md.
- Left: stop B (the security review), TS6BS14, 14a, 14b, 15, 16, the closing.
  The order and the traps: autobuild/steps/ORCHESTRATOR_NOTES.md. A waiting step: autobuild/steps/TS6B-dispatch-keys.md.
- Known red, not this track's: `stack.slow.test.ts` in the last week of a month (TS6B-F9), `pg-local.slow.test.ts` (TS6B-F8).
- K1 376 s of 240 and K2 121 s of 100 with every case passed: order 327 holds.
- After a stop: `pg_ctlcluster 16 main start`, `node autobuild/ab.mjs resume` when paused, `node autobuild/ab.mjs start`, then the loop of autobuild/ORCHESTRATOR.md.
- To tell the chain session: the track is archived (TS7C waits for it); state of the acceptance budget (12,596 of 12,600 s).
